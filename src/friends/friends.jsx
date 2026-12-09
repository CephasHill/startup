import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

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

function getProfileDisplayName(profile) {
  return profile.username ? `@${profile.username}` : profile.email;
}

export function Friends({ userEmail, userName }) {
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [newFriendIdentifier, setNewFriendIdentifier] = useState('');
  const [selectedFriendEmail, setSelectedFriendEmail] = useState('');
  const [messages, setMessages] = useState([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [activities, setActivities] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [friendTyping, setFriendTyping] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [olderMessagesLoading, setOlderMessagesLoading] = useState(false);
  const [liveStatus, setLiveStatus] = useState('connecting');
  const selectedFriendEmailRef = useRef('');
  const conversationBodyRef = useRef(null);
  const scrollPositionBeforePrependRef = useRef(null);
  const socketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const friendTypingTimeoutRef = useRef(null);
  const typingActiveRef = useRef(false);
  const lastTypingSentAtRef = useRef(0);
  const removedFriendEmailsRef = useRef(new Set());
  const resolvedFriendRequestEmailsRef = useRef(new Set());
  const selectedFriend = friends.find((friend) => friend.email === selectedFriendEmail);
  const selectedFriendName = selectedFriend
    ? getProfileDisplayName(selectedFriend)
    : selectedFriendEmail;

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
    removedFriendEmailsRef.current.clear();
    resolvedFriendRequestEmailsRef.current.clear();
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
        setFriends((currentFriends) => {
          const profilesByEmail = new Map(
            currentFriends.map((friend) => [friend.email, friend])
          );
          loadedFriends.forEach((friend) => {
            if (!removedFriendEmailsRef.current.has(friend.email)) {
              profilesByEmail.set(friend.email, friend);
            }
          });
          return Array.from(profilesByEmail.values()).sort((first, second) => (
            getProfileDisplayName(first).localeCompare(getProfileDisplayName(second))
          ));
        });
        setRequests((currentRequests) => {
          const requestsByEmail = new Map(
            currentRequests.map((request) => [request.email, request])
          );
          loadedRequests.forEach((request) => {
            if (!resolvedFriendRequestEmailsRef.current.has(request.email)) {
              requestsByEmail.set(request.email, request);
            }
          });
          return Array.from(requestsByEmail.values()).sort((first, second) => (
            getProfileDisplayName(first).localeCompare(getProfileDisplayName(second))
          ));
        });
        setActivities((currentActivities) => (
          mergeActivities(
            currentActivities,
            loadedActivities.filter((activity) => (
              !removedFriendEmailsRef.current.has(activity.email)
            ))
          )
        ));
        setUnreadCounts(Object.fromEntries(
          loadedUnread
            .filter(({ friendEmail }) => (
              !removedFriendEmailsRef.current.has(friendEmail)
            ))
            .map(({ friendEmail, count }) => [friendEmail, count])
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
              if (!Array.isArray(result.messages)) {
                throw new Error('Unable to refresh messages');
              }
              return result;
            })
            .then(({ messages: loadedMessages, hasMore }) => {
              if (!stopped) {
                setMessages((currentMessages) => (
                  mergeMessages(currentMessages, loadedMessages)
                ));
                setHasMoreMessages(Boolean(hasMore));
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
          if (payload && payload.type === 'friend-request-accepted') {
            const friend = payload.friend;
            if (friend && typeof friend.email === 'string' &&
                (friend.username === null || typeof friend.username === 'string')) {
              const acceptedFriend = {
                email: friend.email,
                username: friend.username,
              };
              removedFriendEmailsRef.current.delete(acceptedFriend.email);
              setFriends((currentFriends) => {
                if (currentFriends.some(({ email }) => email === acceptedFriend.email)) {
                  return currentFriends;
                }
                return [...currentFriends, acceptedFriend].sort((first, second) => (
                  getProfileDisplayName(first).localeCompare(getProfileDisplayName(second))
                ));
              });
              setNotice(`${getProfileDisplayName(acceptedFriend)} accepted your friend request.`);
              return;
            }
          }
          if (payload && payload.type === 'friend-request-received') {
            const request = payload.request;
            if (request && typeof request.email === 'string' &&
                (request.username === null || typeof request.username === 'string')) {
              const incomingRequest = {
                email: request.email,
                username: request.username,
              };
              resolvedFriendRequestEmailsRef.current.delete(incomingRequest.email);
              setRequests((currentRequests) => {
                if (currentRequests.some(({ email }) => email === incomingRequest.email)) {
                  return currentRequests;
                }
                return [...currentRequests, incomingRequest].sort((first, second) => (
                  getProfileDisplayName(first).localeCompare(getProfileDisplayName(second))
                ));
              });
              setNotice(`${getProfileDisplayName(incomingRequest)} sent you a friend request.`);
              return;
            }
          }
          if (payload && payload.type === 'friend-removed') {
            const friend = payload.friend;
            if (friend && typeof friend.email === 'string' &&
                (friend.username === null || typeof friend.username === 'string')) {
              removeFriendFromView(friend);
              return;
            }
          }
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
    setHasMoreMessages(false);
    scrollPositionBeforePrependRef.current = null;
    setMessagesLoading(true);
    fetch(`/api/friends/${encodeURIComponent(selectedFriendEmail)}/messages`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.msg || 'Unable to load messages');
        if (!Array.isArray(result.messages)) {
          throw new Error('Unable to load messages');
        }
        return result;
      })
      .then(({ messages: loadedMessages, hasMore }) => {
        if (cancelled) return undefined;
        setMessages(loadedMessages);
        setHasMoreMessages(Boolean(hasMore));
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

  useLayoutEffect(() => {
    const conversationBody = conversationBodyRef.current;
    if (conversationBody && selectedFriendEmail && !messagesLoading) {
      if (scrollPositionBeforePrependRef.current) {
        const previousPosition = scrollPositionBeforePrependRef.current;
        conversationBody.scrollTop = previousPosition.scrollTop +
          conversationBody.scrollHeight - previousPosition.scrollHeight;
        scrollPositionBeforePrependRef.current = null;
        return;
      }
      conversationBody.scrollTop = conversationBody.scrollHeight;
    }
  }, [messages, messagesLoading, selectedFriendEmail]);

  async function loadOlderMessages() {
    const oldestMessage = messages[0];
    if (!oldestMessage || olderMessagesLoading || !hasMoreMessages) return;

    const conversationBody = conversationBodyRef.current;
    if (conversationBody) {
      scrollPositionBeforePrependRef.current = {
        scrollHeight: conversationBody.scrollHeight,
        scrollTop: conversationBody.scrollTop,
      };
    }

    setOlderMessagesLoading(true);
    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(selectedFriendEmail)}/messages?before=${
          encodeURIComponent(oldestMessage.id)
        }`
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to load older messages');
      if (!Array.isArray(result.messages)) throw new Error('Unable to load older messages');
      if (selectedFriendEmailRef.current !== selectedFriendEmail) return;

      setMessages((currentMessages) => mergeMessages(result.messages, currentMessages));
      setHasMoreMessages(Boolean(result.hasMore));
    } catch (loadError) {
      scrollPositionBeforePrependRef.current = null;
      setError(loadError.message);
    } finally {
      setOlderMessagesLoading(false);
    }
  }

  async function sendFriendRequest(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    try {
      const response = await fetch('/api/friends/requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: newFriendIdentifier }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to send friend request');

      setNewFriendIdentifier('');
      setNotice(`Friend request sent to ${getProfileDisplayName(result)}.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function acceptFriendRequest(request) {
    setError('');
    setNotice('');

    try {
      const response = await fetch(
        `/api/friends/requests/${encodeURIComponent(request.email)}/accept`,
        { method: 'POST' }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to accept friend request');

      setRequests((currentRequests) => (
        currentRequests.filter((currentRequest) => currentRequest.email !== request.email)
      ));
      resolvedFriendRequestEmailsRef.current.add(request.email);
      removedFriendEmailsRef.current.delete(request.email);
      setFriends((currentFriends) => (
        [...currentFriends, request].sort((first, second) => (
          getProfileDisplayName(first).localeCompare(getProfileDisplayName(second))
        ))
      ));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function openConversation(email) {
    stopTyping();
    clearTimeout(friendTypingTimeoutRef.current);
    scrollPositionBeforePrependRef.current = null;
    setOlderMessagesLoading(false);
    setFriendTyping(false);
    selectedFriendEmailRef.current = email;
    setSelectedFriendEmail(email);
    setHasMoreMessages(false);
    setError('');
    setNotice('');
  }

  function removeFriendFromView(friend) {
    removedFriendEmailsRef.current.add(friend.email);
    setFriends((currentFriends) => (
      currentFriends.filter((currentFriend) => currentFriend.email !== friend.email)
    ));
    setActivities((currentActivities) => (
      currentActivities.filter((activity) => activity.email !== friend.email)
    ));
    setUnreadCounts((currentCounts) => {
      const nextCounts = { ...currentCounts };
      delete nextCounts[friend.email];
      return nextCounts;
    });

    if (selectedFriendEmailRef.current === friend.email) {
      stopTyping();
      selectedFriendEmailRef.current = '';
      setSelectedFriendEmail('');
      setMessages([]);
      setHasMoreMessages(false);
      scrollPositionBeforePrependRef.current = null;
      setOlderMessagesLoading(false);
      setMessageText('');
      clearTimeout(friendTypingTimeoutRef.current);
      setFriendTyping(false);
    }

    setNotice(`${getProfileDisplayName(friend)} is no longer in your friends list.`);
  }

  async function removeFriend(email) {
    const friend = friends.find((currentFriend) => currentFriend.email === email);
    if (!friend) return;
    const friendName = getProfileDisplayName(friend);
    if (!window.confirm(
      `Remove ${friendName} from your friends? Past messages will be kept.`
    )) {
      return;
    }

    setError('');
    setNotice('');
    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(email)}`,
        { method: 'DELETE' }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to remove friend');
      removeFriendFromView(result.friend || friend);
    } catch (removeError) {
      setError(removeError.message);
    }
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
    <main className="container page-shell friends-page-shell">
      <div className="card content-panel accent-top friends-page-panel p-4 p-md-5">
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
            <p className="small text-secondary dm-live-status" role="status">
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

            <form className="dm-invite-form mb-4" onSubmit={sendFriendRequest}>
              <label className="form-label" htmlFor="friend-identifier">
                Find friends by email or username
              </label>
              <div className="input-group">
                <input
                  className="form-control"
                  id="friend-identifier"
                  type="text"
                  placeholder="name@example.com or username"
                  value={newFriendIdentifier}
                  onChange={(event) => setNewFriendIdentifier(event.target.value)}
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
                  {requests.map((request) => (
                    <li
                      className="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2"
                      key={request.email}
                    >
                      <span>{getProfileDisplayName(request)}</span>
                      <button
                        className="btn btn-outline-primary btn-sm"
                        type="button"
                        onClick={() => acceptFriendRequest(request)}
                      >
                        Accept
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dm-workspace" aria-label="Direct messages">
              <aside className="dm-inbox" aria-labelledby="friends-list-heading">
                <div className="dm-inbox-heading">
                  <h3 id="friends-list-heading">Messages</h3>
                  <span className="dm-contact-count">{friends.length}</span>
                </div>
                {friends.length === 0 ? (
                  <p className="dm-inbox-empty">
                    No conversations yet. Add a friend to start studying together.
                  </p>
                ) : (
                  <nav className="dm-contact-list" aria-label="Friend conversations">
                    {friends.map((friend) => {
                      const displayName = getProfileDisplayName(friend);
                      const unreadCount = unreadCounts[friend.email] || 0;
                      return (
                        <button
                          className={`dm-contact ${
                            selectedFriendEmail === friend.email ? 'dm-contact-active' : ''
                          }`}
                          type="button"
                          key={friend.email}
                          onClick={() => openConversation(friend.email)}
                          aria-pressed={selectedFriendEmail === friend.email}
                          aria-label={`Open conversation with ${displayName}`}
                        >
                          <span className="dm-avatar" aria-hidden="true">
                            {(friend.username || friend.email).charAt(0).toUpperCase()}
                          </span>
                          <span className="dm-contact-copy">
                            <span className="dm-contact-name">{displayName}</span>
                            <span className="dm-contact-preview">
                              {unreadCount > 0 ? `${unreadCount} unread messages` : 'Direct message'}
                            </span>
                          </span>
                          {unreadCount > 0 && (
                            <span className="dm-unread-badge">{unreadCount} unread</span>
                          )}
                        </button>
                      );
                    })}
                  </nav>
                )}
              </aside>

              {selectedFriendEmail ? (
                <section
                  className="dm-conversation"
                  aria-labelledby="conversation-heading"
                >
                  <header className="dm-conversation-header">
                    <span className="dm-avatar dm-avatar-large" aria-hidden="true">
                      {(selectedFriend?.username || selectedFriendEmail).charAt(0).toUpperCase()}
                    </span>
                    <div className="dm-conversation-person">
                      <h3 id="conversation-heading">
                        Conversation with {selectedFriendName}
                      </h3>
                      <p>Direct message</p>
                    </div>
                    {friendTyping && (
                      <p className="dm-typing-indicator" role="status">
                        {selectedFriendName} is typing...
                      </p>
                    )}
                    <button
                      className="btn btn-outline-danger btn-sm ms-auto dm-remove-friend"
                      type="button"
                      aria-label={`Remove ${selectedFriendName} as a friend`}
                      onClick={() => removeFriend(selectedFriendEmail)}
                    >
                      Remove friend
                    </button>
                  </header>

                  <div className="dm-conversation-body" ref={conversationBodyRef}>
                    {hasMoreMessages && (
                      <button
                        className="btn btn-link d-block mx-auto"
                        type="button"
                        onClick={loadOlderMessages}
                        disabled={olderMessagesLoading || messagesLoading}
                      >
                        {olderMessagesLoading ? 'Loading older messages...' : 'Load older messages'}
                      </button>
                    )}
                    {messagesLoading ? (
                      <p className="dm-message-placeholder">Loading messages...</p>
                    ) : messages.length === 0 ? (
                      <div className="dm-message-placeholder">
                        <strong>No messages yet</strong>
                        <span>Send a note or share a verse to start the conversation.</span>
                      </div>
                    ) : (
                      <ul className="dm-message-list" aria-live="polite">
                        {messages.map((message) => {
                          const isOutgoing = message.senderEmail === userEmail;
                          return (
                            <li
                              className={`dm-message ${
                                isOutgoing ? 'dm-message-outgoing' : 'dm-message-incoming'
                              }`}
                              key={message.id}
                            >
                              <div className="dm-message-bubble">
                                <span className="dm-message-author">
                                  {isOutgoing ? (userName ? `@${userName}` : 'You') : selectedFriendName}
                                </span>
                                {message.kind === 'verse' && message.verse ? (
                                  <blockquote className="dm-shared-verse">
                                    <p>{message.verse.text}</p>
                                    <cite>
                                      {message.verse.reference} ({message.verse.translation})
                                    </cite>
                                    {message.verse.note && (
                                      <p className="dm-verse-note">{message.verse.note}</p>
                                    )}
                                  </blockquote>
                                ) : (
                                  <p className="dm-message-text">{message.text}</p>
                                )}
                                <div className="dm-message-meta">
                                  <time dateTime={message.sentAt}>
                                    {new Date(message.sentAt).toLocaleTimeString([], {
                                      hour: 'numeric',
                                      minute: '2-digit',
                                    })}
                                  </time>
                                  {isOutgoing && message.readAt && <span>Read</span>}
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <form className="dm-composer" onSubmit={sendMessage}>
                    <label className="visually-hidden" htmlFor="message-text">Message</label>
                    <input
                      className="form-control"
                      id="message-text"
                      type="text"
                      value={messageText}
                      onChange={handleMessageTextChange}
                      onBlur={stopTyping}
                      maxLength={4000}
                      required
                      disabled={messagesLoading}
                      placeholder="Write a message..."
                    />
                    <button
                      className="btn btn-primary"
                      type="submit"
                      disabled={messagesLoading}
                    >
                      Send
                    </button>
                  </form>
                </section>
              ) : (
                <section className="dm-conversation dm-conversation-empty">
                  <div className="dm-empty-state">
                    <span className="dm-empty-avatar" aria-hidden="true">DM</span>
                    <h3>Select a conversation</h3>
                    <p>Choose a friend to share a thought or study a passage together.</p>
                  </div>
                </section>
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
                      <strong>
                        {activity.username ? `@${activity.username}` : activity.email}
                      </strong>{' '}
                      completed the reading for {activity.readingDate}.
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

          </>
        )}
      </div>
    </main>
  );
}