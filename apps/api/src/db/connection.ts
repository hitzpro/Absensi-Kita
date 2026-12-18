import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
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

interface SqliteStatementLike {
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { lastInsertRowid?: number | bigint; changes?: number | bigint };
  get(...params: unknown[]): unknown;
}

interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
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

function normalizeSupabaseParams(params: unknown[]): unknown[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'bigint') return Number(p);
    if (typeof p === 'boolean' || typeof p === 'number' || typeof p === 'string') return p;
    return String(p);
  });
}

let activeDb: DbClient | null = null;

export function getDb(): DbClient {
  if (activeDb) return activeDb;

  // Mode 1: Supabase Project URL + Service Role Key via HTTPS (@supabase/supabase-js)
  if (env.supabase.enabled) {
    const supabase = createClient(env.supabase.url, env.supabase.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    interface SupabaseRpcResult {
      rows?: Record<string, unknown>[];
      rowCount?: number;
    }

    const callRpc = async (
      sql: string,
      params: unknown[],
      mode: 'query' | 'returning' | 'execute' | 'exec'
    ): Promise<SupabaseRpcResult> => {
      const { data, error } = await supabase.rpc('oa_db_query', {
        p_sql: mode === 'exec' ? sql : toPostgresPlaceholders(sql),
        p_params: mode === 'exec' ? [] : normalizeSupabaseParams(params),
        p_mode: mode,
      });

      if (error) {
        if (error.code === 'PGRST202' || /oa_db_query/i.test(error.message)) {
          const setupErr = new Error(
            'Fungsi oa_db_query belum ada di Supabase. Jalankan file supabase/setup.sql satu kali di Supabase SQL Editor.'
          );
          (setupErr as Error & { status?: number }).status = 503;
          throw setupErr;
        }
        const dbErr = new Error(`Supabase DB error: ${error.message}`);
        (dbErr as Error & { status?: number }).status = 503;
        throw dbErr;
      }

      return (data || {}) as SupabaseRpcResult;
    };

    activeDb = {
      dialect: 'postgres',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
        const res = await callRpc(sql, params, 'query');
        return (Array.isArray(res.rows) ? res.rows : []) as T[];
      },
      async execute(
        sql: string,
        params: unknown[] = []
      ): Promise<{ lastInsertId?: number; rowCount: number }> {
        const hasReturning = /\bRETURNING\b/i.test(sql);
        const res = await callRpc(sql, params, hasReturning ? 'returning' : 'execute');
        const firstRow = Array.isArray(res.rows)
          ? (res.rows[0] as { id?: number } | undefined)
          : undefined;
        return {
          lastInsertId: firstRow?.id !== undefined ? Number(firstRow.id) : undefined,
          rowCount: Number(res.rowCount ?? (Array.isArray(res.rows) ? res.rows.length : 0)),
        };
      },
      async execRaw(sql: string): Promise<void> {
        await callRpc(sql, [], 'exec');
      },
      async ping(): Promise<number> {
        const start = process.hrtime.bigint();
        await callRpc('SELECT 1 AS ok', [], 'query');
        return Number(process.hrtime.bigint() - start) / 1_000_000;
      },
      async close(): Promise<void> {
        activeDb = null;
      },
    };

    return activeDb;
  }

  // Mode 2: Direct PostgreSQL via pg Pool (DATABASE_URL or DB_HOST/DB_PASSWORD)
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

  // On Vercel serverless, local SQLite filesystem is read-only — require Supabase or Postgres env vars
  if (env.isVercel) {
    const configErr = new Error(
      'Database belum dikonfigurasi di Vercel. Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY (atau DATABASE_URL) di Vercel Environment Variables lalu Redeploy.'
    );
    (configErr as Error & { status?: number }).status = 503;
    throw configErr;
  }

  // Mode 3: Lazy-loaded SQLite fallback for local development (never imported at module load on Vercel)
  const localRequire = createRequire(import.meta.url);
  const sqliteModule = localRequire('node:sqlite') as {
    DatabaseSync: new (filename: string) => SqliteDatabaseLike;
  };
  const dbPath = path.resolve(process.cwd(), env.db.sqlitePath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new sqliteModule.DatabaseSync(dbPath);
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
