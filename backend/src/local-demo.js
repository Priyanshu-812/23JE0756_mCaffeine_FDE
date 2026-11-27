import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const ACCOUNTS = [
  ['creator1', '00000000-0000-4000-8000-000000000001', ['creator']],
  ['creator2', '00000000-0000-4000-8000-000000000002', ['creator']],
  ['approver1', '00000000-0000-4000-8000-000000000003', ['approver']],
  ['lead1', '00000000-0000-4000-8000-000000000004', ['creator', 'approver']],
];
const dataRoot = process.env.LOCAL_DEMO_DATA_DIR
  ? pathToFileURL(resolve(process.env.LOCAL_DEMO_DATA_DIR) + sep)
  : new URL('../.local-data/', import.meta.url);

export async function createLocalDemo() {
  const pdfFolder = new URL('pdfs/', dataRoot);
  await mkdir(pdfFolder, { recursive: true, mode: 0o700 });
  const db = new PGlite(fileURLToPath(new URL('postgres/', dataRoot)));
  const { rows: [schema] } = await db.query("select to_regclass('po_app.purchase_orders') as orders");
  if (!schema.orders) {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, email text unique);
      create schema storage;
      create table storage.buckets (
        id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
      );
    `);
    for (const file of ['migrations/001_core.sql', 'create-runtime-role.sql', 'migrations/002_workflow.sql']) {
      await db.exec(await readFile(new URL(`../../supabase/${file}`, import.meta.url), 'utf8'));
    }
  }

  const users = new Map();
  for (const [name, id, roles] of ACCOUNTS) {
    const email = `${name}@example.com`;
    users.set(email, { id, email });
    await db.query('insert into auth.users (id,email) values ($1,$2) on conflict do nothing', [id, email]);
    for (const role of roles) {
      await db.query('insert into po_app.user_roles values ($1,$2) on conflict do nothing', [id, role]);
    }
  }
  await db.exec('set role pep_api');

  const sessions = new Map();
  const downloads = new Map();

  function issue(store, value, lifetime) {
    for (const [id, item] of store) {
      if (Date.now() >= item.expires) store.delete(id);
    }
    const id = randomUUID();
    store.set(id, { value, expires: Date.now() + lifetime });
    return id;
  }

  function redeem(store, id) {
    const item = store.get(id);
    if (item && Date.now() < item.expires) return item.value;
    store.delete(id);
    return null;
  }

  const pathFor = (key) => new URL(key.replace('/', '_'), pdfFolder);
  return {
    pool: db,
    supabase: { auth: { getUser: async (token) => {
      const user = redeem(sessions, token);
      return user ? { data: { user } } : { error: { status: 401 } };
    } } },
    storage: {
      from: () => ({
        async upload(key, bytes) {
          await writeFile(pathFor(key), bytes, { flag: 'wx', mode: 0o600 });
          return {};
        },
        async remove(keys) {
          for (const key of keys) await rm(pathFor(key), { force: true });
          return {};
        },
        async createSignedUrl(key, seconds) {
          return { data: { signedUrl: `/api/demo/pdf/${issue(downloads, key, seconds * 1000)}` } };
        },
      }),
    },
    login(email, password) {
      const user = typeof email === 'string' ? users.get(email.trim().toLowerCase()) : null;
      if (!user || password !== 'pep-demo-local') return null;
      return { user, access_token: issue(sessions, user, 8 * 60 * 60 * 1000) };
    },
    logout(token) { sessions.delete(token); },
    async download(id) {
      const key = redeem(downloads, id);
      if (!key) return null;
      return readFile(pathFor(key)).catch(() => null);
    },
  };
}
