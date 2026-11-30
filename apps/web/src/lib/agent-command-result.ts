export type AgentCommandStatus = 'pending' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled';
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
