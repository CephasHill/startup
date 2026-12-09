const { MongoClient } = require('mongodb');
const config = require('./dbConfig.json');

const username = encodeURIComponent(config.userName);
const password = encodeURIComponent(config.password);
const hostname = config.hostname.replace(/\/+$/, '');
const url = `mongodb+srv://${username}:${password}@${hostname}`;

const client = new MongoClient(url);
const db = client.db('ntconnect');
const userCollection = db.collection('user');

async function testConnection() {
  await db.command({ ping: 1 });
  await userCollection.createIndex({ email: 1 }, { unique: true });
  console.log(`Connected to MongoDB at ${hostname}`);
}

function getUser(email) {
  return userCollection.findOne({ email });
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

async function getFriendRequests(email) {
  const user = await userCollection.findOne(
    { email },
    { projection: { friendRequests: 1, _id: 0 } }
  );
  return user && Array.isArray(user.friendRequests) ? user.friendRequests : [];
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
  return result.matchedCount > 0;
}

module.exports = {
  testConnection,
  getUser,
  getUserByToken,
  addUser,
  updateUser,
  updateUserRemoveAuth,
  updateProgress,
  getFriends,
  getFriendRequests,
  addFriendRequest,
  acceptFriendRequest,
};
