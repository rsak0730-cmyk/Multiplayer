import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireUser } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { auditLog, clientIp } from '@/lib/audit';
import { z } from 'zod';

export const runtime = 'nodejs';

const patchSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
});

type Params = { params: Promise<{ id: string }> };

/**
 * GET    /api/nodes/:id — node detail (must belong to caller)
 * PATCH  /api/nodes/:id — rename node
 * DELETE /api/nodes/:id — revoke credentials + disconnect node
 */
export async function GET(_request: Request, { params }: Params) {
  const { user, error } = await requireUser();
  if (error) return error;

  const supabase = await createClient();
  const { data: node, error: nodeError } = await supabase
    .from('nodes')
    .select('id, name, hostname, operating_system, agent_version, agent_platform, status, cpu_percent, ram_total_mb, ram_available_mb, storage_total_mb, storage_available_mb, uptime_seconds, last_seen_at, created_at, revoked_at')
    .eq('id', (await params).id)
    .maybeSingle();
  if (nodeError || !node) {
    return NextResponse.json({ error: 'Node not found' }, { status: 404 });
  }

  const { data: servers } = await supabase
    .from('servers')
    .select('id, name, status')
    .eq('node_id', (await params).id);

  const { data: events } = await supabase
    .from('node_events')
    .select('*')
    .eq('node_id', (await params).id)
    .order('created_at', { ascending: false })
    .limit(50);

  return NextResponse.json({ node, servers: servers ?? [], events: events ?? [] });
}

export async function PATCH(request: Request, { params }: Params) {
  const { user, error } = await requireUser();
  if (error) return error;

  const supabase = await createClient();
  const { data: node } = await supabase
    .from('nodes')
    .select('id')
    .eq('id', (await params).id)
    .maybeSingle();
  if (!node) {
    return NextResponse.json({ error: 'Node not found' }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: updated, error: updateError } = await admin
    .from('nodes')
    .update({ name: parsed.data.name })
    .eq('id', (await params).id)
    .select('*')
    .single();
  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  await auditLog({
    ownerId: user!.id,
    actorType: 'user',
    action: 'node.renamed',
    targetType: 'node',
    targetId: (await params).id,
    ipAddress: clientIp(request),
  });

  return NextResponse.json({ node: updated });
}

export async function DELETE(request: Request, { params }: Params) {
  if (!checkRateLimit(`node-delete:${clientIp(request) ?? 'unknown'}`)) {
    return rateLimitResponse();
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const supabase = await createClient();
  const { data: node } = await supabase
    .from('nodes')
    .select('id')
    .eq('id', (await params).id)
    .maybeSingle();
  if (!node) {
    return NextResponse.json({ error: 'Node not found' }, { status: 404 });
  }

  const admin = createAdminClient();
  // Revoke the active hash first: authenticateAgent checks this row, so the
  // device loses API access immediately even if history/event writes fail.
  const revokedAt = new Date().toISOString();
  const { data: revokedNode, error: revokeNodeError } = await admin
    .from('nodes')
    .update({ revoked_at: revokedAt, status: 'revoked', token_hash: null })
    .eq('id', (await params).id)
    .eq('owner_id', user!.id)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();
  if (revokeNodeError) {
    return NextResponse.json({ error: 'Could not revoke device credentials' }, { status: 500 });
  }
  if (!revokedNode) {
    return NextResponse.json({ error: 'Device credentials already changed' }, { status: 409 });
  }

  const { error: historyError } = await admin
    .from('node_tokens')
    .update({ revoked_at: revokedAt })
    .eq('node_id', (await params).id)
    .is('revoked_at', null);
  await admin.from('node_events').insert({
    node_id: (await params).id,
    event_type: 'revoked',
    message: 'Node credentials revoked by owner',
  });

  await auditLog({
    ownerId: user!.id,
    actorType: 'user',
    action: 'node.revoked',
    targetType: 'node',
    targetId: (await params).id,
    ipAddress: clientIp(request),
  });

  return NextResponse.json({
    ok: true,
    warning: historyError ? 'Device access is revoked, but token history could not be synchronized.' : undefined,
  });
}
