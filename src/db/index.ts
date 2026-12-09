import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { createInMemoryDb } from './mockDb.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = Boolean(
  process.env.DATABASE_URL ||
    (process.env.SQL_HOST && process.env.SQL_USER && process.env.SQL_DB_NAME)
);

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(
      process.env.DATABASE_URL
        ? {
            connectionString: process.env.DATABASE_URL,
            max: 10,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 15000,
          }
        : {
            host: process.env.SQL_HOST,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
            max: 10,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 15000,
          }
    );

    global._postgresPool.on('error', (err) => {
      // Prevent unhandled error crashes on idle TCP dropouts from cloud database proxies
      console.warn('PostgreSQL idle client connection notice:', err.message);
    });
  }
  return global._postgresPool;
};

let db: NodePgDatabase<typeof schema>;

if (isDatabaseConfigured) {
  try {
    const pool = createPool();
    db = drizzle(pool, { schema });
  } catch (err) {
    console.warn('[AI Studio] PostgreSQL initialization failed — using in-memory mock:', err);
    db = createInMemoryDb() as unknown as NodePgDatabase<typeof schema>;
  }
} else {
  db = createInMemoryDb() as unknown as NodePgDatabase<typeof schema>;
}

export { db };
