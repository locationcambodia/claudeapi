import { defineConfig } from 'drizzle-kit';

// `npm run db:push` syncs the schema to DATABASE_URL with no migration files.
export default defineConfig({
  schema: './src/pg/schema.ts',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
