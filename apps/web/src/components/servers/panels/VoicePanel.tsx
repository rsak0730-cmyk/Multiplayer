'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Mic,
  MicOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Info,
  Users,
  Radio,
  ShieldCheck,
  Puzzle,
  Activity,
  PlugZap,
  LogOut,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { VOICE_MODES } from '@oghost/shared';

/**
 * The owner's voice dashboard (§13).
 *
 * Two rules shape this component, and both come from the API rather than from
 * preference:
 *
 *   1. It renders what the server reports and never upgrades it. `ready` false,
 *      `server_net_available` null and `position_sync_stale` true are all shown
 *      as the unknowns they are. A dashboard that says "voice is on" when no SFU
 *      is configured is worse than no dashboard.
 *
 *   2. It offers only the controls `voiceConfigPatchSchema` accepts. There is no
 *      microphone control for another player here because the schema has no such
 *      field — a session's `mic_permission_label` is rendered as a read-only
 *      status. The absence of the control is the enforcement, so this file must
 *      not invent one.
 */

interface AddOnState {
  status: string;
  version: string | null;
  error: string | null;
  installed_at: string | null;
  detected_engine_version: string | null;
  detected_script_api_version: string | null;
  server_net_available: boolean | null;
  last_position_sync_at: string | null;
  position_sync_stale: boolean;
}

interface ServiceHealth {
  status: string;
  sfu_reachable: boolean | null;
  cpu_percent: number | null;
  memory_used_mb: number | null;
  memory_total_mb: number | null;
  active_rooms: number | null;
  active_participants: number | null;
  relay_mode: string | null;
  turn_servers_configured: number | null;
  last_check_at: string | null;
  last_error: string | null;
}

interface ServiceState {
  configured: boolean;
  status: string;
  required_env: string[];
  room_name: string | null;
  sfu_url: string | null;
  room_status: string;
  health: ServiceHealth | null;
}

interface SessionRow {
  id: string;
  player_name: string;
  platform: string;
  device_name: string | null;
  connected: boolean;
  mic_permission_state: string;
  mic_permission_label: string;
  transmitting: boolean;
  last_seen_at: string | null;
  expires_at: string;
}

interface GroupRow {
  id: string;
  name: string;
  kind: string;
  created_by: string;
  expires_at: string | null;
}

interface EventRow {
  event_type: string;
  created_at: string;
  is_failure: boolean;
}

interface VoiceState {
  server_id: string;
  server_name: string;
  provisioned: boolean;
  enabled: boolean;
  mode: string;
  voice_range: number;
  range_limits: { min: number; max: number };
  falloff_start: number;
  ignore_altitude: boolean;
  push_to_talk_available: boolean;
  default_push_to_talk: boolean;
  max_participants: number;
  recording_enabled: boolean;
  audio_storage_enabled: boolean;
  add_on: AddOnState;
  service: ServiceState;
  connected_players: number;
  active_speakers: number;
  linked_players: number;
  sessions: SessionRow[];
  groups: GroupRow[];
  recent_events: EventRow[];
  connection_failures: number;
}

const MODE_COPY: Record<string, { label: string; hint: string }> = {
  proximity: {
    label: 'Proximity',
    hint: 'Players hear each other based on in-game distance, with volume falling off past the start distance. Requires the add-on to report positions.',
  },
  global: {
    label: 'Global',
    hint: 'Everyone on the server hears everyone else, regardless of distance. Works without position reporting.',
  },
  disabled: {
    label: 'Disabled',
    hint: 'No voice routing for this server. Existing sessions are not audible and no new codes are issued.',
  },
};

