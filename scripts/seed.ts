// Mint an API key in the configured store. Postgres only — the memory store is
// in-process, so a separate CLI run can't seed it (the dev server auto-seeds
// DEV_API_KEY instead).
//
//   DATABASE_URL=postgres://... npm run seed -- my-client

import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import { createStore } from '@claudeapi/store';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error('No DATABASE_URL set. Memory mode auto-seeds DEV_API_KEY on `npm run dev`.');
    console.error('Set DATABASE_URL (and run `npm run db:push`) to seed a Postgres client.');
    process.exit(1);
  }

  const store = await createStore({ driver: 'postgres', databaseUrl: process.env.DATABASE_URL });
  await store.ready();

  const name = process.argv[2] ?? 'default';
  const key = 'sk-' + randomBytes(24).toString('hex');
  const hash = createHash('sha256').update(key).digest('hex');

  const existing = await store.getClientByApiKeyHash(hash);
  if (existing) {
    console.log('Client already exists:', existing.id);
  } else {
    const client = await store.createClient({ name, apiKeyHash: hash });
    console.log('Created client:', client.name, `(${client.id})`);
    console.log('API KEY (save now — shown once):', key);
  }

  await store.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
