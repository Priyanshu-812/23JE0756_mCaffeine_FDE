import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { PurchaseOrders } from './purchase-orders.jsx';

export function Auth({ apiBaseUrl, supabase, localDemo }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (localDemo) {
      setSession(null);
      return;
    }
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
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
          headers: { Authorization: `Bearer ${session.access_token}` },
          signal: controller.signal,
        });
        if (!result.ok) throw new Error('Could not load account roles.');
        setProfile(await result.json());
      } catch {
        if (!controller.signal.aborted) setError('Could not load account roles.');
      }
    }

    loadProfile();
    return () => controller.abort();
  }, [apiBaseUrl, session]);

  async function signIn(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setPending(true);
    try {
      const credentials = {
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
      };
      if (localDemo) {
        const response = await fetch(`${apiBaseUrl}/api/demo/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(credentials),
        });
        if (response.ok) setSession(await response.json());
        else setError('Could not sign in. Check your demo credentials.');
        return;
      }
      const { error: authError } = await supabase.auth.signInWithPassword(credentials);
      if (authError) setError('Could not sign in. Check your email and password.');
    } catch {
      setError('Sign-in is temporarily unavailable.');
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    try {
      if (localDemo) {
        const response = await fetch(`${apiBaseUrl}/api/demo/session`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!response.ok) throw new Error('Demo sign-out failed.');
        setSession(null);
      } else {
        const { error: authError } = await supabase.auth.signOut();
        if (authError) throw authError;
      }
      setProfile(null);
      setError('');
    } catch {
      setError('Could not sign out. Please try again.');
    }
  }

  if (!supabase && !localDemo) return <p>Sign-in setup is pending.</p>;
  if (session === undefined) return <p>Loading session…</p>;
  if (session) {
    return (
      <section aria-label="Account">
        <div className="account-bar">
          <div>
            <strong>{session.user.email}</strong>
            {profile && <small>{profile.roles.join(' · ') || 'No role assigned'}</small>}
          </div>
          <button type="button" onClick={signOut}>Sign out</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {profile && <PurchaseOrders key={profile.id} apiBaseUrl={apiBaseUrl}
          token={session.access_token} profile={profile} />}
      </section>
    );
  }

  return (
    <section className="card login-card" aria-labelledby="sign-in-title">
      <h2 id="sign-in-title">Sign in</h2>
      {localDemo && <p className="muted">Local demo password <code>pep-demo-local</code></p>}
      <form onSubmit={signIn}>
        <label>Email <input name="email" type="email" autoComplete="username" required /></label>
        <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="primary" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  );
}
