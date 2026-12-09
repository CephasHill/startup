const { MongoClient, ObjectId } = require('mongodb');
const config = require('./dbConfig.json');

const username = encodeURIComponent(config.userName);
const password = encodeURIComponent(config.password);
const hostname = config.hostname.replace(/\/+$/, '');
const url = `mongodb+srv://${username}:${password}@${hostname}`;

const client = new MongoClient(url);
const db = client.db('ntconnect');
const userCollection = db.collection('user');
const messageCollection = db.collection('message');
const readingActivityCollection = db.collection('readingActivity');

async function testConnection() {
  await db.command({ ping: 1 });
  await userCollection.createIndex({ email: 1 }, { unique: true });
  await userCollection.createIndex(
    { username: 1 },
    {
      unique: true,
      partialFilterExpression: { username: { $type: 'string' } },
    }
  );
  await messageCollection.createIndex({ senderEmail: 1, recipientEmail: 1, sentAt: -1 });
  await messageCollection.createIndex({ recipientEmail: 1, senderEmail: 1, sentAt: -1 });
  await messageCollection.createIndex({ recipientEmail: 1, readAt: 1, senderEmail: 1 });
  await readingActivityCollection.createIndex(
    { readerEmail: 1, readingDate: 1 },
    { unique: true }
  );
  await readingActivityCollection.createIndex({ readerEmail: 1, completedAt: -1 });
  console.log(`Connected to MongoDB at ${hostname}`);
}

function getUser(email) {
  return userCollection.findOne({ email });
}

async function getUserByEmail(email) {
  const exactMatch = await getUser(email);
  if (exactMatch) return exactMatch;

  const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return userCollection.findOne({
    email: { $regex: `^${escapedEmail}$`, $options: 'i' },
  });
}

function getUserByUsername(username) {
  return userCollection.findOne({ username });
}

function getUserByToken(token) {
  return userCollection.findOne({ token });
}

function addUser(user) {
  return userCollection.insertOne(user);
}

function updateUser(user) {
  return userCollection.updateOne(
    { email: user.email },
    { $set: { token: user.token } }
  );
}

function setUserUsername(email, username) {
  return userCollection.updateOne(
    {
      email,
      $or: [
        { username: { $exists: false } },
        { username: null },
      ],
    },
    { $set: { username } }
  );
}

function updateUserRemoveAuth(email) {
  return userCollection.updateOne(
    { email },
    { $unset: { token: '' } }
  );
}

function updateProgress(email, progress) {
  return userCollection.updateOne(
    { email },
    { $set: { progress } }
  );
}

async function getFriends(email) {
  const user = await userCollection.findOne(
    { email },
    { projection: { friends: 1, _id: 0 } }
  );
  const ownFriends = user && Array.isArray(user.friends) ? user.friends : [];
  const acceptedBy = await userCollection.find(
    { friends: email },
    { projection: { email: 1, _id: 0 } }
  ).toArray();

  return Array.from(new Set([
    ...ownFriends,
    ...acceptedBy.map((friend) => friend.email),
  ])).filter((friendEmail) => friendEmail !== email).sort();
}

async function getFriendProfiles(email) {
  const friendEmails = await getFriends(email);
  if (friendEmails.length === 0) return [];

  const profiles = await userCollection.find(
    { email: { $in: friendEmails } },
    { projection: { email: 1, username: 1, _id: 0 } }
  ).toArray();
  const profilesByEmail = new Map(profiles.map((profile) => [profile.email, profile]));
  return friendEmails.map((friendEmail) => ({
    email: friendEmail,
    username: profilesByEmail.get(friendEmail)?.username || null,
  }));
}

async function getFriendActivity(email) {
  const friends = await getFriends(email);
  if (friends.length === 0) return [];

  const [activities, profiles] = await Promise.all([
    readingActivityCollection.find({
      readerEmail: { $in: friends },
    })
      .sort({ completedAt: -1 })
      .limit(25)
      .toArray(),
    userCollection.find(
      { email: { $in: friends } },
      { projection: { email: 1, username: 1, _id: 0 } }
    ).toArray(),
  ]);
  const usernamesByEmail = new Map(
    profiles.map((profile) => [profile.email, profile.username || null])
  );

  return activities.map((activity) => ({
    id: activity._id.toString(),
    email: activity.readerEmail,
    username: usernamesByEmail.get(activity.readerEmail) || null,
    readingDate: activity.readingDate,
    completedAt: activity.completedAt,
    streak: activity.streak,
  }));
}

async function addReadingActivity(readerEmail, readingDate, completedAt, streak) {
  const activity = { readerEmail, readingDate, completedAt };
  if (Number.isSafeInteger(streak) && streak >= 0) {
    activity.streak = streak;
  }

  const result = await readingActivityCollection.updateOne(
    { readerEmail, readingDate },
    { $setOnInsert: activity },
    { upsert: true }
  );
  if (result.upsertedCount === 0) return null;

  return {
    id: result.upsertedId.toString(),
    email: readerEmail,
    readingDate,
    completedAt,
    streak: activity.streak,
  };
}

async function getFriendRequests(email) {
  const user = await userCollection.findOne(
    { email },
    { projection: { friendRequests: 1, _id: 0 } }
  );
  return user && Array.isArray(user.friendRequests) ? user.friendRequests : [];
}

