import React, { useEffect, useRef, useState } from 'react';

function mergeMessages(currentMessages, loadedMessages) {
  const messagesById = new Map();
  [...loadedMessages, ...currentMessages].forEach((message) => {
    const previousMessage = messagesById.get(message.id);
    const mergedMessage = { ...previousMessage, ...message };
    if (previousMessage && !message.readAt && previousMessage.readAt) {
      mergedMessage.readAt = previousMessage.readAt;
    }
    messagesById.set(message.id, mergedMessage);
  });
  return Array.from(messagesById.values())
    .sort((first, second) => new Date(first.sentAt) - new Date(second.sentAt));
}

async function markConversationRead(friendEmail) {
  const response = await fetch(
    `/api/friends/${encodeURIComponent(friendEmail)}/read`,
    { method: 'PUT' }
  );
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.msg || 'Unable to mark messages as read');
  }
}

function mergeActivities(currentActivities, loadedActivities) {
  const activitiesById = new Map();
  [...loadedActivities, ...currentActivities].forEach((activity) => {
    activitiesById.set(activity.id, activity);
  });
  return Array.from(activitiesById.values())
    .sort((first, second) => new Date(second.completedAt) - new Date(first.completedAt))
    .slice(0, 5);
}

export function Friends({ userEmail }) {
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [newFriendEmail, setNewFriendEmail] = useState('');
  const [selectedFriendEmail, setSelectedFriendEmail] = useState('');
  const [messages, setMessages] = useState([]);
  const [activities, setActivities] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [friendTyping, setFriendTyping] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [liveStatus, setLiveStatus] = useState('connecting');
  const selectedFriendEmailRef = useRef('');
  const socketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const friendTypingTimeoutRef = useRef(null);
  const typingActiveRef = useRef(false);
  const lastTypingSentAtRef = useRef(0);

  function sendTypingStatus(isTyping) {
    const socket = socketRef.current;
    const recipientEmail = selectedFriendEmailRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN || !recipientEmail) return false;

    socket.send(JSON.stringify({
      type: 'typing',
      recipientEmail,
      isTyping,
    }));
    return true;
  }

  function stopTyping() {
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = null;
    if (typingActiveRef.current) sendTypingStatus(false);
    typingActiveRef.current = false;
    lastTypingSentAtRef.current = 0;
  }

  function handleMessageTextChange(event) {
    const nextMessageText = event.target.value;
    setMessageText(nextMessageText);
    if (!nextMessageText.trim()) {
      stopTyping();
      return;
    }

    const now = Date.now();
    if (!typingActiveRef.current || now - lastTypingSentAtRef.current >= 1000) {
      typingActiveRef.current = sendTypingStatus(true);
      if (typingActiveRef.current) lastTypingSentAtRef.current = now;
    }
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(stopTyping, 1500);
  }

  useEffect(() => {
    selectedFriendEmailRef.current = '';
    setSelectedFriendEmail('');
    setMessages([]);
    setMessageText('');
    setActivities([]);
    setUnreadCounts({});
    setFriendTyping(false);
    clearTimeout(friendTypingTimeoutRef.current);
    if (!userEmail) {
      setFriends([]);
      setRequests([]);
      return undefined;
    }

    let cancelled = false;
    Promise.all([
      fetch('/api/friends'),
      fetch('/api/friends/requests'),
      fetch('/api/friends/activity'),
      fetch('/api/friends/unread'),
    ])
      .then(async ([friendsResponse, requestsResponse, activityResponse, unreadResponse]) => {
        if (!friendsResponse.ok || !requestsResponse.ok ||
            !activityResponse.ok || !unreadResponse.ok) {
          throw new Error('Unable to load your Friends page data');
        }
        return Promise.all([
          friendsResponse.json(),
          requestsResponse.json(),
          activityResponse.json(),
          unreadResponse.json(),
        ]);
      })
      .then(([loadedFriends, loadedRequests, loadedActivities, loadedUnread]) => {
        if (cancelled) return;
        setFriends(loadedFriends);
        setRequests(loadedRequests);
        setActivities((currentActivities) => (
          mergeActivities(currentActivities, loadedActivities)
        ));
        setUnreadCounts(Object.fromEntries(
          loadedUnread.map(({ friendEmail, count }) => [friendEmail, count])
        ));
        setError('');
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [userEmail]);

  useEffect(() => {
    if (!userEmail) {
      setLiveStatus('disconnected');
      return undefined;
    }

    let socket;
    let retryTimer;
    let retryCount = 0;
    let stopped = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socketUrl = `${protocol}//${window.location.host}/ws`;

    function connect() {
      if (stopped) return;
      setLiveStatus(retryCount === 0 ? 'connecting' : 'reconnecting');
      socket = new WebSocket(socketUrl);
      socketRef.current = socket;

      socket.addEventListener('open', () => {
        if (stopped) return;
        const reconnecting = retryCount > 0;
        retryCount = 0;
        setLiveStatus('connected');
        if (reconnecting) {
          fetch('/api/friends/activity')
            .then(async (response) => {
              const result = await response.json();
              if (!response.ok) {
                throw new Error(result.msg || 'Unable to refresh reading activity');
              }
              return result;
            })
            .then((loadedActivities) => {
              if (!stopped) {
                setActivities((currentActivities) => (
                  mergeActivities(currentActivities, loadedActivities)
                ));
              }
            })
            .catch((activityError) => {
              if (!stopped) setError(activityError.message);
            });
          fetch('/api/friends/unread')
            .then(async (response) => {
              const result = await response.json();
              if (!response.ok) {
                throw new Error(result.msg || 'Unable to refresh unread messages');
              }
              return result;
            })
            .then((loadedUnread) => {
              if (!stopped) {
                const refreshedCounts = Object.fromEntries(
                  loadedUnread.map(({ friendEmail, count }) => [friendEmail, count])
                );
                const openFriendEmail = selectedFriendEmailRef.current;
                setUnreadCounts((currentCounts) => {
                  const mergedCounts = { ...refreshedCounts };
                  Object.keys(currentCounts).forEach((friendEmail) => {
                    mergedCounts[friendEmail] = Math.max(
                      mergedCounts[friendEmail] || 0,
                      currentCounts[friendEmail]
                    );
                  });
                  if (openFriendEmail) mergedCounts[openFriendEmail] = 0;
                  return mergedCounts;
                });
              }
            })
            .catch((unreadError) => {
              if (!stopped) setError(unreadError.message);
            });
        }
        const friendEmail = selectedFriendEmailRef.current;
        if (reconnecting && friendEmail) {
          fetch(`/api/friends/${encodeURIComponent(friendEmail)}/messages`)
            .then(async (response) => {
              const result = await response.json();
              if (!response.ok) throw new Error(result.msg || 'Unable to refresh messages');
              return result;
            })
            .then((loadedMessages) => {
              if (!stopped) {
                setMessages((currentMessages) => (
                  mergeMessages(currentMessages, loadedMessages)
                ));
              }
              return markConversationRead(friendEmail);
            })
            .then(() => {
              if (!stopped) {
                setUnreadCounts((currentCounts) => ({
                  ...currentCounts,
                  [friendEmail]: 0,
                }));
              }
            })
            .catch((refreshError) => {
              if (!stopped) setError(refreshError.message);
            });
        }
      });
      socket.addEventListener('message', (event) => {
        if (stopped) return;
        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch (parseError) {
          console.error('Unable to parse live message', parseError);
          setError('A live message could not be read. Reopen the conversation to refresh.');
          return;
        }

        if (!payload || payload.type !== 'message' || !payload.message) {
          if (payload && payload.type === 'typing') {
            if (payload.senderEmail === selectedFriendEmailRef.current &&
                payload.recipientEmail === userEmail &&
                typeof payload.isTyping === 'boolean') {
              clearTimeout(friendTypingTimeoutRef.current);
              setFriendTyping(payload.isTyping);
              if (payload.isTyping) {
                friendTypingTimeoutRef.current = setTimeout(
                  () => setFriendTyping(false),
                  2500
                );
              }
            }
            return;
          }
          if (payload && payload.type === 'read-receipt' &&
              payload.readerEmail === selectedFriendEmailRef.current &&
              typeof payload.readAt === 'string' &&
              Number.isFinite(Date.parse(payload.readAt))) {
            const readAt = new Date(payload.readAt);
            setMessages((currentMessages) => currentMessages.map((message) => (
              message.senderEmail === userEmail &&
              message.recipientEmail === payload.readerEmail &&
              new Date(message.sentAt) <= readAt
                ? { ...message, readAt: payload.readAt }
                : message
            )));
            return;
          }
          if (payload && payload.type === 'reading-completed' && payload.activity) {
            const { id, email, readingDate, completedAt } = payload.activity;
            if (typeof id === 'string' && typeof email === 'string' &&
                typeof readingDate === 'string' && typeof completedAt === 'string') {
              setActivities((currentActivities) => (
                mergeActivities(currentActivities, [payload.activity])
              ));
              return;
            }
          }
          console.error('Received an unexpected live message event', payload);
          setError('An unexpected live update was received.');
          return;
        }

        const message = payload.message;
        if (message.recipientEmail !== userEmail) return;
        if (message.senderEmail === selectedFriendEmailRef.current) {
          setMessages((currentMessages) => (
            currentMessages.some((currentMessage) => currentMessage.id === message.id)
              ? currentMessages
              : [...currentMessages, message]
          ));
          markConversationRead(message.senderEmail)
            .then(() => {
              if (stopped) return;
              setUnreadCounts((currentCounts) => ({
                ...currentCounts,
                [message.senderEmail]: 0,
              }));
            })
            .catch((readError) => {
              if (!stopped) setError(readError.message);
            });
        } else {
          setUnreadCounts((currentCounts) => ({
            ...currentCounts,
            [message.senderEmail]: (currentCounts[message.senderEmail] || 0) + 1,
          }));
        }
      });
      socket.addEventListener('error', () => {
        if (!stopped) setLiveStatus('reconnecting');
      });
      socket.addEventListener('close', (event) => {
        if (socketRef.current === socket) {
          socketRef.current = null;
          clearTimeout(friendTypingTimeoutRef.current);
          setFriendTyping(false);
          typingActiveRef.current = false;
          lastTypingSentAtRef.current = 0;
          clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = null;
        }
        if (stopped) return;
        if (event.code === 1008) {
          setLiveStatus('disconnected');
          return;
        }
        retryCount += 1;
        if (retryCount > 5) {
          setLiveStatus('unavailable');
          return;
        }
        setLiveStatus('reconnecting');
        retryTimer = setTimeout(
          connect,
          Math.min(1000 * (2 ** (retryCount - 1)), 30000)
        );
      });
    }

    connect();
    return () => {
      stopTyping();
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(friendTypingTimeoutRef.current);
      if (socket && socket.readyState < WebSocket.CLOSING) {
        socket.close(1000, 'Leaving friends');
      }
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [userEmail]);

  useEffect(() => {
    if (!userEmail || !selectedFriendEmail) return undefined;

    let cancelled = false;
    setMessages([]);
    setMessagesLoading(true);
    fetch(`/api/friends/${encodeURIComponent(selectedFriendEmail)}/messages`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.msg || 'Unable to load messages');
        return result;
      })
      .then((loadedMessages) => {
        if (cancelled) return undefined;
        setMessages(loadedMessages);
        return markConversationRead(selectedFriendEmail);
      })
      .then(() => {
        if (!cancelled) {
          setUnreadCounts((currentCounts) => ({
            ...currentCounts,
            [selectedFriendEmail]: 0,
          }));
        }
      })
      .catch((messageError) => {
        if (!cancelled) setError(messageError.message);
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFriendEmail, userEmail]);

  async function sendFriendRequest(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    try {
      const response = await fetch('/api/friends/requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: newFriendEmail }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to send friend request');

      setNewFriendEmail('');
      setNotice(`Friend request sent to ${result.email}.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function acceptFriendRequest(email) {
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `/api/friends/requests/${encodeURIComponent(email)}/accept`,
        { method: 'POST' }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to accept friend request');

      setRequests((currentRequests) => currentRequests.filter((request) => request !== email));
      setFriends((currentFriends) => [...currentFriends, email].sort());
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function openConversation(email) {
    stopTyping();
    clearTimeout(friendTypingTimeoutRef.current);
    setFriendTyping(false);
    selectedFriendEmailRef.current = email;
    setSelectedFriendEmail(email);
    setError('');
    setNotice('');
  }

  async function sendMessage(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(selectedFriendEmail)}/messages`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: messageText }),
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to send message');

      stopTyping();
      setMessages((currentMessages) => [...currentMessages, result]);
      setMessageText('');
    } catch (messageError) {
      setError(messageError.message);
    }
  }

  return (
    <main className="container page-shell">
      <div className="card content-panel accent-top p-4 p-md-5">
        <h2>Friends</h2>
        {!userEmail ? (
          <p className="mt-3">
            Log in to connect with friends and study the New Testament together.
          </p>
        ) : (
          <>
            <p className="mt-3">
              Connect with readers to discuss passages and share verses that stand out.
            </p>
            <p className="small text-secondary" role="status">
              {liveStatus === 'connected'
                ? 'Live messages connected.'
                : liveStatus === 'connecting'
                  ? 'Connecting to live messages...'
                  : liveStatus === 'reconnecting'
                    ? 'Reconnecting to live messages...'
                    : liveStatus === 'unavailable'
                    ? 'Live messages unavailable; refresh the page to reconnect.'
                      : 'Live messages disconnected.'}
            </p>
            {error && <p className="text-danger" role="alert">{error}</p>}
            {notice && <p className="text-success" role="status">{notice}</p>}

            <form className="mb-4" onSubmit={sendFriendRequest}>
              <label className="form-label" htmlFor="friend-email">Invite by account email</label>
              <div className="input-group">
                <input
                  className="form-control"
                  id="friend-email"
                  type="email"
                  value={newFriendEmail}
                  onChange={(event) => setNewFriendEmail(event.target.value)}
                  required
                />
                <button className="btn btn-primary" type="submit">Send request</button>
              </div>
            </form>

            <section aria-labelledby="requests-heading">
              <h3 id="requests-heading" className="section-title">Friend requests</h3>
              {requests.length === 0 ? (
                <p>No pending requests.</p>
              ) : (
                <ul className="list-group mb-4">
                  {requests.map((email) => (
                    <li
                      className="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2"
                      key={email}
                    >
                      <span>{email}</span>
                      <button
                        className="btn btn-outline-primary btn-sm"
                        type="button"
                        onClick={() => acceptFriendRequest(email)}
                      >
                        Accept
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="friends-list-heading">
              <h3 id="friends-list-heading" className="section-title">Reading friends</h3>
              {friends.length === 0 ? (
                <p>No friends yet. Send a request to another NT Connect reader.</p>
              ) : (
                <ul className="list-group">
                  {friends.map((email) => (
                    <li
                      className="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2"
                      key={email}
                    >
                      <span>{email}</span>
                      {(unreadCounts[email] || 0) > 0 && (
                        <span className="badge text-bg-primary">
                          {unreadCounts[email]} unread
                        </span>
                      )}
                      <button
                        className="btn btn-outline-primary btn-sm"
                        type="button"
                        onClick={() => openConversation(email)}
                      >
                        Message
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="mt-4" aria-labelledby="activity-heading">
              <h3 id="activity-heading" className="section-title">Friend reading activity</h3>
              {activities.length === 0 ? (
                <p>Completed readings from your friends will appear here.</p>
              ) : (
                <ul className="list-group" aria-live="polite">
                  {activities.map((activity) => (
                    <li className="list-group-item" key={activity.id}>
                      <strong>{activity.email}</strong> completed the reading for {activity.readingDate}.
                      {Number.isSafeInteger(activity.streak) && activity.streak >= 0 && (
                        <small className="d-block text-secondary">
                          Streak: {activity.streak} {activity.streak === 1 ? 'day' : 'days'}
                        </small>
                      )}
                      <small className="d-block text-secondary">
                        {new Date(activity.completedAt).toLocaleTimeString()}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {selectedFriendEmail && (
              <section className="mt-4" aria-labelledby="conversation-heading">
                <h3 id="conversation-heading" className="section-title">
                  Conversation with {selectedFriendEmail}
                </h3>
                {friendTyping && (
                  <p className="small text-secondary" role="status">
                    {selectedFriendEmail} is typing...
                  </p>
                )}
                {messagesLoading ? (
                  <p>Loading messages...</p>
                ) : (
                  <>
                    <ul className="list-group mb-3" aria-live="polite">
                      {messages.length === 0 ? (
                        <li className="list-group-item text-secondary">No messages yet.</li>
                      ) : messages.map((message) => (
                        <li className="list-group-item" key={message.id}>
                          <strong>
                            {message.senderEmail === userEmail ? 'You' : message.senderEmail}
                          </strong>
                          {message.kind === 'verse' && message.verse ? (
                            <blockquote className="mb-1">
                              <p className="mb-1">{message.verse.text}</p>
                              <cite className="text-secondary">
                                {message.verse.reference} ({message.verse.translation})
                              </cite>
                              {message.verse.note && (
                                <p className="mt-2 mb-0">{message.verse.note}</p>
                              )}
                            </blockquote>
                          ) : (
                            <p className="mb-1">{message.text}</p>
                          )}
                          <small className="text-secondary">
                            {new Date(message.sentAt).toLocaleString()}
                          </small>
                          {message.senderEmail === userEmail && message.readAt && (
                            <small className="ms-2 text-secondary">Read</small>
                          )}
                        </li>
                      ))}
                    </ul>
                    <form onSubmit={sendMessage}>
                      <label className="form-label" htmlFor="message-text">Message</label>
                      <div className="input-group">
                        <input
                          className="form-control"
                          id="message-text"
                          type="text"
                          value={messageText}
                          onChange={handleMessageTextChange}
                          onBlur={stopTyping}
                          required
                        />
                        <button className="btn btn-primary" type="submit">Send</button>
                      </div>
                    </form>
                  </>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}