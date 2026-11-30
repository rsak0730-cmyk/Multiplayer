import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { authenticateAgent } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

const startSchema = z.object({ command_id: z.string().uuid() });

/** Atomically move a claimed command to running after checking its node/target again. */
export async function POST(request: Request) {
  if (!checkRateLimit(`command-start:${request.headers.get('x-forwarded-for') ?? 'agent'}`)) {
    return rateLimitResponse();
  }
  const { node, error } = await authenticateAgent(request);
  if (error) return error;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = startSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid command id' }, { status: 400 });

  const admin = createAdminClient();
  const { data: started, error: startError } = await admin.rpc('start_node_command', {
    p_node_id: node.id,
    p_command_id: parsed.data.command_id,
  });
  if (startError) return NextResponse.json({ error: 'Could not authorize command execution' }, { status: 500 });
  if (!started) {
    return NextResponse.json({ error: 'Command was no longer claimable or its node/target authorization changed.' }, { status: 409 });
  }
  return NextResponse.json({ started: true });
}
