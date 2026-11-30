import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { authenticateAgent } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';

const serverHeartbeatSchema = z.object({
  server_id: z.string().uuid(),
  status: z.enum(['stopped', 'starting', 'running', 'stopping', 'error']),
  installed_version: z.string().max(64).nullable().optional(),
  online_players: z.number().int().min(0).max(10_000).optional(),
  public_address: z.string().max(255).nullable().optional(),
  public_port: z.number().int().min(1).max(65_535).nullable().optional(),
  networking_verified: z.boolean().optional(),
  last_error: z.string().max(2_000).nullable().optional(),
});

const heartbeatSchema = z.object({
  hostname: z.string().max(255).optional(),
  operating_system: z.string().max(255).optional(),
  agent_version: z.string().max(64).optional(),
  cpu_percent: z.number().finite().min(0).max(100).optional(),
  ram_total_mb: z.number().int().min(0).max(16_777_216).optional(),
  ram_available_mb: z.number().int().min(0).max(16_777_216).optional(),
  storage_total_mb: z.number().int().min(0).max(1_099_511_627).optional(),
  storage_available_mb: z.number().int().min(0).max(1_099_511_627).optional(),
  disk_used_mb: z.number().int().min(0).max(1_099_511_627).optional(),
  uptime_seconds: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  servers: z.array(serverHeartbeatSchema).max(100).optional(),
});

/** Agent reports telemetry and per-server state. The token binds updates to one node. */
export async function POST(request: Request) {
  if (!checkRateLimit(`heartbeat:${request.headers.get('x-forwarded-for') ?? 'agent'}`)) {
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
  const parsed = heartbeatSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid heartbeat payload', issues: parsed.error.issues }, { status: 400 });
  }
  const body = parsed.data;
  const admin = createAdminClient();

  const nodeUpdate: Record<string, unknown> = {
    status: 'online',
    last_seen_at: new Date().toISOString(),
  };
  const nodeFields = [
    'hostname', 'operating_system', 'agent_version',
    'cpu_percent', 'ram_total_mb', 'ram_available_mb', 'storage_total_mb',
    'storage_available_mb', 'disk_used_mb', 'uptime_seconds',
  ] as const;
  for (const field of nodeFields) {
    if (body[field] !== undefined) nodeUpdate[field] = body[field];
  }

  const { data: updatedNode, error: updateError } = await admin
    .from('nodes')
    .update(nodeUpdate)
    .eq('id', node.id)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();
  if (updateError) {
    return NextResponse.json({ error: 'Could not update node heartbeat' }, { status: 500 });
  }
  if (!updatedNode) {
    return NextResponse.json({ error: 'Node credentials have been revoked' }, { status: 401 });
  }

  // Per-server state can only be written for servers attached to this node.
  for (const server of body.servers ?? []) {
    const serverUpdate: Record<string, unknown> = { status: server.status };
    const serverFields = [
      'installed_version', 'online_players', 'public_address', 'public_port',
      'networking_verified', 'last_error',
    ] as const;
    for (const field of serverFields) {
      if (server[field] !== undefined) serverUpdate[field] = server[field];
    }

    const { data: updated, error: serverUpdateError } = await admin
      .from('servers')
      .update(serverUpdate)
      .eq('id', server.server_id)
      .eq('node_id', node.id)
      .select('id')
      .maybeSingle();
    if (serverUpdateError) {
      return NextResponse.json({ error: 'Could not synchronize server status' }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: 'Server is not registered to this node' }, { status: 404 });
    }
  }

  const { error: tokenError } = await admin
    .from('node_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('node_id', node.id)
    .is('revoked_at', null);
  if (tokenError) {
    return NextResponse.json({ error: 'Could not record agent heartbeat' }, { status: 500 });
  }

  return NextResponse.json({ ok: true, server_time: new Date().toISOString() });
}
