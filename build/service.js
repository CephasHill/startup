const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const uuid = require('uuid');
const DB = require('./database.js');
const realtime = require('./websocket');

// Application configuration.
const app = express();
const authCookieName = 'token';
const usernamePattern = /^[a-z0-9_]{3,20}$/;
const publicDirectory = path.join(__dirname, 'public');

// Middleware parses requests, manages cookies, and serves the React frontend.
app.use(express.json());
app.use(cookieParser());
app.use(express.static(publicDirectory));

// All backend API routes are grouped under /api.
const apiRouter = express.Router();
app.use('/api', apiRouter);

// Register a new user and immediately authenticate the new account.
apiRouter.post('/auth/create', async (req, res) => {
  const { email, password } = req.body;
  const username = normalizeUsername(req.body.username);

  if (!email || !password) {
    res.status(400).send({ msg: 'Email and password are required' });
    return;
  }
  if (!usernamePattern.test(username)) {
    res.status(400).send({
      msg: 'Username must be 3-20 characters using letters, numbers, or underscores',
    });
    return;
  }

  if (await findUser('email', email)) {
    res.status(409).send({ msg: 'Existing user' });
    return;
  }
  if (await DB.getUserByUsername(username)) {
    res.status(409).send({ msg: 'Username is already taken' });
    return;
  }

  let user;
  try {
    user = await createUser(email, password, username);
  } catch (error) {
    if (error.code === 11000) {
      res.status(409).send({ msg: 'Email or username already exists' });
      return;
    }
    throw error;
  }
  setAuthCookie(res, user.token);
  res.send({ email: user.email, username: user.username });
});

// Authenticate an existing user with their email and password.
apiRouter.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const user = await findUser('email', email);

  if (user && await bcrypt.compare(password || '', user.password)) {
    realtime.closeUserConnections(user.email);
    user.token = uuid.v4();
    await DB.updateUser(user);
    setAuthCookie(res, user.token);
    res.send({ email: user.email, username: user.username || null });
    return;
  }

  res.status(401).send({ msg: 'Unauthorized' });
});

// Invalidate the current token and remove the authentication cookie.
apiRouter.delete('/auth/logout', async (req, res) => {
  const user = await findUser('token', req.cookies[authCookieName]);
  if (user) {
    await DB.updateUserRemoveAuth(user.email);
    realtime.closeUserConnections(user.email);
  }
  res.clearCookie(authCookieName);
  res.status(204).end();
});

// Protected route used to verify that the current session is authenticated.
apiRouter.get('/auth/me', verifyAuth, (req, res) => {
  res.send({ email: req.user.email, username: req.user.username || null });
});

apiRouter.put('/auth/username', verifyAuth, async (req, res) => {
  const username = normalizeUsername(req.body.username);
  if (!usernamePattern.test(username)) {
    res.status(400).send({
      msg: 'Username must be 3-20 characters using letters, numbers, or underscores',
    });
    return;
  }
  if (req.user.username) {
    res.status(409).send({ msg: 'Your username has already been set' });
    return;
  }
  if (await DB.getUserByUsername(username)) {
    res.status(409).send({ msg: 'Username is already taken' });
    return;
  }

  try {
    const result = await DB.setUserUsername(req.user.email, username);
    if (result.modifiedCount === 0) {
      res.status(409).send({ msg: 'Your username has already been set' });
      return;
    }
  } catch (error) {
    if (error.code === 11000) {
      res.status(409).send({ msg: 'Username is already taken' });
      return;
    }
    throw error;
  }

  res.send({ email: req.user.email, username });
});

// Load the authenticated user's reading progress.
apiRouter.get('/progress', verifyAuth, (req, res) => {
  res.send(req.user.progress || {});
});

// Persist the authenticated user's reading progress.
apiRouter.put('/progress', verifyAuth, async (req, res) => {
  const progress = req.body || {};
  const previousCompletedDates = req.user.progress &&
    Array.isArray(req.user.progress.completedDates)
    ? req.user.progress.completedDates
    : [];
  const completedDates = Array.isArray(progress.completedDates)
    ? progress.completedDates
    : [];
  const readingDate = typeof progress.readingDate === 'string'
    ? progress.readingDate
    : '';
  const newlyCompleted = readingDate &&
    completedDates.includes(readingDate) &&
    !previousCompletedDates.includes(readingDate);
  const friends = newlyCompleted
    ? await DB.getFriends(req.user.email)
    : [];

  await DB.updateProgress(req.user.email, progress);
  if (newlyCompleted) {
    const activity = await DB.addReadingActivity(
      req.user.email,
      readingDate,
      new Date(),
      progress.streak
    );
    if (activity) {
      activity.username = req.user.username || null;
      friends.forEach((friendEmail) => {
        realtime.sendToUser(friendEmail, { type: 'reading-completed', activity });
      });
    }
  }
  res.send(progress);
});

