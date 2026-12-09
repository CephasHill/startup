const { test, expect } = require('@playwright/test');

async function mockWebSocket(page) {
  await page.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = new Proxy(NativeWebSocket, {
      construct(target, args) {
        if (new URL(args[0]).pathname !== '/ws') {
          return Reflect.construct(target, args);
        }

        const socket = new EventTarget();
        socket.url = args[0];
        socket.readyState = NativeWebSocket.CONNECTING;
        window.__ntSentMessages = [];
        const openTimer = setTimeout(() => {
          socket.readyState = NativeWebSocket.OPEN;
          socket.dispatchEvent(new Event('open'));
        }, 0);
        socket.send = (data) => window.__ntSentMessages.push(JSON.parse(data));
        socket.close = () => {
          clearTimeout(openTimer);
          socket.readyState = NativeWebSocket.CLOSED;
          socket.dispatchEvent(new Event('close'));
        };
        socket.emitMessage = (payload) => {
          socket.dispatchEvent(new MessageEvent('message', {
            data: JSON.stringify(payload),
          }));
        };
        window.__ntConnectSocket = socket;
        return socket;
      },
    });
  });
}

test('reader can open a friend conversation and send a message', async ({ page }) => {
  const userEmail = 'reader@example.test';
  const userName = 'reader';
  const friendEmail = 'friend@example.test';
  const friendUserName = 'friend';
  const messageText = 'I noticed something interesting in this chapter.';

  await mockWebSocket(page);
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email: userEmail, username: userName }),
  }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));
  await page.route('**/api/friends', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ email: friendEmail, username: friendUserName }]),
  }));
  await page.route('**/api/friends/requests', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/activity', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{
      id: 'saved-activity-1',
      email: friendEmail,
      username: friendUserName,
      readingDate: '2026-12-07',
      completedAt: new Date().toISOString(),
      streak: 4,
    }]),
  }));
  await page.route('**/api/friends/unread', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ friendEmail, count: 2 }]),
  }));
  await page.route('**/api/friends/*/read', (route) => route.fulfill({
    status: 204,
    body: '',
  }));
  await page.route('**/api/friends/*/messages', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{
          id: 'verse-note-1',
          senderEmail: friendEmail,
          recipientEmail: userEmail,
          kind: 'verse',
          verse: {
            reference: 'John 1:1',
            text: 'In the beginning was the Word.',
            translation: 'BSB',
            note: 'This reminds me of the opening of Genesis.',
          },
          sentAt: new Date().toISOString(),
        }]),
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
  await expect(page.getByText('Live messages connected.')).toBeVisible();
  await expect(page.getByText(
    `@${friendUserName} completed the reading for 2026-12-07.`
  )).toBeVisible();
  await expect(page.getByText('Streak: 4 days')).toBeVisible();
  await expect(page.getByText('2 unread', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'message',
      message: {
        id: 'unread-live-message',
        senderEmail: 'friend@example.test',
        recipientEmail: 'reader@example.test',
        kind: 'text',
        text: 'A new thought while the conversation is closed.',
        sentAt: new Date().toISOString(),
      },
    });
  });
  await expect(page.getByText('3 unread', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'typing',
      senderEmail: 'friend@example.test',
      recipientEmail: 'reader@example.test',
      isTyping: true,
    });
  });
  await expect(page.getByText('An unexpected live update was received.')).toHaveCount(0);
  await page.getByRole('button', {
    name: `Open conversation with @${friendUserName}`,
  }).click();
  await expect(page.getByRole('heading', {
    name: `Conversation with @${friendUserName}`,
  })).toBeVisible();
  await expect(page.getByText('3 unread', { exact: true })).toBeHidden();
  await expect(page.getByText(
    'This reminds me of the opening of Genesis.'
  )).toBeVisible();
  await page.getByRole('textbox', { name: 'Message' }).fill(messageText);
  const outgoingTypingUpdates = await page.evaluate(() => window.__ntSentMessages);
  expect(outgoingTypingUpdates).toContainEqual({
    type: 'typing',
    recipientEmail: friendEmail,
    isTyping: true,
  });
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'typing',
      senderEmail: 'friend@example.test',
      recipientEmail: 'reader@example.test',
      isTyping: true,
    });
  });
  await expect(page.getByText(`@${friendUserName} is typing...`, { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'typing',
      senderEmail: 'friend@example.test',
      recipientEmail: 'reader@example.test',
      isTyping: false,
    });
  });
  await expect(page.getByText(`@${friendUserName} is typing...`, { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__ntSentMessages)).toContainEqual({
    type: 'typing',
    recipientEmail: friendEmail,
    isTyping: false,
  });
  await expect(page.getByText(messageText)).toBeVisible();
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'read-receipt',
      readerEmail: 'friend@example.test',
      readAt: new Date().toISOString(),
    });
  });
  await expect(page.getByRole('main').getByText('Read', { exact: true })).toBeVisible();

  const liveMessageText = 'The passage stood out to me too.';
  await page.evaluate((text) => {
    window.__ntConnectSocket.emitMessage({
      type: 'message',
      message: {
        id: 'live-message-1',
        senderEmail: 'friend@example.test',
        recipientEmail: 'reader@example.test',
        kind: 'text',
        text,
        sentAt: new Date().toISOString(),
      },
    });
  }, liveMessageText);
  await expect(page.getByText(liveMessageText)).toBeVisible();

  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'reading-completed',
      activity: {
        id: 'friend@example.test:2026-12-08',
        email: 'friend@example.test',
        username: 'friend',
        readingDate: '2026-12-08',
        completedAt: new Date().toISOString(),
        streak: 5,
      },
    });
  });
  await expect(page.getByText(
    '@friend completed the reading for 2026-12-08.'
  )).toBeVisible();
  await expect(page.getByText('Streak: 5 days')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const pageWidths = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(pageWidths.scroll).toBeLessThanOrEqual(pageWidths.client);
});

test('reader can share a selected verse from the library', async ({ page }) => {
  const userEmail = 'reader@example.test';
  const friendEmail = 'friend@example.test';
  let submittedMessage;

  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email: userEmail, username: 'reader' }),
  }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));
  await page.route('**/api/friends', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{ email: friendEmail, username: 'friend' }]),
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
  const note = 'I like how this introduces the main idea.';
  await page.getByLabel('Add a note (optional)').fill(note);
  await expect(page.getByLabel('Share with friend').locator('option')).toHaveText('@friend');
  await page.getByLabel('Share with friend').selectOption(friendEmail);
  await page.getByRole('button', { name: 'Share verse' }).click();

  await expect(sharePanel).toBeHidden();
  expect(submittedMessage).toMatchObject({
    kind: 'verse',
    verse: {
      reference: 'John 1:1',
      translation: 'BSB',
      note,
    },
  });
});
