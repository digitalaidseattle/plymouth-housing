/**
 *  askData.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 *  One question in, one answer out. The model writes a query, db.ts checks it
 *  and runs it, and only the rows come back to the browser.
 */
import { resolve } from 'path';
import {
  app,
  HttpRequest,
  HttpResponseInit,
  InvocationContext,
} from '@azure/functions';
import { config } from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import sql from 'mssql';
import {
  checkConnection,
  getSchema,
  runQuery,
  validateSql,
  MAX_ROWS,
  SqlRejected,
  DatabaseAsleep,
} from '../db.js';

// Secrets live in the repo root .env, same as Vite and DAB. The host runs
// from api/, the SWA CLI sometimes from the repo root, so try both.
config({ path: resolve(process.cwd(), '../.env') });
config({ path: resolve(process.cwd(), '.env') });

// Tried in order. Google takes whole models offline with a 503 for stretches at a
// time, and which one is down moves around, so one name alone is not dependable.
const MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const MODEL_ROUNDS = 2;
const MODEL_RETRY_MS = 500;
// Google's minimum is 10s. A model that is down can otherwise hang for a minute.
const MODEL_TIMEOUT_MS = 15_000;
const QUERY_ATTEMPTS = 2;
const MAX_QUESTION_LENGTH = 500;
const RATE_LIMIT = 40;
const RATE_WINDOW_MS = 60 * 60 * 1000;

interface AskDataRequest {
  question?: string;
}

interface QueryPlan {
  sql: string;
  display: 'number' | 'bar' | 'table';
  title: string;
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sql: { type: Type.STRING },
    display: { type: Type.STRING, enum: ['number', 'bar', 'table'] },
    title: { type: Type.STRING },
  },
  required: ['sql', 'display', 'title'],
};

// ─── Guards ───────────────────────────────────────────────────────────────────

// SWA injects this header after authenticating; a browser cannot set it.
function adminId(request: HttpRequest): string | null {
  const header = request.headers.get('x-ms-client-principal');
  if (!header) return null;

  try {
    const principal = JSON.parse(Buffer.from(header, 'base64').toString());
    const roles: unknown = principal?.userRoles;
    if (!Array.isArray(roles) || !roles.includes('admin')) return null;
    return String(principal.userId ?? 'unknown');
  } catch {
    return null;
  }
}

// Held in memory, so the count is per host instance and resets when the host
// recycles. It is a brake on a runaway page, not an accounting limit.
const recentCalls = new Map<string, number[]>();

/** How many questions this one makes in the window, or null when over the limit. */
function countQuestion(userId: string): number | null {
  const now = Date.now();
  const calls = (recentCalls.get(userId) ?? []).filter(
    (at) => now - at < RATE_WINDOW_MS,
  );
  if (calls.length >= RATE_LIMIT) return null;

  recentCalls.set(userId, [...calls, now]);
  return calls.length + 1;
}

/** Why this question cannot be asked, or null if it can. */
function questionProblem(question: string): string | null {
  if (!question) return 'Ask a question first.';
  if (question.length > MAX_QUESTION_LENGTH)
    return 'That question is too long.';
  return null;
}

// ─── The model ────────────────────────────────────────────────────────────────

// The host runs in UTC, so a question asked in the evening would be told it is
// already tomorrow. en-CA formats as YYYY-MM-DD.
const seattleToday = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
  }).format(new Date());

const instructions = (schema: string, today: string): string =>
  `You write T-SQL for a housing charity inventory database (Azure SQL) and nothing else.

Tables:
${schema}

Rules about the data:
- Transactions.transaction_type: 1 CHECKOUT, 2 RESTOCK, 3 CORRECTION, 4 CHECKOUT_EDIT.
- A type 4 row edits an earlier checkout and points at it through parent_transaction_id.
  Its quantities are the change, so they are often negative, and filtering to type 1 alone
  counts items an edit took back off. A checkout keeps the date of its type 1 row and its
  edits count against that date whenever they were made, so reach the item lines this way
  and filter, count and group on c:
    FROM Transactions c
    JOIN Transactions t ON COALESCE(t.parent_transaction_id, t.id) = c.id
    JOIN TransactionItems ti ON ti.transaction_id = t.id
    WHERE c.transaction_type = 1
- TransactionItems.quantity is how many units moved. Items.quantity is stock on hand,
  and stock at or below Items.threshold is low.
- Transactions.building_id is never filled in, so joining on it returns nothing. A
  transaction's building comes from its resident instead:
    JOIN Residents r ON r.id = c.resident_id
    JOIN Units u ON u.id = r.unit_id
    JOIN Buildings b ON b.id = u.building_id
- Every datetime column is stored in UTC, but the charity works in Seattle time, so
  convert before comparing a date:
  transaction_date AT TIME ZONE 'UTC' AT TIME ZONE 'Pacific Standard Time'.
  That handles daylight saving on its own. Without it an evening checkout counts as the
  next day.
- When you return a day, week or month, CAST the converted value AS date. When you return
  a time, return the column as stored, in UTC. The app shows it in Seattle time.
- Today is ${today} in Seattle. Turn phrases like "this week" into explicit dates. A week
  is the last 7 days including today unless the question says otherwise.

Rules about the query:
- One SELECT statement. No semicolons, no comments, no temp tables, no writes.
- Always include TOP (${MAX_ROWS + 1}), in each SELECT of a UNION too.
- Give every computed column a readable alias, because the alias becomes the column header.
- When the answer is one or a few figures, return exactly one row. A window function
  like PERCENTILE_CONT ... OVER () repeats on every row, so wrap it in SELECT DISTINCT.

Pick a display:
- "number" when the answer is a single figure. Return exactly one row and one column.
- "bar" for a ranking or a breakdown. Exactly two columns: the label, then the number,
  sorted, at most 15 rows.
- "table" for anything else.

Write "title" as a short heading. Never state a figure yourself, the query produces it.`;

