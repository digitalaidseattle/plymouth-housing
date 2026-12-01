/**
 *  askData.test.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
// @vitest-environment node
import { expect, test, vi } from 'vitest';

const handlers = vi.hoisted(() => ({}) as Record<string, any>);
const generateContent = vi.hoisted(() => vi.fn());
const database = vi.hoisted(() => ({
  asleep: true,
  wrongPassword: false,
}));

vi.mock('@azure/functions', () => ({
  app: { http: (name: string, options: any) => (handlers[name] = options.handler) },
}));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  ThinkingLevel: { LOW: 'LOW' },
  Type: { OBJECT: 'OBJECT', STRING: 'STRING' },
}));
vi.mock('mssql', () => ({
  default: {
    ConnectionPool: class {
      on = () => this;
      connect = () =>
        database.wrongPassword
          ? Promise.reject(new Error("Login failed for user 'analytics_reader'."))
          : database.asleep
            ? Promise.reject(new Error('asleep'))
            : Promise.resolve(this);
      request = () => ({
        query: () =>
          database.asleep
            ? Promise.reject(new Error('asleep'))
            : Promise.resolve({
                recordset: [
                  { TABLE_NAME: 'Items', COLUMN_NAME: 'id', DATA_TYPE: 'int' },
                ],
              }),
      });
    },
  },
}));

const ask = async () => {
  process.env.GEMINI_API_KEY = 'key';
  process.env.DATABASE_CONNECTION_STRING_ASK_DATA = 'Server=x';
  await import('./askData.js');

  const principal = Buffer.from(
    JSON.stringify({ userId: 'u1', userRoles: ['admin'] }),
  ).toString('base64');
  const request = {
    headers: new Headers({ 'x-ms-client-principal': principal }),
    json: async () => ({ question: 'How many items?' }),
  };
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };

  return { response: await handlers.askData(request, context), context };
};

test('a sleeping database answers 503 waking and never reaches Gemini', async () => {
  database.asleep = true;
  const { response, context } = await ask();

  expect(response.status).toBe(503);
  expect(response.jsonBody.waking).toBe(true);
  expect(generateContent).not.toHaveBeenCalled();
  expect(context.error).not.toHaveBeenCalled();
});

test('a database that pauses after a cached schema still answers 503 waking', async () => {
  database.asleep = false;
  generateContent.mockResolvedValue({
    text: JSON.stringify({ sql: 'SELECT 1 AS n', display: 'number', title: 'One' }),
  });
  expect((await ask()).response.status).toBe(200);
  expect(generateContent).toHaveBeenCalledTimes(1);

  database.asleep = true;
  const { response } = await ask();

  expect(response.status).toBe(503);
  expect(response.jsonBody.waking).toBe(true);
  expect(generateContent).toHaveBeenCalledTimes(1);
});

test('a dropped connection to Gemini moves on to the next model', async () => {
  database.asleep = false;
  generateContent
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValueOnce({
      text: JSON.stringify({ sql: 'SELECT 1 AS n', display: 'number', title: 'One' }),
    });

  expect((await ask()).response.status).toBe(200);
});

test('a wrong database password is not reported as the database waking', async () => {
  vi.resetModules();
  database.wrongPassword = true;
  const { response } = await ask();

  expect(response.status).toBe(500);
  expect(response.jsonBody.waking).toBeUndefined();
  database.wrongPassword = false;
});
