# StreamPulse Architecture & Technical Overview

This document provides a deep dive into StreamPulse's backend design, static routing infrastructure, modular services architecture, and data persistence models.

---

## 1. High-Level Architecture

StreamPulse is a lightweight, high-performance Node.js application built around native Node HTTP/WebSocket primitives and zero-cloud local data persistence.

```mermaid
flowchart TD
    subgraph DataSources["Data Sources"]
        SSN["SocialStream Ninja (WebSocket wss://io.socialstream.ninja)"]
        TwitchWS["Twitch EventSub WebSocket (wss://eventsub.wss.twitch.tv/ws)"]
        Twitch["Twitch Helix API (Fallback Polling)"]
        Media["Local Media Players (Apple Music, VLC)"]
    end

    subgraph StreamPulseCore["StreamPulse Core (server.js)"]
        StaticRouter["Static Router (server/static-router.js)"]
        WSManager["WebSocket Push Server (server/ws.js)"]
        Services["Domain Services (server/services/*)"]
        Controllers["HTTP Route Controllers (server/routes/*)"]
    end

    subgraph Clients["Clients & Consumers"]
        AdminUI["Admin & Studio Interfaces (public/*)"]
        OBS["OBS Browser Source Overlays (public/overlays/*)"]
        Companion["Bitfocus Companion & Stream Deck"]
    end

    SSN --> Services
    TwitchWS --> Services
    Twitch --> Services
    Media --> Services
    
    Services --> Controllers
    Services --> WSManager
    
    Controllers --> AdminUI
    Controllers --> Companion
    WSManager --> OBS
    StaticRouter --> AdminUI
    StaticRouter --> OBS
```

---

## 2. Directory Structure

StreamPulse organizes frontend views into clean domain categories while maintaining zero-breakage backwards compatibility for OBS browser sources:

```text
stream-credits/
├── config.json                 # Core system configuration
├── server.js                   # Server bootstrapper and process lifecycle
├── server/
│   ├── routes/                 # Native HTTP route controllers
│   │   ├── crm.js              # Community CRM endpoints
│   │   ├── game-plan.js        # Schedule and game catalog routes
│   │   ├── overlays.js         # Custom overlays & assets endpoints
│   │   ├── session.js          # Stream session lifecycle & chat history
│   │   ├── timers.js           # Stopwatches and countdown timers
│   │   ├── twitch.js           # Twitch auth, polls, and stream status
│   │   └── ...
│   ├── services/               # Core business logic and hardware pollers
│   │   ├── alerts.js           # Rule engine and alert queue
│   │   ├── chatbot.js          # Chat commands, timers, and triggers
│   │   ├── crm.js              # Chatter dossier and roster tracking
│   │   ├── game-info.js        # Twitch box art and IGDB lookup caching
│   │   ├── game-plan.js        # IGDB game queue & broadcast scheduling
│   │   ├── music.js            # Apple Music and VLC poller
│   │   ├── pdf.js              # Headless PDF export generation
│   │   ├── rate-limit.js       # Mutation & request rate limiting
│   │   ├── session-archives.js # Shared metadata-validated archive summaries
│   │   ├── share-bundle.js     # Selective bundle archive import/export
│   │   ├── ssn.js              # SocialStream Ninja WebSocket listener
│   │   ├── status.js           # Server telemetry and status snapshots
│   │   ├── twitch-eventsub.js  # Real-time Twitch EventSub WebSocket client
│   │   ├── twitch.js           # Twitch Helix API & token auto-refresher
│   │   └── ...
│   ├── static-router.js        # Cascading filesystem router
│   └── ws.js                   # WebSocket broadcast manager
├── public/
│   ├── overlays/               # Raw OBS browser source overlays
│   ├── editors/                # Studio editors (Overlay Studio, Credits, Randomizer, Game Plan)
│   ├── tools/                  # Broadcaster tools (Chat Bot, Alert Queue, Placeholders)
│   ├── library/                # Historical data (Analytics, Sessions, Highlights)
│   ├── system/                 # System administration (Dashboard, Config Editor, Backups)
│   ├── wizards/                # Interactive OBS URL generators
│   ├── css/                    # Shared stylesheets and editor themes
│   └── js/                     # Client scripts, modules, and visual filters
├── data/                       # Local JSON databases, session logs, and uploaded media
└── docs/                       # Project documentation, guides, and screenshot assets
```

---

## 3. Cascading Static Routing

To ensure that streamers' existing OBS browser sources and Bitfocus Companion configurations never break, `server/static-router.js` implements a cascading filesystem lookup. Outside `public/`, only `vendor/`, `docs/` and the filtered data files overlays read are served; everything else in the install folder returns 404:

1. **Explicit Canonical Path**: Checks if the requested path directly exists (e.g. `/overlays/credits.html`).
2. **Flat Root Fallback**: If requested via legacy flat URL (e.g. `/credits.html`), the router automatically resolves:
   - `public/overlays/<file>`
   - `public/editors/<file>`
   - `public/tools/<file>`
   - `public/library/<file>`
   - `public/system/<file>`
   - `public/wizards/<file>`
