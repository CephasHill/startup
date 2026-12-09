const { test, expect } = require('@playwright/test');

test('reader can log in and log out from the browser', async ({ page }) => {
  const email = 'reader@example.test';

  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401 }));
  await page.route('**/api/auth/login', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ email, password: 'test-password' });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ email }),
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

  const logoutButton = page.getByRole('button', { name: `Log out from ${email}` });
  await expect(logoutButton).toBeVisible();
  await logoutButton.click();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
});

test('shows an account creation error returned by the service', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401 }));
  await page.route('**/api/auth/create', (route) => route.fulfill({
    status: 409,
    contentType: 'application/json',
    body: JSON.stringify({ msg: 'Existing user' }),
  }));

  await page.goto('/login');
  await page.getByLabel('Email').fill('reader@example.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByRole('status')).toHaveText('Existing user');
});
