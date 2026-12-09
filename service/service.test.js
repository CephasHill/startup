const http = require('http');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { randomUUID } = require('crypto');
const { WebSocket } = require('ws');

const mockUsers = new Map();
const mockMessages = [];
const mockReadingActivities = [];

jest.mock('./database', () => ({
  getUser: jest.fn(async (email) => mockUsers.get(email) || null),
  getUserByEmail: jest.fn(async (email) => (
    Array.from(mockUsers.values()).find(
      (user) => user.email.toLowerCase() === email.toLowerCase()
    ) || null
  )),
  getUserByUsername: jest.fn(async (username) => (
    Array.from(mockUsers.values()).find((user) => user.username === username) || null
  )),
  getUserByToken: jest.fn(async (token) => (
    Array.from(mockUsers.values()).find((user) => user.token === token) || null
  )),
  addUser: jest.fn(async (user) => {
    mockUsers.set(user.email, user);
  }),
  updateUser: jest.fn(async (user) => {
    const storedUser = mockUsers.get(user.email);
    if (storedUser) storedUser.token = user.token;
  }),
  setUserUsername: jest.fn(async (email, username) => {
    const storedUser = mockUsers.get(email);
    if (!storedUser || storedUser.username) return { modifiedCount: 0 };
    if (Array.from(mockUsers.values()).some((user) => user.username === username)) {
      const error = new Error('Duplicate username');
      error.code = 11000;
      throw error;
    }
    storedUser.username = username;
    return { modifiedCount: 1 };
  }),
  updateUserRemoveAuth: jest.fn(async (email) => {
    const storedUser = mockUsers.get(email);
    if (storedUser) delete storedUser.token;
  }),
  updateProgress: jest.fn(async (email, progress) => {
    const storedUser = mockUsers.get(email);
    if (storedUser) storedUser.progress = progress;
  }),
  addReadingActivity: jest.fn(async (email, readingDate, completedAt, streak) => {
    const existing = mockReadingActivities.find((activity) => (
      activity.email === email && activity.readingDate === readingDate
    ));
    if (existing) return null;

    const activity = {
      id: `activity-${mockReadingActivities.length + 1}`,
      email,
      readingDate,
      completedAt,
      streak,
    };
    mockReadingActivities.push(activity);
    return activity;
  }),
  getFriends: jest.fn(async (email) => {
    const ownFriends = mockUsers.get(email).friends || [];
    const acceptedBy = Array.from(mockUsers.values())
      .filter((user) => (user.friends || []).includes(email))
      .map((user) => user.email);
    return Array.from(new Set([...ownFriends, ...acceptedBy]))
      .filter((friendEmail) => friendEmail !== email)
      .sort();
  }),
  getFriendProfiles: jest.fn(async (email) => {
    const ownFriends = mockUsers.get(email).friends || [];
    const acceptedBy = Array.from(mockUsers.values())
      .filter((user) => (user.friends || []).includes(email))
      .map((user) => user.email);
    return Array.from(new Set([...ownFriends, ...acceptedBy]))
      .filter((friendEmail) => friendEmail !== email)
      .sort()
      .map((friendEmail) => ({
        email: friendEmail,
        username: mockUsers.get(friendEmail).username || null,
      }));
  }),
  getFriendRequests: jest.fn(async (email) => (
    mockUsers.get(email).friendRequests || []
  )),
  getFriendRequestProfiles: jest.fn(async (email) => (
    (mockUsers.get(email).friendRequests || []).map((requesterEmail) => ({
      email: requesterEmail,
      username: mockUsers.get(requesterEmail).username || null,
    }))
  )),
  getFriendActivity: jest.fn(async (email) => {
    const ownFriends = mockUsers.get(email).friends || [];
    const acceptedBy = Array.from(mockUsers.values())
      .filter((user) => (user.friends || []).includes(email))
      .map((user) => user.email);
    const friendEmails = new Set([...ownFriends, ...acceptedBy]);
    return mockReadingActivities
      .filter((activity) => friendEmails.has(activity.email))
      .map((activity) => ({
        ...activity,
        username: mockUsers.get(activity.email).username || null,
      }))
      .sort((first, second) => second.completedAt - first.completedAt);
  }),
  addFriendRequest: jest.fn(async (recipientEmail, requesterEmail) => {
    const recipient = mockUsers.get(recipientEmail);
    recipient.friendRequests = recipient.friendRequests || [];
    if (recipient.friendRequests.includes(requesterEmail)) {
      return { modifiedCount: 0 };
    }
    recipient.friendRequests.push(requesterEmail);
    return { modifiedCount: 1 };
  }),
  acceptFriendRequest: jest.fn(async (recipientEmail, requesterEmail) => {
    const recipient = mockUsers.get(recipientEmail);
    recipient.friendRequests = recipient.friendRequests || [];
    if (!recipient.friendRequests.includes(requesterEmail)) return false;
    recipient.friendRequests = recipient.friendRequests.filter(
      (email) => email !== requesterEmail
    );
    recipient.friends = recipient.friends || [];
    if (!recipient.friends.includes(requesterEmail)) {
      recipient.friends.push(requesterEmail);
    }
    const requester = mockUsers.get(requesterEmail);
    requester.friendRequests = (requester.friendRequests || []).filter(
      (email) => email !== recipientEmail
    );
    return true;
  }),
  areFriends: jest.fn(async (firstEmail, secondEmail) => (
    ((mockUsers.get(firstEmail) || {}).friends || []).includes(secondEmail) ||
    ((mockUsers.get(secondEmail) || {}).friends || []).includes(firstEmail)
  )),
  removeFriend: jest.fn(async (firstEmail, secondEmail) => {
    const first = mockUsers.get(firstEmail);
    const second = mockUsers.get(secondEmail);
    if (!first || !second) return false;
    const firstFriends = first.friends || [];
    const secondFriends = second.friends || [];
    first.friends = firstFriends.filter((email) => email !== secondEmail);
    second.friends = secondFriends.filter((email) => email !== firstEmail);
    first.friendRequests = (first.friendRequests || []).filter(
      (email) => email !== secondEmail
    );
    second.friendRequests = (second.friendRequests || []).filter(
      (email) => email !== firstEmail
    );
    return first.friends.length !== firstFriends.length ||
      second.friends.length !== secondFriends.length;
  }),
  getMessages: jest.fn(async (firstEmail, secondEmail, beforeId) => {
    const conversationMessages = mockMessages.filter((message) => (
      (message.senderEmail === firstEmail && message.recipientEmail === secondEmail) ||
      (message.senderEmail === secondEmail && message.recipientEmail === firstEmail)
    )).sort((first, second) => second.sentAt - first.sentAt);
    const beforeIndex = beforeId
      ? conversationMessages.findIndex((message) => message.id === beforeId)
      : -1;
    const olderMessages = beforeIndex >= 0
      ? conversationMessages.slice(beforeIndex + 1)
      : conversationMessages;
    const page = olderMessages.slice(0, 101);
    const hasMore = page.length > 100;
    const messages = page.slice(0, 100).reverse();
    return {
      messages,
      hasMore,
    };
  }),
  getUnreadMessageCounts: jest.fn(async (email) => {
    const ownFriends = mockUsers.get(email).friends || [];
    const acceptedBy = Array.from(mockUsers.values())
      .filter((user) => (user.friends || []).includes(email))
      .map((user) => user.email);
    const friends = new Set([...ownFriends, ...acceptedBy]);
    const counts = new Map();
    mockMessages
      .filter((message) => (
        message.recipientEmail === email &&
        friends.has(message.senderEmail) &&
        !message.readAt
      ))
      .forEach((message) => {
        counts.set(
          message.senderEmail,
          (counts.get(message.senderEmail) || 0) + 1
        );
      });
    return Array.from(counts, ([friendEmail, count]) => ({ friendEmail, count }));
  }),
  markMessagesRead: jest.fn(async (recipientEmail, senderEmail, readAt) => {
    let modifiedCount = 0;
    mockMessages.forEach((message) => {
      if (message.recipientEmail === recipientEmail &&
          message.senderEmail === senderEmail &&
          !message.readAt &&
          message.sentAt <= readAt) {
        message.readAt = readAt;
        modifiedCount += 1;
      }
    });
    return { modifiedCount };
  }),
  addMessage: jest.fn(async (senderEmail, recipientEmail, content) => {
    const message = {
      id: `message-${mockMessages.length + 1}`,
      senderEmail,
      recipientEmail,
      ...content,
      sentAt: new Date(),
    };
    mockMessages.push(message);
    return message;
  }),
}));

