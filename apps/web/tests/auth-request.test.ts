import { describe, expect, it } from 'vitest';
import { withAuthTimeout } from '../src/lib/auth-request';

describe('withAuthTimeout', () => {
  it('returns a successful auth response', async () => {
    await expect(withAuthTimeout(Promise.resolve({ data: 'ok' }), 100)).resolves.toEqual({ data: 'ok' });
  });

  it('preserves errors from the auth client', async () => {
    const failure = new Error('network unavailable');
    await expect(withAuthTimeout(Promise.reject(failure), 100)).rejects.toBe(failure);
  });

  it('rejects a request that does not settle and allows the form to stop loading', async () => {
    await expect(withAuthTimeout(new Promise(() => {}), 5)).rejects.toThrow(
      'The authentication request timed out',
    );
  });
});
