# Multiplayer Bingo (LAN)

**Multiplayer Bingo (LAN)** turns co-op streams, couch races, and community game nights into live multi-player Bingo matches right over your local network. Each player gets a private, uniquely shuffled card on their own phone, tablet, or second PC while StreamPulse tracks claims, winning lines, and standings for your OBS broadcast overlay.

> [!NOTE]
> **Opt-In Module**: Multiplayer Bingo (LAN) is disabled by default. Enable **Multiplayer Bingo (LAN)** under **System → Config → Modules & Services → Overlays & Interactive Games** (`multiplayer_bingo_enabled: true`), then open **Tools → Audience & Interactive → Multiplayer Bingo (LAN)** (`/tools/bingo.html`).

<div class="doc-gallery doc-gallery--2">
  <figure>
    <img src="images/multiplayer-bingo-studio.png" alt="Multiplayer Bingo Host Studio showing LAN share URL, Four Corners toggle, and Host Caller pending player calls">
    <figcaption><strong>Host Studio &amp; Host Caller</strong>Share LAN IP player links, toggle Four Corners, and confirm or dismiss incoming player calls.</figcaption>
  </figure>
  <figure class="is-portrait">
    <img src="images/multiplayer-bingo-player.png" alt="Mobile LAN player bingo card showing stamped squares and pending host confirmation">
    <figcaption><strong>LAN Player Card</strong>Scoped token-only card on phones or tablets with live stamped and pending states.</figcaption>
  </figure>
  <figure>
    <img src="images/multiplayer-bingo-overlay.png" alt="Multiplayer Bingo OBS broadcast overlay displaying multiple live player cards">
    <figcaption><strong>OBS Broadcast Overlay</strong>Show all player cards in a Multi-Card Grid, Lockout Master Board, Standings Strip, or Single Card.</figcaption>
  </figure>
</div>

---

## 1. Prompt Packs & Game Modes

Create and save reusable **Prompt Packs** for different games, speedruns, or recurring events:

- **Board Sizes**: Choose **3×3**, **4×4**, or **5×5** grids with optional center **Free Space** and customizable header text (such as `BINGO` or your event title).
- **Independent Mode**: Every player receives an independently shuffled board and stamps squares on their own card without blocking other players.
- **Lockout Mode**: Players race on a shared pool of prompts — the first player to claim a square locks it in their player color so no one else can claim it.
- **Four Corners Toggle**: Enable **Four Corners** (`fourCorners`) to count stamping all four corner squares as a valid winning BINGO line alongside standard horizontal rows, vertical columns, and diagonals.

---

## 2. Host LAN IP Share URLs (Player Join Links)

When you add players to a session, StreamPulse generates a scoped, token-only play link for each player (`/bingo-play.html?t=<token>`) so guests can stamp only their own card without ever accessing your StreamPulse admin controls.

- **Auto-Detected LAN Address**: StreamPulse automatically detects your computer's local network IPv4 address (`network.lanOrigin`, preferring private LAN ranges like `192.168.x.x` and `10.x.x.x`) and builds shareable `http://<lan-ip>:<port>/bingo-play.html?t=...` links instead of `localhost`, so phones, tablets, and other computers on the same Wi-Fi or Ethernet network can open them directly.
- **Multiple Network Interfaces**: If your machine has more than one active LAN adapter, pick the interface you want from the detected `lanIps` list, or regenerate a player's token (`/api/multiplayer-bingo/players/regen`) at any time to invalidate an old link.

---

## 3. Host Caller, Confirm Mode & Live Controls

Run the match from the Host Studio (`/tools/bingo.html`) with full oversight and anti-misclick controls:

- **Host Caller**: Trigger any prompt from the Host Caller list to mark it across player boards automatically, and see at a glance which players have already called or stamped each prompt.
- **Confirm Mode**: Turn on **Confirm Mode** (`confirmCalls`) when you want host verification before player taps count on screen. Player taps enter a pending approval queue so you can **Confirm** (`/api/multiplayer-bingo/confirm`) valid claims or **Dismiss** (`/api/multiplayer-bingo/dismiss`) mistakes individually, by prompt, by player, or all at once.
- **Showrunner Controls**: Hide or reveal the broadcast overlay (`hidden`), lock or unlock player stamping (`locked`), manually override any player square (`players/toggle`), spotlight/zoom a single player card (`focus`), shuffle fresh cards (`shuffle`), or clear all stamps (`reset`).

