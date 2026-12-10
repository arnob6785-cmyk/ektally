import {
  getTableColumns,
  getTableName,
  is,
  SQL,
  type Table,
} from 'drizzle-orm';

type Row = Record<string, unknown>;

declare global {
  var _ektallyMockTables: Map<string, Row[]> | undefined;
  var _ektallyMockSeq: Map<string, number> | undefined;
}

const mockTables = (global._ektallyMockTables ??= new Map<string, Row[]>());
const mockSeq = (global._ektallyMockSeq ??= new Map<string, number>());

function getRows(tableName: string): Row[] {
  let list = mockTables.get(tableName);
  if (!list) {
    list = [];
    mockTables.set(tableName, list);
  }
  return list;
}

function nextSerial(tableName: string): number {
  const next = (mockSeq.get(tableName) ?? 0) + 1;
  mockSeq.set(tableName, next);
  return next;
}

export function cloneValue<T>(val: T): T {
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  if (Array.isArray(val)) return val.map(cloneValue) as unknown as T;
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = cloneValue(v);
    }
    return out as T;
  }
  return val;
}

export function getSqlNameToJsKeyMap(table: Table): Map<string, string> {
  const map = new Map<string, string>();
  const cols = getTableColumns(table);
  for (const [jsKey, col] of Object.entries(cols)) {
    map.set(col.name, jsKey);
    map.set(jsKey, jsKey);
  }
  return map;
}

export function applyColumnDefaults(
  table: Table,
  input: Row,
  allocSerial: (tableName: string) => number = nextSerial
): Row {
  const tableName = getTableName(table);
  const cols = getTableColumns(table);
  const row: Row = {};
  for (const [jsKey, col] of Object.entries(cols)) {
    const provided = input[jsKey];
    if (provided !== undefined) {
      row[jsKey] = cloneValue(provided);
      continue;
    }
    if (col.primary && col.dataType === 'number' && col.hasDefault) {
      row[jsKey] = allocSerial(tableName);
      continue;
    }
    if (col.hasDefault) {
      if (col.dataType === 'date') {
        row[jsKey] = new Date();
      } else if (col.default !== undefined && !is(col.default, SQL)) {
        row[jsKey] = cloneValue(col.default);
      } else {
        row[jsKey] = undefined;
      }
    }
  }
  return row;
}

export function extractEqConditions(expr: unknown, sqlToJs: Map<string, string>): Array<{ jsKey: string; value: unknown }> {
  if (!expr || !is(expr, SQL)) return [];
  const chunks = (expr as { queryChunks?: unknown[] }).queryChunks || [];
  const nested: Array<{ jsKey: string; value: unknown }> = [];

  // Check if chunks represent a direct `col = param` expression
  let colName: string | null = null;
  let hasParam = false;
  let paramVal: unknown = undefined;

  for (const chunk of chunks) {
    if (is(chunk, SQL)) {
      nested.push(...extractEqConditions(chunk, sqlToJs));
    } else if (chunk && typeof chunk === 'object') {
      const ctorName = (chunk as { constructor?: { name?: string } }).constructor?.name || '';
      if ('name' in chunk && 'table' in chunk && typeof (chunk as { name?: unknown }).name === 'string') {
        colName = (chunk as { name: string }).name;
      } else if (ctorName === 'Param' || ('value' in chunk && 'encoder' in chunk)) {
        hasParam = true;
        paramVal = (chunk as { value: unknown }).value;
      }
    }
  }

  if (colName && hasParam) {
    const jsKey = sqlToJs.get(colName) || colName;
    nested.push({ jsKey, value: paramVal });
  }

  return nested;
}

export function matchesWhere(row: Row, expr: unknown, sqlToJs: Map<string, string>): boolean {
  if (!expr) return true;
  const conds = extractEqConditions(expr, sqlToJs);
  if (conds.length === 0) return true;
  return conds.every(({ jsKey, value }) => row[jsKey] === value);
}

export function extractOrderBy(orderExprs: unknown[], sqlToJs: Map<string, string>): Array<{ jsKey: string; desc: boolean }> {
  const rules: Array<{ jsKey: string; desc: boolean }> = [];
  for (const expr of orderExprs) {
    if (!expr || !is(expr, SQL)) continue;
    const chunks = (expr as { queryChunks?: unknown[] }).queryChunks || [];
    let colName: string | null = null;
    let isDesc = false;
    for (const chunk of chunks) {
      if (chunk && typeof chunk === 'object') {
        if ('name' in chunk && 'table' in chunk && typeof (chunk as { name?: unknown }).name === 'string') {
          colName = (chunk as { name: string }).name;
        } else if ('value' in chunk) {
          const val = (chunk as { value?: unknown }).value;
          const text = Array.isArray(val) ? val.join('') : String(val || '');
          if (text.toLowerCase().includes('desc')) isDesc = true;
        }
      }
    }
    if (colName) {
      rules.push({ jsKey: sqlToJs.get(colName) || colName, desc: isDesc });
    }
  }
  return rules;
}