3. **Transparent Serving**: Files are served directly with proper MIME types, `ETag` caching, and range requests—without issuing HTTP 301/302 redirects that could cause latency in OBS browser sources.

---

## 4. Data Persistence & Integrity

- **Zero External Database**: All state is persisted locally inside the `data/` directory using human-readable JSON files and JSON Lines (`.jsonl`) chat archives.
- **Atomic File Writes**: Critical state updates (such as `data/stats.json`, root-level `config.json`, and `data/chatter-notes.json`) use temporary-write and rename patterns to reduce the risk of partially written JSON.
- **Graceful Shutdown**: The server traps both `SIGINT` and `SIGTERM` signals, flushing active chat buffers, persisting live viewer tallies, and closing WebSocket connections cleanly before termination.

### Historical Aggregation Cache

Category totals, milestones, and chatter dossiers share compact in-memory session summaries through `server/services/session-archives.js`. Each archive is parsed once, then reused until its size, modification/change time, or file identity changes. The cache retains aggregation inputs, not full archive payloads such as avatars, emotes, or message HTML.

Metadata checks are throttled to once every ten seconds. Archives created/updated by StreamPulse, deleted through the session API, or restored from a backup invalidate the relevant cache immediately. External file edits are picked up at the next metadata check. Malformed archives are logged and skipped until changed; filesystem failures remain visible.

Cold archive reads and metadata scans are still synchronous. This cache removes repeated archive reads/parsing, not cold loading. Full-backup ZIP creation and restore processing use a separate bounded worker service; share bundles and other exports still have their existing processing paths.

### Live-State Memory Bounds

Chat/statistics change detection keeps SHA-256 fingerprints instead of retaining another full serialized copy of each snapshot. Unchanged saves still skip disk writes and preserve the chat update timestamp; changed data and failed-write retries retain their existing persistence behavior. Serialization and hashing are still synchronous, and the live/session/lifetime data itself is not truncated by this optimization.

WebSocket broadcasts serialize once for connected, writable clients and skip serialization without subscribers. At each live broadcast or heartbeat, a client with more than 4 MiB of queued outgoing data is disconnected rather than accumulating every live update. One outgoing message can cross that high-water mark; the finite initial snapshot sequence is allowed to finish enqueueing so large snapshots do not cause immediate reconnect loops on healthy clients. Reconnecting receives the current snapshot, not a replay of transient alerts or control commands. Server ping/pong checks run every 30 seconds while clients exist and remove unresponsive connections on the next check. Shutdown clears this timer and connection-owned state.

Incoming WebSocket reports are limited to 64 KiB per message; this does not limit outgoing tournament/chat snapshots. A connection can retain at most 256 distinct slideshow-report keys, with existing keys still updateable at the limit. Closing an older reporter does not erase a newer connection's report for the same slideshow.

Alert deduplication retains at most 10,000 recent event keys, evicting the least recently accepted key at capacity and pruning records older than ten minutes during activity. Under an unusually large burst, eviction can let an old duplicate through. Removed rules release their cooldown/variant-selection state; engine shutdown clears those maps. These bounds cover transport and transient caches, not total process RSS or intentionally retained lifetime statistics.

### Browser Idle and Page Lifecycle

Tournament overlays retain bracket DOM for unchanged state and retain connector SVG paths for unchanged geometry. Connector work is coalesced into one pending animation frame. Poll countdown updates do not regenerate Poll Manager choice nodes, rewrite overlay URL preferences, or refetch an unchanged bracket. Actual vote, match, layout, and resize changes continue to update the relevant display.

Tournament initial/reconnect fetches have a ten-second deadline; a newer WebSocket update wins over an older HTTP response. Tournament and shared visibility sockets close on `pagehide`, cancel pending reconnects, and reconnect on `pageshow` without duplicating old connections. Tournament teardown also aborts pending fetches and cancels connector/confetti work. This is navigation cleanup, not a blanket `document.hidden` pause for production tournament overlays: OBS sources can report hidden while still needing live votes.

Custom-overlay runtime/editor rerenders reconcile source and selection caches against the entire current overlay model. Removed source paths and retired selections are evicted; sources on inactive pages remain cached for page switching. Late responses from retired requests cannot repopulate those caches. This bounds retention to current model references rather than clearing useful live-page caches or truncating saved designs.

The automated idle regression (`scripts/test-browser-idle.cjs`) uses isolated HTTP/WebSocket fixtures to test repeated unchanged updates, bounded redraw work, page lifecycle restoration, and Poll Manager countdown handling. Native Safari 27.2 checks of fictional fixtures also retained bracket cards and SVG paths through 60 countdown pushes and 20 resize events with no redraws or extra GETs; changed votes still updated a hidden tournament source. These are bounded behavioral checks, not an overnight Safari heap/GPU profile or proof of production memory savings.

### Backup Worker

