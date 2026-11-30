/**
 *  askDataService.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import { ENDPOINTS, SETTINGS } from '../types/constants';
import { AskDataAnswer } from '../types/interfaces';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

// Not apiRequest: that retries 5xx twenty times for the SQL spin-up path and
// unwraps DAB's { value } envelope, neither of which applies to a Function.
// A dropped connection, a non-JSON 5xx or { waking: true } means something is
// still waking up, so ask again on the same schedule as the app's spin-up dialog.
export async function askData(
  question: string,
  onWaiting?: (attempt: number) => void,
): Promise<AskDataAnswer> {
  for (let attempt = 1; ; attempt++) {
    let response: Response | null = null;
    let body = null;
    try {
      response = await fetch(ENDPOINTS.ASK_DATA, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      body = await response.json().catch(() => null);
    } catch {
      // No response.
    }

    const sleeping =
      !response || body?.waking || (response.status >= 500 && !body);
    if (!sleeping) {
      if (!response!.ok) {
        // The rejected query comes back so the user can see what was refused.
        throw new Error(
          [body?.error ?? 'Could not reach the assistant.', body?.sql]
            .filter(Boolean)
            .join('\n\n'),
        );
      }
      if (!Array.isArray(body?.columns) || !Array.isArray(body?.rows)) {
        throw new Error('Could not read the answer. Try again.');
      }
      return body as AskDataAnswer;
    }

    if (attempt >= SETTINGS.database_retry_attempts) {
      throw new Error(
        response
          ? (body?.error ?? 'Could not reach the assistant.')
          : 'Could not connect. Refresh the page and try again.',
      );
    }
    onWaiting?.(attempt);
    await wait(SETTINGS.database_retry_delay);
  }
}
