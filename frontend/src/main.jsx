import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import { Auth } from "./auth.jsx";

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:3001' : ''))
  .replace(/\/$/, '');

function App() {
  const [supabase, setSupabase] = useState(null);
  const [message, setMessage] = useState('Connecting to the API…');

  useEffect(() => {
    async function checkApi() {
      try {
        const response = await fetch(`${apiBaseUrl}/api/ping`);
        if (!response.ok || (await response.json()).status !== 'ok') {
          throw new Error('Unexpected API response');
        }
        setMessage('API connected.');
      } catch {
        setMessage('Could not connect to the API.');
      }
    }

    async function configureAuth() {
      try {
        const localUrl = import.meta.env.VITE_SUPABASE_URL;
        const localKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        const config = localUrl && localKey
          ? { supabaseUrl: localUrl, publishableKey: localKey }
          : await fetch(`${apiBaseUrl}/api/config`).then((result) => result.json());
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
    <main>
      <h1>PEP Brands Purchase Orders</h1>
      <p role="status">{message}</p>
      <Auth apiBaseUrl={apiBaseUrl} supabase={supabase} />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
