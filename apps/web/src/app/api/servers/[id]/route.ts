import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireUser } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { auditLog, clientIp } from '@/lib/audit';
import { isNodeOnline } from '@/lib/commands';

export const runtime = 'nodejs';

/**
 * GET    /api/servers/:id — server detail (+ node, config, endpoint, backups, versions)
 * DELETE /api/servers/:id — delete the server record and tell the node to remove it
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (error) return error;

  const supabase = await createClient();
  const { data: server, error: serverError } = await supabase
    .from('servers')
    .select('*')
    .eq('id', (await params).id)
    .maybeSingle();
  if (serverError || !server) {
    return NextResponse.json({ error: 'Server not found' }, { status: 404 });
  }

  const [{ data: node }, { data: config }, { data: endpoints }, { data: backups }, { data: versions }, { data: addons }, { data: players }] =
    await Promise.all([
      supabase.from('nodes').select('*').eq('id', server.node_id).maybeSingle(),
      supabase.from('server_configs').select('*').eq('server_id', server.id).maybeSingle(),
      supabase
        .from('network_endpoints')
        .select('*')
        .eq('server_id', server.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('server_backups')
        .select('*')
        .eq('server_id', server.id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('server_versions')
        .select('*')
        .eq('server_id', server.id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('server_addons')
        .select('*')
        .eq('server_id', server.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('server_players')
        .select('*')
        .eq('server_id', server.id)
        .order('last_seen_at', { ascending: false })
        .limit(50),
    ]);

  const now = Date.now();
  const nodeOnline =
    node && !node.revoked_at && node.last_seen_at
      ? now - new Date(node.last_seen_at).getTime() < 90_000
      : false;

  return NextResponse.json({
    server,
    node: node ? { ...node, computed_status: nodeOnline ? 'online' : 'offline' } : null,
    config,
    endpoints: endpoints ?? [],
    backups: backups ?? [],
    versions: versions ?? [],
    addons: addons ?? [],
    players: players ?? [],
  });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!checkRateLimit(`server-delete:${clientIp(request) ?? 'unknown'}`)) {
    return rateLimitResponse();
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const supabase = await createClient();
  const { data: server } = await supabase
    .from('servers')
    .select('*')
    .eq('id', (await params).id)
    .maybeSingle();
  if (!server) {
    return NextResponse.json({ error: 'Server not found' }, { status: 404 });
  }

  const admin = createAdminClient();
  const { data: node } = await admin
    .from('nodes')
    .select('id, owner_id, last_seen_at, revoked_at')
    .eq('id', server.node_id)
    .eq('owner_id', user!.id)
    .maybeSingle();
  if (!node || !isNodeOnline(node)) {
    return NextResponse.json({
      error: 'The hosting device is offline. Reconnect it before deleting this server so its local files can be removed safely.',
      code: 'NODE_OFFLINE',
    }, { status: 409 });
  }

  // The server row cascades on delete, so preserve the command as a node-level
  // operation and pass the already-authorized target id in its allowlisted payload.
  const { error: queueError } = await admin.from('node_commands').insert({
    node_id: node.id,
    server_id: null,
    command_type: 'delete_server',
    payload: { server_id: server.id, remove_files: true },
    status: 'pending',
  });
  if (queueError) return NextResponse.json({ error: 'Could not queue server file removal' }, { status: 500 });

  const { error: deleteError } = await admin.from('servers').delete().eq('id', server.id);
  if (deleteError) {
    await admin.from('node_commands')
      .update({ status: 'cancelled', completed_at: new Date().toISOString(), error_message: 'Server record deletion failed; cleanup was cancelled.' })
      .eq('node_id', node.id)
      .is('server_id', null)
      .eq('command_type', 'delete_server')
      .contains('payload', { server_id: server.id })
      .eq('status', 'pending');
    return NextResponse.json({ error: 'Could not delete server record; local files were not removed.' }, { status: 500 });
  }

  await auditLog({
    ownerId: user!.id,
    actorType: 'user',
    action: 'server.deleted',
    targetType: 'server',
    targetId: server.id,
    ipAddress: clientIp(request),
  });

  return NextResponse.json({ ok: true });
}