// List accepted friends and manage friend requests by email or username.
apiRouter.get('/friends', verifyAuth, async (req, res) => {
  res.send(await DB.getFriendProfiles(req.user.email));
});

apiRouter.get('/friends/requests', verifyAuth, async (req, res) => {
  res.send(await DB.getFriendRequestProfiles(req.user.email));
});

apiRouter.get('/friends/activity', verifyAuth, async (req, res) => {
  res.send(await DB.getFriendActivity(req.user.email));
});

apiRouter.get('/friends/unread', verifyAuth, async (req, res) => {
  res.send(await DB.getUnreadMessageCounts(req.user.email));
});

apiRouter.post('/friends/requests', verifyAuth, async (req, res) => {
  const identifier = typeof req.body.identifier === 'string'
    ? req.body.identifier.trim()
    : typeof req.body.email === 'string'
      ? req.body.email.trim()
      : '';
  if (!identifier) {
    res.status(400).send({ msg: 'An email or username is required' });
    return;
  }

  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const username = normalizeUsername(identifier);
  const recipient = isEmail
    ? await DB.getUserByEmail(identifier)
    : usernamePattern.test(username)
      ? await DB.getUserByUsername(username)
      : null;
  if (!recipient) {
    res.status(404).send({ msg: 'No account exists with that email or username' });
    return;
  }
  if (recipient.email === req.user.email) {
    res.status(400).send({ msg: 'You cannot add yourself as a friend' });
    return;
  }
  if ((await DB.getFriends(req.user.email)).includes(recipient.email)) {
    res.status(409).send({ msg: 'You are already friends' });
    return;
  }

  const result = await DB.addFriendRequest(recipient.email, req.user.email);
  if (result.modifiedCount === 0) {
    res.status(409).send({ msg: 'A friend request is already pending' });
    return;
  }
  realtime.sendToUser(recipient.email, {
    type: 'friend-request-received',
    request: {
      email: req.user.email,
      username: req.user.username || null,
    },
  });
  res.status(201).send({
    email: recipient.email,
    username: recipient.username || null,
    status: 'pending',
  });
});

apiRouter.post('/friends/requests/:email/accept', verifyAuth, async (req, res) => {
  const requesterEmail = req.params.email;
  if (requesterEmail === req.user.email) {
    res.status(400).send({ msg: 'You cannot accept your own friend request' });
    return;
  }

  const accepted = await DB.acceptFriendRequest(req.user.email, requesterEmail);
  if (!accepted) {
    res.status(404).send({ msg: 'Friend request not found' });
    return;
  }
  realtime.sendToUser(requesterEmail, {
    type: 'friend-request-accepted',
    friend: {
      email: req.user.email,
      username: req.user.username || null,
    },
  });
  res.send({ email: requesterEmail, status: 'accepted' });
});

apiRouter.delete('/friends/:email', verifyAuth, async (req, res) => {
  const friendEmail = req.params.email;
  if (!await DB.areFriends(req.user.email, friendEmail)) {
    res.status(404).send({ msg: 'Friend not found' });
    return;
  }

  const friend = await DB.getUser(friendEmail);
  if (!await DB.removeFriend(req.user.email, friendEmail)) {
    res.status(404).send({ msg: 'Friend not found' });
    return;
  }

  const removedFriend = {
    email: friendEmail,
    username: friend && friend.username ? friend.username : null,
  };
  const currentUser = {
    email: req.user.email,
    username: req.user.username || null,
  };
  realtime.sendToUser(req.user.email, {
    type: 'friend-removed',
    friend: removedFriend,
  });
  realtime.sendToUser(friendEmail, {
    type: 'friend-removed',
    friend: currentUser,
  });
  res.send({ friend: removedFriend });
});

apiRouter.get('/friends/:email/messages', verifyAuth, async (req, res) => {
  const friendEmail = req.params.email;
  if (!await DB.areFriends(req.user.email, friendEmail)) {
    res.status(403).send({ msg: 'Messages are only available between friends' });
    return;
  }
  res.send(await DB.getMessages(req.user.email, friendEmail));
});