const app = require('./service');
const realtime = require('./websocket');
const { attachWebSocketServer } = realtime;

beforeEach(() => {
  mockUsers.clear();
  mockMessages.length = 0;
  mockReadingActivities.length = 0;
});

function getCredentials() {
  const username = randomUUID().replace(/-/g, '').slice(0, 12);
  return {
    email: `test-${randomUUID()}@example.test`,
    password: 'a-test-password',
    username: `reader_${username}`,
  };
}

function getReadingDate() {
  const date = new Date();
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function getIsoDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${
    String(date.getDate()).padStart(2, '0')
  }`;
}

async function createUser() {
  const credentials = getCredentials();
  const response = await request(app).post('/api/auth/create').send(credentials);
  return { ...credentials, response };
}

test('rejects account creation without required fields', async () => {
  const response = await request(app).post('/api/auth/create').send({ email: 'reader@example.test' });

  expect(response.status).toBe(400);
  expect(response.body).toEqual({ msg: 'Email and password are required' });
});

test('creates an account and rejects duplicate registration', async () => {
  const { email, password, response } = await createUser();

  expect(response.status).toBe(200);
  expect(response.body).toEqual({ email, username: expect.any(String) });
  expect(response.headers['set-cookie'][0]).toMatch(/token=.*HttpOnly/);

  const duplicate = await request(app).post('/api/auth/create').send({
    email,
    password,
    username: 'different_name',
  });
  expect(duplicate.status).toBe(409);
});

test('normalizes email casing for registration, duplicate checks, and login', async () => {
  const email = 'Mixed.Case@Example.test';
  const created = await request(app)
    .post('/api/auth/create')
    .send({ email, password: 'a-test-password', username: 'mixed_case' });

  expect(created.status).toBe(200);
  expect(created.body.email).toBe(email.toLowerCase());

  const duplicate = await request(app)
    .post('/api/auth/create')
    .send({
      email: email.toLowerCase(),
      password: 'another-password',
      username: 'another_reader',
    });
  expect(duplicate.status).toBe(409);

  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: email.toUpperCase(), password: 'a-test-password' });
  expect(login.status).toBe(200);
});

test('requires a valid unique username when creating an account', async () => {
  const credentials = getCredentials();
  const missingUsername = await request(app)
    .post('/api/auth/create')
    .send({ email: credentials.email, password: credentials.password });
  expect(missingUsername.status).toBe(400);

  const invalidUsername = await request(app)
    .post('/api/auth/create')
    .send({ ...credentials, username: 'no spaces' });
  expect(invalidUsername.status).toBe(400);

  const existingUser = await createUser();
  const duplicateUsername = await request(app)
    .post('/api/auth/create')
    .send({
      ...getCredentials(),
      username: existingUser.username.toUpperCase(),
    });
  expect(duplicateUsername.status).toBe(409);
});

test('authenticates valid credentials and rejects an invalid password', async () => {
  const { email, password } = await createUser();

  const login = await request(app).post('/api/auth/login').send({ email, password });
  expect(login.status).toBe(200);
  expect(login.body).toEqual({ email, username: expect.any(String) });
  expect(login.headers['set-cookie'][0]).toMatch(/token=.*HttpOnly/);

  const invalidLogin = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'wrong-password' });
  expect(invalidLogin.status).toBe(401);
});

test('requires authentication for profile and progress endpoints', async () => {
  const profile = await request(app).get('/api/auth/me');
  const progress = await request(app).get('/api/progress');
  const activity = await request(app).get('/api/friends/activity');
  const unread = await request(app).get('/api/friends/unread');
  const username = await request(app).put('/api/auth/username').send({ username: 'reader' });

  expect(profile.status).toBe(401);
  expect(progress.status).toBe(401);
  expect(activity.status).toBe(401);
  expect(unread.status).toBe(401);
  expect(username.status).toBe(401);
});

test('serves the SPA for client routes without masking unknown API routes', async () => {
  const publicDirectory = path.join(__dirname, 'public');
  const indexPath = path.join(publicDirectory, 'index.html');
  let createdDirectory = false;
  let createdIndex = false;

  try {
    if (!fs.existsSync(publicDirectory)) {
      fs.mkdirSync(publicDirectory);
      createdDirectory = true;
    }
    if (!fs.existsSync(indexPath)) {
      fs.writeFileSync(
        indexPath,
        '<!doctype html><html><body><div id="root"></div></body></html>'
      );
      createdIndex = true;
    }

    const expectedIndex = fs.readFileSync(indexPath, 'utf8');
    const clientRoute = await request(app).get('/friends');
    expect(clientRoute.status).toBe(200);
    expect(clientRoute.text).toBe(expectedIndex);

    const unknownApiRoute = await request(app).get('/api/not-a-route');
    expect(unknownApiRoute.status).toBe(404);
  } finally {
    if (createdIndex) fs.unlinkSync(indexPath);
    if (createdDirectory) fs.rmdirSync(publicDirectory);
  }
});

test('returns the authenticated profile and persists progress', async () => {
  const { email, response } = await createUser();
  const cookie = response.headers['set-cookie'];

  const profile = await request(app).get('/api/auth/me').set('Cookie', cookie);
  expect(profile.status).toBe(200);
  expect(profile.body).toEqual({ email, username: expect.any(String) });

  const readingDate = getReadingDate();
  const progress = {
    completedReadings: ['matthew-1'],
    completedDates: [],
    streak: 0,
    readingDate,
    plan: '5x5 Weekday Plan',
    planStartDate: getIsoDate(),
  };
  const savedProgress = await request(app)
    .put('/api/progress')
    .set('Cookie', cookie)
    .send(progress);
  const loadedProgress = await request(app).get('/api/progress').set('Cookie', cookie);

  expect(savedProgress.status).toBe(200);
  expect(savedProgress.body).toEqual(progress);
  expect(loadedProgress.body).toEqual(progress);
});

test('rejects forged historical completion dates and derives streaks on the server', async () => {
  const reader = await createUser();
  const cookie = reader.response.headers['set-cookie'];
  const readingDate = getReadingDate();
  const progress = {
    completedReadings: ['john-1'],
    completedDates: [readingDate],
    streak: 999,
    readingDate,
    plan: '5x5 Weekday Plan',
    planStartDate: getIsoDate(),
  };

  const saved = await request(app)
    .put('/api/progress')
    .set('Cookie', cookie)
    .send(progress);
  expect(saved.status).toBe(200);
  expect(saved.body.streak).toBe(1);

  const forgedHistory = await request(app)
    .put('/api/progress')
    .set('Cookie', cookie)
    .send({
      ...progress,
      completedDates: [...progress.completedDates, '2000-1-1'],
    });
  expect(forgedHistory.status).toBe(400);
});

test('broadcasts a newly completed reading to friends only once', async () => {
  const reader = await createUser();
  const friend = await createUser();
  const unrelatedUser = await createUser();
  mockUsers.get(friend.email).friends = [reader.email];
  const cookie = reader.response.headers['set-cookie'];
  const friendCookie = friend.response.headers['set-cookie'];
  const unrelatedCookie = unrelatedUser.response.headers['set-cookie'];
  const sendToUser = jest.spyOn(realtime, 'sendToUser').mockImplementation(() => {});
  const readingDate = getReadingDate();
  const planStartDate = getIsoDate();

  try {
    await request(app)
      .put('/api/progress')
      .set('Cookie', cookie)
      .send({
        completedDates: [],
        completedReadings: [],
        readingDate,
        streak: 0,
        plan: '5x5 Weekday Plan',
        planStartDate,
      });
    expect(sendToUser).not.toHaveBeenCalled();

    await request(app)
      .put('/api/progress')
      .set('Cookie', cookie)
      .send({
        completedDates: [readingDate],
        completedReadings: ['john-1'],
        readingDate,
        streak: 999,
        plan: '5x5 Weekday Plan',
        planStartDate,
      });
    expect(sendToUser).toHaveBeenCalledTimes(1);
    expect(sendToUser).toHaveBeenCalledWith(
      friend.email,
      expect.objectContaining({
        type: 'reading-completed',
        activity: expect.objectContaining({
          email: reader.email,
          readingDate,
          streak: 1,
        }),
      })
    );

    await request(app)
      .put('/api/progress')
      .set('Cookie', cookie)
      .send({
        completedDates: [readingDate],
        completedReadings: ['john-1'],
        readingDate,
        streak: 999,
        plan: '5x5 Weekday Plan',
        planStartDate,
      });
    expect(sendToUser).toHaveBeenCalledTimes(1);

    const friendActivity = await request(app)
      .get('/api/friends/activity')
      .set('Cookie', friendCookie);
    expect(friendActivity.body).toHaveLength(1);
    expect(friendActivity.body[0]).toMatchObject({
      email: reader.email,
      readingDate,
      streak: 1,
    });

    const unrelatedActivity = await request(app)
      .get('/api/friends/activity')
      .set('Cookie', unrelatedCookie);
    expect(unrelatedActivity.body).toEqual([]);
  } finally {
    sendToUser.mockRestore();
  }
});

test('friend requests require authentication and support the request lifecycle', async () => {
  const unauthenticated = await request(app).get('/api/friends');
  expect(unauthenticated.status).toBe(401);

  const requester = await createUser();
  const recipient = await createUser();
  const requesterCookie = requester.response.headers['set-cookie'];
  const recipientCookie = recipient.response.headers['set-cookie'];

  const sent = await request(app)
    .post('/api/friends/requests')
    .set('Cookie', requesterCookie)
    .send({ identifier: `@${recipient.username.toUpperCase()}` });
  expect(sent.status).toBe(201);
  expect(sent.body).toEqual({
    email: recipient.email,
    username: recipient.username,
    status: 'pending',
  });

  const incoming = await request(app)
    .get('/api/friends/requests')
    .set('Cookie', recipientCookie);
  expect(incoming.body).toEqual([
    { email: requester.email, username: requester.username },
  ]);

  const notifyRequester = jest.spyOn(realtime, 'sendToUser').mockImplementation(() => {});
  try {
    const accepted = await request(app)
      .post(`/api/friends/requests/${encodeURIComponent(requester.email)}/accept`)
      .set('Cookie', recipientCookie);
    expect(accepted.status).toBe(200);
    expect(notifyRequester).toHaveBeenCalledWith(
      requester.email,
      {
        type: 'friend-request-accepted',
        friend: {
          email: recipient.email,
          username: recipient.username,
        },
      }
    );
  } finally {
    notifyRequester.mockRestore();
  }

  const requesterFriends = await request(app)
    .get('/api/friends')
    .set('Cookie', requesterCookie);
  const recipientFriends = await request(app)
    .get('/api/friends')
    .set('Cookie', recipientCookie);
  expect(requesterFriends.body).toEqual([
    { email: recipient.email, username: recipient.username },
  ]);
  expect(recipientFriends.body).toEqual([
    { email: requester.email, username: requester.username },
  ]);
});

test('reciprocal friend requests are cleared on acceptance and removal', async () => {
  const firstUser = await createUser();
  const secondUser = await createUser();
  const firstCookie = firstUser.response.headers['set-cookie'];
  const secondCookie = secondUser.response.headers['set-cookie'];

  await request(app)
    .post('/api/friends/requests')
    .set('Cookie', firstCookie)
    .send({ identifier: secondUser.email });
  await request(app)
    .post('/api/friends/requests')
    .set('Cookie', secondCookie)
    .send({ identifier: firstUser.email });

  const accepted = await request(app)
    .post(`/api/friends/requests/${encodeURIComponent(firstUser.email)}/accept`)
    .set('Cookie', secondCookie);
  expect(accepted.status).toBe(200);

  const firstRequests = await request(app)
    .get('/api/friends/requests')
    .set('Cookie', firstCookie);
  const secondRequests = await request(app)
    .get('/api/friends/requests')
    .set('Cookie', secondCookie);
  expect(firstRequests.body).toEqual([]);
  expect(secondRequests.body).toEqual([]);

  const removed = await request(app)
    .delete(`/api/friends/${encodeURIComponent(secondUser.email)}`)
    .set('Cookie', firstCookie);
  expect(removed.status).toBe(200);

  const requestsAfterRemoval = await request(app)
    .get('/api/friends/requests')
    .set('Cookie', firstCookie);
  expect(requestsAfterRemoval.body).toEqual([]);
});

test('existing accounts can claim a unique username once', async () => {
  const existingUser = await createUser();
  const otherUser = await createUser();
  const cookie = existingUser.response.headers['set-cookie'];
  delete mockUsers.get(existingUser.email).username;

  const missingProfile = await request(app).get('/api/auth/me').set('Cookie', cookie);
  expect(missingProfile.body).toEqual({ email: existingUser.email, username: null });

  const claimed = await request(app)
    .put('/api/auth/username')
    .set('Cookie', cookie)
    .send({ username: `@${otherUser.username.toUpperCase()}` });
  expect(claimed.status).toBe(409);

  const setUsername = await request(app)
    .put('/api/auth/username')
    .set('Cookie', cookie)
    .send({ username: 'New_Reader' });
  expect(setUsername.status).toBe(200);
  expect(setUsername.body).toEqual({
    email: existingUser.email,
    username: 'new_reader',
  });

  const changedUsername = await request(app)
    .put('/api/auth/username')
    .set('Cookie', cookie)
    .send({ username: 'another_reader' });
  expect(changedUsername.status).toBe(409);
});

test('friend requests reject self-adds, unknown accounts, and duplicates', async () => {
  const requester = await createUser();
  const cookie = requester.response.headers['set-cookie'];

  const selfRequest = await request(app)
    .post('/api/friends/requests')
    .set('Cookie', cookie)
    .send({ email: requester.email });
  const selfUsernameRequest = await request(app)
    .post('/api/friends/requests')
    .set('Cookie', cookie)
    .send({ identifier: `@${requester.username}` });
  expect(selfRequest.status).toBe(400);
  expect(selfUsernameRequest.status).toBe(400);

  const missingAccount = await request(app)
    .post('/api/friends/requests')
    .set('Cookie', cookie)
    .send({ email: 'missing@example.test' });
  expect(missingAccount.status).toBe(404);

  const recipient = await createUser();
  const firstRequest = await request(app)
    .post('/api/friends/requests')
    .set('Cookie', cookie)
    .send({ email: recipient.email });
  const duplicateRequest = await request(app)
    .post('/api/friends/requests')
    .set('Cookie', cookie)
    .send({ email: recipient.email });
  expect(firstRequest.status).toBe(201);
  expect(duplicateRequest.status).toBe(409);
});

test('friend requests can be resent by email after removal and notify the recipient live', async () => {
  const requester = await createUser();
  const recipient = await createUser();
  mockUsers.get(requester.email).friends = [recipient.email];
  mockUsers.get(recipient.email).friends = [requester.email];
  const sendToUser = jest.spyOn(realtime, 'sendToUser').mockImplementation(() => {});

  try {
    const removed = await request(app)
      .delete(`/api/friends/${encodeURIComponent(recipient.email)}`)
      .set('Cookie', requester.response.headers['set-cookie']);
    expect(removed.status).toBe(200);

    const resent = await request(app)
      .post('/api/friends/requests')
      .set('Cookie', requester.response.headers['set-cookie'])
      .send({ identifier: recipient.email.toUpperCase() });
    expect(resent.status).toBe(201);
    expect(resent.body).toMatchObject({
      email: recipient.email,
      username: recipient.username,
      status: 'pending',
    });
    expect(sendToUser).toHaveBeenCalledWith(recipient.email, {
      type: 'friend-request-received',
      request: {
        email: requester.email,
        username: requester.username,
      },
    });
  } finally {
    sendToUser.mockRestore();
  }
});

test('removing a friend updates both profiles and retains their message history', async () => {
  const firstUser = await createUser();
  const secondUser = await createUser();
  const firstProfile = mockUsers.get(firstUser.email);
  const secondProfile = mockUsers.get(secondUser.email);
  firstProfile.friends = [secondUser.email];
  secondProfile.friends = [firstUser.email];
  const existingMessage = {
    id: 'existing-message',
    senderEmail: firstUser.email,
    recipientEmail: secondUser.email,
    text: 'A note we want to keep.',
    sentAt: new Date(),
  };
  mockMessages.push(existingMessage);
  const sendToUser = jest.spyOn(realtime, 'sendToUser').mockImplementation(() => {});

  try {
    const unauthenticated = await request(app)
      .delete(`/api/friends/${encodeURIComponent(secondUser.email)}`);
    expect(unauthenticated.status).toBe(401);

    const removed = await request(app)
      .delete(`/api/friends/${encodeURIComponent(secondUser.email)}`)
      .set('Cookie', firstUser.response.headers['set-cookie']);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({
      friend: {
        email: secondUser.email,
        username: secondUser.username,
      },
    });
    expect(firstProfile.friends).toEqual([]);
    expect(secondProfile.friends).toEqual([]);
    expect(sendToUser).toHaveBeenNthCalledWith(1, firstUser.email, {
      type: 'friend-removed',
      friend: {
        email: secondUser.email,
        username: secondUser.username,
      },
    });
    expect(sendToUser).toHaveBeenNthCalledWith(2, secondUser.email, {
      type: 'friend-removed',
      friend: {
        email: firstUser.email,
        username: firstUser.username,
      },
    });

    const inaccessibleMessages = await request(app)
      .get(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
      .set('Cookie', firstUser.response.headers['set-cookie']);
    expect(inaccessibleMessages.status).toBe(403);
    expect(mockMessages).toContain(existingMessage);
  } finally {
    sendToUser.mockRestore();
  }
});

test('friends can exchange persistent messages, but non-friends cannot', async () => {
  const firstUser = await createUser();
  const secondUser = await createUser();
  const firstCookie = firstUser.response.headers['set-cookie'];
  const secondCookie = secondUser.response.headers['set-cookie'];

  const unauthenticated = await request(app)
    .get(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`);
  expect(unauthenticated.status).toBe(401);

  const blocked = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ text: 'Hello' });
  expect(blocked.status).toBe(403);
  const blockedRead = await request(app)
    .put(`/api/friends/${encodeURIComponent(secondUser.email)}/read`)
    .set('Cookie', firstCookie);
  expect(blockedRead.status).toBe(403);

  await request(app)
    .post('/api/friends/requests')
    .set('Cookie', firstCookie)
    .send({ email: secondUser.email });
  await request(app)
    .post(`/api/friends/requests/${encodeURIComponent(firstUser.email)}/accept`)
    .set('Cookie', secondCookie);

  const sent = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ text: '  Let us study John 1 together.  ' });
  expect(sent.status).toBe(201);
  expect(sent.body.text).toBe('Let us study John 1 together.');

  const unreadBeforeRead = await request(app)
    .get('/api/friends/unread')
    .set('Cookie', secondCookie);
  expect(unreadBeforeRead.body).toEqual([
    { friendEmail: firstUser.email, count: 1 },
  ]);

  const sendReadReceipt = jest.spyOn(realtime, 'sendToUser').mockImplementation(() => {});
  try {
    const markRead = await request(app)
      .put(`/api/friends/${encodeURIComponent(firstUser.email)}/read`)
      .set('Cookie', secondCookie);
    expect(markRead.status).toBe(204);
    expect(sendReadReceipt).toHaveBeenCalledWith(
      firstUser.email,
      expect.objectContaining({
        type: 'read-receipt',
        readerEmail: secondUser.email,
        readAt: expect.any(Date),
      })
    );

    const repeatedRead = await request(app)
      .put(`/api/friends/${encodeURIComponent(firstUser.email)}/read`)
      .set('Cookie', secondCookie);
    expect(repeatedRead.status).toBe(204);
    expect(sendReadReceipt).toHaveBeenCalledTimes(1);
  } finally {
    sendReadReceipt.mockRestore();
  }

  const unreadAfterRead = await request(app)
    .get('/api/friends/unread')
    .set('Cookie', secondCookie);
  expect(unreadAfterRead.body).toEqual([]);

  const received = await request(app)
    .get(`/api/friends/${encodeURIComponent(firstUser.email)}/messages`)
    .set('Cookie', secondCookie);
  expect(received.body.messages).toHaveLength(1);
  expect(received.body.hasMore).toBe(false);
  expect(received.body.messages[0]).toMatchObject({
    senderEmail: firstUser.email,
    recipientEmail: secondUser.email,
    text: 'Let us study John 1 together.',
    readAt: expect.any(String),
  });

  const verse = {
    reference: 'John 1:1',
    text: 'In the beginning was the Word.',
    translation: 'BSB',
    note: 'This verse stands out to me.',
  };
  const sharedVerse = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ kind: 'verse', verse });
  expect(sharedVerse.status).toBe(201);
  expect(sharedVerse.body).toMatchObject({ kind: 'verse', verse });

  const messagesWithVerse = await request(app)
    .get(`/api/friends/${encodeURIComponent(firstUser.email)}/messages`)
    .set('Cookie', secondCookie);
  expect(messagesWithVerse.body.messages[1]).toMatchObject({ kind: 'verse', verse });

  const emptyMessage = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ text: '   ' });
  expect(emptyMessage.status).toBe(400);

  const invalidVerse = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ kind: 'verse', verse: { reference: 'John 1:1' } });
  expect(invalidVerse.status).toBe(400);

  const oversizedNote = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({
      kind: 'verse',
      verse: { ...verse, note: 'a'.repeat(1001) },
    });
  expect(oversizedNote.status).toBe(400);

  const invalidNote = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ kind: 'verse', verse: { ...verse, note: 42 } });
  expect(invalidNote.status).toBe(400);

  const oversizedText = await request(app)
    .post(`/api/friends/${encodeURIComponent(secondUser.email)}/messages`)
    .set('Cookie', firstCookie)
    .send({ text: 'a'.repeat(4001) });
  expect(oversizedText.status).toBe(400);
});