export function compareValues(a: unknown, b: unknown): number {
  const va = a instanceof Date ? a.getTime() : a;
  const vb = b instanceof Date ? b.getTime() : b;
  if (va === vb) return 0;
  if (va === undefined || va === null) return -1;
  if (vb === undefined || vb === null) return 1;
  if (typeof va === 'number' && typeof vb === 'number') return va - vb;
  return String(va).localeCompare(String(vb));
}

export function applyPatch(row: Row, patch: Row): void {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (is(v, SQL)) {
      // Handle `loginCount: sql\`LEAST(1000000, ${users.loginCount} + 1)\``
      if (k === 'loginCount') {
        const cur = Number(row[k]) || 0;
        row[k] = Math.min(1000000, cur + 1);
      }
    } else {
      row[k] = cloneValue(v);
    }
  }
}

export function getConflictKeys(table: Table, target: unknown): string[] {
  const cols = getTableColumns(table);
  const sqlToJs = getSqlNameToJsKeyMap(table);
  if (target) {
    const arr = Array.isArray(target) ? target : [target];
    const keys: string[] = [];
    for (const item of arr) {
      if (item && typeof item === 'object' && 'name' in item) {
        const name = String((item as { name: unknown }).name);
        keys.push(sqlToJs.get(name) || name);
      }
    }
    if (keys.length > 0) return keys;
  }
  const uniqueKeys: string[] = [];
  for (const [jsKey, col] of Object.entries(cols)) {
    if (col.primary || col.isUnique) uniqueKeys.push(jsKey);
  }
  return uniqueKeys;
}

export function createInMemoryDb() {
  console.warn('[AI Studio] PostgreSQL not configured — using in-memory database mock (data resets on restart).');

  return {
    execute: async () => ({ rows: [] }),

    select: () => ({
      from: (table: Table) => {
        const tableName = getTableName(table);
        const sqlToJs = getSqlNameToJsKeyMap(table);
        let whereExpr: unknown = undefined;
        let orderExprs: unknown[] = [];
        let limitCount: number | undefined = undefined;

        const runSelect = async () => {
          let rows = getRows(tableName).filter((r) => matchesWhere(r, whereExpr, sqlToJs));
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

          const runInsert = async () => {
            const tableRows = getRows(tableName);
            const resultRows: Row[] = [];
            const conflictKeys = getConflictKeys(table, conflictTarget);

            for (const rawItem of items) {
              const candidate = applyColumnDefaults(table, rawItem);
              const existingIdx =
                conflictKeys.length > 0
                  ? tableRows.findIndex((existing) =>
                      conflictKeys.some(
                        (k) => candidate[k] !== undefined && existing[k] === candidate[k]
                      )
                    )
                  : -1;

              if (existingIdx >= 0) {
                if (conflictMode === 'nothing') {
                  continue;
                }
                if (conflictMode === 'update' && conflictSet) {
                  applyPatch(tableRows[existingIdx], conflictSet);
                  resultRows.push(cloneValue(tableRows[existingIdx]));
                  continue;
                }
                tableRows[existingIdx] = candidate;
                resultRows.push(cloneValue(candidate));
              } else {
                tableRows.push(candidate);
                resultRows.push(cloneValue(candidate));
              }
            }
            return resultRows;
          };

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

          const runUpdate = async () => {
            const tableRows = getRows(tableName);
            const updated: Row[] = [];
            for (const row of tableRows) {
              if (matchesWhere(row, whereExpr, sqlToJs)) {
                applyPatch(row, patch);
                updated.push(cloneValue(row));
              }
            }
            return updated;
          };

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

      const runDelete = async () => {
        const tableRows = getRows(tableName);
        const kept: Row[] = [];
        const deleted: Row[] = [];
        for (const row of tableRows) {
          if (matchesWhere(row, whereExpr, sqlToJs)) {
            deleted.push(cloneValue(row));
          } else {
            kept.push(row);
          }
        }
        mockTables.set(tableName, kept);
        return deleted;
      };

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
}
