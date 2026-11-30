import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sha256Hex, generateNodeToken } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { isValidPairingCode } from '@oghost/shared';
import { defaultNodeIdentity, resolveAgentPlatform } from '@/lib/nodes/registration';
import { auditLog, clientIp } from '@/lib/audit';

export const runtime = 'nodejs';

/**
 * POST /api/agent/pairing/claim
 * An agent exchanges a short-lived pairing code (shown in the web UI) for a
 * long-lived node token. Only the hash of the code is stored in the database.
 *
 * Any OG HOST agent may claim — the Windows service today, an Android agent when
 * one exists. The platform it registers as is recorded here and is what engine
 * compatibility is later decided from, so an unrecognised explicit claim is
 * refused instead of being rewritten to the default.
 *
 * Body: { code: "XXXXXX-XXXXXX", hostname, operating_system, agent_version,
 *         agent_platform }
 */
export async function POST(request: Request) {
  if (!checkRateLimit(`pairing:${clientIp(request) ?? 'unknown'}`)) {
    return rateLimitResponse();
  }

  let body: {
    code?: string;
    pairing_code_id?: string;
    hostname?: string;
    operating_system?: string;
    agent_version?: string;
    agent_platform?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const code = (body.code ?? '').trim().toUpperCase();
  if (!isValidPairingCode(code)) {
    return NextResponse.json({ error: 'Invalid pairing code format' }, { status: 400 });
  }

  const admin = createAdminClient();
  const codeHash = sha256Hex(code);
  const pairingId = body.pairing_code_id;
  if (pairingId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pairingId)) {
    return NextResponse.json({ error: 'Invalid pairing code reference' }, { status: 400 });
  }
  const pairingQuery = admin.from('pairing_codes').select('*');
  const { data: pairing } = pairingId
    ? await pairingQuery.eq('id', pairingId).maybeSingle()
    : await pairingQuery.eq('code_hash', codeHash).maybeSingle();

  if (!pairing || pairing.claimed_at || pairing.invalidated_at) {
    return NextResponse.json({ error: 'Pairing code not found or already used' }, { status: 404 });
  }
  if (new Date(pairing.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'Pairing code expired' }, { status: 410 });
  }
  if ((pairing.attempts ?? 0) >= 5) {
    return NextResponse.json({ error: 'Too many attempts. Generate a new code.' }, { status: 429 });
  }
  if (pairingId && pairing.code_hash !== codeHash) {
    const { data: attempts, error: attemptError } = await admin.rpc('record_pairing_failure', {
      p_pairing_code_id: pairing.id,
    });
    if (attemptError) {
      return NextResponse.json({ error: 'Could not validate pairing attempt' }, { status: 500 });
    }
    return NextResponse.json(
      { error: typeof attempts === 'number' && attempts >= 5
        ? 'Too many attempts. Generate a new code.'
        : 'Pairing code is incorrect.' },
      { status: typeof attempts === 'number' && attempts >= 5 ? 429 : 401 },
    );
  }
  if (!isValidPairingCode(code)) {
    return NextResponse.json({ error: 'Invalid pairing code format' }, { status: 400 });
  }

  // Decide the platform before anything is written: it is stored on the node and
  // trusted later when an engine is chosen for it.
  const platform = resolveAgentPlatform({
    reported: body.agent_platform,
    operatingSystem: body.operating_system,
  });
  if (!platform.ok) {
    return NextResponse.json({ error: platform.error }, { status: 400 });
  }
  const identity = defaultNodeIdentity(platform.platform);

  // Reserve the code with a compare-and-set before creating a node. This makes
  // concurrent claims single-use even if the same code is submitted twice.
  const claimTime = new Date().toISOString();
  const { data: reservation, error: reserveError } = await admin
    .from('pairing_codes')
    .update({ claimed_at: claimTime })
    .eq('id', pairing.id)
    .eq('code_hash', codeHash)
    .is('claimed_at', null)
    .is('invalidated_at', null)
    .gt('expires_at', claimTime)
    .or('attempts.is.null,attempts.lt.5')
    .select('id')
    .maybeSingle();
  if (reserveError) {
    return NextResponse.json({ error: 'Could not reserve pairing code' }, { status: 500 });
  }
  if (!reservation) {
    return NextResponse.json({ error: 'Pairing code is no longer available' }, { status: 409 });
  }

  // Issue the node token (plaintext returned ONCE).
  const token = generateNodeToken();
  const tokenHash = sha256Hex(token);
  const nodeName = body.hostname?.trim() || identity.name;

  const { data: node, error: nodeError } = await admin
    .from('nodes')
    .insert({
      owner_id: pairing.owner_id,
      name: nodeName,
      hostname: body.hostname ?? null,
      operating_system: body.operating_system?.trim() || identity.operatingSystem,
      agent_version: body.agent_version ?? null,
      agent_platform: platform.platform,
      // A pairing claim is not a heartbeat. The device becomes online only
      // after the first authenticated telemetry request arrives.
      status: 'offline',
      token_hash: tokenHash,
      token_created_at: claimTime,
      pairing_code_id: pairing.id,
      last_seen_at: null,
    })
    .select('*')
    .single();
  if (nodeError || !node) {
    await admin.from('pairing_codes').update({ claimed_at: null }).eq('id', pairing.id).eq('claimed_at', claimTime);
    return NextResponse.json(
      { error: nodeError?.message ?? 'Failed to register node' },
      { status: 500 },
    );
  }

  const { error: linkError } = await admin
    .from('pairing_codes')
    .update({ claimed_node_id: node.id })
    .eq('id', pairing.id)
    .eq('claimed_at', claimTime);
  const { error: tokenError } = await admin.from('node_tokens').insert({
    node_id: node.id,
    token_hash: tokenHash,
    label: 'agent',
  });
  if (linkError || tokenError) {
    await admin.from('nodes').delete().eq('id', node.id);
    await admin.from('pairing_codes').update({ claimed_at: null, claimed_node_id: null }).eq('id', pairing.id).eq('claimed_at', claimTime);
    return NextResponse.json({ error: 'Could not finalize device pairing' }, { status: 500 });
  }

  await admin.from('node_events').insert({
    node_id: node.id,
    event_type: 'paired',
    message: `Node "${nodeName}" paired successfully`,
  });

  await auditLog({
    ownerId: pairing.owner_id,
    actorType: 'agent',
    action: 'node.paired',
    targetType: 'node',
    targetId: node.id,
    ipAddress: clientIp(request),
  });

  return NextResponse.json({
    node_id: node.id,
    token,
    message: 'Store this token in the agent config now. It will not be shown again.',
  }, { headers: { 'Cache-Control': 'no-store' } });
}
