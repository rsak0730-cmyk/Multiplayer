import { describe, expect, it } from 'vitest';
import { canAcceptAgentResult, isSameAgentResult } from '../src/lib/agent-command-result';

describe('agent command acknowledgements', () => {
  it('accepts a completed or failed result only after claim', () => {
    expect(canAcceptAgentResult({ current: 'claimed', commandNodeId: 'node-a', reportingNodeId: 'node-a', reported: 'completed' })).toBe(true);
    expect(canAcceptAgentResult({ current: 'running', commandNodeId: 'node-a', reportingNodeId: 'node-a', reported: 'failed' })).toBe(true);
  });

  it('rejects a result reported by a different node', () => {
    expect(canAcceptAgentResult({
      current: 'claimed', commandNodeId: 'node-b', reportingNodeId: 'node-a', reported: 'failed',
    })).toBe(false);
  });

  it('only acknowledges an identical terminal result as an idempotent retry', () => {
    const stored = { storedStatus: 'completed', storedResult: { bytes: 10, ok: true }, storedError: null };
    expect(isSameAgentResult({ ...stored, reportedStatus: 'completed', reportedResult: { ok: true, bytes: 10 } })).toBe(true);
    expect(isSameAgentResult({ ...stored, reportedStatus: 'completed', reportedResult: { ok: false } })).toBe(false);
    expect(isSameAgentResult({ ...stored, reportedStatus: 'failed', reportedResult: {}, reportedError: 'different' })).toBe(false);
    expect(isSameAgentResult({ storedStatus: 'failed', storedResult: {}, storedError: 'boom', reportedStatus: 'failed', reportedResult: {}, reportedError: 'other' })).toBe(false);
  });

  it('rejects results for pending, already completed, failed, or cancelled commands', () => {
    for (const status of ['pending', 'completed', 'failed', 'cancelled'] as const) {
      expect(canAcceptAgentResult({ current: status, commandNodeId: 'node-a', reportingNodeId: 'node-a', reported: 'completed' })).toBe(false);
      expect(canAcceptAgentResult({ current: status, commandNodeId: 'node-a', reportingNodeId: 'node-a', reported: 'failed' })).toBe(false);
    }
  });
});
