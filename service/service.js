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
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const weekdayPlan = '5x5 Weekday Plan';
const sprintPlan = '90-Day Sprint';
const maxMessageLength = 4000;
const publicDirectory = path.join(__dirname, 'public');
const loginRateLimit = createRateLimiter(
  (req) => normalizeEmail(req.body && req.body.email),
  10,
  15 * 60 * 1000
);
const messageRateLimit = createRateLimiter(
  (req) => req.user.email,
  60,
  60 * 1000
);

// Middleware parses requests, manages cookies, and serves the React frontend.
app.use(express.json({ limit: '16kb' }));
app.use(cookieParser());
app.use(express.static(publicDirectory));

// All backend API routes are grouped under /api.
const apiRouter = express.Router();
app.use('/api', apiRouter);

// Register a new user and immediately authenticate the new account.
apiRouter.post('/auth/create', async (req, res) => {
  const email = normalizeEmail(req.body && req.body.email);
  const password = req.body && req.body.password;
  const username = normalizeUsername(req.body && req.body.username);

  if (!emailPattern.test(email) || typeof password !== 'string' || !password) {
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
apiRouter.post('/auth/login', loginRateLimit, async (req, res) => {
  const email = normalizeEmail(req.body && req.body.email);
  const password = req.body && req.body.password;
  const user = await findUser('email', email);

  if (user && typeof password === 'string' &&
      await bcrypt.compare(password, user.password)) {
    realtime.closeUserConnections(user.email);
    user.token = uuid.v4();
    await DB.updateUser(user);
    loginRateLimit.reset(email);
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
  const username = normalizeUsername(req.body && req.body.username);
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
  const submittedProgress = req.body;
  if (!submittedProgress || typeof submittedProgress !== 'object' ||
      Array.isArray(submittedProgress)) {
    res.status(400).send({ msg: 'Reading progress must be an object' });
    return;
  }

  const completedReadings = submittedProgress.completedReadings;
  const submittedCompletedDates = submittedProgress.completedDates;
  const readingDate = submittedProgress.readingDate;
  const plan = submittedProgress.plan;
  const planStartDate = submittedProgress.planStartDate;
  if (!Array.isArray(completedReadings) || completedReadings.length > 3 ||
      completedReadings.some((id) => (
        typeof id !== 'string' || !/^[a-z0-9_]+-[1-9]\d*$/.test(id)
      )) ||
      !Array.isArray(submittedCompletedDates) || submittedCompletedDates.length > 4000 ||
      submittedCompletedDates.some((date) => !isValidReadingDate(date)) ||
      !isValidReadingDate(readingDate) ||
      !isCurrentReadingDate(readingDate) ||
      ![weekdayPlan, sprintPlan].includes(plan) ||
      !isValidIsoDate(planStartDate)) {
    res.status(400).send({ msg: 'Reading progress contains invalid data' });
    return;
  }

  const previousCompletedDates = req.user.progress &&
    Array.isArray(req.user.progress.completedDates)
    ? req.user.progress.completedDates.filter(isValidReadingDate)
    : [];
  const submittedDateSet = new Set(submittedCompletedDates);
  const unexpectedDates = submittedCompletedDates.filter((date) => (
    !previousCompletedDates.includes(date) && date !== readingDate
  ));
  if (unexpectedDates.length > 0) {
    res.status(400).send({ msg: 'Only today’s reading can be newly completed' });
    return;
  }

  const expectedReadingCount = getExpectedReadingCount(readingDate, plan, planStartDate);
  const isComplete = submittedDateSet.has(readingDate);
  if (completedReadings.length > expectedReadingCount ||
      (isComplete && (expectedReadingCount === 0 ||
        completedReadings.length !== expectedReadingCount))) {
    res.status(400).send({ msg: 'Completed readings do not match today’s plan' });
    return;
  }

  const completedDateSet = new Set(previousCompletedDates);
  if (isComplete) {
    completedDateSet.add(readingDate);
  } else {
    completedDateSet.delete(readingDate);
  }
  const completedDates = Array.from(completedDateSet);
  const streak = calculateStreak(completedDates, readingDate, plan);
  const progress = {
    completedReadings,
    completedDates,
    streak,
    readingDate,
    plan,
    planStartDate,
  };
  const newlyCompleted = isComplete &&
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
      streak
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
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const identifier = typeof body.identifier === 'string'
    ? body.identifier.trim()
    : typeof body.email === 'string'
      ? body.email.trim()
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
  const beforeId = req.query.before;
  if (beforeId !== undefined && !/^[a-f\d]{24}$/i.test(beforeId)) {
    res.status(400).send({ msg: 'Invalid message cursor' });
    return;
  }
  res.send(await DB.getMessages(req.user.email, friendEmail, beforeId));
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

apiRouter.post('/friends/:email/messages', verifyAuth, messageRateLimit, async (req, res) => {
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
    if (reference.length > 120 || verseText.length > maxMessageLength ||
        translation.length > 40) {
      res.status(400).send({ msg: 'The shared verse exceeds a supported length' });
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
  if (text.length > maxMessageLength) {
    res.status(400).send({ msg: `A message cannot exceed ${maxMessageLength} characters` });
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

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// Find a user by a property such as email or authentication token.
async function findUser(field, value) {
  if (!value) {
    return null;
  }
  if (field === 'token') {
    return DB.getUserByToken(value);
  }
  if (field === 'email') {
    return DB.getUserByEmail(normalizeEmail(value));
  }
  return DB.getUser(value);
}

function createRateLimiter(keyForRequest, maximum, windowMilliseconds) {
  const attempts = new Map();
  const limiter = (req, res, next) => {
    const key = keyForRequest(req);
    if (!key) {
      next();
      return;
    }

    const now = Date.now();
    let attempt = attempts.get(key);
    if (!attempt || now - attempt.startedAt >= windowMilliseconds) {
      if (!attempt && attempts.size >= 10000) {
        for (const [storedKey, storedAttempt] of attempts) {
          if (now - storedAttempt.startedAt >= windowMilliseconds) {
            attempts.delete(storedKey);
          }
        }
      }
      if (!attempt && attempts.size >= 10000) {
        attempts.delete(attempts.keys().next().value);
      }
      attempt = { startedAt: now, count: 0 };
      attempts.set(key, attempt);
    }

    if (attempt.count >= maximum) {
      const retryAfter = Math.ceil(
        (windowMilliseconds - (now - attempt.startedAt)) / 1000
      );
      res.set('Retry-After', String(retryAfter));
      res.status(429).send({ msg: 'Too many requests. Try again later.' });
      return;
    }

    attempt.count += 1;
    next();
  };
  limiter.reset = (key) => attempts.delete(key);
  return limiter;
}

function parseReadingDate(dateKey) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(dateKey)) {
    return null;
  }
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 &&
    date.getDate() === day
    ? date
    : null;
}

function isValidReadingDate(dateKey) {
  return Boolean(parseReadingDate(dateKey));
}

function isValidIsoDate(dateKey) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return false;
  }
  const date = new Date(`${dateKey}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === dateKey;
}

function isCurrentReadingDate(dateKey) {
  const date = parseReadingDate(dateKey);
  if (!date) return false;
  const today = new Date();
  const dayDifference = Math.abs(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  ) / (24 * 60 * 60 * 1000);
  return dayDifference <= 1;
}

function getExpectedReadingCount(readingDate, plan, planStartDate) {
  if (plan === weekdayPlan) return 1;
  if (!isValidIsoDate(planStartDate)) return 0;

  const reading = parseReadingDate(readingDate);
  const [year, month, day] = planStartDate.split('-').map(Number);
  const startDay = Date.UTC(year, month - 1, day);
  const readingDay = Date.UTC(
    reading.getFullYear(),
    reading.getMonth(),
    reading.getDate()
  );
  const dayIndex = Math.floor((readingDay - startDay) / (24 * 60 * 60 * 1000));
  if (dayIndex < 0 || dayIndex >= 90) return 0;
  return dayIndex % 9 === 8 ? 2 : 3;
}

function getReadingDateKey(date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function previousCalendarDay(date) {
  const previous = new Date(date);
  previous.setDate(previous.getDate() - 1);
  return previous;
}

function previousWeekday(date) {
  let previous = previousCalendarDay(date);
  while (previous.getDay() === 0 || previous.getDay() === 6) {
    previous = previousCalendarDay(previous);
  }
  return previous;
}

function calculateStreak(completedDates, readingDate, plan) {
  const dates = new Set(completedDates);
  let cursor = parseReadingDate(readingDate);
  if (plan === sprintPlan) {
    if (!dates.has(getReadingDateKey(cursor))) cursor = previousCalendarDay(cursor);
    let streak = 0;
    while (dates.has(getReadingDateKey(cursor))) {
      streak += 1;
      cursor = previousCalendarDay(cursor);
    }
    return streak;
  }

  if (cursor.getDay() === 0 || cursor.getDay() === 6) cursor = previousWeekday(cursor);
  if (!dates.has(getReadingDateKey(cursor))) cursor = previousWeekday(cursor);
  let streak = 0;
  while (dates.has(getReadingDateKey(cursor))) {
    streak += 1;
    cursor = previousWeekday(cursor);
  }
  return streak;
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
