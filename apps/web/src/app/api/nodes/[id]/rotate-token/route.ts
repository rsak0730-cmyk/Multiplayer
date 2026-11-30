import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireUser, generateNodeToken, sha256Hex } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { auditLog, clientIp } from '@/lib/audit';

export const runtime = 'nodejs';

/** Issue a fresh node token and revoke the old one. Plaintext is returned once. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!checkRateLimit(`rotate-token:${clientIp(request) ?? 'unknown'}`)) return rateLimitResponse();
  const { user, error } = await requireUser();
  if (error) return error;
  const nodeId = (await params).id;

  const supabase = await createClient();
  const { data: ownedNode } = await supabase
    .from('nodes').select('id, revoked_at').eq('id', nodeId).maybeSingle();
  if (!ownedNode) return NextResponse.json({ error: 'Node not found' }, { status: 404 });
  if (ownedNode.revoked_at) {
    return NextResponse.json({ error: 'Node is revoked. Re-pair it with a new pairing code.' }, { status: 409 });
  }

  const admin = createAdminClient();
  const { data: current, error: readError } = await admin
    .from('nodes').select('token_hash, token_created_at').eq('id', nodeId).eq('owner_id', user!.id).is('revoked_at', null).maybeSingle();
  if (readError || !current) {
    return NextResponse.json({ error: 'Could not read active node credentials' }, { status: 500 });
  }

  const token = generateNodeToken();
  const tokenHash = sha256Hex(token);
  const now = new Date().toISOString();
  const { error: historyError } = await admin.from('node_tokens').insert({
    node_id: nodeId, token_hash: tokenHash, label: 'agent (rotated)',
  });
  if (historyError) return NextResponse.json({ error: 'Could not prepare new node credentials' }, { status: 500 });

  let update = admin.from('nodes')
    .update({ token_hash: tokenHash, token_created_at: now })
    .eq('id', nodeId).eq('owner_id', user!.id).is('revoked_at', null);
  update = current.token_hash ? update.eq('token_hash', current.token_hash) : update.is('token_hash', null);
  const { data: updated, error: updateError } = await update.select('id').maybeSingle();
  if (updateError || !updated) {
    await admin.from('node_tokens').delete().eq('node_id', nodeId).eq('token_hash', tokenHash);
    return NextResponse.json({ error: 'Node credentials changed. Refresh and try again.' }, { status: 409 });
  }

  let revokeOld = admin.from('node_tokens')
    .update({ revoked_at: now })
    .eq('node_id', nodeId).is('revoked_at', null).neq('token_hash', tokenHash);
  if (current.token_hash) revokeOld = revokeOld.eq('token_hash', current.token_hash);
  const { error: revokeError } = await revokeOld;
  if (revokeError) {
    const rollback = admin.from('nodes')
      .update({ token_hash: current.token_hash, token_created_at: current.token_created_at })
      .eq('id', nodeId)
      .eq('token_hash', tokenHash);
    await rollback;
    await admin.from('node_tokens').delete().eq('node_id', nodeId).eq('token_hash', tokenHash);
    return NextResponse.json({ error: 'Could not revoke the previous node token; rotation was rolled back.' }, { status: 500 });
  }

  await admin.from('node_events').insert({ node_id: nodeId, event_type: 'token_rotated', message: 'Node token rotated by owner' });
  await auditLog({
    ownerId: user!.id, actorType: 'user', action: 'node.token_rotated',
    targetType: 'node', targetId: nodeId, ipAddress: clientIp(request),
  });

  return NextResponse.json({
    token,
    message: 'Replace the token in your agent config file now. The old token no longer works.',
  }, { headers: { 'Cache-Control': 'no-store' } });
}
