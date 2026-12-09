const { test, expect } = require('@playwright/test');

test('reader can open a friend conversation and send a message', async ({ page }) => {
  const userEmail = 'reader@example.test';
  const friendEmail = 'friend@example.test';
  const messageText = 'I noticed something interesting in this chapter.';

  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email: userEmail }),
  }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));
  await page.route('**/api/friends', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([friendEmail]),
  }));
  await page.route('**/api/friends/requests', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/*/messages', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
      });
      return;
    }

    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'message-1',
        senderEmail: userEmail,
        recipientEmail: friendEmail,
        text: messageText,
        sentAt: new Date().toISOString(),
      }),
    });
  });

  await page.goto('/friends');
  await page.getByRole('button', { name: 'Message' }).click();
  await expect(page.getByRole('heading', {
    name: `Conversation with ${friendEmail}`,
  })).toBeVisible();
  await page.getByLabel('Message').fill(messageText);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(messageText)).toBeVisible();
});

test('reader can share a selected verse from the library', async ({ page }) => {
  const userEmail = 'reader@example.test';
  const friendEmail = 'friend@example.test';
  let submittedMessage;

  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email: userEmail }),
  }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));
  await page.route('**/api/friends', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([friendEmail]),
  }));
  await page.route('**/api/friends/*/messages', async (route) => {
    submittedMessage = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'verse-1', kind: 'verse', ...submittedMessage }),
    });
  });

  await page.goto('/library/john/1');
  const verse = page.getByRole('button', { name: 'Select John 1:1 to share' });
  await verse.click();
  const sharePanel = verse.locator('xpath=following-sibling::section[1]');
  await expect(sharePanel).toBeVisible();

  await page.getByRole('heading', { name: 'John 1', exact: true }).click();
  await expect(sharePanel).toBeHidden();

  await verse.click();
  await expect(sharePanel).toBeVisible();
  await page.getByLabel('Share with friend').selectOption(friendEmail);
  await page.getByRole('button', { name: 'Share verse' }).click();

  await expect(sharePanel).toBeHidden();
  expect(submittedMessage).toMatchObject({
    kind: 'verse',
    verse: {
      reference: 'John 1:1',
      translation: 'BSB',
    },
  });
});
