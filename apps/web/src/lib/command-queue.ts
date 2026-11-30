export type QueueStatus = 'pending' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled' | 'expired';

/** Only commands not yet claimed can be cancelled safely without agent cooperation. */
export function canCancelQueuedCommand(status: QueueStatus): boolean {
  return status === 'pending';
}

/** Expiry only makes unclaimed work stale; accepted work is allowed to finish. */
export function shouldExpireQueuedCommand(
  status: QueueStatus,
  expiresAt: string,
  now = Date.now(),
  started = false,
): boolean {
  return (status === 'pending' || status === 'claimed') && !started &&
    Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) <= now;
}
