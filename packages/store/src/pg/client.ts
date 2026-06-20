import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';

export type Db = ReturnType<typeof drizzle<typeof schema>>;

export function makeDb(url: string): { sql: ReturnType<typeof postgres>; db: Db } {
  const sql = postgres(url, { prepare: false });
  const db = drizzle(sql, { schema });
  return { sql, db };
}
