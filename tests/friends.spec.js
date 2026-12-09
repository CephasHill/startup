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
  const historyStartedAt = Date.now() - 30000;
  const olderMessages = Array.from({ length: 24 }, (_message, index) => ({
    id: `saved-message-${index}`,
    senderEmail: friendEmail,
    recipientEmail: userEmail,
    kind: 'text',
    text: `Earlier thought ${index + 1}. ${'More detail. '.repeat(8)}`,
    sentAt: new Date(historyStartedAt + index * 1000).toISOString(),
  }));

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
        body: JSON.stringify({
          messages: [
            {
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
              sentAt: new Date(historyStartedAt - 1000).toISOString(),
            },
            ...olderMessages,
            {
              id: 'most-recent-message',
              senderEmail: friendEmail,
              recipientEmail: userEmail,
              kind: 'text',
              text: 'The most recent saved message.',
              sentAt: new Date(historyStartedAt + 25000).toISOString(),
            },
          ],
          hasMore: false,
        }),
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
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'friend-request-received',
      request: {
        email: 'requester@example.test',
        username: 'requester',
      },
    });
  });
  await expect(page.getByText('@requester sent you a friend request.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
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
  const conversationBody = page.locator('.dm-conversation-body');
  await expect.poll(() => conversationBody.evaluate((body) => (
    body.scrollTop + body.clientHeight >= body.scrollHeight - 1
  ))).toBe(true);
  await expect(page.getByText('The most recent saved message.')).toBeVisible();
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
  await page.evaluate(() => {
    window.__ntConnectSocket.emitMessage({
      type: 'friend-request-accepted',
      friend: {
        email: 'new-friend@example.test',
        username: 'new_friend',
      },
    });
  });
  await expect(page.getByText('@new_friend accepted your friend request.')).toBeVisible();
  await expect(page.getByRole('button', {
    name: 'Open conversation with @new_friend',
  })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const pageWidths = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(pageWidths.scroll).toBeLessThanOrEqual(pageWidths.client);
});

test('reader can remove a friend and see live removals from others', async ({ page }) => {
  const friendEmail = 'friend@example.test';
  const otherFriendEmail = 'other@example.test';
  let deleteUrl;

  await mockWebSocket(page);
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ email: 'reader@example.test', username: 'reader' }),
  }));
  await page.route('**/api/progress', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{}',
  }));
  await page.route('**/api/friends', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([
      { email: friendEmail, username: 'friend' },
      { email: otherFriendEmail, username: 'other' },
    ]),
  }));
  await page.route('**/api/friends/requests', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/activity', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/unread', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/*/messages', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ messages: [], hasMore: false }),
  }));
  await page.route('**/api/friends/*/read', (route) => route.fulfill({
    status: 204,
    body: '',
  }));
  await page.route('**/api/friends/**', async (route) => {
    if (route.request().method() !== 'DELETE') {
      await route.fallback();
      return;
    }

    deleteUrl = route.request().url();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        friend: { email: friendEmail, username: 'friend' },
      }),
    });
  });

  await page.goto('/friends');
  await page.getByRole('button', {
    name: 'Open conversation with @friend',
  }).click();
  let confirmationMessage;
  page.once('dialog', async (dialog) => {
    confirmationMessage = dialog.message();
    await dialog.accept();
  });
  await page.getByRole('button', {
    name: 'Remove @friend as a friend',
  }).click();

  await expect(page.getByRole('button', {
    name: 'Open conversation with @friend',
  })).toHaveCount(0);
  expect(confirmationMessage).toContain('Past messages will be kept.');
  await expect(page.getByRole('heading', {
    name: 'Conversation with @friend',
  })).toHaveCount(0);
  await expect(page.getByText('@friend is no longer in your friends list.')).toBeVisible();
  expect(new URL(deleteUrl).pathname).toBe(
    `/api/friends/${encodeURIComponent(friendEmail)}`
  );

  await page.evaluate((email) => {
    window.__ntConnectSocket.emitMessage({
      type: 'friend-removed',
      friend: { email, username: 'other' },
    });
  }, otherFriendEmail);
  await expect(page.getByRole('button', {
    name: 'Open conversation with @other',
  })).toHaveCount(0);
  await expect(page.getByText('@other is no longer in your friends list.')).toBeVisible();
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

test('reader can load older messages without losing the current conversation', async ({ page }) => {
  const userEmail = 'reader@example.test';
  const friendEmail = 'friend@example.test';
  const allMessages = Array.from({ length: 105 }, (_unused, index) => ({
    id: index.toString(16).padStart(24, '0'),
    senderEmail: friendEmail,
    recipientEmail: userEmail,
    kind: 'text',
    text: `Saved message ${index + 1}`,
    sentAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  }));

  await mockWebSocket(page);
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
  await page.route('**/api/friends/requests', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/activity', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/unread', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '[]',
  }));
  await page.route('**/api/friends/*/read', (route) => route.fulfill({
    status: 204,
    body: '',
  }));
  await page.route('**/api/friends/*/messages**', async (route) => {
    const before = new URL(route.request().url()).searchParams.get('before');
    const messages = before ? allMessages.slice(0, 5) : allMessages.slice(5);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ messages, hasMore: !before }),
    });
  });

  await page.goto('/friends');
  await page.getByRole('button', { name: 'Open conversation with @friend' }).click();
  await expect(page.getByText('Saved message 6', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved message 5', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(page.getByText('Saved message 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved message 105', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load older messages' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveAttribute(
    'maxlength',
    '4000'
  );
});
