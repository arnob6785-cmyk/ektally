import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getTableColumns, getTableName, type Table } from 'drizzle-orm';
import {
  applyColumnDefaults,
  applyPatch,
  cloneValue,
  compareValues,
  extractOrderBy,
  getConflictKeys,
  getSqlNameToJsKeyMap,
  matchesWhere,
} from './mockDb.ts';

type Row = Record<string, unknown>;

interface StoredRecordRow {
  row_id: string;
  row_order: number;
  payload_json: string;
}

const require = createRequire(import.meta.url);

export function resolveDataDir(): string {
  const configured = (process.env.DATA_DIR || '').trim();
  const dir = configured ? path.resolve(configured) : path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function encodeValueForJson(val: unknown): unknown {
  if (val instanceof Date) {
    return { __ektallyDate: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return val.map(encodeValueForJson);
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = encodeValueForJson(v);
      }
    }
    return out;
  }
  return val;
}

function decodeValueFromJson(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.map(decodeValueFromJson);
  }
  if (val && typeof val === 'object') {
    const record = val as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length === 1 && typeof record.__ektallyDate === 'string') {
      const parsed = new Date(record.__ektallyDate);
      return Number.isNaN(parsed.getTime()) ? record.__ektallyDate : parsed;
    }
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      out[k] = decodeValueFromJson(record[k]);
    }
    return out;
  }
  return val;
}

function serializeRow(row: Row): string {
  return JSON.stringify(encodeValueForJson(row));
}

function deserializeRow(payloadJson: string): Row {
  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    const decoded = decodeValueFromJson(parsed);
    return decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      ? (decoded as Row)
      : {};
  } catch {
    return {};
  }
}

function getRowPrimaryId(table: Table, row: Row): string {
  const cols = getTableColumns(table);
  for (const [jsKey, col] of Object.entries(cols)) {
    if (col.primary && row[jsKey] !== undefined && row[jsKey] !== null) {
      return String(row[jsKey]);
    }
  }
  if (row.id !== undefined && row.id !== null) return String(row.id);
  return crypto.randomUUID();
}

const USER_SCOPED_TABLES = [
  'user_settings',
  'receipt_templates',
  'businesses',
  'expense_categories',
  'expenses',
  'expense_receipts',
  'products',
  'product_photos',
  'customers',
  'business_partners',
  'personal_loans',
  'pathao_parcels',
  'courier_integrations',
  'product_stock_logs',
  'customer_receipts',
  'website_integrations',
  'activity_logs',
];