test('message history is paginated and rejects invalid cursors', async () => {
  const firstUser = await createUser();
  const secondUser = await createUser();
  mockUsers.get(secondUser.email).friends = [firstUser.email];
  const cookie = firstUser.response.headers['set-cookie'];
  const cursor = '0123456789abcdef01234567';
  const expectedPage = {
    messages: [{
      id: cursor,
      senderEmail: secondUser.email,
      recipientEmail: firstUser.email,
      text: 'Older message',
      sentAt: expect.any(String),
    }],
    hasMore: true,
  };
  const getMessages = jest.spyOn(require('./database'), 'getMessages')
    .mockResolvedValue({
      ...expectedPage,
      messages: [{
        ...expectedPage.messages[0],
        sentAt: new Date(),
      }],
    });

  try {
    const invalidCursor = await request(app)
      .get(`/api/friends/${encodeURIComponent(secondUser.email)}/messages?before=not-an-id`)
      .set('Cookie', cookie);
    expect(invalidCursor.status).toBe(400);

    const olderPage = await request(app)
      .get(`/api/friends/${encodeURIComponent(secondUser.email)}/messages?before=${cursor}`)
      .set('Cookie', cookie);
    expect(olderPage.status).toBe(200);
    expect(olderPage.body).toMatchObject(expectedPage);
    expect(getMessages).toHaveBeenCalledWith(
      firstUser.email,
      secondUser.email,
      cursor
    );
  } finally {
    getMessages.mockRestore();
  }
});

