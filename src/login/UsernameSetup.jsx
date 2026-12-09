import React, { useState } from 'react';

export function UsernameSetup({ onUsernameSaved }) {
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function saveUsername(event) {
    event.preventDefault();
    setError('');
    setSaving(true);

    try {
      const response = await fetch('/api/auth/username', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.msg || 'Unable to save username');
      onUsernameSaved(result.username);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="container page-shell">
      <div className="card hero-panel accent-top p-4 p-md-5">
        <h1 className="display-5 fw-bold">Choose your username</h1>
        <p className="lead">
          A unique username helps friends find you. You will continue to log in with your email.
        </p>
        <form className="row g-3 mt-2" onSubmit={saveUsername}>
          <div className="col-12 col-md-8">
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
              disabled={saving}
            />
          </div>
          <div className="col-12">
            <button className="btn btn-primary btn-lg" type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save username'}
            </button>
          </div>
        </form>
        {error && <p className="alert alert-danger mt-4 mb-0" role="alert">{error}</p>}
      </div>
    </main>
  );
}