export function VoicePanel({ serverId }: { serverId: string }) {
  const [state, setState] = useState<VoiceState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [infoText, setInfoText] = useState<string | null>(null);
  const [pairPlayerName, setPairPlayerName] = useState('');
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [clock, setClock] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Draft settings, kept separate from `state` so an in-progress edit is not
  // overwritten by the poll and so "unsaved changes" is a real distinction.
  const [draft, setDraft] = useState({
    enabled: true,
    mode: 'proximity',
    voice_range: 32,
    falloff_start: 0.5,
    ignore_altitude: false,
    default_push_to_talk: true,
    max_participants: 10,
  });
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/voice/${serverId}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        setLoadError(json.error ?? 'Voice state could not be loaded.');
        return;
      }
      setLoadError(null);
      setState(json as VoiceState);
      // Adopt server values only while the owner is not mid-edit.
      setDraft((current) =>
        dirty
          ? current
          : {
              enabled: json.enabled,
              mode: json.mode,
              voice_range: json.voice_range,
              falloff_start: json.falloff_start,
              ignore_altitude: json.ignore_altitude,
              default_push_to_talk: json.default_push_to_talk,
              max_participants: json.max_participants,
            },
      );
    } catch {
      setLoadError('Network error while loading voice state.');
    }
  }, [serverId, dirty]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (!document.hidden) void load();
    }, 10_000);
    return () => clearInterval(id);
  }, [load]);

  function patch<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setErrorText(null);
  }

  async function save() {
    setBusy('save');
    setErrorText(null);
    setInfoText(null);
    try {
      const res = await fetch(`/api/voice/${serverId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        // Only the fields the owner schema accepts. There is deliberately no
        // microphone or recording field to send.
        body: JSON.stringify({
          enabled: draft.enabled,
          mode: draft.mode,
          voice_range: draft.voice_range,
          falloff_start: draft.falloff_start,
          ignore_altitude: draft.ignore_altitude,
          default_push_to_talk: draft.default_push_to_talk,
          max_participants: draft.max_participants,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not save voice settings.');
      setDirty(false);
      setInfoText('Voice settings saved.');
      await load();
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Could not save voice settings.');
    } finally {
      setBusy(null);
    }
  }

  async function provision() {
    setBusy('provision');
    setErrorText(null);
    setInfoText(null);
    try {
      const res = await fetch(`/api/voice/${serverId}/provision`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Provisioning failed.');
      // The route reports honestly, so surface its own words rather than
      // interpreting a 200 as success.
      if (json.ready) {
        setInfoText(json.status ?? 'Voice is provisioned.');
      } else {
        setErrorText(json.status ?? 'Voice is not ready.');
      }
      await load();
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Provisioning failed.');
    } finally {
      setBusy(null);
    }
  }

  async function issuePairingCode() {
    setBusy('pair-code');
    setErrorText(null);
    setInfoText(null);
    setPairingCode(null);
    try {
      const res = await fetch(`/api/voice/${serverId}/code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ player_name: pairPlayerName.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not issue a pairing code.');
      setPairingCode({ code: json.code, expiresAt: Date.now() + Number(json.ttl_seconds) * 1000 });
      setInfoText(`One-time voice code issued for ${json.player_name}.`);
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Could not issue a pairing code.');
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(sessionId: string, playerName: string) {
    if (
      !window.confirm(
        `Disconnect ${playerName}'s voice session? They stay in Minecraft and can pair again with a new code.`,
      )
    ) {
      return;
    }
    setBusy(`disconnect:${sessionId}`);
    setErrorText(null);
    try {
      const res = await fetch(`/api/voice/${serverId}/sessions/${sessionId}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not disconnect the session.');
      setInfoText(`${playerName}'s voice session ended.`);
      await load();
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : 'Could not disconnect the session.');
    } finally {
      setBusy(null);
    }
  }

  if (loadError && !state) {
    return (
      <Card>
        <CardHeader icon={<Mic className="h-[18px] w-[18px]" />} title="OG VOICE" />
        <div className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/8 px-3 py-2.5 text-[11px] leading-relaxed text-red-100/90">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      </Card>
    );
  }

  if (!state) {
    return (
      <Card>
        <CardHeader icon={<Mic className="h-[18px] w-[18px]" />} title="OG VOICE" subtitle="Loading voice state…" />
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      </Card>
    );
  }

  const min = state.range_limits.min;
  const max = state.range_limits.max;
  const voiceOff = !state.enabled || state.mode === 'disabled';
  const serviceReady = state.service.configured && state.service.room_status !== 'not_provisioned';
  const positionsFlowing = state.add_on.last_position_sync_at !== null && !state.add_on.position_sync_stale;

  return (
    <div className="flex flex-col gap-4">
      {/* --- Headline status ------------------------------------------------- */}
      <Card
        className={
          serviceReady && !voiceOff
            ? 'border-emerald-400/30 shadow-[0_0_40px_-20px_rgba(52,211,153,0.8)]'
            : undefined
        }
      >
        <CardHeader
          icon={<Mic className="h-[18px] w-[18px]" />}
          title="OG VOICE"
          subtitle="Proximity voice chat for this server"
          right={
            <Badge tone={voiceOff ? 'slate' : serviceReady ? 'green' : 'amber'}>
              {voiceOff ? 'off' : serviceReady ? 'configured' : 'not ready'}
            </Badge>
          }
        />

        <div className="grid gap-2.5 sm:grid-cols-3">
          <Stat
            label="Voice service"
            value={state.service.configured ? 'configured' : 'not configured'}
            tone={state.service.configured ? 'green' : 'amber'}
          />
          <Stat
            label="Room"
            value={state.service.room_status}
            tone={state.service.room_status === 'not_provisioned' ? 'slate' : 'cyan'}
          />
          <Stat
            label="Bedrock add-on"
            value={state.add_on.status}
            tone={state.add_on.status === 'installed' ? 'green' : 'slate'}
          />
        </div>

        {!state.service.configured ? (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/8 px-3.5 py-3 text-[11px] leading-relaxed text-amber-100/85">
            <PlugZap className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium text-amber-100">No voice server is configured</p>
              <p className="mt-1 text-amber-100/70">{state.service.status}</p>
              {state.service.required_env.length > 0 ? (
                <p className="mt-1.5 font-mono text-[10px] text-amber-100/60">
                  {state.service.required_env.join(' · ')}
                </p>
              ) : null}
              <p className="mt-1.5 text-amber-100/60">
                Voice settings below are still saved, so this server is configured the moment a voice
                server exists. No room is created until then, because a room pointing at a missing
                SFU would report a service that cannot carry audio.
              </p>
            </div>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary !min-h-10 !px-3.5 !py-2 text-xs"
            disabled={busy !== null}
            onClick={provision}
          >
            {busy === 'provision' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Radio className="h-4 w-4" />
            )}
            {state.provisioned ? 'Re-check provisioning' : 'Provision voice'}
          </button>
        </div>

        {errorText ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/8 px-3 py-2.5 text-[11px] leading-relaxed text-red-100/90">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{errorText}</span>
          </div>
        ) : null}
        {infoText ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/8 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-100/90">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{infoText}</span>
          </div>
        ) : null}
      </Card>

      {/* --- Owner settings -------------------------------------------------- */}
      <Card>
        <CardHeader
          icon={<Activity className="h-[18px] w-[18px]" />}
          title="Voice settings"
          subtitle="What an owner may control — and only that"
          right={dirty ? <Badge tone="amber">unsaved</Badge> : null}
        />

        <div className="flex flex-col gap-4">
          <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-black/25 p-3.5">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
              checked={draft.enabled}
              onChange={(e) => patch('enabled', e.target.checked)}
            />
            <span>
              <span className="block text-sm font-semibold text-white/90">Voice enabled</span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-white/45">
                Off means no codes are issued and no session is audible, whatever the mode says.
              </span>
            </span>
          </label>

          <div>
            <span className="label">Mode</span>
            <div className="grid gap-2">
              {VOICE_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={busy === 'save'}
                  onClick={() => patch('mode', mode)}
                  className={`rounded-xl border p-3 text-left transition-all duration-200 ${
                    draft.mode === mode
                      ? 'border-cyan-400/45 bg-cyan-500/10'
                      : 'border-white/8 bg-black/25 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white/90">
                        {MODE_COPY[mode]?.label ?? mode}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-white/45">
                        {MODE_COPY[mode]?.hint}
                      </p>
                    </div>
                    {draft.mode === mode ? (
                      <Badge tone="cyan" className="shrink-0">
                        selected
                      </Badge>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="label">
              Voice range — {draft.voice_range} blocks (allowed {min}–{max})
            </span>
            <input
              className="w-full accent-violet-500"
              type="range"
              min={min}
              max={max}
              step={1}
              value={draft.voice_range}
              onChange={(e) => patch('voice_range', Number(e.target.value))}
            />
            <p className="mt-1 text-[11px] leading-relaxed text-white/40">
              How far a player can be heard in proximity mode. Values outside {min}–{max} are
              rejected by the API, not silently clamped.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className="label">Falloff start (0–1)</span>
              <input
                className="input"
                type="number"
                min={0.05}
                max={1}
                step={0.05}
                value={draft.falloff_start}
                onChange={(e) => patch('falloff_start', Number(e.target.value))}
              />
              <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                Fraction of the range at which volume begins to fall off.
              </p>
            </div>
            <div>
              <span className="label">Max participants (2–100)</span>
              <input
                className="input"
                type="number"
                min={2}
                max={100}
                step={1}
                value={draft.max_participants}
                onChange={(e) => patch('max_participants', Number(e.target.value))}
              />
              <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                Ceiling on simultaneous voice participants in one room.
              </p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-black/25 p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
                checked={draft.ignore_altitude}
                onChange={(e) => patch('ignore_altitude', e.target.checked)}
              />
              <span>
                <span className="block text-xs font-semibold text-white/90">Ignore altitude</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-white/45">
                  Treat players directly above or below each other as close.
                </span>
              </span>
            </label>
            <label
              className={`flex items-start gap-3 rounded-xl border border-white/8 bg-black/25 p-3 ${
                state.push_to_talk_available ? '' : 'opacity-50'
              }`}
            >
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
                disabled={!state.push_to_talk_available}
                checked={draft.default_push_to_talk}
                onChange={(e) => patch('default_push_to_talk', e.target.checked)}
              />
              <span>
                <span className="block text-xs font-semibold text-white/90">
                  Push-to-talk by default
                </span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-white/45">
                  {state.push_to_talk_available
                    ? 'New players start in push-to-talk; each can change it for themselves.'
                    : 'Push-to-talk is not available on this server.'}
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={busy !== null || !dirty}
              onClick={save}
            >
              {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save settings
            </button>
            {dirty ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={busy !== null}
                onClick={() => {
                  setDirty(false);
                  void load();
                }}
              >
                Discard
              </button>
            ) : null}
          </div>
        </div>
      </Card>

      {/* --- Privacy, read-only by construction ------------------------------ */}
      <Card>
        <CardHeader
          icon={<ShieldCheck className="h-[18px] w-[18px]" />}
          title="Recording and storage"
          subtitle="Locked off — there is no control to change these"
          right={
            <Badge tone={state.recording_enabled || state.audio_storage_enabled ? 'red' : 'green'}>
              {state.recording_enabled || state.audio_storage_enabled ? 'enabled' : 'off'}
            </Badge>
          }
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <LockedFlag label="Recording" value={state.recording_enabled} />
          <LockedFlag label="Audio storage" value={state.audio_storage_enabled} />
        </div>
        <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-white/45">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
          These are shown so you can see them rather than assume them. The owner settings API accepts
          no field for either, and the schema has no microphone or volume field for another player —
          so this panel cannot offer one. Voice is never recorded or stored by OG HOST, and no audio
          bucket exists in storage.
        </p>
      </Card>

      {/* --- Bedrock add-on -------------------------------------------------- */}
      <Card>
        <CardHeader
          icon={<Puzzle className="h-[18px] w-[18px]" />}
          title="Bedrock add-on"
          subtitle="How positions and in-game codes reach the panel"
          right={
            <Badge tone={state.add_on.status === 'installed' ? 'green' : 'slate'}>
              {state.add_on.status}
            </Badge>
          }
        />

        <dl className="grid gap-2 sm:grid-cols-2">
          <Fact label="Add-on version" value={state.add_on.version} />
          <Fact label="Detected engine version" value={state.add_on.detected_engine_version} />
          <Fact label="Detected script API" value={state.add_on.detected_script_api_version} />
          <Fact
            label="@minecraft/server-net"
            // Null means never probed. Rendering it as "no" would claim a test
            // that did not happen.
            value={
              state.add_on.server_net_available === null
                ? null
                : state.add_on.server_net_available
                  ? 'available'
                  : 'unavailable'
            }
            unknownLabel="unknown — never probed"
          />
          <Fact
            label="Last position sync"
            value={state.add_on.last_position_sync_at}
            formatter={(v) => new Date(v).toLocaleString()}
          />
        </dl>

        {state.add_on.error ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/8 px-3 py-2.5 text-[11px] leading-relaxed text-red-100/90">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{state.add_on.error}</span>
          </div>
        ) : null}

        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-[11px] leading-relaxed text-white/55">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
          <div>
            <p className="font-medium text-white/70">
              Proximity mode needs this add-on; global mode does not
            </p>
            <p className="mt-1">
              {positionsFlowing
                ? 'Positions are being reported and are fresh.'
                : state.mode === 'global'
                  ? 'No positions have been reported. Global mode does not need them.'
                  : 'No fresh positions have been reported, so in proximity mode nobody is audible — a player with a stale or unknown position is never treated as hearable.'}
            </p>
            <p className="mt-1.5">
              The agent can install add-ons ({'"addon_install"'}, handled by{' '}
              <span className="font-mono text-[10px]">AddonInstaller</span>), and you can upload a
              behaviour pack on the Add-ons tab. What OG HOST does not yet ship is the voice behaviour
              pack itself, so until one is installed this server reports positions as unknown rather
              than pretending proximity works.
            </p>
          </div>
        </div>
      </Card>

      {/* --- Pair a browser companion --------------------------------------- */}
      <Card>
        <CardHeader icon={<Mic className="h-[18px] w-[18px]" />} title="Pair a voice device" subtitle="Issue a one-time code for the browser companion" />
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            className="input min-w-0 flex-1"
            value={pairPlayerName}
            onChange={(event) => setPairPlayerName(event.target.value)}
            maxLength={32}
            placeholder="Minecraft player name"
            aria-label="Minecraft player name for voice pairing"
          />
          <button type="button" className="btn-primary shrink-0" disabled={busy !== null || !pairPlayerName.trim() || !state.enabled || state.mode === 'disabled'} onClick={() => void issuePairingCode()}>
            {busy === 'pair-code' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Issue pairing code
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-white/45">Share the code privately with that player. It expires in two minutes and is usable once. They open this site followed by <span className="font-mono">/voice</span> on the device they’ll use for voice.</p>
        {pairingCode ? (
          <div className="mt-4 rounded-xl border border-cyan-300/25 bg-cyan-300/10 p-4">
            {clock < pairingCode.expiresAt ? <>
              <p className="text-xs text-cyan-100/70">One-time code · expires in {Math.max(1, Math.ceil((pairingCode.expiresAt - clock) / 1000))} seconds</p>
              <p className="mt-1 font-mono text-3xl font-semibold tracking-[0.25em] text-white">{pairingCode.code}</p>
            </> : <p className="text-sm text-amber-100">This code expired. Issue a new one.</p>}
          </div>
        ) : null}
      </Card>

      {/* --- Players --------------------------------------------------------- */}
      <Card>
        <CardHeader
          icon={<Users className="h-[18px] w-[18px]" />}
          title="Players on voice"
          subtitle="Status reported by each player's own device"
          right={<Badge tone={state.connected_players > 0 ? 'green' : 'slate'}>{state.connected_players} connected</Badge>}
        />

        <div className="grid gap-2.5 sm:grid-cols-3">
          <Stat label="Connected" value={String(state.connected_players)} tone="green" />
          <Stat label="Speaking now" value={String(state.active_speakers)} tone="cyan" />
          <Stat label="Paired players" value={String(state.linked_players)} tone="violet" />
        </div>

        {state.sessions.length === 0 ? (
          <p className="mt-4 text-xs text-white/45">
            No live voice sessions. A player pairs by entering the code shown in game on the companion
            app; sessions expire and disappear from here.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {state.sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-col gap-2 rounded-xl border border-white/8 bg-black/25 px-3.5 py-3 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-white/90">
                      {session.player_name}
                    </p>
                    {session.transmitting ? (
                      <Badge tone="green">
                        <Mic className="h-3 w-3" /> transmitting
                      </Badge>
                    ) : (
                      <Badge tone="slate">
                        <MicOff className="h-3 w-3" /> silent
                      </Badge>
                    )}
                    <Badge tone={session.connected ? 'cyan' : 'slate'}>
                      {session.connected ? 'connected' : 'idle'}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-[10px] leading-relaxed text-white/40">
                    {session.platform}
                    {session.device_name ? ` · ${session.device_name}` : ''} · last seen{' '}
                    {session.last_seen_at ? new Date(session.last_seen_at).toLocaleString() : '—'}
                  </p>
                  {/* A read-only status, never a control: this is the player's own
                      device permission as their device reported it. */}
                  <p className="mt-1 text-[10px] text-white/35">
                    Microphone permission on their device:{' '}
                    <span className="text-white/55">{session.mic_permission_label}</span>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-ghost shrink-0 !min-h-9 !px-3 !py-1.5 text-xs"
                  disabled={busy !== null}
                  onClick={() => disconnect(session.id, session.player_name)}
                >
                  {busy === `disconnect:${session.id}` ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" />
                  )}
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-white/45">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
          Disconnecting ends voice access only — the player stays in Minecraft and can pair again with
          a fresh code. An owner cannot mute, unmute or change another player’s microphone: their
          device decides that, and there is no API field here that would allow it.
        </p>
      </Card>

      {/* --- Groups and events ---------------------------------------------- */}
      <Card>
        <CardHeader
          icon={<Activity className="h-[18px] w-[18px]" />}
          title="Groups and recent events"
          subtitle="Audit trail for this server's voice"
          right={
            state.connection_failures > 0 ? (
              <Badge tone="red">{state.connection_failures} failures</Badge>
            ) : (
              <Badge tone="green">no failures</Badge>
            )
          }
        />

        {state.groups.length > 0 ? (
          <div className="mb-4">
            <span className="label">Active groups</span>
            <ul className="flex flex-col gap-1.5">
              {state.groups.map((group) => (
                <li
                  key={group.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/25 px-3 py-2 text-[11px]"
                >
                  <span className="truncate text-white/80">{group.name}</span>
                  <span className="shrink-0 text-white/35">{group.kind}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {state.recent_events.length === 0 ? (
          <p className="text-xs text-white/45">No voice events recorded yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {state.recent_events.map((event, index) => (
              <li
                key={`${event.event_type}-${event.created_at}-${index}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/25 px-3 py-2 text-[11px]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {event.is_failure ? (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-300" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300/70" />
                  )}
                  <span className={`truncate ${event.is_failure ? 'text-red-200/85' : 'text-white/60'}`}>
                    {event.event_type}
                  </span>
                </span>
                <span className="shrink-0 text-white/30">
                  {new Date(event.created_at).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* --- Honest limits --------------------------------------------------- */}
      <Card>
        <CardHeader icon={<Info className="h-[18px] w-[18px]" />} title="What has not been proven" />
        <p className="text-[11px] leading-relaxed text-white/50">
          The voice backend is covered by unit tests — proximity gain, dimension separation, the ten
          permission states, token derivation and pairing-code handling. What has never happened is
          the end-to-end path: no real microphone capture, no two-way audio, no measured latency, no
          companion app build, and no live Bedrock position sync. Until a real client has carried
          audio, treat every status above as configuration state rather than as working voice chat.
          See <span className="font-mono text-[10px]">docs/VOICE-ARCHITECTURE.md</span>.
        </p>
      </Card>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: 'green' | 'amber' | 'cyan' | 'slate' | 'violet' }) {
  return (
    <div className="rounded-xl border border-white/8 bg-black/25 px-3.5 py-3">
      <p className="text-[10px] uppercase tracking-wider text-white/35">{label}</p>
      <div className="mt-1.5">
        <Badge tone={tone}>{value}</Badge>
      </div>
    </div>
  );
}

function LockedFlag({ label, value }: { label: string; value: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3.5 py-3">
      <span className="text-xs text-white/70">{label}</span>
      <Badge tone={value ? 'red' : 'green'}>{value ? 'on' : 'off — locked'}</Badge>
    </div>
  );
}

function Fact({
  label,
  value,
  formatter,
  unknownLabel = 'unknown',
}: {
  label: string;
  value: string | null;
  formatter?: (value: string) => string;
  unknownLabel?: string;
}) {
  return (
    <div className="rounded-xl border border-white/8 bg-black/25 px-3.5 py-2.5">
      <dt className="text-[10px] uppercase tracking-wider text-white/35">{label}</dt>
      <dd className="mt-1 truncate font-mono text-[11px] text-white/75">
        {value === null ? <span className="text-white/35">{unknownLabel}</span> : formatter ? formatter(value) : value}
      </dd>
    </div>
  );
}