Manual and automatic full backups and restore parsing/decompression use `server/services/backup.js` and `backup-worker.js`, keeping that ZIP work off the Node/Electron main thread. The service permits one active and two waiting operations; excess work fails explicitly rather than spawning unbounded workers. Session end/shutdown and importer flows await the required backup before resetting or replacing source data.

ZIP buffers still consume memory. Restore writes are atomic per file, not a whole-backup transaction. Off-thread processing improves main-loop availability but does not eliminate filesystem load or guarantee a fixed CPU/memory cost; see [server management](server-management.md) for operational behavior.

### Twitch Network Deadlines

OAuth/device-auth and Helix requests in `server/services/twitch.js` have a 15-second absolute deadline, including response-body consumption. Prematurely closed response streams reject instead of leaving callers pending. Existing error paths report failures; transient network failures do not clear stored refresh credentials, and a later refresh can retry. Token refresh remains single-flight.

This is a per-request limit, not a timeout for a whole paginated sync. It does not cancel every background operation on server shutdown or introduce automatic retries for mutating Twitch actions.

---

## 5. Twitch EventSub WebSocket Architecture

StreamPulse integrates directly with Twitch's native EventSub WebSocket infrastructure (`wss://eventsub.wss.twitch.tv/ws`) through `server/services/twitch-eventsub.js` for zero-latency, push-based broadcast event handling:

1. **Automatic Handshake & Subscription**: Upon connecting, the server handles the `session_welcome` message and uses the provided `session_id` to register Helix subscriptions via `POST /helix/eventsub/subscriptions`:
   - `channel.poll.begin`, `channel.poll.progress`, `channel.poll.end`
   - `channel.update` (stream category, game ID, and title changes)
   - `channel.follow`
   - `channel.subscribe`, `channel.subscription.gift`
   - `channel.cheer`
   - `channel.channel_points_custom_reward_redemption.add`
   - `channel.raid` (native incoming raids)
   - `channel.hype_train.begin`, `channel.hype_train.progress`, `channel.hype_train.end`
   - `stream.online`, `stream.offline`
2. **Keepalive Watchdog**: A sliding watchdog timer tracks incoming `session_keepalive` frames. If no message arrives within `keepalive_timeout_seconds` + 3 seconds grace period, the connection is treated as dead and automatically reconnected.
3. **Seamless URL Reconnection**: When Twitch initiates server maintenance via `session_reconnect`, the client immediately opens a secondary connection to the provided `reconnect_url` before severing the old connection, guaranteeing zero dropped notifications.
4. **Immediate Ingestion & Deduplication**: Real-time events are dispatched synchronously to `alertEngine.handleEvent`, `sessionService`, and `pollManager`. The alerts engine's built-in deduplication ensures overlapping chat-based alerts (such as SocialStream Ninja bits, raids, or subs) are not fired twice.
5. **Intelligent REST Polling Throttling & Fallback**: When EventSub is connected, background REST polling for Twitch polls (`fetchTwitchPoll`), category/title info (`fetchStreamInfo`), and stream lifecycle (`pollLifecycle`) automatically relaxes (reducing redundant REST requests by >90%). If the WebSocket disconnects, the system immediately resumes 10-second polling loops as a resilient fallback.
6. **Telemetry & Observability**: Real-time connection state (`connected`, `connecting`, `idle`), active subscription counts, and session IDs are exposed via `GET /api/status` under `twitch.eventSub`.

---

## 6. Universal State Machine Architecture

StreamPulse coordinates complex asynchronous lifecycles across server services and client runtimes using a lightweight, zero-dependency, isomorphic State Machine engine (`server/services/state-machine.js` and `public/js/state-machine.js`).

### Core Design Principles
1. **User Experience (UX)**: Zero flashing or premature alert pops; transitions between states are guarded, deterministic, and clean up background animation frames and timers.
2. **Developer Experience (DX)**: Replaces scattered constellations of multi-variable boolean flags (`paused`, `muted`, `currentTimer !== null`) with declarative transition tables, explicit state guards, and centralized entry/exit hooks.
3. **Agent Experience (AX)**: AI coding assistants, Bitfocus Companion controllers, and external scripts can query machine state and allowable transitions programmatically via `.getState()`, `.can(transition)`, `.getValidTransitions()`, and `.toSnapshot()`.

### Alert Engine State Machine
The Alert Engine (`server/services/alerts.js`) is governed by an explicit finite state machine with states:
- `IDLE`: No active alert, queue empty. Ready to enqueue or dispatch.
- `QUEUED`: Alerts waiting in queue.
- `PLAYING`: Alert actively displaying on-screen.
- `PAUSED`: Queue processing halted.
- `MUTED`: Alerts held silently.

Every call to `engine.getQueueState()` exposes `state` and `machine` metadata alongside backward-compatible queue counters:
```json
{
  "pending": 0,
  "current": null,
  "paused": false,
  "muted": false,
  "state": "IDLE",
  "machine": {
    "id": "alert-engine",
    "state": "IDLE",
    "validTransitions": ["ENQUEUE", "PAUSE", "MUTE"]
  }
}
```

