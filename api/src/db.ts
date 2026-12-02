/**
 *  db.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 *  The only place that talks to the database. A generated query is checked here
 *  before it runs, and the login it runs as can only read.
 */
import sql from 'mssql';

export const MAX_ROWS = 500;

// Users is deliberately absent: it stores plaintext volunteer PINs.
const ALLOWED_TABLES = [
  'Buildings',
  'Categories',
  'Items',
  'Residents',
  'Tracking',
  'TransactionItems',
  'Transactions',
  'TransactionTypes',
  'Units',
];

export class SqlRejected extends Error {}
export class DatabaseAsleep extends Error {}

type Cell = string | number;

export interface QueryResult {
  columns: string[];
  rows: Cell[][];
  truncated: boolean;
}

// ─── Connection ───────────────────────────────────────────────────────────────

let pool: Promise<sql.ConnectionPool> | null = null;

// One pool for the host's lifetime. A failed connect is forgotten so the next
// question wakes a paused Azure SQL, instead of failing until the host recycles.
function getPool(): Promise<sql.ConnectionPool> {
  if (pool) return pool;

  // Read here, not at module load: dotenv runs after this module is evaluated.
  const connectionString = process.env.DATABASE_CONNECTION_STRING_ASK_DATA;
  if (!connectionString) {
    return Promise.reject(new Error('No connection string is configured.'));
  }

  const created = new sql.ConnectionPool(connectionString);
  // Without a listener, a later pool error would crash the host.
  created.on('error', () => {});
  const connecting: Promise<sql.ConnectionPool> = created
    .connect()
    .catch((error) => {
      if (pool === connecting) pool = null;
      // A wrong password won't fix itself by waiting.
      if (/Login failed/i.test(error?.message)) throw error;
      throw new DatabaseAsleep('The database is not answering.', {
        cause: error,
      });
    });
  pool = connecting;
  return connecting;
}

// A real round trip on every call, so a database that pauses later is noticed.
export async function checkConnection(): Promise<void> {
  const pool = await getPool();
  try {
    await pool.request().query('SELECT 1');
  } catch (error) {
    throw new DatabaseAsleep('The database is not answering.', { cause: error });
  }
}

// ─── Schema ───────────────────────────────────────────────────────────────────

interface ColumnRow {
  TABLE_NAME: string;
  COLUMN_NAME: string;
  DATA_TYPE: string;
}

let schema: string | null = null;

// One line per table, such as "Items(id int, name nvarchar)". Read once and kept
// for the host's lifetime, because it is the same for every question.
export async function getSchema(): Promise<string> {
  if (schema) return schema;

  const names = ALLOWED_TABLES.map((table) => `'${table}'`).join(',');
  const pool = await getPool();
  const { recordset } = await pool.request().query<ColumnRow>(
    `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME IN (${names})
      ORDER BY TABLE_NAME, ORDINAL_POSITION`,
  );

  const columnsByTable = new Map<string, string[]>();
  for (const { TABLE_NAME, COLUMN_NAME, DATA_TYPE } of recordset) {
    const columns = columnsByTable.get(TABLE_NAME) ?? [];
    columns.push(`${COLUMN_NAME} ${DATA_TYPE}`);
    columnsByTable.set(TABLE_NAME, columns);
  }

  schema = [...columnsByTable]
    .map(([table, columns]) => `${table}(${columns.join(', ')})`)
    .join('\n');
  return schema;
}

// ─── Validation ───────────────────────────────────────────────────────────────

const BANNED =
  /--|\/\*|\b(INSERT|UPDATE|DELETE|MERGE|INTO|WAITFOR|OPENROWSET|OPENQUERY|OPENDATASOURCE|EXEC|EXECUTE|GRANT|REVOKE|SHUTDOWN|WHILE|DECLARE|BEGIN|GOTO|CREATE|ALTER|DROP|TRUNCATE|DBCC|KILL|xp_\w+|sp_\w+)\b/i;
const TABLE_REF =
  /\b(?:FROM|JOIN|APPLY)\s+((?:\[[^\]]+\]|"[^"]+"|\w+)(?:\s*\.\s*(?:\[[^\]]+\]|"[^"]+"|\w+))*)/gi;