export function createSqliteDb(): { db: ReturnType<typeof import('./mockDb.ts').createInMemoryDb>; dbPath: string } {
  const sqliteMod = require('node:sqlite') as typeof import('node:sqlite');
  const dataDir = resolveDataDir();
  const dbPath = path.join(dataDir, 'ektally.sqlite');
  const sqlite = new sqliteMod.DatabaseSync(dbPath);

  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS ektally_records (
      table_name TEXT NOT NULL,
      row_id TEXT NOT NULL,
      row_order INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (table_name, row_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ektally_records_table_order
      ON ektally_records (table_name, row_order);
    CREATE TABLE IF NOT EXISTS ektally_sequences (
      table_name TEXT PRIMARY KEY,
      last_val INTEGER NOT NULL DEFAULT 0
    );
  `);

  const selectByTableStmt = sqlite.prepare(
    'SELECT row_id, row_order, payload_json FROM ektally_records WHERE table_name = ? ORDER BY row_order ASC'
  );
  const upsertRecordStmt = sqlite.prepare(
    `INSERT INTO ektally_records (table_name, row_id, row_order, payload_json)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(table_name, row_id) DO UPDATE SET payload_json = excluded.payload_json`
  );
  const deleteRecordStmt = sqlite.prepare(
    'DELETE FROM ektally_records WHERE table_name = ? AND row_id = ?'
  );
  const nextSeqStmt = sqlite.prepare(
    `INSERT INTO ektally_sequences (table_name, last_val)
     VALUES (?, 1)
     ON CONFLICT(table_name) DO UPDATE SET last_val = last_val + 1
     RETURNING last_val`
  );

  function nextSequence(key: string): number {
    const res = nextSeqStmt.get(key) as { last_val?: number } | undefined;
    return Number(res?.last_val ?? 1);
  }

  function loadTableRecords(tableName: string): Array<{ rowId: string; rowOrder: number; row: Row }> {
    const rawRows = selectByTableStmt.all(tableName) as unknown as StoredRecordRow[];
    return rawRows.map((entry) => ({
      rowId: String(entry.row_id),
      rowOrder: Number(entry.row_order),
      row: deserializeRow(String(entry.payload_json)),
    }));
  }

  function withWriteLock<T>(fn: () => T): T {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      sqlite.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw err;
    }
  }

  function cascadeDeleteChildren(parentTable: string, deletedRows: Row[]): void {
    if (deletedRows.length === 0) return;

    if (parentTable === 'expenses') {
      const expenseIds = new Set(deletedRows.map((r) => String(r.id || '')).filter(Boolean));
      if (expenseIds.size > 0) {
        for (const rec of loadTableRecords('expense_receipts')) {
          if (expenseIds.has(String(rec.row.expenseId || ''))) {
            deleteRecordStmt.run('expense_receipts', rec.rowId);
          }
        }
      }
    } else if (parentTable === 'products') {
      const productIds = new Set(deletedRows.map((r) => String(r.id || '')).filter(Boolean));
      if (productIds.size > 0) {
        for (const childTable of ['product_photos', 'product_stock_logs']) {
          for (const rec of loadTableRecords(childTable)) {
            if (productIds.has(String(rec.row.productId || ''))) {
              deleteRecordStmt.run(childTable, rec.rowId);
            }
          }
        }
      }
    } else if (parentTable === 'users') {
      const userUids = new Set(deletedRows.map((r) => String(r.uid || '')).filter(Boolean));
      if (userUids.size > 0) {
        for (const childTable of USER_SCOPED_TABLES) {
          for (const rec of loadTableRecords(childTable)) {
            if (userUids.has(String(rec.row.userId || ''))) {
              deleteRecordStmt.run(childTable, rec.rowId);
            }
          }
        }
      }
    }
  }

  const db = {
    execute: async () => ({ rows: [] }),

    select: () => ({
      from: (table: Table) => {
        const tableName = getTableName(table);
        const sqlToJs = getSqlNameToJsKeyMap(table);
        let whereExpr: unknown = undefined;
        let orderExprs: unknown[] = [];
        let limitCount: number | undefined = undefined;

        const runSelect = async () => {
          let rows = loadTableRecords(tableName)
            .map((r) => r.row)
            .filter((r) => matchesWhere(r, whereExpr, sqlToJs));

          const orderRules = extractOrderBy(orderExprs, sqlToJs);
          if (orderRules.length > 0) {
            rows = [...rows].sort((a, b) => {
              for (const rule of orderRules) {
                const cmp = compareValues(a[rule.jsKey], b[rule.jsKey]);
                if (cmp !== 0) return rule.desc ? -cmp : cmp;
              }
              return 0;
            });
          }
          if (typeof limitCount === 'number') {
            rows = rows.slice(0, limitCount);
          }
          return rows.map((r) => cloneValue(r));
        };

        const chain = {
          where: (expr: unknown) => {
            whereExpr = expr;
            return chain;
          },
          orderBy: (...exprs: unknown[]) => {
            orderExprs = exprs;
            return chain;
          },
          limit: (n: number) => {
            limitCount = n;
            return chain;
          },
          then: <TResult1 = Row[], TResult2 = never>(
            onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ) => runSelect().then(onfulfilled, onrejected),
        };

        return chain;
      },
    }),

    insert: (table: Table) => {
      const tableName = getTableName(table);
      return {
        values: (input: Row | Row[]) => {
          const items = Array.isArray(input) ? input : [input];
          let conflictMode: 'none' | 'nothing' | 'update' = 'none';
          let conflictTarget: unknown = undefined;
          let conflictSet: Row | undefined = undefined;

          const runInsert = async () =>
            withWriteLock(() => {
              const existingRecords = loadTableRecords(tableName);
              const resultRows: Row[] = [];
              const conflictKeys = getConflictKeys(table, conflictTarget);

              for (const rawItem of items) {
                const candidatePreview = applyColumnDefaults(table, rawItem, () => 0);
                const existingRec =
                  conflictKeys.length > 0
                    ? existingRecords.find((rec) =>
                        conflictKeys.some(
                          (k) =>
                            candidatePreview[k] !== undefined &&
                            rec.row[k] === candidatePreview[k]
                        )
                      )
                    : undefined;

                if (existingRec) {
                  if (conflictMode === 'nothing') {
                    continue;
                  }
                  if (conflictMode === 'update' && conflictSet) {
                    applyPatch(existingRec.row, conflictSet);
                    upsertRecordStmt.run(
                      tableName,
                      existingRec.rowId,
                      existingRec.rowOrder,
                      serializeRow(existingRec.row)
                    );
                    resultRows.push(cloneValue(existingRec.row));
                    continue;
                  }
                  const replacement = applyColumnDefaults(
                    table,
                    rawItem,
                    () => Number(existingRec.row.id) || nextSequence(tableName)
                  );
                  if (replacement.id === undefined && existingRec.row.id !== undefined) {
                    replacement.id = existingRec.row.id;
                  }
                  existingRec.row = replacement;
                  upsertRecordStmt.run(
                    tableName,
                    existingRec.rowId,
                    existingRec.rowOrder,
                    serializeRow(replacement)
                  );
                  resultRows.push(cloneValue(replacement));
                } else {
                  const candidate = applyColumnDefaults(table, rawItem, nextSequence);
                  const rowId = getRowPrimaryId(table, candidate);
                  const rowOrder = nextSequence(`__order:${tableName}`);
                  upsertRecordStmt.run(
                    tableName,
                    rowId,
                    rowOrder,
                    serializeRow(candidate)
                  );
                  existingRecords.push({ rowId, rowOrder, row: candidate });
                  resultRows.push(cloneValue(candidate));
                }
              }

              return resultRows;
            });

          const chain = {
            onConflictDoNothing: (opts?: { target?: unknown }) => {
              conflictMode = 'nothing';
              conflictTarget = opts?.target;
              return chain;
            },
            onConflictDoUpdate: (opts: { target: unknown; set: Row }) => {
              conflictMode = 'update';
              conflictTarget = opts.target;
              conflictSet = opts.set;
              return chain;
            },
            returning: () => runInsert(),
            then: <TResult1 = Row[], TResult2 = never>(
              onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
            ) => runInsert().then(onfulfilled, onrejected),
          };

          return chain;
        },
      };
    },

    update: (table: Table) => {
      const tableName = getTableName(table);
      const sqlToJs = getSqlNameToJsKeyMap(table);
      return {
        set: (patch: Row) => {
          let whereExpr: unknown = undefined;

          const runUpdate = async () =>
            withWriteLock(() => {
              const records = loadTableRecords(tableName);
              const updated: Row[] = [];
              for (const rec of records) {
                if (matchesWhere(rec.row, whereExpr, sqlToJs)) {
                  applyPatch(rec.row, patch);
                  upsertRecordStmt.run(
                    tableName,
                    rec.rowId,
                    rec.rowOrder,
                    serializeRow(rec.row)
                  );
                  updated.push(cloneValue(rec.row));
                }
              }
              return updated;
            });

          const chain = {
            where: (expr: unknown) => {
              whereExpr = expr;
              return chain;
            },
            returning: () => runUpdate(),
            then: <TResult1 = Row[], TResult2 = never>(
              onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
            ) => runUpdate().then(onfulfilled, onrejected),
          };

          return chain;
        },
      };
    },

    delete: (table: Table) => {
      const tableName = getTableName(table);
      const sqlToJs = getSqlNameToJsKeyMap(table);
      let whereExpr: unknown = undefined;

      const runDelete = async () =>
        withWriteLock(() => {
          const records = loadTableRecords(tableName);
          const deleted: Row[] = [];
          for (const rec of records) {
            if (matchesWhere(rec.row, whereExpr, sqlToJs)) {
              deleteRecordStmt.run(tableName, rec.rowId);
              deleted.push(cloneValue(rec.row));
            }
          }
          cascadeDeleteChildren(tableName, deleted);
          return deleted;
        });

      const chain = {
        where: (expr: unknown) => {
          whereExpr = expr;
          return chain;
        },
        returning: () => runDelete(),
        then: <TResult1 = Row[], TResult2 = never>(
          onfulfilled?: ((value: Row[]) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
        ) => runDelete().then(onfulfilled, onrejected),
      };

      return chain;
    },
  };

  return {
    db: db as unknown as ReturnType<typeof import('./mockDb.ts').createInMemoryDb>,
    dbPath,
  };
}
