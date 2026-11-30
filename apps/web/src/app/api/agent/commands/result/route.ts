import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { authenticateAgent } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { canAcceptAgentResult, isSameAgentResult } from '@/lib/agent-command-result';

const resultSchema = z.object({
  command_id: z.string().uuid(),
  status: z.enum(['completed', 'failed']),
  result: z.record(z.string(), z.unknown()).nullable().optional(),
  error_message: z.string().max(1800).nullable().optional(),
});

/** Agent reports completion/failure of a command claimed by this node. */
export async function POST(request: Request) {
  if (!checkRateLimit(`result:${request.headers.get('x-forwarded-for') ?? 'agent'}`)) {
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
  const parsed = resultSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid command result' }, { status: 400 });
  }
  const body = parsed.data;

  const admin = createAdminClient();
  const { data: command, error: commandError } = await admin
    .from('node_commands')
    .select('id, node_id, server_id, status, result, error_message')
    .eq('id', body.command_id)
    .eq('node_id', node.id)
    .maybeSingle();
  if (commandError) {
    return NextResponse.json({ error: 'Could not read command state' }, { status: 500 });
  }
  if (!command) {
    return NextResponse.json({ error: 'Command not found for this node' }, { status: 404 });
  }
  // Idempotent retry: if a prior response was lost after committing this exact
  // result, acknowledge it without rewriting terminal state.
  if (['completed', 'failed'].includes(command.status)) {
    if (!isSameAgentResult({
      storedStatus: command.status,
      storedResult: command.result,
      storedError: command.error_message,
      reportedStatus: body.status,
      reportedResult: body.result,
      reportedError: body.error_message,
    })) {
      return NextResponse.json({ error: 'Command result was already recorded differently' }, { status: 409 });
    }
    if (body.status === 'failed' && command.server_id) {
      const { error: syncError } = await admin.from('servers')
        .update({ last_error: body.error_message ?? 'Agent reported command failure.' })
        .eq('id', command.server_id).eq('node_id', node.id);
      if (syncError) return NextResponse.json({ error: 'Result is recorded, but server status sync failed.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, already_recorded: true });
  }

  if (!canAcceptAgentResult({
    current: command.status,
    commandNodeId: command.node_id,
    reportingNodeId: node.id,
    reported: body.status,
  })) {
    return NextResponse.json({ error: 'Command is not awaiting a result' }, { status: 409 });
  }

  const completedAt = new Date().toISOString();
  const { data: updated, error: updateError } = await admin
    .from('node_commands')
    .update({
      status: body.status,
      result: body.result ?? {},
      error_message: body.status === 'failed' ? body.error_message ?? 'Agent reported command failure.' : null,
      completed_at: completedAt,
    })
    .eq('id', command.id)
    .eq('node_id', node.id)
    .in('status', ['claimed', 'running'])
    .select('id')
    .maybeSingle();
  if (updateError) {
    return NextResponse.json({ error: 'Could not store command result' }, { status: 500 });
  }
  if (!updated) {
    const { data: currentState } = await admin
      .from('node_commands').select('status, result, error_message').eq('id', command.id).eq('node_id', node.id).maybeSingle();
    if (currentState && isSameAgentResult({
      storedStatus: currentState.status,
      storedResult: currentState.result,
      storedError: currentState.error_message,
      reportedStatus: body.status,
      reportedResult: body.result,
      reportedError: body.error_message,
    })) {
      return NextResponse.json({ ok: true, already_recorded: true });
    }
    return NextResponse.json({ error: 'Command result was already recorded differently' }, { status: 409 });
  }

  if (body.status === 'failed' && command.server_id) {
    const { error: serverError } = await admin
      .from('servers')
      .update({ last_error: body.error_message ?? 'Agent reported command failure.' })
      .eq('id', command.server_id)
      .eq('node_id', node.id);
    if (serverError) {
      return NextResponse.json({ error: 'Command failed and was recorded, but server status sync failed.' }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
