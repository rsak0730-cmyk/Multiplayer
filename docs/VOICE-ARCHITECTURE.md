# OG VOICE — architecture

Proximity voice chat for Minecraft Bedrock servers hosted through OG HOST.

This document is the authority for one claim made in code: `computeAudibleSpeakers`
in `packages/shared/src/voice.ts` states that the server can never make a
participant's microphone active, and points here. That rule, and the boundaries
around it, are what the rest of this file exists to explain.

Everything below describes code that exists in this repository. Where something
has never been executed against real audio, it says so — see
[Verification status](#verification-status).

---

## 1. The trust boundary that shapes everything

Three parties are involved, and each is trusted with exactly one thing:

| Party | Trusted to decide | Never trusted to decide |
| --- | --- | --- |
| **The player's device** (companion app) | Whether its own microphone is capturing | Anything about another player |
| **The Minecraft server** (via the Bedrock add-on) | Where players are, and which code a player was shown | Whether anyone may speak |
| **The OG HOST panel** | Room membership, routing rules, session lifetime | Whether a player's microphone is on |

The consequence is the rule the code cites: **`micActive` is set by the companion
application after the device operating system has granted permission and the
player has explicitly unmuted.** No server-side code path can set it. A panel
owner, an agent, and the database itself are all on the wrong side of that
boundary.

This is enforced structurally rather than by convention, in three places:

1. `voiceConfigPatchSchema` (`apps/web/src/lib/voice/validation.ts`) has no field
   for another player's microphone, volume or recording. An owner cannot send what
   the schema does not accept.
2. The only route that writes `mic_permission_state` is `PATCH /api/voice/session`,
   reachable solely with that device's own session token.
3. `DELETE /api/voice/:serverId/sessions/:sessionId` — an owner disconnecting a
   player — writes `revoked_at`, `revoke_reason`, `connected` and `transmitting`.
   It deliberately does **not** write `mic_permission_state`. The player is
   silenced by losing the session, not by having their permission rewritten, so
   the record of what their device reported stays true.

---

## 2. The chain from a world to audible voice

Voice only works if every link holds. This is the honest state of each.

| # | Link | Backend | Status |
| --- | --- | --- | --- |
| 1 | Server creation provisions voice config + room | `provisionVoiceForServer`, called from `POST /api/servers` and from the dashboard | **Wired** |
| 2 | The Bedrock add-on is installed on the server | `addon_install` → `AddonInstaller` (compiles, unit-tested) | **Mechanism exists; the voice behaviour pack itself is not shipped** |
| 3 | The add-on reports player identity and position | `POST /api/agent/voice/positions` → `voice_positions` | Written, never run |
| 4 | A code is issued in game | `POST /api/voice/:serverId/code`, `lib/voice/issue-code.ts` | Written, never run |
| 5 | The companion redeems the code → link + device session | `POST /api/voice/link`, `POST /api/voice/session` | Written, never run |
| 6 | The companion requests a LiveKit token | `lib/voice/tokens.ts` | Written, never run |
| 7 | The companion joins the SFU | `/voice` browser companion using `livekit-client` | **Browser MVP built; native app and real-audio validation remain** |
| 8 | Proximity gain is applied per listener | `computeAudibleSpeakers` | **Unit-tested** (97 tests) |
| 9 | The owner sees and controls it | `VoicePanel.tsx`, `GET/PATCH /api/voice/:serverId` | **Built**; never loaded in a browser against a live service |

Link 2 is the one people mis-read, so it is worth being precise. The agent *can*
install add-ons: `addon_install` is in the command vocabulary
(`packages/shared/src/commands.ts`) and routed to a handler in
`CommandDispatcher`, and `AddonInstaller` classifies a manifest, extracts inside a
confined root, and registers the pack in the world's pack list so BDS actually
loads it. What does not exist is the **voice behaviour pack artifact** — the
scripts that report positions and show a code in game. Without it, link 3 has
nothing to send, and proximity mode has no positions to route on.

---

## 3. Identity and pairing

Bedrock does not expose a player's XUID to a behaviour pack cleanly, so OG HOST
does not try to authenticate a player by their Microsoft identity. Instead it
uses a **short-lived verification code** displayed in game and typed into the
companion app.

| Property | Value |
| --- | --- |
| Alphabet | `ABCDEFGHJKMNPQRSTUVWXYZ23456789` — 31 characters, no `I L O 0 1` |
| Length | 8 |
| Entropy | `8 × log₂(31)` ≈ 39.9 bits |
| TTL | `VOICE_CODE_TTL_SECONDS` = 120 |
| Attempts | `VOICE_CODE_MAX_ATTEMPTS` = 5 |
| Storage | `voice_verification_codes.code_hash` — SHA-256 only, never the code |

The ambiguous characters are excluded because the code is read off a game screen
and typed on a phone. Attempt-exhaustion and expiry are distinct outcomes, but
**every failure returns 401** and no error message contains the code or its hash —
otherwise the response becomes an oracle.

`voice_player_links` deliberately has **no `auth.users` column**. A linked player
is a Minecraft player attached to a server, not a panel account; most of them will
never have one. Adding the column would imply a relationship that does not exist.

---

## 4. Token model

Room and identity are **derived, never accepted from the client**. A caller cannot
ask for a token to someone else's room or with someone else's identity, because
neither is an input.

| Claim | Value | Source |
| --- | --- | --- |
| room | `oghost-<server-uuid>` | `voiceRoomName(serverId)` — validates the UUID and throws otherwise |
| identity (`sub`) | `p-<session-uuid>` | `voiceParticipantIdentity(sessionId)` |
| `roomJoin` | `true` | |
| `canPublish` | `canPublishForState(state)` | follows the device's *reported* permission |
| `canPublishData` | **always `false`** | no data-channel authority |
| `canUpdateOwnMetadata` | **always `false`** | metadata is not a client-controlled surface |
| TTL | may be shortened by config, **never lengthened** | |

LiveKit room names must match `[A-Za-z0-9_-]+`, hence the fixed prefix on the raw
UUID. The prefix also makes OG HOST rooms identifiable in LiveKit's own tooling
without exposing anything sensitive.

### The ten permission states

`canPublishForState` returns `true` for exactly three:

```
permission_granted · mic_active · mic_muted
```

and `false` for the other seven (`not_requested`, `permission_required`,
`permission_denied`, `permission_permanently_denied`, `permission_revoked`,
`device_unavailable`, `disconnected`).

Two of those decisions are subtle and deliberate:

- **`mic_muted` receives publish capability.** Muted means the device is not
  sending, not that it is forbidden. Revoking the capability on mute would make
  unmuting require a new token round trip.
- **`permission_granted` receives it, but that is not capture.** The OS has
  allowed the microphone; the player has not necessarily started speaking. The
  companion must still wait for the player. Granting a capability is not starting
  a microphone, and the dashboard renders these as two separate facts — an OS
  grant is never shown as a live microphone.

---

## 5. Proximity routing

`computeAudibleSpeakers(listener, participants, config)` is the authoritative
routing rule and is a **pure function**, so it can be tested exhaustively. It
applies, in order:

1. `mode === 'disabled'` → nobody is audible.
2. `listener.deafened` → the listener hears nobody, regardless of mode or groups.
3. Self is excluded — you never hear your own microphone.
4. `!speaker.micActive` → skipped. There is nothing to route. **This is the line
   the server cannot influence.**
5. Individual mute wins over everything, including a shared group.
6. A shared group is heard at full volume regardless of distance.
7. Otherwise: dimension separation, then range cutoff, then fade from
   `falloffStart`.

**Dimension separation is absolute.** Players in different dimensions never hear
each other, at any distance.

**A stale or unknown position is never audible.** `POSITION_FRESHNESS_MS` is
10 000 and freshness is checked in both directions (`age <= 10s && age >= -10s`)
to tolerate clock skew without letting a future-dated position count as fresh. A
player whose position has never been reported, or whose dimension is unknown, is
excluded — the safe answer, since guessing a position would either silence
somebody who should be heard or expose them to somebody who should not.

| Setting | Default | Limits |
| --- | --- | --- |
| `voice_range` | 32 blocks | 4–512 (`MIN_VOICE_RANGE`/`MAX_VOICE_RANGE`) |
| `falloff_start` | 0.5 | `> 0` and `<= 1` |
| `mode` | `proximity` | `proximity` \| `global` \| `disabled` |
| `max_participants` | 10 | 2–100 |

Out-of-range values are **rejected by the API, not silently clamped** — a clamped
value would make the dashboard disagree with the database.

`global` mode is the fallback that works without link 2/3: everyone hears
everyone, and no positions are needed.

---

## 6. Data model

Eleven tables, added by migrations 006 and 008. All are RLS-enabled.

| Table | Purpose |
| --- | --- |
| `voice_server_configs` | Per-server settings: mode, range, falloff, push-to-talk, privacy flags, add-on status |
| `voice_rooms` | Server → LiveKit room mapping and SFU URL |
| `voice_player_links` | A Minecraft player linked to a server (no `auth.users` column, by design) |
| `voice_verification_codes` | Pairing codes — `code_hash` only |
| `voice_device_sessions` | A device's live session: token hash, permission state, connection, expiry |
| `voice_positions` | Reported player positions |
| `voice_player_preferences` | Per-player deafen/mute/push-to-talk choices |
| `voice_groups` / `voice_group_members` | Groups heard at full volume |
| `voice_service_health` | SFU reachability, relay mode, TURN, participant counts — measured, never assumed |
| `voice_connection_events` | Audit trail, including failures |

Two postures are worth calling out:

- **`voice_positions` has RLS enabled, no policy, and every privilege revoked.**
  Positions are written by the add-on or the agent through the service role and
  read by the routing layer. No browser session can read or write them, and the
  absence of a policy is the enforcement — a table with RLS on and no policy
  denies everyone except the service role.
- **The other six policy-less voice tables are protected by one belt, not two.**
  They inherit `authenticated` SELECT from the project's default ACL, and that
  grant is inert only because RLS denies by default when no policy exists. They
  are unreachable from a browser session today; adding a policy to one without
  also revoking the inherited grant would change that. `docs/SECURITY.md` records
  this explicitly rather than describing the weaker guarantee as the stronger
  one.
- **`recording_enabled` and `audio_storage_enabled` default to `false`, have no
  API field that can change them, and there is no audio bucket in storage.** OG
  HOST never records or stores voice. The dashboard displays both flags so an
  owner can see the state rather than assume it.

`voice_service_health.relay_mode` is reported as measured. `'unknown'` means
untested and must be displayed as unknown rather than as `'direct'` — claiming
direct connectivity that was never measured is how a NAT problem gets hidden
until a friend cannot hear anyone.

---

## 7. The voice service dependency

Voice routing needs a Selective Forwarding Unit. OG HOST uses LiveKit
(self-hosted, Apache-2.0), configured by three environment variables:

```
LIVEKIT_URL · LIVEKIT_API_KEY · LIVEKIT_API_SECRET
```

When they are absent, `provisionVoiceForServer` still saves the configuration row
but **does not create a room**, and returns `ready: false` with an explanation.
Creating a room row pointing at a non-existent SFU would make the dashboard
report a ready service that cannot carry audio — the "never pretend it installed"
failure the rest of this project is built to avoid.

Voice settings therefore survive a missing SFU: the server is already configured
the moment a voice service exists, and re-running provisioning is idempotent. It
never overwrites settings an owner has chosen.

Provisioning happens on server creation (`POST /api/servers`) and can be repeated
from the dashboard's Voice tab. It is **best-effort at creation**: a missing SFU
must not fail server creation, because the Minecraft server is the product and
voice is an addition to it. The outcome is returned to the client verbatim so the
Creation Studio can report what actually happened.

---

## 8. Browser companion MVP and verification status

The owner can issue a short-lived one-time code in the server Voice panel. A player opens `/voice`, redeems the code, and may join listen-only or explicitly grant microphone access and join with audio. The page uses `livekit-client`, keeps its session credential in tab-scoped `sessionStorage`, polls the authoritative audible-speaker endpoint, applies returned gain per participant, and stops local capture when disconnecting or when the SFU disconnects. It does not capture audio before the player chooses the microphone-enabled join action. This is a browser companion, not a native Android/iOS app, and it still depends on a configured reachable LiveKit service.

The Bedrock behavior pack remains unshipped, so there is no in-game code display or authoritative position reporting. Owners can issue a code from the panel for the browser MVP, but proximity mode cannot work as intended until the add-on is built, installed, and tested. Global mode can avoid position dependence but still requires the SFU and two real clients.

**Unit-tested and passing** — 97 tests in `packages/shared/tests/voice.test.ts`,
plus 5 voice test files in `apps/web/tests` covering proximity, validation,
tokens, credentials and pairing:

- Proximity gain, range cutoff and fade
- Dimension separation
- All ten permission states and which receive publish capability
- Room and identity derivation — proven to be derived, never accepted
- TTL may shorten, never lengthen; `canPublishData` and `canUpdateOwnMetadata`
  are always `false`
- Code format, TTL, attempt limits, and that no failure message leaks a code or
  hash
- Replay is rejected before expiry is reported, and attempt-exhaustion before
  expiry

**Never executed:**

- Real microphone capture and two-way audio through the new `/voice` browser companion
- Measured voice latency
- A native Android/iOS companion build (the current client is a browser page)
- Live Bedrock position sync from a real add-on
- NAT traversal and TURN behaviour on real networks
- Any of the nine voice routes under a real browser session
- The owner Voice tab loaded against a live voice service

**Schema state is verified against the live database**: 11 tables — the name set
is identical to migrations 006/008 — all RLS-enabled, with 68 constraints, 24
indexes, 11 table comments, 10 column comments, 4 triggers and 4 owner-scoped
policies. Seven of the eleven have no policy at all, so RLS default-deny refuses
every row; `voice_positions` additionally has all privileges revoked. See
`docs/SECURITY.md`, including the note there about an inherited SELECT grant being
inert under RLS rather than absent.

Until a real client has carried audio, every status shown in the dashboard is
**configuration state**, not evidence of working voice chat.

---

## 9. Prior art and why this design

`Alaydriem/bedrock-voice-chat` (CHPL 1.1) was read as prior art only; no code is
derived from it. The VCMC add-on has no licence and no published source, so it
was not used at all.

`@minecraft/server-net` and `@minecraft/server-admin` are the only server-to-voice
transport available to a behaviour pack. Both are experimental APIs and neither
is available on Realms, which is why OG VOICE targets self-hosted servers only.

Because no stable player identity is exposed to a behaviour pack, the
verification-code model in §3 is not a workaround — it is the only identity
mechanism the platform actually offers.
