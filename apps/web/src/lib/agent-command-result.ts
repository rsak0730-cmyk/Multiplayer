export type AgentCommandStatus = 'pending' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled' | 'expired';
export type AgentReportedStatus = 'completed' | 'failed';

/** Results are accepted once, only for a command claimed by the reporting node. */
export function canAcceptAgentResult(input: {
  current: AgentCommandStatus;
  commandNodeId: string;
  reportingNodeId: string;
  reported: AgentReportedStatus;
}): boolean {
  return input.commandNodeId === input.reportingNodeId &&
    (input.current === 'claimed' || input.current === 'running') &&
    (input.reported === 'completed' || input.reported === 'failed');
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** A retry is idempotent only when its stored terminal result is identical. */
export function isSameAgentResult(input: {
  storedStatus: string;
  storedResult: unknown;
  storedError: string | null;
  reportedStatus: AgentReportedStatus;
  reportedResult: unknown;
  reportedError?: string | null;
}): boolean {
  if (input.storedStatus !== input.reportedStatus) return false;
  const normalizedResult = input.reportedResult ?? {};
  const normalizedError = input.reportedStatus === 'failed'
    ? input.reportedError ?? 'Agent reported command failure.'
    : null;
  return canonicalJson(input.storedResult ?? {}) === canonicalJson(normalizedResult) &&
    input.storedError === normalizedError;
}
