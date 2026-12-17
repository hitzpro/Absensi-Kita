import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { env, DbDialect } from '../config/env.js';

export interface DbClient {
  dialect: DbDialect;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<{ lastInsertId?: number; rowCount: number }>;
  execRaw(sql: string): Promise<void>;
  ping(): Promise<number>;
  close(): Promise<void>;
}

function toSqliteBindings(params: unknown[]): Array<string | number | bigint | Uint8Array | null> {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (typeof p === 'string' || typeof p === 'number' || typeof p === 'bigint') return p;
    if (p instanceof Uint8Array) return p;
    return String(p);
  });
}

function toPostgresPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
}

let activeDb: DbClient | null = null;

export function getDb(): DbClient {
  if (activeDb) return activeDb;

  if (env.db.dialect === 'postgres') {
    const sslConfig = env.db.ssl ? { rejectUnauthorized: false } : undefined;
    const pool = env.db.databaseUrl
      ? new Pool({
          connectionString: env.db.databaseUrl,
          ssl: sslConfig,
          max: env.isVercel ? 5 : 20,
          idleTimeoutMillis: env.isVercel ? 10_000 : 30_000,
          connectionTimeoutMillis: 5_000,
        })
      : new Pool({
          host: env.db.host,
          port: env.db.port,
          database: env.db.name,
          user: env.db.user,
          password: env.db.password,
          ssl: sslConfig,
          max: env.isVercel ? 5 : 20,
          idleTimeoutMillis: env.isVercel ? 10_000 : 30_000,
          connectionTimeoutMillis: 5_000,
        });

    activeDb = {
      dialect: 'postgres',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
        const result = await pool.query(toPostgresPlaceholders(sql), params);
        return (result.rows || []) as T[];
      },
      async execute(sql: string, params: unknown[] = []): Promise<{ lastInsertId?: number; rowCount: number }> {
        const result = await pool.query(toPostgresPlaceholders(sql), params);
        const firstRow = result.rows?.[0] as { id?: number } | undefined;
        return {
          lastInsertId: firstRow?.id !== undefined ? Number(firstRow.id) : undefined,
          rowCount: result.rowCount ?? 0,
        };
      },
      async execRaw(sql: string): Promise<void> {
        await pool.query(sql);
      },
      async ping(): Promise<number> {
        const start = process.hrtime.bigint();
        await pool.query('SELECT 1');
        return Number(process.hrtime.bigint() - start) / 1_000_000;
      },
      async close(): Promise<void> {
        await pool.end();
        activeDb = null;
      },
    };

    return activeDb;
  }

  // Zero-dependency SQLite mode via Node 22 built-in node:sqlite (WAL mode enabled)
  const dbPath = path.resolve(process.cwd(), env.db.sqlitePath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');

  activeDb = {
    dialect: 'sqlite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = sqlite.prepare(sql);
      return stmt.all(...toSqliteBindings(params)) as T[];
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ lastInsertId?: number; rowCount: number }> {
      // Strip Postgres-only RETURNING id if present on SQLite statements
      const cleanSql = sql.replace(/\s+RETURNING\s+id\s*$/i, '');
      const stmt = sqlite.prepare(cleanSql);
      const info = stmt.run(...toSqliteBindings(params));
      return {
        lastInsertId: Number(info.lastInsertRowid || 0) || undefined,
        rowCount: Number(info.changes || 0),
      };
    },
    async execRaw(sql: string): Promise<void> {
      sqlite.exec(sql);
    },
    async ping(): Promise<number> {
      const start = process.hrtime.bigint();
      sqlite.prepare('SELECT 1').get();
      return Number(process.hrtime.bigint() - start) / 1_000_000;
    },
    async close(): Promise<void> {
      sqlite.close();
      activeDb = null;
    },
  };

  return activeDb;
}
