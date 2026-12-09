const { test, expect } = require('@playwright/test');

function getTodayKeys() {
  const date = new Date();
  return {
    readingDate: `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`,
    planStartDate: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${
      String(date.getDate()).padStart(2, '0')
    }`,
  };
}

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

test('switching accounts loads only the new account reading progress', async ({ page }) => {
  const firstUser = { email: 'first@example.test', username: 'first_reader' };
  const secondUser = { email: 'second@example.test', username: 'second_reader' };
  const { readingDate, planStartDate } = getTodayKeys();
  const savedProgress = [];
  let progressLoads = 0;
  let firstProgressLoaded;
  const firstProgressLoadedPromise = new Promise((resolve) => {
    firstProgressLoaded = resolve;
  });

  await page.addInitScript(({ planStartDate: savedStartDate }) => {
    localStorage.setItem('nt-connect-progress', JSON.stringify({
      plan: '90-Day Sprint',
      planStartDate: savedStartDate,
    }));
  }, { planStartDate });
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(firstUser),
  }));
  await page.route('**/api/auth/login', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(secondUser),
  }));
  await page.route('**/api/progress', async (route) => {
    if (route.request().method() === 'GET') {
      progressLoads += 1;
      const progress = progressLoads === 1
        ? {
          completedReadings: ['matthew-1', 'matthew-2', 'matthew-3'],
          completedDates: [readingDate],
          readingDate,
          plan: '90-Day Sprint',
          planStartDate,
          streak: 1,
        }
        : {};
      if (progressLoads === 1) firstProgressLoaded();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(progress),
      });
      return;
    }

    savedProgress.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto('/');
  await firstProgressLoadedPromise;
  await expect.poll(() => savedProgress.length).toBeGreaterThan(0);
  const writesBeforeAccountSwitch = savedProgress.length;
  await page.evaluate(() => {
    window.history.pushState({}, '', '/login');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByLabel('Email').fill(secondUser.email);
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect.poll(() => progressLoads).toBe(2);
  await expect.poll(() => savedProgress.length).toBeGreaterThan(writesBeforeAccountSwitch);

  expect(savedProgress[savedProgress.length - 1]).toMatchObject({
    completedReadings: [],
    completedDates: [],
    streak: 0,
  });
});

test('a failed progress load is shown and never triggers a stale save', async ({ page }) => {
  let progressWrites = 0;
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email: 'reader@example.test', username: 'reader' }),
  }));
  await page.route('**/api/progress', async (route) => {
    if (route.request().method() === 'PUT') progressWrites += 1;
    await route.fulfill({
      status: route.request().method() === 'GET' ? 503 : 200,
      contentType: 'application/json',
      body: JSON.stringify({ msg: 'Progress service unavailable' }),
    });
  });

  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Unable to load reading progress');
  expect(progressWrites).toBe(0);
});

test('malformed local storage values do not prevent the app from loading', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('nt-connect-progress', '{bad json');
    localStorage.setItem('nt-connect-progress:anonymous', '{bad json');
    localStorage.setItem('nt-connect-last-library-chapter', '{bad json');
  });
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401 }));

  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'John 1' })).toBeVisible();
  expect(pageErrors).toEqual([]);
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
