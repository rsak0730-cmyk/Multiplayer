import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Guards for the two things that are easy to lose silently.
 *
 * Neither is covered by a behavioural test, because neither is pure logic:
 *
 *   1. Server creation must provision voice — and must not let voice decide
 *      whether the server was created. A missing LiveKit deployment is not a
 *      reason to refuse somebody's Minecraft server, but it is also not a reason
 *      to stay quiet about it.
 *
 *   2. The owner voice panel must not grow a control the owner schema forbids.
 *      `voiceConfigPatchSchema` is tested exhaustively in voice-validation; what
 *      is not tested is whether the UI respects it. A dashboard that offers a
 *      microphone toggle for another player would defeat the boundary the schema
 *      exists to draw, and nothing else would fail.
 *
 * Reading source for this is the established pattern in this repository — the
 * vitest config permits it, and the allowlist and constants mirrors do the same.
 */

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const WEB_SRC = join(REPO_ROOT, 'apps/web/src');

const serversRoute = readFileSync(join(WEB_SRC, 'app/api/servers/route.ts'), 'utf8');
const voicePanel = readFileSync(
  join(WEB_SRC, 'components/servers/panels/VoicePanel.tsx'),
  'utf8',
);

/** The exact set `voiceConfigPatchSchema` accepts. */
const OWNER_ALLOWED_FIELDS = [
  'enabled',
  'mode',
  'voice_range',
  'falloff_start',
  'ignore_altitude',
  'default_push_to_talk',
  'max_participants',
];

/** Fields that must never be writable by an owner, whatever the UI shows. */
const FORBIDDEN_FIELDS = [
  'mic_permission_state',
  'recording_enabled',
  'audio_storage_enabled',
  'owner_id',
  'server_id',
  'volume',
];

function patchPayloadKeys(source: string): string[] {
  const saveFn = source.slice(source.indexOf('async function save()'));
  expect(saveFn.length).toBeGreaterThan(0);
  const body = saveFn.match(/body:\s*JSON\.stringify\(\{([\s\S]*?)\}\)/);
  expect(body, 'the panel must send its settings as a JSON body').not.toBeNull();
  const keys = [...body![1].matchAll(/^\s*([a-z_][a-z0-9_]*)\s*:/gm)].map((m) => m[1]);
  expect(keys.length).toBeGreaterThan(0);
  return keys;
}

