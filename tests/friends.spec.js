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
