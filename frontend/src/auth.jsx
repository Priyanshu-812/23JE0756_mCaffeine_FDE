import React, { useEffect, useState } from 'react';
import { LoadingStatus } from './loading-status.jsx';
import { PurchaseOrders } from './purchase-orders.jsx';

// Demo account configuration
const demoAccounts = [
  {
    name: 'Creator 1',
    email: 'creator1@example.com',
    description: 'Create and submit POs',
  },
  {
    name: 'Creator 2',
    email: 'creator2@example.com',
    description: 'Create and submit POs',
  },
  {
    name: 'Approver',
    email: 'approver1@example.com',
    description: 'Approve or reject POs',
  },
  {
    name: 'Lead',
    email: 'lead1@example.com',
    description: 'Create and approve POs',
  },
];

export function Auth({ apiBaseUrl, supabase, localDemo }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (localDemo) {
      setSession(null);
      return;
    }

    if (!supabase) return;

    const { data } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
      }
    );

    return () => data.subscription.unsubscribe();
  }, [supabase, localDemo]);

  useEffect(() => {
    if (!session) return;

    const controller = new AbortController();
    setProfile(null);
    setError('');

    async function loadProfile() {
      try {
        const result = await fetch(`${apiBaseUrl}/api/me`, {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
          signal: controller.signal,
        });

        const data = await result.json();

        if (!result.ok) {
          setError(data.error || 'Could not load account roles.');
          return;
        }

        setProfile(data);
      } catch {
        if (!controller.signal.aborted) {
          setError('Could not load account roles.');
        }
      }
    }

    loadProfile();

    return () => controller.abort();
  }, [apiBaseUrl, session]);

  async function signInDemo(email, password) {
    setError('');
    setPending(true);

    try {
      const response = await fetch(
        `${apiBaseUrl}/api/demo/session`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email, password }),
        }
      );

      if (response.ok) {
        setSession(await response.json());
      } else {
        setError(
          response.status === 401
            ? 'The email or password is incorrect.'
            : 'Local demo sign-in is temporarily unavailable.'
        );
      }
    } catch {
      setError('Could not reach the local demo API.');
    } finally {
      setPending(false);
    }
  }

  function selectDemoAccount(account) {
    setEmail(account.email);
    setPassword(localDemo ? 'pep-demo-local' : account.email);
    setError('');
  }

  async function signIn(event) {
    event.preventDefault();

    const credentials = {
      email: email.trim(),
      password: password,
    };

    if (localDemo) {
      return signInDemo(
        credentials.email,
        credentials.password
      );
    }

    setError('');
    setPending(true);

    try {
      const { error: authError } =
        await supabase.auth.signInWithPassword(credentials);

      if (authError) {
        setError(
          'Could not sign in. Check your email and password.'
        );
      }
    } catch {
      setError('Sign-in is temporarily unavailable.');
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    try {
      if (localDemo) {
        const response = await fetch(
          `${apiBaseUrl}/api/demo/session`,
          {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${session.access_token}`,
            },
          }
        );

        if (!response.ok) {
          throw new Error('Demo sign-out failed.');
        }

        setSession(null);
      } else {
        const { error: authError } =
          await supabase.auth.signOut();

        if (authError) throw authError;
      }

      setProfile(null);
      setError('');

      // Clear previous credentials after logout
      setEmail('');
      setPassword('');
    } catch {
      setError('Could not sign out. Please try again.');
    }
  }

  if (!supabase && !localDemo) {
    return <p>Sign-in setup is pending.</p>;
  }

  if (session === undefined) {
    return <LoadingStatus>Loading session…</LoadingStatus>;
  }

  if (session) {
    return (
      <section aria-label="Account">
        <div className="account-bar">
          <div>
            <strong>{session.user.email}</strong>

            {profile && (
              <small>
                {profile.roles.join(' · ') ||
                  'No role assigned'}
              </small>
            )}
          </div>

          <button type="button" onClick={signOut} style={{ backgroundColor: "red", color: "white" }}>
            Sign out
          </button>
        </div>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        {!profile && !error && (
          <LoadingStatus>
            Loading account and permissions…
          </LoadingStatus>
        )}

        {profile && (
          <PurchaseOrders
            key={profile.id}
            apiBaseUrl={apiBaseUrl}
            token={session.access_token}
            profile={profile}
          />
        )}
      </section>
    );
  }

  return (
    <section
      className="card login-card"
      aria-labelledby="sign-in-title"
    >
      <h2 id="sign-in-title">Sign in</h2>

      <form onSubmit={signIn}>
        <label>
          Email
          <input
            name="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="username"
            required
          />
        </label>

        <label>
          Password
          <input
            name="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <button
          type="submit"
          className="primary"
          disabled={pending}
        >
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      {/* Quick demo account access */}
      <div className="demo-section">
        <h3>Quick Demo Access</h3>

        <p className="demo-description">
          Select a demo account to explore the workflow.
        </p>

        <div className="demo-grid">
          {demoAccounts.map((account) => (
            <button
              key={account.email}
              type="button"
              className={`demo-account ${
                email === account.email ? 'selected' : ''
              }`}
              onClick={() => selectDemoAccount(account)}
              aria-pressed={email === account.email}
              disabled={pending}
            >
              <strong>{account.name}</strong>
              <small>{account.description}</small>
            </button>
          ))}
        </div>

        <p className="demo-hint">
          {localDemo
            ? 'Select an account to fill its local demo credentials, then click Sign in.'
            : 'Select an account to fill its demo credentials, then click Sign in.'}
        </p>
      </div>
    </section>
  );
}