async function getFriendRequestProfiles(email) {
  const requesterEmails = await getFriendRequests(email);
  if (requesterEmails.length === 0) return [];

  const profiles = await userCollection.find(
    { email: { $in: requesterEmails } },
    { projection: { email: 1, username: 1, _id: 0 } }
  ).toArray();
  const profilesByEmail = new Map(profiles.map((profile) => [profile.email, profile]));
  return requesterEmails.map((requesterEmail) => ({
    email: requesterEmail,
    username: profilesByEmail.get(requesterEmail)?.username || null,
  }));
}

function addFriendRequest(recipientEmail, requesterEmail) {
  return userCollection.updateOne(
    { email: recipientEmail },
    { $addToSet: { friendRequests: requesterEmail } }
  );
}

async function acceptFriendRequest(recipientEmail, requesterEmail) {
  const result = await userCollection.updateOne(
    { email: recipientEmail, friendRequests: requesterEmail },
    {
      $pull: { friendRequests: requesterEmail },
      $addToSet: { friends: requesterEmail },
    }
  );
  if (result.matchedCount === 0) return false;

  await userCollection.updateOne(
    { email: requesterEmail },
    { $pull: { friendRequests: recipientEmail } }
  );
  return true;
}

async function areFriends(firstEmail, secondEmail) {
  const [first, second] = await Promise.all([
    userCollection.findOne(
      { email: firstEmail, friends: secondEmail },
      { projection: { _id: 1 } }
    ),
    userCollection.findOne(
      { email: secondEmail, friends: firstEmail },
      { projection: { _id: 1 } }
    ),
  ]);
  return Boolean(first || second);
}

async function removeFriend(firstEmail, secondEmail) {
  const [firstUpdate, secondUpdate] = await Promise.all([
    userCollection.updateOne(
      { email: firstEmail },
      {
        $pull: {
          friends: secondEmail,
          friendRequests: secondEmail,
        },
      }
    ),
    userCollection.updateOne(
      { email: secondEmail },
      {
        $pull: {
          friends: firstEmail,
          friendRequests: firstEmail,
        },
      }
    ),
  ]);
  return firstUpdate.modifiedCount > 0 || secondUpdate.modifiedCount > 0;
}

async function getMessages(firstEmail, secondEmail, beforeId) {
  const conversation = {
    $or: [
      { senderEmail: firstEmail, recipientEmail: secondEmail },
      { senderEmail: secondEmail, recipientEmail: firstEmail },
    ],
  };
  const query = { ...conversation };

  if (beforeId) {
    if (!ObjectId.isValid(beforeId)) {
      throw new Error('Invalid message cursor');
    }

    const cursorId = new ObjectId(beforeId);
    const cursorMessage = await messageCollection.findOne(
      { ...conversation, _id: cursorId },
      { projection: { sentAt: 1 } }
    );
    if (!cursorMessage) return { messages: [], hasMore: false };

    query.$and = [{
      $or: [
        { sentAt: { $lt: cursorMessage.sentAt } },
        { sentAt: cursorMessage.sentAt, _id: { $lt: cursorId } },
      ],
    }];
  }

  const page = await messageCollection.find(query)
    .sort({ sentAt: -1, _id: -1 })
    .limit(101)
    .toArray();
  const hasMore = page.length > 100;
  const messages = page.slice(0, 100).reverse().map((message) => ({
    id: message._id.toString(),
    senderEmail: message.senderEmail,
    recipientEmail: message.recipientEmail,
    kind: message.kind || 'text',
    text: message.text,
    verse: message.verse,
    sentAt: message.sentAt,
    readAt: message.readAt,
  }));

  return { messages, hasMore };
}

async function getUnreadMessageCounts(email) {
  const friends = await getFriends(email);
  if (friends.length === 0) return [];

  const counts = await messageCollection.aggregate([
    {
      $match: {
        recipientEmail: email,
        senderEmail: { $in: friends },
        readAt: { $exists: false },
      },
    },
    { $group: { _id: '$senderEmail', count: { $sum: 1 } } },
  ]).toArray();

  return counts.map(({ _id: friendEmail, count }) => ({ friendEmail, count }));
}

function markMessagesRead(recipientEmail, senderEmail, readAt) {
  return messageCollection.updateMany(
    {
      senderEmail,
      recipientEmail,
      readAt: { $exists: false },
      sentAt: { $lte: readAt },
    },
    { $set: { readAt } }
  );
}

async function addMessage(senderEmail, recipientEmail, content) {
  const message = {
    senderEmail,
    recipientEmail,
    ...content,
    sentAt: new Date(),
  };
  const result = await messageCollection.insertOne(message);
  return {
    id: result.insertedId.toString(),
    ...message,
  };
}

module.exports = {
  testConnection,
  getUser,
  getUserByEmail,
  getUserByUsername,
  getUserByToken,
  addUser,
  updateUser,
  setUserUsername,
  updateUserRemoveAuth,
  updateProgress,
  getFriends,
  getFriendProfiles,
  getFriendActivity,
  addReadingActivity,
  getFriendRequests,
  getFriendRequestProfiles,
  addFriendRequest,
  acceptFriendRequest,
  areFriends,
  removeFriend,
  getMessages,
  getUnreadMessageCounts,
  markMessagesRead,
  addMessage,
};