const CTE_NAME = /(?:\bWITH|,)\s*(\[[^\]]+\]|\w+)\s+AS\s*\(/gi;
const FROM_CLAUSE =
  /\bFROM\b(.*?)(?=\b(?:WHERE|GROUP|ORDER|HAVING|UNION|EXCEPT|INTERSECT)\b|$)/gis;
const ROW_LIMIT = /^(?:ALL\s+|DISTINCT\s+)?TOP\s+(\d+)\b(?!\s*PERCENT\b)/i;

const unbracket = (name: string): string =>
  name.trim().replace(/^[["]|["\]]$/g, '');

function reject(reason: string): never {
  throw new SqlRejected(reason);
}

function checkTableReferences(statement: string): void {
  const allowed = new Set(ALLOWED_TABLES.map((table) => table.toLowerCase()));
  // Where each CTE is declared. A CTE only exists for text after that point.
  const ctes = new Map<string, number>();
  for (const { 1: name, index } of statement.matchAll(CTE_NAME)) {
    ctes.set(unbracket(name).toLowerCase(), index);
  }

  for (const { 1: reference, index } of statement.matchAll(TABLE_REF)) {
    const parts = reference.split('.').map(unbracket);
    if (parts.length > 2) reject(`"${reference}" reaches another database.`);
    if (parts.length === 2 && parts[0].toLowerCase() !== 'dbo') {
      reject(`"${reference}" is outside the dbo schema.`);
    }

    const table = parts[parts.length - 1];
    // A CTE only stands in for an unqualified name. dbo.Users is the real table.
    const declaredAt = ctes.get(table.toLowerCase());
    const isCte =
      parts.length === 1 && declaredAt !== undefined && declaredAt < index;
    if (!allowed.has(table.toLowerCase()) && !isCte) {
      reject(`Table "${table}" is off limits.`);
    }
  }
}

// Each bracket level's own text, innermost first and the whole statement last.
// Strings and quoted names are emptied, so nothing inside one is read as syntax.
function levels(statement: string): string[] {
  let text = statement
    .replace(/'(?:[^']|'')*'|\[[^\]]*\]|"[^"]*"/g, (quoted) =>
      quoted[0] === "'" ? "''" : '[]',
    )
    .replace(/\bTOP\s*\(\s*(\d+)\s*\)/gi, 'TOP $1');
  const found: string[] = [];
  for (let previous = ''; text !== previous;) {
    previous = text;
    text = text.replace(/\(([^()]*)\)/g, (_, inside: string) => {
      found.push(inside);
      return ' # ';
    });
  }
  return [...found, text];
}

// A comma join slips its second table past TABLE_REF, and a query without TOP
// loads every row into memory before the cut to MAX_ROWS.
function checkShape(statement: string): void {
  const all = levels(statement);
  for (const level of all) {
    for (const [, clause] of level.matchAll(FROM_CLAUSE)) {
      if (clause.includes(',')) reject('Join tables with JOIN, not commas.');
    }
  }

  for (const select of all[all.length - 1].split(/\bSELECT\b/i).slice(1)) {
    const top = ROW_LIMIT.exec(select.trim());
    if (!top || Number(top[1]) > MAX_ROWS + 1) {
      reject(`The query needs TOP (${MAX_ROWS + 1}).`);
    }
  }
}

// Allowlist, not blocklist: anything not proven safe is refused. Throws
// SqlRejected with a reason worth showing the user.
export function validateSql(generated: string): string {
  const statement = generated.trim().replace(/;+\s*$/, '');

  if (!statement) reject('No query was generated.');
  if (statement.includes(';')) reject('Only one statement is allowed.');
  if (!/^(SELECT|WITH)\b/i.test(statement)) {
    reject('Only read-only SELECT queries are allowed.');
  }

  const banned = BANNED.exec(statement);
  if (banned) reject(`"${banned[0]}" is not allowed.`);

  checkTableReferences(statement);
  checkShape(statement);
  return statement;
}

// ─── Query ────────────────────────────────────────────────────────────────────

interface Column {
  name: string;
  type: unknown;
}

// Values go straight into a table cell or a CSV. A date stays a plain day, a time
// stays as stored, and a timestamp shows in Seattle time, dropping the clock at midnight.
function formatCell(value: unknown, type: unknown): Cell {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return value;
  // mssql returns bigint as a string.
  if (type === sql.BigInt) return Number(value);
  if (!(value instanceof Date)) return String(value);
  if (type === sql.Date) return value.toISOString().slice(0, 10);
  if (type === sql.Time) return value.toISOString().slice(11, 16);

  const local = value
    .toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' })
    .slice(0, 16);
  return local.endsWith('00:00') ? local.slice(0, 10) : local;
}

/** Runs a statement that validateSql has already accepted. */
export async function runQuery(statement: string): Promise<QueryResult> {
  const pool = await getPool();
  const request = pool.request();
  // Rows as arrays, so two columns with the same name both come back.
  request.arrayRowMode = true;
  const result = await request.query(statement);
  const columns =
    (result as unknown as { columns?: Column[][] }).columns?.[0] ?? [];
  const rows = (result.recordset ?? []) as unknown as unknown[][];

  return {
    columns: columns.map((column) => column.name),
    rows: rows
      .slice(0, MAX_ROWS)
      .map((row) =>
        row.map((value, index) => formatCell(value, columns[index]?.type)),
      ),
    truncated: rows.length > MAX_ROWS,
  };
}