describe('server creation provisions voice', () => {
  it('imports the provisioning helper from the voice context', () => {
    expect(serversRoute).toContain(
      "import { provisionVoiceForServer, logVoiceEvent } from '@/lib/api/voice-context';",
    );
  });

  it('provisions for the server it just created, owned by the caller', () => {
    expect(serversRoute).toContain(
      'provisionVoiceForServer({ serverId: server.id, ownerId: user!.id })',
    );
  });

  it('never lets voice readiness decide the outcome of server creation', () => {
    // A negated guard on the voice result would mean "refuse the server because
    // voice is not ready", which is exactly backwards.
    expect(serversRoute).not.toMatch(/if\s*\(\s*!\s*voice\./);
    expect(serversRoute).not.toMatch(/if\s*\([^)]*voice\.ready/);

    // `ready` and `status` are reported to the client once each and are never
    // branched on. If either count rises, something has started gating on voice.
    expect(serversRoute.match(/voice\.ready/g)).toHaveLength(1);
    expect(serversRoute.match(/voice\.status/g)).toHaveLength(1);
  });

  it('reports what actually happened instead of implying success', () => {
    expect(serversRoute).toContain('ready: voice.ready');
    expect(serversRoute).toContain('status: voice.status');
    expect(serversRoute).toContain('config_created: voice.configCreated');
    expect(serversRoute).toContain('room_created: voice.roomCreated');
  });

  it('logs a voice event only when a room was really created', () => {
    expect(serversRoute).toContain('if (voice.roomCreated)');
    const afterGuard = serversRoute.slice(serversRoute.indexOf('if (voice.roomCreated)'));
    const guardBody = afterGuard.slice(0, afterGuard.indexOf('\n  }'));
    expect(guardBody).toContain('logVoiceEvent');
    // The guard may log; it must not return an error response.
    expect(guardBody).not.toContain('return NextResponse');
  });
});

describe('the owner voice panel cannot invent a control', () => {
  const keys = patchPayloadKeys(voicePanel);

  it('sends only fields the owner schema accepts', () => {
    expect([...keys].sort()).toEqual([...OWNER_ALLOWED_FIELDS].sort());
  });

  it('sends no microphone, recording, ownership or volume field', () => {
    for (const field of FORBIDDEN_FIELDS) {
      expect(keys, `the panel must not write ${field}`).not.toContain(field);
    }
  });

  it('shows recording and audio storage as locked flags, not as inputs', () => {
    expect(voicePanel).toContain('<LockedFlag label="Recording"');
    expect(voicePanel).toContain('<LockedFlag label="Audio storage"');
    // No checkbox or input may be bound to either flag.
    expect(voicePanel).not.toMatch(/checked=\{[^}]*recording_enabled/);
    expect(voicePanel).not.toMatch(/checked=\{[^}]*audio_storage_enabled/);
  });

  it('renders another player’s microphone permission as read-only status', () => {
    expect(voicePanel).toContain('session.mic_permission_label');
    // A permission label is a fact about their device; there is no control for it.
    expect(voicePanel).not.toMatch(/onChange=\{[^}]*mic_permission/);
  });

  it('keeps "transmitting" separate from an OS permission grant', () => {
    // Conflating them would show a player as speaking when their OS merely
    // allowed the microphone.
    expect(voicePanel).toContain('session.transmitting');
    expect(voicePanel).toContain('Microphone permission on their device:');
  });

  it('shows an unprobed capability as unknown rather than as "no"', () => {
    expect(voicePanel).toContain('state.add_on.server_net_available === null');
    expect(voicePanel).toContain('unknown — never probed');
  });

  it('does not upgrade an unconfigured voice service to "ready"', () => {
    expect(voicePanel).toContain('state.service.configured');
    expect(voicePanel).toContain('No voice server is configured');
    // The provision button surfaces the route's own words either way.
    expect(voicePanel).toContain('json.ready');
  });

  it('is reachable from the server detail tabs', () => {
    const detail = readFileSync(
      join(WEB_SRC, 'components/servers/ServerDetailClient.tsx'),
      'utf8',
    );
    expect(detail).toContain("import { VoicePanel } from '@/components/servers/panels/VoicePanel';");
    expect(detail).toContain("{tab === 'voice' ? <VoicePanel serverId={server.id} /> : null}");
    expect(detail).toContain("| 'voice';");
  });
});

describe('the cited voice architecture document', () => {
  const docPath = join(REPO_ROOT, 'docs/VOICE-ARCHITECTURE.md');

  it('exists — voice.ts cites it and a dangling citation is a broken promise', () => {
    const voiceSrc = readFileSync(join(REPO_ROOT, 'packages/shared/src/voice.ts'), 'utf8');
    expect(voiceSrc).toContain('docs/VOICE-ARCHITECTURE.md');
    expect(existsSync(docPath)).toBe(true);
  });

  it('answers the specific claim it is cited for', () => {
    const doc = readFileSync(docPath, 'utf8');
    // computeAudibleSpeakers cites the doc for "the server cannot make micActive
    // true", so the doc has to say exactly that.
    expect(doc).toContain('micActive');
    expect(doc).toContain('can never make a');
    expect(doc).toContain('canPublishForState');
  });

  it('states the voice table count that the migrations actually create', () => {
    const migrationsDir = join(REPO_ROOT, 'supabase/migrations');
    const created = new Set<string>();
    for (const file of readdirSync(migrationsDir)) {
      if (!file.endsWith('.sql')) continue;
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      for (const m of sql.matchAll(/create table if not exists public\.(voice_[a-z_]+)/g)) {
        created.add(m[1]);
      }
    }
    // Guards the number in the doc against drifting from the schema. If a twelfth
    // voice table is ever added, this fails and the documentation gets updated
    // rather than silently going stale — which is how the "10 tables" figure in
    // SECURITY.md came to be wrong.
    expect(created.size).toBe(11);
    const doc = readFileSync(docPath, 'utf8');
    expect(doc).toContain('11 tables');
    expect(doc).not.toContain('10 tables');
  });
});