// 429, 503, 504 or a dropped connection mean the model is busy, not that the question is wrong.
const modelBusy = (error: unknown): boolean => {
  const status = (error as { status?: number })?.status;
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    (error instanceof TypeError && error.message === 'fetch failed')
  );
};

// Each question stands alone. Moves to the next model only while one is busy.
async function planQuery(
  apiKey: string,
  schema: string,
  question: string,
): Promise<{ plan: QueryPlan; totalTokens: number; model: string }> {
  const client = new GoogleGenAI({ apiKey });
  const generationConfig = {
    systemInstruction: instructions(schema, seattleToday()),
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
    // Low thinking keeps answers to a few seconds instead of up to 30.
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    httpOptions: { timeout: MODEL_TIMEOUT_MS },
  };

  let busy: unknown;
  for (let round = 0; round < MODEL_ROUNDS; round++) {
    for (const model of MODELS) {
      try {
        const response = await client.models.generateContent({
          model,
          contents: question,
          config: generationConfig,
        });
        const answered = JSON.parse(response.text ?? '{}');
        return {
          plan: {
            sql: String(answered.sql ?? ''),
            display: answered.display ?? 'table',
            title: answered.title ?? 'Result',
          },
          totalTokens: response.usageMetadata?.totalTokenCount ?? 0,
          model,
        };
      } catch (error) {
        // A bad question fails the same way on every model, so only a busy one
        // is worth moving on from.
        if (!modelBusy(error)) throw error;
        busy = error;
        await new Promise((wake) => setTimeout(wake, MODEL_RETRY_MS));
      }
    }
  }
  throw busy;
}

// A query the checker or the database refused, which the model can often fix.
const queryRefused = (error: unknown): error is Error =>
  error instanceof SqlRejected || error instanceof sql.RequestError;

// Quoted values are blanked, so no row data in a database error reaches Gemini.
const retryPrompt = (question: string, failed: string, error: Error): string =>
  `${question}

Your last query failed:
${failed}
Reason: ${error.message.replace(/'[^']*'/g, "'?'")}
Write a corrected query.`;

// ─── Handler ──────────────────────────────────────────────────────────────────

const fail = (
  status: number,
  error: string,
  sql?: string,
): HttpResponseInit => ({ status, jsonBody: { error, sql } });

const askData = async (
  request: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> => {
  const userId = adminId(request);
  if (!userId) return fail(403, 'Admins only.');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    context.error('GEMINI_API_KEY is not set');
    return fail(500, 'Ask the data is not configured.');
  }

  const body = (await request.json().catch(() => ({}))) as AskDataRequest;
  const question =
    typeof body?.question === 'string' ? body.question.trim() : '';
  const problem = questionProblem(question);
  if (problem) return fail(400, problem);

  // Wake the database first, so a sleeping one costs no question and no Gemini call.
  let schema: string;
  try {
    await checkConnection();
    schema = await getSchema();
  } catch (error) {
    if (error instanceof DatabaseAsleep) {
      context.warn('Database not answering', error.cause);
      return {
        status: 503,
        jsonBody: {
          error: 'The database is starting up. Try again in a moment.',
          waking: true,
        },
      };
    }
    context.error('AskData connection failed', error);
    return fail(500, 'Ask the data is not configured.');
  }
  if (!schema) {
    context.error('The Ask the Data login can see no tables');
    return fail(500, 'Ask the data is not configured.');
  }

  const questionsUsed = countQuestion(userId);
  if (questionsUsed === null) {
    return fail(429, 'Too many questions this hour. Try again later.');
  }

  const startedAt = Date.now();
  let generated = '';

  try {
    let prompt = question;
    let totalTokens = 0;
    for (let attempt = 1; ; attempt++) {
      const planned = await planQuery(apiKey, schema, prompt);
      const { plan, model } = planned;
      totalTokens += planned.totalTokens;
      generated = plan.sql;

      try {
        const statement = validateSql(generated);
        const result = await runQuery(statement);

        context.log('AskData_Query', {
          display: plan.display,
          rowCount: result.rows.length,
          durationMs: Date.now() - startedAt,
          totalTokens,
          model,
          attempt,
        });

        return {
          status: 200,
          jsonBody: {
            ...plan,
            sql: statement,
            model,
            totalTokens,
            questionsUsed,
            questionLimit: RATE_LIMIT,
            ...result,
          },
        };
      } catch (error) {
        if (attempt === QUERY_ATTEMPTS || !queryRefused(error)) throw error;
        context.warn('AskData query refused, asking again', error);
        prompt = retryPrompt(question, generated, error);
      }
    }
  } catch (error) {
    context.error('AskData failed', error);
    // The rejected query goes back too, so the user can see what was refused.
    if (error instanceof SqlRejected) {
      return fail(400, error.message, generated);
    }
    if (modelBusy(error)) {
      return fail(503, 'The assistant is busy. Ask again in a moment.');
    }
    return fail(
      502,
      'Could not answer that one. Try rewording the question.',
      generated,
    );
  }
};

app.http('askData', {
  methods: ['POST'],
  authLevel: 'function',
  route: 'ask-data',
  handler: askData,
});
