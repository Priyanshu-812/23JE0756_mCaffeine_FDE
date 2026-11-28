import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import { Auth } from './auth.jsx';
import './styles.css';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:3001' : ''))
  .replace(/\/$/, '');

function App() {
  const [supabase, setSupabase] = useState(null);
  const [localDemo, setLocalDemo] = useState(false);
  const [message, setMessage] = useState('Connecting to the API…');

  useEffect(() => {
    async function checkApi() {
      try {
        const response = await fetch(`${apiBaseUrl}/api/ping`);
        if (!response.ok || (await response.json()).status !== 'ok') {
          throw new Error('Unexpected API response');
        }
        const health = await fetch(`${apiBaseUrl}/health`);
        setMessage(health.ok ? 'Database connected.' : 'Database unavailable.');
      } catch {
        setMessage('Could not connect to the API.');
      }
    }

    async function configureAuth() {
      try {
        const response = await fetch(`${apiBaseUrl}/api/config`);
        if (!response.ok) return;
        const config = await response.json();
        if (config.localDemo) {
          setLocalDemo(true);
          return;
        }
        config.supabaseUrl ||= import.meta.env.VITE_SUPABASE_URL;
        config.publishableKey ||= import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        if (config.supabaseUrl && config.publishableKey) {
          setSupabase(() => createClient(config.supabaseUrl, config.publishableKey));
        }
      } catch {
        // Keep the setup message visible if the API is not reachable.
      }
    }

    checkApi();
    configureAuth();
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="brand-name">PEP Brands</span>
          <h1>Purchase orders</h1>
        </div>
        <p role="status" className={message === 'Database connected.' ? 'connection connected' : 'connection'}>{message}</p>
      </header>
      <main className="workspace">
        <Auth apiBaseUrl={apiBaseUrl} supabase={supabase} localDemo={localDemo} />
      </main>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
