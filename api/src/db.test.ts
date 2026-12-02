/**
 *  db.test.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
// @vitest-environment node
import { expect, test } from 'vitest';
import { validateSql } from './db.js';

test.each([
  'SELECT COUNT(*) AS n FROM Items',
  'SELECT TOP (5000) name FROM Items',
])('rejects %s', (query) => {
  expect(() => validateSql(query)).toThrow();
});

test.each([
  "SELECT TOP (501) name FROM Items WHERE name <> 'a, b'",
  'WITH c AS (SELECT id FROM Items) SELECT TOP (501) COUNT(*) AS n FROM c',
  'SELECT TOP (501) i.name, COUNT(*) AS n FROM Transactions c JOIN Transactions t ON COALESCE(t.parent_transaction_id, t.id) = c.id JOIN TransactionItems ti ON ti.transaction_id = t.id JOIN Items i ON i.id = ti.item_id GROUP BY i.name ORDER BY n DESC',
])('accepts %s', (query) => {
  expect(validateSql(query)).toBe(query);
});
