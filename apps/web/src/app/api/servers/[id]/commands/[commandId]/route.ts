import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { loadServerContext } from '@/lib/api/server-context';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { clientIp } from '@/lib/audit';

export const runtime = 'nodejs';

/**
 * GET /api/servers/:id/commands/:commandId
 * Poll the result of an enqueued agent command. Returns status + result.
 * Ownership is enforced by loading the server first (RLS), then checking
 * the command belongs to that server's node.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; commandId: string }> },
) {
  const loaded = await loadServerContext((await params).id);
  if ('error' in loaded) return loaded.error;
  const { ctx } = loaded;

  const supabase = await createClient();
  const { data: command, error } = await supabase
    .from('node_commands')
    .select('*')
    .eq('id', (await params).commandId)
    .eq('node_id', ctx.node.id)
    .maybeSingle();
  if (error || !command) {
    return NextResponse.json({ error: 'Command not found' }, { status: 404 });
  }
  if ((command.status === 'pending' || command.status === 'claimed') && command.started_at === null && command.expires_at && Date.parse(command.expires_at) <= Date.now()) {
    const admin = createAdminClient();
    const { data: expired } = await admin
      .from('node_commands')
      .update({ status: 'expired', completed_at: new Date().toISOString(), error_message: 'Command expired before the node claimed it.' })
      .eq('id', command.id)
      .eq('server_id', ctx.server.id)
      .eq('node_id', ctx.node.id)
      .in('status', ['pending', 'claimed'])
      .is('started_at', null)
      .lte('expires_at', new Date().toISOString())
      .select('*')
      .maybeSingle();
    if (expired) return NextResponse.json({ command: expired });
  }
  return NextResponse.json({ command });
}

/** Cancel only work that remains pending; claimed work may already be executing. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; commandId: string }> },
) {
  if (!checkRateLimit(`command-cancel:${clientIp(request) ?? 'unknown'}`)) {
    return rateLimitResponse();
  }
  const { id, commandId } = await params;
  const loaded = await loadServerContext(id);
  if ('error' in loaded) return loaded.error;

  const admin = createAdminClient();
  const { data: command, error } = await admin
    .from('node_commands')
    .update({ status: 'cancelled', completed_at: new Date().toISOString(), error_message: 'Cancelled by server owner before execution.' })
    .eq('id', commandId)
    .eq('server_id', loaded.ctx.server.id)
    .eq('node_id', loaded.ctx.node.id)
    .eq('status', 'pending')
    .select('id, status')
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not cancel command' }, { status: 500 });
  if (!command) {
    return NextResponse.json({ error: 'Command is no longer pending and cannot be safely cancelled.' }, { status: 409 });
  }
  return NextResponse.json({ command });
}
