import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { PurchaseOrders } from './purchase-orders.jsx';

export function Auth({ apiBaseUrl, supabase }) {
  const [session, setSession] = useState(undefined);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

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
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
      });
      if (authError) setError('Could not sign in. Check your email and password.');
    } catch {
      setError('Sign-in is temporarily unavailable.');
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    try {
      const { error: authError } = await supabase.auth.signOut();
      if (authError) throw authError;
      setProfile(null);
      setError('');
    } catch {
      setError('Could not sign out. Please try again.');
    }
  }

  if (!supabase) return <p>Sign-in setup is pending.</p>;
  if (session === undefined) return <p>Loading session…</p>;
  return (
    <section aria-label="Account">
      {session ? (
        <>
          <p>{session.user.email}</p>
          {profile && <p>Roles: {profile.roles.join(', ') || 'None assigned'}</p>}
          <button type="button" onClick={signOut}>Sign out</button>
          {profile && <PurchaseOrders key={profile.id} apiBaseUrl={apiBaseUrl}
            token={session.access_token} profile={profile} />}
        </>
      ) : (
        <form onSubmit={signIn}>
          <label>Email <input name="email" type="email" autoComplete="username" required /></label>
          <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
          <button disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
