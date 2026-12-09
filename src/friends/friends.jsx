import React, { useEffect, useState } from 'react';

export function Friends({ userEmail }) {
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [newFriendEmail, setNewFriendEmail] = useState('');
  const [selectedFriendEmail, setSelectedFriendEmail] = useState('');
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [messagesLoading, setMessagesLoading] = useState(false);

  useEffect(() => {
    setSelectedFriendEmail('');
    setMessages([]);
    setMessageText('');
    if (!userEmail) {
      setFriends([]);
      setRequests([]);
      return undefined;
    }

    let cancelled = false;
    Promise.all([
      fetch('/api/friends'),
      fetch('/api/friends/requests'),
    ])
      .then(async ([friendsResponse, requestsResponse]) => {
        if (!friendsResponse.ok || !requestsResponse.ok) {
          throw new Error('Unable to load your friends');
        }
        return Promise.all([friendsResponse.json(), requestsResponse.json()]);
      })
      .then(([loadedFriends, loadedRequests]) => {
        if (cancelled) return;
        setFriends(loadedFriends);
        setRequests(loadedRequests);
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
        if (!cancelled) setMessages(loadedMessages);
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
              Connect with readers and talk about what you are studying; verse sharing is coming next.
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

            {selectedFriendEmail && (
              <section className="mt-4" aria-labelledby="conversation-heading">
                <h3 id="conversation-heading" className="section-title">
                  Conversation with {selectedFriendEmail}
                </h3>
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
                            </blockquote>
                          ) : (
                            <p className="mb-1">{message.text}</p>
                          )}
                          <small className="text-secondary">
                            {new Date(message.sentAt).toLocaleString()}
                          </small>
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
                          onChange={(event) => setMessageText(event.target.value)}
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