test('login attempts are rate limited by normalized email', async () => {
  const email = `limited-${randomUUID()}@example.test`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: email.toUpperCase(), password: 'wrong-password' });
    expect(response.status).toBe(401);
  }

  const limited = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'wrong-password' });
  expect(limited.status).toBe(429);
  expect(limited.headers['retry-after']).toBeDefined();
});

test('authenticated friends receive live messages and typing updates', async () => {
  const sender = await createUser();
  const recipient = await createUser();
  mockUsers.get(recipient.email).friends = [sender.email];

  const server = http.createServer(app);
  const webSocketServer = attachWebSocketServer(server);
  let connection;
  let senderConnection;

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `ws://127.0.0.1:${server.address().port}/ws`;
    const unauthenticated = new WebSocket(url);
    const authenticationError = await new Promise((resolve) => {
      unauthenticated.once('error', resolve);
    });
    expect(authenticationError.message).toContain('401');

    const cookie = recipient.response.headers['set-cookie'][0].split(';')[0];
    connection = new WebSocket(url, { headers: { Cookie: cookie } });
    await new Promise((resolve, reject) => {
      connection.once('open', resolve);
      connection.once('error', reject);
    });

    const senderCookie = sender.response.headers['set-cookie'][0].split(';')[0];
    senderConnection = new WebSocket(url, { headers: { Cookie: senderCookie } });
    await new Promise((resolve, reject) => {
      senderConnection.once('open', resolve);
      senderConnection.once('error', reject);
    });

    const typingUpdate = new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out waiting for typing update')),
        3000
      );
      connection.once('message', (data) => {
        clearTimeout(timeout);
        try {
          resolve(JSON.parse(data.toString()));
        } catch (error) {
          reject(error);
        }
      });
    });
    senderConnection.send(JSON.stringify({
      type: 'typing',
      recipientEmail: recipient.email,
      isTyping: true,
    }));
    await expect(typingUpdate).resolves.toMatchObject({
      type: 'typing',
      senderEmail: sender.email,
      recipientEmail: recipient.email,
      isTyping: true,
    });

    const liveMessage = new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out waiting for live message')),
        3000
      );
      connection.once('message', (data) => {
        clearTimeout(timeout);
        try {
          resolve(JSON.parse(data.toString()));
        } catch (error) {
          reject(error);
        }
      });
    });

    const sent = await request(app)
      .post(`/api/friends/${encodeURIComponent(recipient.email)}/messages`)
      .set('Cookie', sender.response.headers['set-cookie'])
      .send({ text: 'A live study note' });
    expect(sent.status).toBe(201);
    await expect(liveMessage).resolves.toMatchObject({
      type: 'message',
      message: {
        senderEmail: sender.email,
        recipientEmail: recipient.email,
        text: 'A live study note',
      },
    });

    const connectionClosed = new Promise((resolve) => {
      connection.once('close', (code) => resolve(code));
    });
    const logout = await request(app)
      .delete('/api/auth/logout')
      .set('Cookie', recipient.response.headers['set-cookie']);
    expect(logout.status).toBe(204);
    await expect(connectionClosed).resolves.toBe(1008);
  } finally {
    for (const activeConnection of [connection, senderConnection]) {
      if (!activeConnection) continue;
      await new Promise((resolve) => {
        if (activeConnection.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        activeConnection.once('close', resolve);
        activeConnection.close();
      });
    }
    await new Promise((resolve) => webSocketServer.close(resolve));
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

test('logout clears the session and invalidates its cookie', async () => {
  const { response } = await createUser();
  const cookie = response.headers['set-cookie'];

  const logout = await request(app).delete('/api/auth/logout').set('Cookie', cookie);
  const profile = await request(app).get('/api/auth/me').set('Cookie', cookie);

  expect(logout.status).toBe(204);
  expect(profile.status).toBe(401);
});
