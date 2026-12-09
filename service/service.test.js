const request = require('supertest');
const { randomUUID } = require('crypto');

const mockUsers = new Map();

jest.mock('./database', () => ({
  getUser: jest.fn(async (email) => mockUsers.get(email) || null),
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
  updateUserRemoveAuth: jest.fn(async (email) => {
    const storedUser = mockUsers.get(email);
    if (storedUser) delete storedUser.token;
  }),
  updateProgress: jest.fn(async (email, progress) => {
    const storedUser = mockUsers.get(email);
    if (storedUser) storedUser.progress = progress;
  }),
}));

const app = require('./service');

beforeEach(() => {
  mockUsers.clear();
});

function getCredentials() {
  return {
    email: `test-${randomUUID()}@example.test`,
    password: 'a-test-password',
  };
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
  expect(response.body).toEqual({ email });
  expect(response.headers['set-cookie'][0]).toMatch(/token=.*HttpOnly/);

  const duplicate = await request(app).post('/api/auth/create').send({ email, password });
  expect(duplicate.status).toBe(409);
});

test('authenticates valid credentials and rejects an invalid password', async () => {
  const { email, password } = await createUser();

  const login = await request(app).post('/api/auth/login').send({ email, password });
  expect(login.status).toBe(200);
  expect(login.body).toEqual({ email });
  expect(login.headers['set-cookie'][0]).toMatch(/token=.*HttpOnly/);

  const invalidLogin = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'wrong-password' });
  expect(invalidLogin.status).toBe(401);
});

test('requires authentication for profile and progress endpoints', async () => {
  const profile = await request(app).get('/api/auth/me');
  const progress = await request(app).get('/api/progress');

  expect(profile.status).toBe(401);
  expect(progress.status).toBe(401);
});

test('returns the authenticated profile and persists progress', async () => {
  const { email, response } = await createUser();
  const cookie = response.headers['set-cookie'];

  const profile = await request(app).get('/api/auth/me').set('Cookie', cookie);
  expect(profile.status).toBe(200);
  expect(profile.body).toEqual({ email });

  const progress = { completedReadings: ['matthew-1'], streak: 1 };
  const savedProgress = await request(app)
    .put('/api/progress')
    .set('Cookie', cookie)
    .send(progress);
  const loadedProgress = await request(app).get('/api/progress').set('Cookie', cookie);

  expect(savedProgress.status).toBe(200);
  expect(savedProgress.body).toEqual(progress);
  expect(loadedProgress.body).toEqual(progress);
});

test('logout clears the session and invalidates its cookie', async () => {
  const { response } = await createUser();
  const cookie = response.headers['set-cookie'];

  const logout = await request(app).delete('/api/auth/logout').set('Cookie', cookie);
  const profile = await request(app).get('/api/auth/me').set('Cookie', cookie);

  expect(logout.status).toBe(204);
  expect(profile.status).toBe(401);
});
