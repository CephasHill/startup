import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';

export function Login({ onAuthenticated }) {
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    const action = isRegistering ? 'Create account' : 'Log in';
    const endpoint = isRegistering ? '/api/auth/create' : '/api/auth/login';

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          ...(isRegistering ? { username } : {}),
        }),
      });

      const body = await response.text();
      const result = body ? JSON.parse(body) : {};
      if (!response.ok) {
        throw new Error(result.msg || `${action} failed`);
      }

      onAuthenticated(result.email, result.username);
      setMessage(result.username
        ? `Welcome to NT Connect, @${result.username}.`
        : 'Welcome to NT Connect. Choose your username to continue.');
      navigate('/');
    } catch (error) {
      setMessage(error.message);
    }
  };

  return (
    <main className="container page-shell">
      <div className="card hero-panel accent-top p-4 p-md-5">
        <h1 className="display-5 fw-bold">
          {isRegistering ? 'Create your NT Connect account' : 'Log in to NT Connect'}
        </h1>
        <p className="lead">
          {isRegistering
            ? 'Choose a username so friends can find you. You will still log in with your email.'
            : 'Pick up where you left off and keep your reading streak going.'}
        </p>
        <form className="row g-3 mt-2" onSubmit={handleSubmit}>
          <div className="col-12 col-md-6">
            <label className="visually-hidden" htmlFor="email">Email</label>
            <input id="email" className="form-control form-control-lg" type="email" placeholder="your@email.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>
          <div className="col-12 col-md-6">
            <label className="visually-hidden" htmlFor="password">Password</label>
            <input id="password" className="form-control form-control-lg" type="password" placeholder="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          </div>
          {isRegistering && (
            <div className="col-12">
              <label className="visually-hidden" htmlFor="username">Username</label>
              <input
                id="username"
                className="form-control form-control-lg"
                type="text"
                autoComplete="username"
                placeholder="Username (3-20 letters, numbers, or underscores)"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                minLength={3}
                maxLength={20}
                pattern="[A-Za-z0-9_]{3,20}"
                required
              />
            </div>
          )}
          <div className="col-12">
            <button className="btn btn-primary btn-lg me-2" type="submit">
              {isRegistering ? 'Create account' : 'Log in'}
            </button>
            <button
              className="btn btn-outline-secondary btn-lg"
              type="button"
              onClick={() => {
                setIsRegistering((currentValue) => !currentValue);
                setMessage('');
              }}
            >
              {isRegistering ? 'Back to log in' : 'Create account'}
            </button>
          </div>
        </form>
        {message && <p className="alert alert-info mt-4 mb-0" role="status">{message}</p>}
        <p className="mt-4 mb-0">Building a daily Bible reading habit is hard to do entirely alone. NT Connect turns structured reading plans into a supportive, community-driven experience with streaks, shared verses, and friends.</p>
      </div>
    </main>
  );
}