---

## 4. OBS Broadcast Overlays (`/overlays/multiplayer-bingo.html`)

Add `/overlays/multiplayer-bingo.html` as an OBS Browser Source and tailor the view to each scene using URL query parameters:

| Parameter | Options | Purpose |
| :--- | :--- | :--- |
| `view` | `multi`, `lockout`, `standings`, `single` | Choose **Multi-Card Grid** (with live player zoom when a card is focused), **Lockout Master Board**, **Standings Strip**, or **Single Card** |
| `card` | `<card-id>` | Pin a specific player card when using `view=single` |
| `theme` | `modern`, `esports`, `sports`, `arcade`, `minimal`, `cozy`, `synthwave` | Override the saved broadcast theme per scene |
| `stamp` | `dauber`, `check`, `x`, `star`, `fill` | Choose how stamped squares render |

---

## 5. Bitfocus Companion Triggers

Bind Stream Deck buttons to `/api/multiplayer-bingo/*` for hands-free live showrunning:

- Switch active Prompt Packs (`/api/multiplayer-bingo/packs/select?id=<pack-id>`).
- Toggle overlay visibility, player lock, **Four Corners**, or **Confirm Mode** (`/api/multiplayer-bingo/flags?locked=1`, `?hidden=1`, `?fourCorners=1`, `?confirmCalls=1`).
- Call prompts from the Host Caller (`/api/multiplayer-bingo/call?prompt=0`), approve or dismiss pending player calls (`/api/multiplayer-bingo/confirm?all=1`, `/api/multiplayer-bingo/dismiss?all=1`), focus/unfocus a player card (`/api/multiplayer-bingo/focus?card=<card-id>&toggle=1`), shuffle cards, or reset the board.

## Finalize Game, Results History & PDF Export

- **Finalize Game**: Locks the live board so players can no longer change squares and saves a permanent, token-free snapshot (standings, winners, called prompts, and every player's full Bingo card) to the **Results History** tab while keeping the live board visible until you click **Reset Stamps** or **Shuffle All**.
- **Export PDF**: Click **Export PDF** on the Live tab (or on any archived game in **Results History**) to download a print-ready PDF containing the final standings table, winner highlight, called prompts, and every player's full visual Bingo grid with stamped squares and winning lines highlighted.
- **API & Companion**: `GET` / `POST /api/multiplayer-bingo/finalize`, `GET /api/multiplayer-bingo/export/pdf`, `GET /api/multiplayer-bingo/history`, `GET /api/multiplayer-bingo/history/:id/pdf`, and `DELETE /api/multiplayer-bingo/history/:id`.

### Live-state persistence and compact responses

Archives remain in `data/multiplayer-bingo.json`. Ordinary live actions atomically save only the small current state to `data/multiplayer-bingo-live.json`; they do not reserialize or rewrite archived card grids. The journal is tied to its checkpoint, so reset/finalize/restore cannot apply a journal from a different checkpoint. Both files are included in full backups; copy them together when manually moving data.

The Host Studio and Companion request `?history=summary` on state reads and live controls. For example, `GET /api/multiplayer-bingo?history=summary` returns the usual admin state, but each archived game's `cards` contains only `{id,name,color}`, and `pack` contains `{id,name,size,claimMode}`. Titles, dates, rules and standings remain available. The same optional query works with `GET`/`POST` live controls and other mutations returning `state`; action bodies and all other response fields are unchanged. Omitting it preserves the complete existing response.

Use `GET /api/multiplayer-bingo/history/:id` for `{ok:true,entry}` with all archived cells, or its `/pdf` URL to print them. The full history list remains available from `GET /api/multiplayer-bingo/history`.

For single-board Stream Bingo cards embedded inside Custom Overlays, see [Display Library](variable-displays.md#bingo-card-displays). Explore more [StreamPulse features](features.md) or [Bitfocus Companion controls](companion.md).
