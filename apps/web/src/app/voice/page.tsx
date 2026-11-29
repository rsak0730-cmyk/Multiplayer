'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createLocalAudioTrack, Room, RoomEvent, Track } from 'livekit-client';
import Link from 'next/link';

type Pairing = {
  session_token: string;
  session_id: string;
  server_id: string;
  server_name: string;
  player_name: string;
  sfu_url: string | null;
  voice_service_ready: boolean;
};

type AudibleResponse = {
  speakers?: Array<{ session_id: string; volume: number }>;
};

const STORAGE_KEY = 'oghost.voice.session.v1';

async function responseJson(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Voice request failed.');
  return body;
}

export default function VoiceCompanionPage() {
  const [code, setCode] = useState('');
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [status, setStatus] = useState('Enter the one-time code provided by your server owner.');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const deafenedRef = useRef(false);
  const audioTrackRef = useRef<Awaited<ReturnType<typeof createLocalAudioTrack>> | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Pairing;
        if (parsed.session_token && parsed.server_id && parsed.session_id) {
          setPairing(parsed);
          setStatus(`Paired with ${parsed.server_name} as ${parsed.player_name}.`);
        }
      }
    } catch {
      sessionStorage.removeItem(STORAGE_KEY);
    }
    return () => {
      audioTrackRef.current?.stop();
      void roomRef.current?.disconnect();
    };
  }, []);

  const pairDevice = useCallback(async () => {
    setBusy(true);
    setStatus('Checking code…');
    try {
      const result = await responseJson(await fetch('/api/voice/link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), platform: 'web', device_name: navigator.userAgent.slice(0, 60), app_version: 'web-1' }),
      })) as Pairing;
      setPairing(result);
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(result));
      setStatus(`Paired with ${result.server_name} as ${result.player_name}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not pair this device.');
    } finally {
      setBusy(false);
    }
  }, [code]);

  const connect = useCallback(async (withMic: boolean) => {
    if (!pairing) return;
    if (roomRef.current) return;
    setBusy(true);
    setStatus(withMic ? 'Requesting microphone permission…' : 'Connecting in listen-only mode…');
    let localTrack: Awaited<ReturnType<typeof createLocalAudioTrack>> | null = null;
    let room: Room | null = null;
    try {
      // Capture is only started after the player explicitly presses the mic button.
      if (withMic) localTrack = await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });

      if (withMic) {
        await responseJson(await fetch('/api/voice/session', {
          method: 'PATCH',
          headers: { authorization: `Bearer ${pairing.session_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ mic_permission_state: 'permission_granted', connected: true, transmitting: false }),
        }));
      }

      const tokenResult = await responseJson(await fetch('/api/voice/session', {
        method: 'POST', headers: { authorization: `Bearer ${pairing.session_token}` },
      }));
      if (typeof tokenResult.sfu_url !== 'string' || typeof tokenResult.token !== 'string') {
        throw new Error('The voice service is not configured for this server yet. Ask the owner to configure LiveKit.');
      }

      room = new Room({ adaptiveStream: true, dynacast: true });
      room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
        if (track.kind === Track.Kind.Audio) {
          const element = track.attach();
          element.autoplay = true;
          element.dataset.voiceIdentity = participant.identity;
          document.body.append(element);
        }
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((element) => element.remove()));
      room.on(RoomEvent.Disconnected, () => {
        // If the SFU drops, fail closed: never leave a live microphone track
        // capturing after the voice transport has disappeared.
        audioTrackRef.current?.stop();
        audioTrackRef.current = null;
        setMicEnabled(false);
        setConnected(false);
        roomRef.current = null;
        void fetch('/api/voice/session', {
          method: 'DELETE', headers: { authorization: `Bearer ${pairing.session_token}` },
        });
      });

      await room.connect(tokenResult.sfu_url, tokenResult.token);
      roomRef.current = room;
      if (localTrack) {
        await room.localParticipant.publishTrack(localTrack);
        audioTrackRef.current = localTrack;
        await responseJson(await fetch('/api/voice/session', {
          method: 'PATCH',
          headers: { authorization: `Bearer ${pairing.session_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ mic_permission_state: 'mic_active', connected: true, transmitting: true }),
        }));
        setMicEnabled(true);
      } else {
        await fetch('/api/voice/session', {
          method: 'PATCH', headers: { authorization: `Bearer ${pairing.session_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ connected: true, transmitting: false }),
        });
      }
      setConnected(true);
      setStatus(`Connected to ${pairing.server_name}${withMic ? ' with microphone on.' : ' in listen-only mode.'}`);
    } catch (error) {
      localTrack?.stop();
      if (room) await room.disconnect();
      setStatus(error instanceof Error ? error.message : 'Could not connect to voice.');
    } finally {
      setBusy(false);
    }
  }, [pairing]);

  useEffect(() => {
    if (!connected || !pairing) return;
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(`/api/voice/${pairing.server_id}/audible`, {
          headers: { authorization: `Bearer ${pairing.session_token}` }, cache: 'no-store',
        });
        if (!response.ok) return;
        const data = await response.json() as AudibleResponse;
        const volumes = new Map((data.speakers ?? []).map((speaker) => [`p-${speaker.session_id}`, Math.max(0, Math.min(1, speaker.volume))]));
        for (const participant of roomRef.current?.remoteParticipants.values() ?? []) {
          participant.setVolume(deafenedRef.current ? 0 : (volumes.get(participant.identity) ?? 0));
        }
      } catch { /* Keep the last volume briefly if the control plane is unreachable. */ }
    };
    void poll();
    const timer = window.setInterval(() => { if (active) void poll(); }, 1200);
    return () => { active = false; window.clearInterval(timer); };
  }, [connected, pairing]);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !pairing || !audioTrackRef.current) return;
    const next = !micEnabled;
    setBusy(true);
    try {
      if (next) {
        audioTrackRef.current.unmute();
        await responseJson(await fetch('/api/voice/session', {
          method: 'PATCH', headers: { authorization: `Bearer ${pairing.session_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ mic_permission_state: 'mic_active', connected: true, transmitting: true }),
        }));
      } else {
        audioTrackRef.current.mute();
        await responseJson(await fetch('/api/voice/session', {
          method: 'PATCH', headers: { authorization: `Bearer ${pairing.session_token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ mic_permission_state: 'mic_muted', connected: true, transmitting: false }),
        }));
      }
      setMicEnabled(next);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not change microphone state.');
    } finally { setBusy(false); }
  }, [micEnabled, pairing]);

  const disconnect = useCallback(async () => {
    if (pairing) {
      try {
        await fetch('/api/voice/session', { method: 'DELETE', headers: { authorization: `Bearer ${pairing.session_token}` } });
      } catch { /* Local capture must still stop if the network is unavailable. */ }
    }
    audioTrackRef.current?.stop();
    audioTrackRef.current = null;
    await roomRef.current?.disconnect();
    roomRef.current = null;
    setConnected(false);
    setMicEnabled(false);
    setDeafened(false);
    setPairing(null);
    sessionStorage.removeItem(STORAGE_KEY);
    setStatus('Disconnected. Pair again with a new code when you are ready.');
  }, [pairing]);

  const toggleDeafen = useCallback(() => {
    const next = !deafened;
    for (const participant of roomRef.current?.remoteParticipants.values() ?? []) participant.setVolume(next ? 0 : 1);
    deafenedRef.current = next;
    setDeafened(next);
  }, [deafened]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-5 py-10 text-white">
      <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl sm:p-8">
        <Link href="/" className="text-sm text-white/55 hover:text-white">← OG HOST</Link>
        <p className="mt-8 text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">OG VOICE · BROWSER COMPANION</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Voice for your world</h1>
        <p className="mt-3 text-sm leading-6 text-white/65">Pair with a one-time code from your server owner. Your microphone stays off until you explicitly enable it.</p>

        {!pairing ? (
          <div className="mt-8 space-y-4">
            <label className="block text-sm font-medium" htmlFor="voice-code">One-time pairing code</label>
            <input id="voice-code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="one-time-code" maxLength={8} placeholder="ABCDEFGH" className="w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 font-mono text-xl tracking-[0.25em] outline-none focus:border-cyan-300" />
            <button disabled={busy || code.trim().length !== 8} onClick={() => void pairDevice()} className="w-full rounded-xl bg-cyan-300 px-4 py-3 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">{busy ? 'Pairing…' : 'Pair device'}</button>
            <p className="text-xs leading-5 text-white/45">Codes expire quickly and can only be used once. Ask the server owner to issue a fresh one if needed.</p>
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            <div className="rounded-xl border border-white/10 bg-black/20 p-4">
              <p className="text-xs uppercase tracking-wider text-white/45">Paired player</p>
              <p className="mt-1 font-medium">{pairing.player_name} <span className="text-white/45">· {pairing.server_name}</span></p>
              <p className="mt-2 text-xs text-white/45">{pairing.voice_service_ready ? 'Voice service is provisioned.' : 'Voice service may still need configuration.'}</p>
            </div>
            {!connected ? <>
              <button disabled={busy} onClick={() => void connect(false)} className="w-full rounded-xl border border-white/15 px-4 py-3 font-semibold hover:bg-white/5 disabled:opacity-40">{busy ? 'Connecting…' : 'Join voice · listen only'}</button>
              <button disabled={busy} onClick={() => void connect(true)} className="w-full rounded-xl bg-cyan-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">{busy ? 'Connecting…' : 'Join and enable microphone'}</button>
            </> : <>
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">Connected. {micEnabled ? 'Microphone is on.' : 'Listen-only mode.'}</div>
              {audioTrackRef.current && <button disabled={busy} onClick={() => void toggleMic()} className="w-full rounded-xl border border-white/15 px-4 py-3 font-semibold hover:bg-white/5">{micEnabled ? 'Mute microphone' : 'Unmute microphone'}</button>}
              <button onClick={toggleDeafen} className="w-full rounded-xl border border-white/15 px-4 py-3 font-semibold hover:bg-white/5">{deafened ? 'Undeafen' : 'Deafen'}</button>
              <button disabled={busy} onClick={() => void disconnect()} className="w-full rounded-xl border border-rose-400/30 px-4 py-3 font-semibold text-rose-200 hover:bg-rose-400/10">Disconnect and unpair</button>
            </>}
          </div>
        )}
        <p role="status" aria-live="polite" className="mt-5 min-h-6 text-sm text-white/65">{status}</p>
        <p className="mt-6 border-t border-white/10 pt-4 text-xs leading-5 text-white/40">Audio uses LiveKit when the server owner has configured it. Keep this page open during play. Use headphones to reduce echo.</p>
      </section>
    </main>
  );
}
