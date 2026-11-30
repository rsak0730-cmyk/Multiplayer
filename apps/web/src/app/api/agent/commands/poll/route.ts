import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { authenticateAgent } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

/**
 * GET /api/agent/commands/poll
 * Agent long-polls (or short-polls) for pending commands.
 * Claims up to 5 commands atomically-ish (single agent per node).
 */
export async function GET(request: Request) {
  if (!checkRateLimit(`poll:${request.headers.get('x-forwarded-for') ?? 'agent'}`)) {
    return rateLimitResponse();
  }
  const { node, error } = await authenticateAgent(request);
  if (error) return error;

  const admin = createAdminClient();
  const { data: claimed, error: claimError } = await admin.rpc('claim_node_commands', {
    p_node_id: node.id,
    p_limit: 5,
  });
  if (claimError) {
    return NextResponse.json({ error: 'Could not claim pending commands' }, { status: 500 });
  }

  return NextResponse.json({ commands: claimed ?? [] });
}
