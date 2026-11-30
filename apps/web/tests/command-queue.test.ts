import { describe, expect, it } from 'vitest';
import { canCancelQueuedCommand, shouldExpireQueuedCommand } from '../src/lib/command-queue';

describe('command queue safety rules', () => {
  it('only allows cancellation before an agent claims the command', () => {
    expect(canCancelQueuedCommand('pending')).toBe(true);
    for (const status of ['claimed', 'running', 'completed', 'failed', 'cancelled', 'expired'] as const) {
      expect(canCancelQueuedCommand(status)).toBe(false);
    }
  });

  it('expires stale queued or not-yet-started claimed work but never interrupts running work', () => {
    const now = Date.parse('2026-11-27T00:00:00Z');
    const old = '2026-11-26T23:59:59Z';
    expect(shouldExpireQueuedCommand('pending', old, now)).toBe(true);
    expect(shouldExpireQueuedCommand('pending', '2026-11-27T00:00:01Z', now)).toBe(false);
    expect(shouldExpireQueuedCommand('claimed', old, now)).toBe(true);
    expect(shouldExpireQueuedCommand('claimed', old, now, true)).toBe(false);
    expect(shouldExpireQueuedCommand('pending', 'not-a-date', now)).toBe(false);
  });
});
