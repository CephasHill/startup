const { test, expect } = require('@playwright/test');

test('reader can log in and log out from the browser', async ({ page }) => {
  const email = 'reader@example.test';
  const username = 'reader';

  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401 }));
  await page.route('**/api/auth/login', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ email, password: 'test-password' });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ email, username }),
    });
  });
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Log in to NT Connect' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Log in' }).click();

  const logoutButton = page.getByRole('button', { name: `Log out as @${username}` });
  await expect(logoutButton).toBeVisible();
  await logoutButton.hover();
  await expect(page.getByRole('tooltip')).toHaveText(`Signed in as @${username}`);
  await logoutButton.click();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
});

test('shows an account creation error returned by the service', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401 }));
  let submittedAccount;
  await page.route('**/api/auth/create', async (route) => {
    submittedAccount = route.request().postDataJSON();
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ msg: 'Existing user' }),
    });
  });

  await page.goto('/login');
  await page.getByLabel('Email').fill('reader@example.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('textbox', { name: 'Username' }).fill('reader');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByRole('status')).toHaveText('Existing user');
  expect(submittedAccount).toEqual({
    email: 'reader@example.test',
    password: 'test-password',
    username: 'reader',
  });
});

test('existing accounts are asked to choose a username after login', async ({ page }) => {
  const email = 'legacy-reader@example.test';
  const username = 'legacy_reader';
  let savedProfile;

  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email, username: null }),
  }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));
  await page.route('**/api/auth/username', async (route) => {
    savedProfile = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ email, username }),
    });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Choose your username' })).toBeVisible();
  await page.getByLabel('Username').fill(username);
  await page.getByRole('button', { name: 'Save username' }).click();

  await expect(page.getByRole('button', { name: `Log out as @${username}` })).toBeVisible();
  expect(savedProfile).toEqual({ username });
});
