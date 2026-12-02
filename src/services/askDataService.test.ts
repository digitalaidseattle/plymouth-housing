/**
 *  askDataService.test.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { askData } from './askDataService';
import { SETTINGS } from '../types/constants';

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? 'bad gateway' : JSON.stringify(body), {
    status,
  });
const answer = { columns: ['n'], rows: [[1]] };
const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('askData', () => {
  test('retries a network error, then answers', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(reply(200, answer));
    const onWaiting = vi.fn();

    const result = askData('q', onWaiting);
    await vi.advanceTimersByTimeAsync(SETTINGS.database_retry_delay);

    expect(await result).toEqual(answer);
    expect(onWaiting).toHaveBeenCalledWith(1);
  });

  test('retries when the server says it is waking', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(503, { error: 'waking', waking: true }))
      .mockResolvedValueOnce(reply(200, answer));

    const result = askData('q');
    await vi.advanceTimersByTimeAsync(SETTINGS.database_retry_delay);

    expect(await result).toEqual(answer);
  });

  test.each([
    [502, { error: 'Could not answer that one.' }],
    [400, { error: 'Too long.' }],
  ])('does not retry a JSON %i', async (status, body) => {
    fetchMock.mockResolvedValue(reply(status, body));

    await expect(askData('q')).rejects.toThrow(body.error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('does not retry a 5xx that is not JSON', async () => {
    fetchMock.mockResolvedValue(reply(504));

    await expect(askData('q')).rejects.toThrow(
      'Could not reach the assistant.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('gives up after the last attempt', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = askData('q');
    const failed = expect(result).rejects.toThrow(
      'Could not connect. Refresh the page and try again.',
    );
    await vi.advanceTimersByTimeAsync(
      SETTINGS.database_retry_delay * SETTINGS.database_retry_attempts,
    );
    await failed;
    expect(fetchMock).toHaveBeenCalledTimes(SETTINGS.database_retry_attempts);
  });

  test('rejects a 200 that is not an answer', async () => {
    fetchMock.mockResolvedValue(reply(200, { hello: 'world' }));

    await expect(askData('q')).rejects.toThrow(
      'Could not read the answer. Try again.',
    );
  });
});