apiRouter.put('/friends/:email/read', verifyAuth, async (req, res) => {
  const friendEmail = req.params.email;
  if (!await DB.areFriends(req.user.email, friendEmail)) {
    res.status(403).send({ msg: 'Messages are only available between friends' });
    return;
  }
  const readAt = new Date();
  const result = await DB.markMessagesRead(req.user.email, friendEmail, readAt);
  if (result.modifiedCount > 0) {
    realtime.sendToUser(friendEmail, {
      type: 'read-receipt',
      readerEmail: req.user.email,
      readAt,
    });
  }
  res.status(204).end();
});

apiRouter.post('/friends/:email/messages', verifyAuth, async (req, res) => {
  const friendEmail = req.params.email;
  if (!await DB.areFriends(req.user.email, friendEmail)) {
    res.status(403).send({ msg: 'Messages are only available between friends' });
    return;
  }

  const body = req.body || {};
  if (body.kind === 'verse') {
    const verse = body.verse || {};
    const reference = typeof verse.reference === 'string' ? verse.reference.trim() : '';
    const verseText = typeof verse.text === 'string' ? verse.text.trim() : '';
    const translation = typeof verse.translation === 'string'
      ? verse.translation.trim()
      : '';
    if (verse.note !== undefined && typeof verse.note !== 'string') {
      res.status(400).send({ msg: 'A verse note must be text' });
      return;
    }
    const note = typeof verse.note === 'string' ? verse.note.trim() : '';
    if (!reference || !verseText || !translation) {
      res.status(400).send({ msg: 'A verse reference, text, and translation are required' });
      return;
    }
    if (note.length > 1000) {
      res.status(400).send({ msg: 'A verse note cannot exceed 1000 characters' });
      return;
    }

    const sharedVerse = { reference, text: verseText, translation };
    if (note) sharedVerse.note = note;
    const message = await DB.addMessage(req.user.email, friendEmail, {
      kind: 'verse',
      verse: sharedVerse,
    });
    realtime.sendToUser(friendEmail, { type: 'message', message });
    res.status(201).send(message);
    return;
  }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) {
    res.status(400).send({ msg: 'A message cannot be empty' });
    return;
  }

  const message = await DB.addMessage(req.user.email, friendEmail, {
    kind: 'text',
    text,
  });
  realtime.sendToUser(friendEmail, { type: 'message', message });
  res.status(201).send(message);
});

// Proxy a random New Testament verse from the Bible API to the frontend.
apiRouter.get('/verse/random', async (_req, res) => {
  try {
    const response = await fetch('https://bible-api.com/data/web/random/NT');
    if (!response.ok) {
      res.status(502).send({ msg: 'Bible API request failed' });
      return;
    }

    const result = await response.json();
    const verse = result.random_verse;
    if (!verse || !verse.text) {
      res.status(502).send({ msg: 'Bible API returned an invalid verse' });
      return;
    }

    res.send({
      reference: `${verse.book} ${verse.chapter}:${verse.verse}`,
      text: verse.text.trim(),
      translation: result.translation.name,
    });
  } catch (error) {
    console.error('Unable to retrieve random Bible verse', error);
    res.status(502).send({ msg: 'Unable to retrieve random Bible verse' });
  }
});

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path === '/api' || req.path.startsWith('/api/')) {
    next();
    return;
  }

  res.sendFile(path.join(publicDirectory, 'index.html'), (error) => {
    if (error) next(error);
  });
});

// Middleware that allows a request through only when its session token is valid.
async function verifyAuth(req, res, next) {
  const user = await findUser('token', req.cookies[authCookieName]);
  if (user) {
    req.user = user;
    next();
    return;
  }

  res.status(401).send({ msg: 'Unauthorized' });
}

// Hash a password and create the user's initial session token.
async function createUser(email, password, username) {
  const passwordHash = await bcrypt.hash(password, 10);
  const user = {
    email,
    username,
    password: passwordHash,
    token: uuid.v4(),
  };
  await DB.addUser(user);
  return user;
}

function normalizeUsername(value) {
  return typeof value === 'string'
    ? value.trim().replace(/^@/, '').toLowerCase()
    : '';
}

// Find a user by a property such as email or authentication token.
async function findUser(field, value) {
  if (!value) {
    return null;
  }
  if (field === 'token') {
    return DB.getUserByToken(value);
  }
  return DB.getUser(value);
}

// Store the session token in a secure, HTTP-only cookie.
function setAuthCookie(res, authToken) {
  res.cookie(authCookieName, authToken, {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'strict',
  });
}

module.exports = app;
