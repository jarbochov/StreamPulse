# StreamPulse HTTP API & WebSocket Protocol

StreamPulse exposes a clean, RESTful HTTP API and a real-time WebSocket protocol designed for hardware controllers (such as Bitfocus Companion and Elgato Stream Deck), custom overlays, and automation scripts.

All endpoints are hosted locally at `http://localhost:3000` (or your configured port). This guide covers common automation calls; the server's [interactive API reference](http://localhost:3000/api.html) lists additional endpoints.

## Twitch Ban Sync

| Endpoint | Result |
| --- | --- |
| `GET /api/twitch/bans` | Sync status: `enabled`, `users` (`id`, `login`, `name`), `count`, `lastSyncAt`, `syncing`, `error`, `scopeReady`, `liveUpdates` (permission granted) |
| `POST /api/twitch/bans/sync` | Fetch every page of permanent bans and replace the broadcaster-scoped cached list only after success; returns status (`502` on failure, retaining the last successful list) |

Enable with `PUT /api/config` and `{ "twitch_ban_sync": { "enabled": true } }`. Manual `banned_users` remain separate. Sync runs at startup and every 10 minutes; `channel.ban` / `channel.unban` EventSub notifications keep it current with `channel:moderate`. Listing requires `moderation:read` or `moderator:manage:banned_users`. Timeouts are excluded. Cached bans are stored in `data/twitch-bans.json`.

Session/chat/highlight outputs and exports apply the current combined ban list retroactively without rewriting stored history. Full backups remain unfiltered. Anonymous aggregate totals are not rebuilt. See [System Config details](server-management.md#banned-accounts--twitch-sync).

## Speaker Badge Control

| Endpoint | Result |
| --- | --- |
| `GET /api/custom-overlays/:id/speakers` | Overlay `id`, `name`, `revision` and `speakers` with badge element IDs, layer names, page and `speakerBadge` settings |
| `PATCH /api/custom-overlays/:id/speakers` | Persist selected badge fields and broadcast the existing `custom-overlay-update` event; returns the refreshed speaker list |
| `GET /api/obs/audio-inputs` | OBS audio-source names with connection/enabled status |

Example patch: `{ "element": "guest-badge", "speaker": { "name": "Fictional Guest", "handle": "@fictional", "pronouns": "they/them", "avatarSrc": "/custom-overlay-assets/guest.png", "showHandle": false, "callIn": { "enabled": true, "statusText": "ON THE LINE", "location": "Remote studio", "showLocation": true } }, "audio": { "inputName": "Guest Audio" } }`. Profile text fields are optional strings. Visibility fields `speaker.showAvatar`, `showHandle`, `showPronouns`, `callIn.enabled` and `callIn.showLocation` accept booleans; omitted fields retain their current values, and hiding content does not clear it. Appearance, sensitivity, other badges and layers remain unchanged. The endpoint uses overlay revision history and storage; this is not a temporary runtime override. Unknown overlays/non-badge element IDs return `404`, invalid field types return `400`.

See [Speaker Badge setup and controller](custom-overlays.md#voice-reactive-speaker-badges--call-in-banners).

## OBS Bridge (WebSocket v5)

StreamPulse connects directly to OBS Studio via its built-in WebSocket v5 server (default port 4455) to drive frame-synchronized Scene State source animations, source discovery, and voice-reactive Speaker Badge volume meters.

| Endpoint | Result |
| --- | --- |
| `GET /api/obs/status` | Bridge connection and engine status (`enabled`, `sceneSyncEnabled`, `speakerBadgesEnabled`, `connected`, `connecting`, `host`, `port`, `syncOnSave`, `motionEngine`, `activeEngine`, `obsVersion`, `currentProgramScene`, `hasMovePlugin`, `lastError`) |
| `GET /api/obs/sources` | Discover OBS scenes, sources, and scene items grouped by scene (`scenes`, `sources`, `byScene`, `currentProgramScene`, `hasMovePlugin`). Returns `403` when Scene Sync is disabled |
| `GET /api/obs/audio-inputs` | Discover active audio mixer sources (`inputs`, `connected`, `enabled`) using capability probing and live volume metering |
| `POST /api/obs/config` | Update OBS bridge settings (`enabled`, `host`, `port`, `password`, `syncOnSave`, `motionEngine`). Loopback only; accepts `PUT` |
| `POST /api/obs/connect` | Enable and initiate connection to OBS WebSocket. Loopback only |
| `POST /api/obs/disconnect` | Disconnect the OBS WebSocket bridge. Loopback only |
| `POST /api/obs/cleanup-filters` | Remove orphaned StreamPulse-managed Move and Fade filters (`sceneName`, `all: boolean`). Loopback only. Returns `403` when Scene Sync is disabled |
| `POST /api/obs/sync` | Manually sync linked OBS source transforms for an overlay page or scene state. Loopback only. Returns `403` when Scene Sync is disabled |

StreamPulse serializes OBS scene-item list requests. A four-second timeout pauses further scene scans and reports `OBS scene scan paused after a timeout; wait for OBS or reconnect` in `lastError`; `connected` can remain true. A late response or reconnect clears the pause. Affected Layout requests return 503. This reduces request buildup but cannot guarantee OBS will not freeze or protect against other clients.

**Module Independence & Security:**
- **Loopback Enforcement:** Configuration, connection, filter cleanup, and manual sync endpoints require requests from the local loopback interface (`127.0.0.1` / `::1`).
- **Protected Credentials:** Password values are write-only; `GET /api/obs/status` only returns `hasPassword: true/false` and never reveals secrets.
- **Independent Feature Modules:** The global OBS connection operates independently of feature toggles. Turning off **OBS Scene Sync** (`obs_scene_sync_enabled: false`) disables source motion and returns `403` on sync endpoints, while preserving connection health and audio volume meters for Speaker Badges.
- **Manual Sync Payload Example:**
  ```json
  POST /api/obs/sync
  {
    "overlayId": "main-layout",
    "pageId": "brb-state",
    "animate": true
  }
  ```
- **Filter Cleanup Payload Example:**
  ```json
  POST /api/obs/cleanup-filters
  {
    "sceneName": "Gameplay",
    "all": false
  }
  ```

## Message Deletion Sync

`GET /api/twitch/message-deletions` returns `enabled`, `events` (saved deletion records), `lastEventAt`, `error`, `scopeReady` (`user:read:chat` granted), and `connected` (Twitch message-delete subscription registered on the active EventSub socket).

`PUT /api/config` accepts `{ "message_deletion_sync": { "enabled": false } }` to stop receiving new deletion signals; syncing defaults to enabled. Existing tombstones still apply. Twitch uses `channel.chat.message_delete`, `channel.chat.clear_user_messages`, and `channel.chat.clear`, plus a non-ingesting `channel.chat.message` observer for native-ID correlation. SocialStream source deletion envelopes are handled on its existing data WebSocket.

Filtered chat/highlight APIs, search, timelines, exports and direct data reads hide matching messages without rewriting logs. `moderation-update` is a content-free WebSocket notification telling clients to invalidate message/highlight caches. Deletion state lives in `data/message-deletions.json` and is included in full backups. Clears are limited to the active session/source before receipt; exact native UUIDs also match archived records. Missing/ambiguous IDs and offline events cannot be reconstructed, and aggregate stats are not rebuilt. See [matching and setup limitations](server-management.md#message-deletion-sync).

## Promo Creator

Promo Creator is an opt-in module (`promo_creator_enabled: false` by default). Enable it in **System Config → Modules & Services → Production & Exports** (or via `PUT /api/config` with `{ "promo_creator_enabled": true }`). When disabled, `/api/promos*` and `/api/promo-themes*` return `403`, while `/api/promos/igdb/*` remains available for Custom Overlay Editor artwork search.

Promo designs are static, locally saved documents, not live overlay controls. They do not emit WebSocket events or require Companion actions. See the [Promo Creator guide](promo-creator.md) for the browser workflow.

| Endpoint | Result |
| --- | --- |
| `GET /api/promos` | Array of saved designs, including their IDs and `updatedAt` timestamps |
| `GET /api/promos/:id` | One saved design; `404` if missing |
| `POST /api/promos` | Create a design; returns the normalized design with a generated UUID (`201`) |
| `PUT /api/promos/:id` | Replace an existing design; returns the normalized design |
| `DELETE /api/promos/:id` | Delete the saved design, keeping uploaded images; returns `{ "deleted": "<id>" }` |
| `GET /api/promo-themes` | Array of reusable custom themes |
| `GET /api/promo-themes/:id` | One reusable custom theme |
| `POST /api/promo-themes` | Create `{ name, theme, font, colors, background }`; returns the theme with UUID and `updatedAt` (`201`) |
| `PUT /api/promo-themes/:id` | Replace a saved custom theme |
| `DELETE /api/promo-themes/:id` | Delete a custom theme; existing promo designs remain unchanged |
| `GET /api/promos/igdb/search?q=<title>` | IGDB game matches with IDs, names, years and cover thumbnails |
| `GET /api/promos/igdb/games/:id` | A game's cover, artwork and screenshot choices |
| `POST /api/promos/igdb/import` | Import `{ "gameId": "123", "imageId": "abc" }` into the local Asset Library; returns `{ url, name, game, kind }` |

Write requests accept a JSON design (maximum 256 KiB). Shared fields are `name`, `title`, `subtitle`, `badge`, `url` (Twitch handle or channel URL), `photo`, `artwork`, `theme`, `colors`, and `font`. Images must be local `/custom-overlay-assets/<filename>` URLs. Omitted fields use defaults.

`layouts.square`, `layouts.landscape`, and `layouts.portrait` each contain a `template` (`editorial`, `spotlight`, or `minimal`), back-to-front `order`, and `blocks` keyed by `photo`, `artwork`, `badge`, `title`, `subtitle`, `url`, and `qr`. Blocks use percentage `x/y/w/h`, `enabled`, pixel `fontSize`, optional hex `color`, `fit` (`cover`, `contain`, or `contain-blur` with `blurFill`: `{ blur, dim, zoom, shadow }`), percentage `focusX/focusY`, image `shape` (`rectangle`, `rounded`, or `circle`), and pixel `radius`. Image elements also accept `mediaFilter` (`{ brightness, contrast, saturate, grayscale, blur, tint, duotone, grain }`).

Each layout also has `cornerRadius` (pixels) and `background`: `{ mode, theme, color, endColor, midColor, gradientType, angle, speed, pattern, motion, scale, palette, accent, secondary, fillMode, fillOpacity, lineWidth, density, spacing, sizeVariance, scatter, rotationVariance, colorMode, colorAnim, colorSpeed, inPlace, inPlaceSpeed, spin, spinSpeed, panDirection, snowflakeStyle, bar, barColor, barEndColor, vignette, image, fit, focusX, focusY, shade, mediaFilter }`. Modes are `theme` (default for older designs), `solid`, `gradient`, `transparent`, `image`, and `pattern`. All **31 patterns** use the shared procedural pattern engine supporting `fillMode` (`tinted`, `solid`, `outline`), `fillOpacity` (0–100), `palette` (`dual` or 22 curated palettes), `lineWidth` (0–20 px), `spacing` (50–300%), `density`, `sizeVariance`, `scatter`, `colorMode`/`colorAnim`, `inPlace`, `spin`, `motion`, and `mediaFilter` (`brightness`, `contrast`, `saturate`, `grayscale`, `blur`, `tint`, `duotone`, `grain`); `vignette` and `shade` are 0–100; gradient angle is 0–360; crop focus values are 0–100. Background images must be local asset URLs. The background's `theme` selects its built-in artwork independently of other ratios, defaulting to the shared promo theme when migrating older designs. Choosing a custom background does not require a named theme. New promos start with a subtle vignette; missing vignette values on saved layouts normalize to zero.

Custom themes store a required name plus normalized palette/font/background settings, not content or layouts. Applying a theme in the browser copies its palette/font across the promo and its background into the current ratio. Theme changes are not live references.

Storage is `data/promos.json` (up to 200 designs) and `data/promo-themes.json` (up to 100 custom themes), included in full data backups. The Backup & Restore share endpoints can also list, export, inspect, and import individual scenes using `promo:<id>` item keys. Scene ZIPs include referenced local images and uploaded fonts; import supports `copy`, `replace`, or `skip` conflicts and rewrites asset references if filenames collide.

Validation failures return `400`, missing IDs return `404`, unsupported methods return `405`, and storage failures return `500`. Export renders all three arrangements and packages their PNGs into one ZIP in the browser; there is no server PNG export endpoint. The existing `/api/qr` and Asset Library endpoints supply QR graphics, fonts, and images.

IGDB operations use the configured Twitch client credentials. Missing credentials return `409`; upstream failures return `502`; image imports over 20 MB return `413`. Imports verify that the requested image belongs to the game and download only from IGDB's fixed HTTPS image origin, without following redirects. They do not accept arbitrary remote image URLs.

---

## Asset Library Management

| Endpoint | Result |
| --- | --- |
| `GET /api/custom-overlays/assets` | Returns array of uploaded asset files with kind, size, modified date, usage tracking, and tags |
| `POST /api/custom-overlays/assets` | Upload a new graphic, video, font, or audio file |
| `PUT /api/custom-overlays/assets/:name` | Overwrite an existing asset in-place (atomic replacement for cropped/edited media without breaking references) |
| `DELETE /api/custom-overlays/assets/:name` | Deletes an asset (blocked with HTTP 409 if currently referenced by an active overlay, timer, or tier list) |
| `POST /api/custom-overlays/assets/:name/rename` | Renames an asset and automatically rewrites references across saved overlays |

Library pickers filter and sort this existing `GET` response locally; no query parameters, polling, or new API/Companion actions are required. Each asset includes `name`, `label`, `url`, `kind`, `size`, `modifiedAt` (ISO timestamp), `tags` (string array), `caption`, and usage metadata; font assets additionally expose `family`. For example:

```json
[{ "name": "fictional-logo.svg", "label": "Fictional logo", "url": "/custom-overlay-assets/fictional-logo.svg", "kind": "image", "size": 1536, "modifiedAt": "2026-03-01T12:00:00.000Z", "tags": ["brand"], "caption": "Broadcast logo", "usedBy": [] }]
```

**Recent first** orders `modifiedAt` descending (uploads and in-place overwrites); **Oldest first** reverses that order and **Name A-Z** uses the display label with natural numeric ordering. Search matches all space-separated terms across label, filename, family, caption and tags, case-insensitively; tag filtering uses exact case-insensitive matches, with All tags/Untagged options. Choices persist in local browser storage, not in the asset record or overlay configuration. Example workflow: fetch the array, restrict it to `kind: "image"`, filter `tags` for `brand`, sort by `modifiedAt`, and assign the selected `url` to the image source.

## 1. Session Lifecycle Endpoints

`GET /api/chat` includes new and returning subscribers captured from Twitch EventSub or SocialStream Ninja. Nearby notifications for one Twitch subscription share the session/statistics count; their individual chat-log entries remain available when logging is enabled. New entries include `source`; native subscription entries additionally identify `sourceEvent` as `channel.subscribe` or `channel.subscription.message`.

`channelInfo` holds the current channel title/category even while offline. `streamInfo` is live-broadcast history: one starting state at Twitch's actual stream start, followed by live changes only. Offline edits do not append timestamps. Viewer transitions capture the baseline and close the live segment without extra polling.

Session views, timelines and exports accept legacy channel updates using `time` as well as canonical `changedAt`. Old pre-stream edits become one live-start baseline; off-air and untimed entries are excluded from timed history without rewriting saved data. Previously recorded live segments remain available in resumed sessions.

### Start Live Stream Session
- **Endpoint**: `POST /api/start-session`
- **Description**: Clears current session data and starts a new collection session. End the previous session first if you want to archive it. This does not start a Twitch broadcast or mark an offline channel as live.
- **Response**:
  ```json
  { "status": "started", "startedAt": "2026-10-19T18:00:00.000Z", "message": "New session started." }
  ```

### End Current Stream Session
- **Endpoint**: `POST /api/end-session`
- **Description**: Gracefully ends the current session, finalizes stream duration, records peak viewer metrics, updates Game Plan playthrough times, and flushes chat logs.
- **Response**:
  ```json
  { "status": "ended", "archived": "chat-2026-10-19T14-00.json", "streamEndedAt": "2026-10-19T20:00:00.000Z", "message": "Session archived and reset. Server still running." }
  ```

### Get Current Session State
- **Endpoint**: `GET /api/external-data`
- **Description**: Read-only map of host data set through `setExternalData` (the `{{rep.*}}` placeholders), as `{ data, count, truncated }`. Arrays are capped at 50 items, strings at 500 characters, objects at 100 keys and 8 levels; `truncated` is true when anything was cut. The chat bot page shows it in the Live data panel. `POST /api/chatbot/preview` with `{ text }` resolves a response against live data without sending to chat.

---

- **Endpoint**: `GET /api/status`
- **Description**: Returns server and session state, viewer metrics, category, message and chatter counts, milestones, and module health. `sessionActive` describes collection state; `viewers.live` describes observed broadcast status.

`overlayClients` counts registered top-level overlay pages, not raw WebSocket connections. Dashboard/editor sockets, embedded previews, and URLs with `preview=true` are excluded. `websocketClients` reports all live transport connections for diagnostics. An ordinary browser tab opened to an overlay counts like an OBS browser source; StreamPulse cannot inspect OBS's configured source inventory. Refresh overlays left open from older versions so they register.

`POST /api/restart` saves and preserves the current session while restarting the server. In desktop mode the backend restarts in-process; in CLI mode the process is replaced. `POST /api/shutdown` ends and archives the current session and exits StreamPulse.

- **Developer Diagnostics (`GET /api/dev/diagnostics`)**: Returns sanitized runtime diagnostics (`version`, `nodeVersion`, `platform`, `uptimeSec`, `memory: { rssMB, heapUsedMB, heapTotalMB }`, `ws: { total, overlaySourceCount, sources }`, `enabledModules`). Used by the Konami Developer Tools HUD.
- **Reload Connected Overlays (`GET` / `POST /api/dev/reload-overlays`)**: Broadcasts a `dev-overlay-reload` WebSocket command to all registered top-level OBS browser sources (pass `?key=<sourceKey>` or `{ "key": "custom:bottom-bar" }` to target a single overlay; omits embedded previews).

With automatic lifecycle enabled, after a restart the first successful Twitch check confirming the channel is offline uses the saved stream-end timestamp to recover the original grace deadline. While grace remains, `lifecycle.state` is `ending` and `lifecycle.endsAt` is the deadline. If grace already elapsed, normal auto-end runs on that check. Failed Twitch checks do not confirm offline status.

### Community Lists (`GET /api/community/lists`)

Returns sorted, banned-user-filtered community lists for the current session or any arbitrary rolling window (`session`, `today`, `all`, or `<N><m|h|d|w>` such as `30m`, `24h`, `3d`, `5d`, `14d`, `30d`). Categories are strictly separated: `chatters`, `donors` (donations only; alias `donations`), `bits` (alias `cheerers`), `gifters` (alias `gift_subs`), `subscribers` (alias `subs`), `followers`, and `raiders` (alias `raids`).

- **Query parameters:**
  - `specs` — comma-separated list of `<kind>.<window>` pairs (up to 40), e.g. `?specs=chatters.session,donors.3d,bits.7d`.
  - `kind` & `window` — single-list shortcut for Companion/scripts, e.g. `?kind=donors&window=3d`.
  - `limit` — max entries returned per list (`1–500`, default `250`).
- **Response:** `{ lists: { "<kind>.<window>": { key, kind, window, windowLabel, count, total, totalText, items, amounts, top, topAmount, topAmountText } }, generatedAt }`.
- **Overlay Placeholders:** Any overlay, ticker, alert, or Graphics & Credits Studio text can reference `{{<kind>.<window>.list}}`, `{{<kind>.<window>.amounts}}`, `{{<kind>.<window>.count}}`, `{{<kind>.<window>.total}}`, `{{<kind>.<window>.total_text}}`, `{{<kind>.<window>.top}}`, `{{<kind>.<window>.top.amount}}`, and `{{<kind>.<window>.random}}`. List and amount tokens support standard list format filters (`|lines`, `|bullets`, `|numbered`, `|10`, `|sep:\s•\s`).

### Correct Gift Attribution in Credits

**`POST /api/gift-subs/correct`**, JSON body; no query parameters or GET trigger. This administrative operation corrects the giver/recipient in the current session's `giftSubs` and transfers the matching daily count in lifetime `stats.giftSubs`. Correcting `/api/alerts/history/correct` alone does **not** change either credits source. This endpoint does not change alert history, replay alerts, run actions, change rules, edit chat logs or recalculate archived sessions.

| Body field | Meaning |
|---|---|
| `reason` | Required nonblank audit explanation, maximum 500 characters. |
| `from`, `to`, `recipient` | Required names, 1–100 characters without leading/trailing whitespace. `from` is the incorrect giver, `to` the true giver (use `Anonymous` for anonymous gifts). Use exact existing name casing. Givers must differ case-insensitively. |
| `timestamp` | Required positive safe-integer millisecond timestamp from the affected current-session gift; must identify exactly one entry for `from`. |
| `day` | Required valid `YYYY-MM-DD` **existing stats bucket**. Use the key from `stats.giftSubs[from].days`, not a guessed UTC conversion; daily buckets use the server's local date. |
| `count` | Required positive safe integer matching the entire current-session entry's count. The source daily bucket must contain at least this count. This is not a partial-session-entry splitter. |
| `expected` | Required `{startedAt,gift,sourceStats,targetStats}` copied from `GET /api/chat` and `GET /api/stats`: current session ID/time, full affected gift entry, full `stats.giftSubs[from]`, full `stats.giftSubs[to]` or `null` when absent. All must match current values; unrelated chat activity does not invalidate the request. |
| `dryRun` | Boolean, default `false`. Always preview with `true` before applying the same request with `false`. |

Both **session and lifetime total gifts remain unchanged**. Existing target giver counts are merged, recipient avatars are not assigned to the true giver, and anonymous avatars are cleared. Other source days and legitimate historical gifts are preserved; an empty incorrect giver stats entry is removed. Surviving source date metadata is retained; target date bounds include the transferred gift timestamp. Unrelated chat/stats fields are unchanged apart from the session's `lastUpdated`.

Response: `{ok:true,dryRun,replayed:false,backup,from,to,recipient,day,count,sessionGift,sourceStats,targetStats}`. `sessionGift` is the resulting canonical session entry (possibly merged); `sourceStats` is the remaining incorrect giver's stats or `null` if removed; `targetStats` is the corrected giver's stats. A preview has `backup:null`, makes no writes and sends no updates.

An apply first saves a JSON audit/backup at `data/backups/gift-attribution-repair-<UUID>.json` under the configured data directory. `backup` returns the relative `backups/...json` path; this is not a ZIP in Backups UI. It retains `{at,reason,from,to,recipient,day,count,original:{chat,stats},corrected:{sessionGift,sourceStats,targetStats}}`. Both files are staged before replacement; a failed second replacement rolls back the first, and memory is updated only after both succeed. An interrupted process or rollback failure may require recovery from the retained original snapshots; the two files are not a single power-failure-atomic transaction.

After applying, the server sends an ordinary `update` chat snapshot, **never an `alert`**. Refresh any already-open OBS credits browser source/preview: stats-based credits cache their stats at initialization, and a rolling credits source intentionally disconnects live updates. Start a fresh roll to verify the selected session or lifetime source.

HTTP errors return `{error:"..."}`: **400** malformed JSON, invalid names/date/count, insufficient daily count or ambiguous target; **404** no unique matching current-session gift (including an already-applied transfer); **405** non-POST; **409** stale expected data/session or stats not loaded; **500** backup/replacement failure. Refetch and re-preview conflicts. No new Companion action or variable is exposed.

**Example workflow** (fictional identities; run from the installed StreamPulse page's browser console):

```js
const chat = await (await fetch('/api/chat')).json();
const stats = await (await fetch('/api/stats')).json();
const gift = chat.giftSubs.find(g => g.gifter === 'FictionalRecipient');
const repair = {
    reason: 'Confirmed anonymous gift; recipient was incorrectly credited as giver',
    from: 'FictionalRecipient', to: 'Anonymous', recipient: 'FictionalRecipient',
    timestamp: gift.timestamp, count: gift.count,
    day: '2026-01-01', // Replace with the verified source stats bucket.
    expected: {
        startedAt: chat.startedAt, gift,
        sourceStats: stats.giftSubs.FictionalRecipient,
        targetStats: stats.giftSubs.Anonymous || null
    },
    dryRun: true
};
const preview = await (await fetch('/api/gift-subs/correct', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(repair)
})).json();
console.log(preview);
```

Inspect the resulting giver, recipient, remaining source days and target count. Only after approval repeat the POST with `repair.dryRun = false`, retaining the same originals in `expected`. Verify `GET /api/chat`, `GET /api/stats` and fresh credits renders for both sources. For OBS, right-click the existing browser source and choose **Refresh cache of current page**; for Companion, no replay action is part of this procedure.

### Update capabilities and release checks

- `GET /api/update/info` detects the installation without contacting GitHub. Returns `installation` (`desktop`, `git`, or `release-folder`), `canApply`, and `supportsNightly`. Desktop results include the installed version, release link, and manual-install instructions.
- `GET /api/update/check?mode=release` checks GitHub's latest stable release. Desktop results have `canApply: false`, `releaseUrl`, and an `installers` array of `{ name, url }`; they do not advertise a source ZIP as an installer. An empty installer list can mean the release build is still running.
- `GET /api/update/check?mode=nightly` is supported only for Git checkouts.
- `POST /api/update/apply` with `{ "mode": "release" }` or `{ "mode": "nightly" }` applies source-installation updates. Packaged desktop apps reject both modes with HTTP `409` before any backup, download, command execution, or file replacement. Use the desktop installer instead.

### Native File Chooser (macOS Local Only)

- **Endpoint**: `POST /api/system/choose-file`
- **Access**: Local loopback connections only (`403` from remote hosts); macOS only (`501` on other platforms).
- **Body**: `{ "kind": "text" | "media" }` (defaults to `"text"`). Opens the native macOS file picker for text/Markdown files or image/video files and returns `{ "path": "/absolute/path/to/file" }` or `{ "cancelled": true }`.

---

## 2. Choice Randomizer Endpoints

### Trigger Spin
- **Endpoint**: `POST /api/randomizer/spin` or `POST /api/randomizer/trigger` (both also support `GET`)
- **Description**: Triggers a spin animation across all connected randomizer OBS overlays and studio editors.

### Get Randomizer Status Summary
- **Endpoint**: `GET /api/randomizer/status`
- **Description**: Returns `{ lastMode, lastDuration, lastWinner, lastPreset, remaining, removed, elimination, at, presetCount, hasStudioState, studioPreset }` for Bitfocus Companion polling and feedback.

### Toggle Preset Choice Elimination
- **Endpoint**: `POST /api/randomizer/presets/:id/eliminated` (or `GET`)
- **Description**: Marks or restores a choice as eliminated in a saved preset (`{ "choice": "Pizza", "out": true }` or `?choice=Pizza&out=1`).
- **Parameters** (optional JSON body or query params):
  - `preset`: Saved preset ID, or `chatters` to use collected chatter names.
  - `choices`: JSON array of choice strings, as an alternative to a preset.
  - `winner`: Optional forced winner text; normally selected by the server's weighting rules.
  - `mode`: `roller`, `wheel`, or `deck`.
  - `duration`: Spin duration in seconds (Studio and Companion choices: 4, 6, 8, or 10).
  - `autohide`: Seconds to keep the winner on screen; `0` keeps it visible indefinitely. Omitted Companion options preserve the latest Studio settings; otherwise the overlay's own defaults apply.
  - `theme`: Temporary visual theme override.
  - `inheritStudioSettings`: When `true`, omitted Companion options inherit the latest Studio settings synced to the server.
  - `showButton`: Explicitly show or hide the overlay's spin button. Omit to preserve its current visibility.
  - `buttonPreset`, `buttonPhrases`, `buttonText`: Select a saved button phrase preset, provide a custom phrase array, or set a fixed label.
  - `winnerHeader`, `winnerSub`: Optional winner headline and subtitle overrides.
  - `scale`: URL query parameter only; controls overlay scale and is not accepted from the JSON body.
- **Example request**:
  ```json
  { "choices": ["Choice A", "Choice B"], "mode": "wheel", "duration": 8 }
  ```
- **Scale example**: `GET /api/randomizer/spin?mode=deck&scale=1.2`, or set `scale=1.2` on the OBS overlay URL. Randomizer Studio has no scale control.
- **Companion inheritance**: Send `{ "inheritStudioSettings": true }` with only the desired overrides. The Studio automatically syncs settings when opened, reconnected, or changed. Without a Studio sync since server startup, omitted fields stay omitted and each overlay retains its own settings.

### Sync Randomizer Studio Settings
- **Endpoint**: `POST /api/randomizer/state`
- **Description**: Updates the server's in-memory settings snapshot without triggering a spin. The Randomizer Studio calls this on startup, WebSocket reconnection, and settings changes so Companion can inherit the latest choices and presentation options.
- **Body**: A Studio spin settings object containing a non-empty `choices` array.
- **Response**: `{ "ok": true, "winner": "...", "preset": null, "mode": "wheel", ... }`, including weights and the broadcast `payload`.

### Get Saved Randomizer Presets
- **Endpoint**: `GET /api/randomizer/presets`
- **Description**: Returns `{ "presets": [...] }` with saved choices, weights, and weighting settings. There is no `/api/randomizer/state` endpoint.

### Duplicate a Saved Randomizer Preset
- **Endpoint**: `POST /api/randomizer/presets/:id/duplicate` (or `GET`)
- **Description**: Copies a saved preset with a new ID and a unique name, such as `Jackbox Night (Copy)` or `Jackbox Night (Copy 2)`. Choices, weights, and settings are kept. Spin history, streaks, and eliminated choices start empty. No body or query parameters are needed.
- **Response**: `{ "ok": true, "preset": { "id": "preset_1767225600000", "name": "Jackbox Night (Copy)", ... }, "presets": [...] }`. Returns `404` when the preset is unknown and `500` when the copy cannot be saved.
- **Example**: `GET /api/randomizer/presets/jackbox/duplicate`
- **Open it in the Studio**: `/randomizer-editor.html?preset=<id>`

### Get Randomizer Button Phrase Presets
- **Endpoint**: `GET /api/randomizer/button-presets`
- **Description**: Returns `{ "presets": [...] }` with IDs, names, and phrases for Companion's dynamic button phrase selector.

---

## 2.5. Native Polls & Poll Manager Endpoints

### Get Latest Poll Status
- **Endpoint**: `GET /api/polls/latest`
- **Description**: Returns `{ "status", "poll" }` with the running poll or the most recently finished one, including votes, winner and timing.

### Get Active Running Poll
- **Endpoint**: `GET /api/polls/active`
- **Description**: Returns `{ "status", "poll" }` for the running poll.

### Get Poll History
- **Endpoint**: `GET /api/polls/history`
- **Description**: Returns past polls with totals, winners and end times. Up to 200 are kept.
- **Export**: `GET /api/polls/history/export?format=json|csv|csv-votes`. `csv` has one row per choice and `csv-votes` has one row per ballot. Example: `/api/polls/history/export?format=csv`.
- **Delete**: `DELETE /api/polls/history/:id` removes one poll. `DELETE /api/polls/history` clears them all.

### Create and Start Poll
- **Endpoint**: `POST /api/polls/create` or `GET /api/polls/create`
- **Description**: Launches a native poll.
- **Body**:
  ```json
  {
    "title": "Which adventure next?",
    "choices": ["Zelda", "Mario", "Metroid"],
    "duration": 60,
    "blind": false,
    "numberVoting": false,
    "keywordVoting": false,
    "allowVoteChange": true,
    "subMultiplier": 2,
    "celebration": {
      "sound": "",
      "volume": 75,
      "confetti": true
    }
  }
  ```
- `duration: 0` leaves voting open until manually ended. Bare numbers and keywords default to enabled, and vote changes default to disabled. The `!vote 1` command always works. For GET, pass scalar fields as query parameters and comma-separate `choices`. Returns `{ "status": "ok", "poll": { ... } }`.

### Change Active Poll Voting Rules
- **Endpoint**: `GET` or `POST /api/polls/settings`
- **Body or query**: JSON booleans `numberVoting`, `keywordVoting`, and/or `allowVoteChange`; GET accepts query strings, for example `GET /api/polls/settings?numberVoting=false&keywordVoting=false&allowVoteChange=true`.
- **Response**: `{ "status": "ok", "poll": { ... } }`. Changes apply immediately; for a linked tournament match they also apply to future matches. Invalid values or no active poll return an error.

### Conclude Poll / Crown Winner
- **Endpoint**: `POST /api/polls/end`
- **Description**: Immediately ends active voting, calculates percentages, triggers celebration effects, and broadcasts results across WebSockets.

### Extend Poll Duration
- **Endpoint**: `POST /api/polls/extend`
- **Description**: Adds extra seconds to a running poll.
- **Body**: `{ "seconds": 30 }` (default is 30 seconds).

### Cancel Active Poll
- **Endpoint**: `POST /api/polls/cancel`
- **Description**: Immediately cancels the active poll without crowning a winner.

### Submit Chat or Manual Vote
- **Endpoint**: `POST /api/polls/vote`
- **Description**: Casts a vote for a user.
- **Body**: `{ "user": "StreamerFan", "choice": 1, "isSub": true }`. Returns `{ "status", "voted" }`.

### Get Active Tournament State
- **Endpoint**: `GET /api/tournament`
- **Description**: Returns the active tournament bracket tree, rounds, matches, scoring settings, and champion state.

### Create Tournament Bracket
- **Endpoint**: `POST /api/tournament/create`
- **Description**: Creates a bracket with automatic seeding and BYEs. `format` is `single` (2–32 entrants), `double` (2–16) or `round-robin` (2 or more). Returns `{ "status": "ok", "tournament": { ... } }`.
- **Body**:
  ```json
  {
    "title": "Retro RPG Championship",
    "format": "single",
    "entrants": ["Chrono Trigger", "Final Fantasy VI", "EarthBound", "Secret of Mana"],
    "progressionMode": "manual",
    "scoringType": "bestOf",
    "bestOf": 3
  }
  ```

### Start Match Voting
- **Endpoint**: `POST /api/tournament/start-match`
- **Description**: Starts an interactive chat poll for the specified match in audience vote mode.
- **Body**: `{ "matchId": "m_1_1" }`.

### Update Match Score or Notes
- **Endpoint**: `POST /api/tournament/score`
- **Description**: Changes one competitor's score. Pick the competitor with `entrantIndex` (`0` or `1`) or `entrant` (their name). In best-of series, reaching the target score advances the competitor.
- **Body**: `{ "matchId": "m_1_1", "entrantIndex": 0, "delta": 1 }` or `{ "matchId": "m_1_1", "entrant": "Chrono Trigger", "score": 2 }`. `entrant1Score` and `entrant2Score` set both scores at once. `winner` sets the winner and `matchDetails` adds notes.

### Select Active Match
- **Endpoint**: `POST /api/tournament/select-match`
- **Description**: Focuses a match as the active matchup in Poll Manager and the Esports Lower-Third Match HUD overlay (`?layout=active`).
- **Body**: `{ "matchId": "m_1_1" }`.

### Reset Match
- **Endpoint**: `POST /api/tournament/reset-match`
- **Description**: Resets a match's scores, status, and downstream bracket advancement.
- **Body**: `{ "matchId": "m_1_1" }`.

### Update Tournament Settings
- **Endpoint**: `POST /api/tournament/settings`
- **Description**: Updates tournament title, best-of format, or progression mode.
- **Body**: `{ "title": "Updated Championship", "bestOf": 5 }`.

### Advance Winner
- **Endpoint**: `POST /api/tournament/advance`
- **Description**: Manually advances a specific competitor to the next round slot.
- **Body**: `{ "matchId": "m_1_1", "winner": "Chrono Trigger" }`.

### Rollback Tournament Match Advancement
- **Endpoint**: `POST /api/tournament/rollback`
- **Description**: Reverts a completed match back to active status, clears its winner and scores, and recursively resets all downstream matches that depended on that match back to `TBD` and `PENDING`.
- **Body**: `{ "matchId": "m_1_1" }`.

### Reset Tournament
- **Endpoint**: `POST /api/tournament/reset`
- **Description**: Removes the active bracket.

### Tournament Presets, History & Drafts
- **Get Presets**: `GET /api/tournament/presets` — Returns saved tournament configuration presets.
- **Save Preset**: `POST /api/tournament/presets` — Saves a setup. Send the bracket fields at the top level: `{ "name": "8-Player Double Elim", "format": "double", "entrants": [...] }`.
- **Update Preset**: `PUT /api/tournament/presets/:id` — Updates an existing tournament preset's properties: `{ "name": "Updated Bracket Name", "entrants": [...] }`.
- **Use a Preset**: Read it from `GET /api/tournament/presets`, then send its fields to `POST /api/tournament/create`.
- **Delete Preset**: `DELETE /api/tournament/presets/:id` — Deletes a saved tournament preset.
- **Get History**: `GET /api/tournament/history` — Returns list of archived completed tournament brackets.
- **Restore Tournament**: `POST /api/tournament/history/restore` — Restores a past completed tournament bracket to live studio: `{ "id": "th-1" }`.
- **Delete History Record**: `DELETE /api/tournament/history/:id` — Deletes an archived tournament record.
- **Clear History**: `POST /api/tournament/history/clear` — Clears all archived tournament history.
- **Get Drafts**: `GET /api/tournament/drafts` — Returns list of in-progress saved bracket draft checkpoints.
- **Save Draft Checkpoint**: `POST /api/tournament/drafts/save` — Saves active tournament state as a named draft: `{ "name": "Mid-Tournament Checkpoint" }`.
- **Restore Draft Checkpoint**: `POST /api/tournament/drafts/restore` — Resumes an in-progress bracket draft: `{ "id": "draft-1" }`.
- **Delete Draft Checkpoint**: `DELETE /api/tournament/drafts/:id` — Deletes an in-progress draft checkpoint.

### Audience Poll Tournament Endpoints (`/api/polls/tournament/*`)
Dedicated endpoints managing audience chat brackets in Poll Manager, completely isolated from esports tournaments:
- `GET /api/polls/tournament` — Returns active poll tournament bracket.
- `POST /api/polls/tournament/create` — Returns `{ "status": "ok", "tournament": {...} }`. Creates an audience voting tournament: `{ "title": "Chat RPG Tournament", "entrants": ["Chrono", "Final Fantasy"], "format": "single", "bestOf": 3 }`.
- `POST /api/polls/tournament/start-match` — Launches the active match as a live chat poll.
- `POST /api/polls/tournament/advance` — Advances winner in the poll tournament: `{ "matchId": "m_1_1", "winner": "Chrono" }`.
- `POST /api/polls/tournament/score` — Manually updates score or entrant color in poll tournament.
- `POST /api/polls/tournament/select-match` — Sets active match: `{ "matchId": "m_1_2" }`.
- `POST /api/polls/tournament/reset-match` — Clears score of a match.
- `POST /api/polls/tournament/rollback` — Rolls back completed match and downstream matches: `{ "matchId": "m_1_1" }`.
- `GET` or `POST /api/polls/tournament/settings` — Updates settings and returns `{ "status": "ok", "tournament": {...} }`. For chat voting, send boolean `numberVoting`, `keywordVoting`, and `allowVoteChange` in JSON or query parameters. Commands such as `!vote 1` remain enabled. Disabling both input options requires a command. Changes affect the active ballot and later matches; vote changes replace the previous weighted vote while voting is open.
- `GET` or `POST /api/polls/tournament/view` — Updates live view controls. Example: `GET /api/polls/tournament/view?display=focus&dynamicSection=losers&followActive=false&targetMatchId=lb_1_1`. POST accepts the same names in JSON. `display` is `tree`, `focus`, or `match`; `dynamicSection` is `all`, `winners`, `losers`, or `finals`; `followActive` is boolean; `targetMatchId` is a match ID or an empty string to clear. Returns `{ "status": "ok", "tournament": {...}, ... }` with `tournament.viewSettings.dynamic`. These controls affect only `/overlays/poll-tournament.html?control=live`; existing bracket camera settings and static URLs remain separate. A focused target's bracket takes precedence over a different selected section so the match remains visible.
- `POST /api/polls/tournament/reset` — Resets active poll tournament.
- `GET /api/polls/tournament/presets` — Returns `{ "status": "ok", "presets": [...] }`, the poll-only tournament templates.
- `POST /api/polls/tournament/presets` — Saves a clean template from creation settings, the active bracket, or a saved bracket. Bodies: `{ "name": "Friday bracket", "title": "Friday", "format": "double", "entrants": ["A", "B", "C", "D"], "matchDuration": 60 }`, `{ "name": "Friday bracket", "fromActive": true }`, or `{ "name": "Friday bracket", "historyId": "checkpoint-..." }`. Returns `{ "status": "ok", "preset": { ... } }`. Entrants may be strings or `{ "name": "A", "tag": "Team", "color": "#123456" }` objects. Templates exclude progress/results and enforce chat-vote scoring.
- `DELETE /api/polls/tournament/presets/:id` — Deletes only the named template.
- `POST /api/polls/tournament/checkpoints` — Snapshots current poll bracket progress without interrupting its ballot: `{ "name": "Before semifinals" }`. Returns `{ "status": "ok", "checkpoint": { ... } }`; checkpoint IDs are distinct from the original `tournamentId`.
- `GET /api/polls/tournament/history` — Returns `{ "status": "ok", "history": [...] }`, including completed/replaced brackets and named checkpoints. Automatically archived replacements and checkpoints use unique record IDs with the original bracket ID in `tournamentId`, so resumed brackets can retain multiple saved versions. Templates are capped at 100; history/checkpoints share a newest-30 limit.
- `POST /api/polls/tournament/history/restore` — Loads a saved bracket: `{ "id": "checkpoint-..." }`. Rejects any active poll. Preserves completed results/champions, resets saved active matches to pending with cleared votes, and never starts/restores a ballot. Started brackets are archived before replacement.
- `DELETE /api/polls/tournament/history/:id` — Deletes only that poll history/checkpoint record; live state and Versus history are unaffected.

To create a fresh tournament from a template through the API, fetch its settings from `/api/polls/tournament/presets` and pass those creation fields to `/api/polls/tournament/create`. Template lookup alone does not replace the live bracket. The template fields include voting options, `subMultiplier`, `celebration` (`sound`, `volume` 0–100, `confetti`), logo, entrant tags/colors, and round-robin scoring. Double elimination requires exactly 2, 4, 8, or 16 entrants; saved voting durations are 10–3600 seconds or `0` for manual.

---

## 2.6 Live Schedule Feed, Twitch Category Sync & Opt-In Ontime Integration

### Provider-Agnostic Live Schedule Feed
- `GET /api/schedule/feed` — Returns `{ schedule: { provider, connected, playback, countdownActive, countdownReference, delayMs, current, next, upcoming[] } }`. Feeds Display Library's Run-of-Show (`timeline`) `stacked-schedule` and `rotating-strip` layouts plus `{{schedule.now.*}}` / `{{schedule.next.*}}` / `{{schedule.upcoming.1.*}}` placeholders independently of Ontime.
- `POST /api/schedule/feed` — Pushes a normalized schedule snapshot from any external scheduler or script (`{ provider, playback, countdownActive, current, next, upcoming }`).
- `DELETE /api/schedule/feed` — Clears the active schedule snapshot.

### Shared Twitch Category Mapping & Channel Auto-Sync
Persisted in `data/twitch-category-mappings.json` (included in backups) and works independently of Ontime:
- `GET /api/twitch/category-mappings` — Returns auto-sync flags (`autoUpdateCategory`, `autoUpdateTitle`, `titleTemplate`, `createMarkers`, `skipBreaks`, `fallbackCategory`), saved `mappings[]`, and `lastResult`.
- `POST /api/twitch/category-mappings` — Updates auto-sync configuration.
- `GET / POST /api/twitch/category-mappings/entry` — Upserts `{ match, matchType: "exact"|"contains"|"regex", categoryName, categoryId, titleOverride, metadata }`. `metadata` may contain `system`, `systemTech`, `year`, and `coverArt` (URL or asset path). Example: `{"match":"Calculator Game","matchType":"exact","categoryName":"Retro","metadata":{"system":"TI-92","year":"1995","coverArt":"/assets/cover.png"}}`. Omitted properties preserve the existing rule; supplying `metadata` replaces that rule's complete metadata object. Use `{}` to clear metadata. For GET, URL-encode the JSON `metadata` query parameter. Response: `{status:"ok", mappings, ...settings}`; invalid inputs return HTTP 400 `{error}`. Metadata-only rules do not prevent a broader category mapping from applying.
- `DELETE /api/twitch/category-mappings/entry/:id` — Deletes a category mapping.
- `GET /api/twitch/category-mappings/search?q=...` — Searches Twitch Helix categories for live autocomplete.
- `GET / POST /api/twitch/category-mappings/validate?lookup=1` — Audits every unique non-filtered scheduled game against saved overrides and (when `lookup=1`) live Twitch Helix categories, reporting Mapped / Verified / Needs Mapping status.
- `GET / POST /api/twitch/category-mappings/apply` — Companion-friendly trigger to push the current schedule item (or `?title=...`) to Twitch category/title and optional stream marker.

### Opt-In Read-Only Ontime Integration (`ontime_enabled: true`)
Completely idle (zero sockets/timers) when disabled; write/sync endpoints return HTTP `403` when `ontime_enabled` is false:
- `GET /api/ontime/status` — Always readable connection health, playback, current/next cue summary, `autoAssignEnabled`, and warning count.
- `GET /api/ontime` — Full config (including `fieldMap`), detected `availableFields`, unified `catalogLinks`, `catalogAliases`, `catalogAudits`, `peopleAudit`, `personAliases`, mappings, StreamPulse-owned `cueOverrides`, enriched schedule (with `systemMeta`, `systemTechMeta`, and `gameMeta`), and raw current cue.
- `GET /api/ontime/rundown` — Returns `{ status: "ok", rundown: { revision, available, currentId, events, catalogs } }` with past and upcoming non-skipped events, including breaks and linked catalog data. Requires Ontime enabled (HTTP 403 otherwise). An empty `currentId` means no current Ontime event. The WebSocket event `schedule-rundown-update` carries `{ revision }`; fetch this endpoint again when its revision changes.
- `POST /api/ontime/config` — Updates Ontime `url`, optional `authToken`, configurable `fieldMap` (`title`, `category`, `system`, `systemTech`, `year`, `tags`, `players`, `hosts`, `commentators`, `extraFields`), `soonLabel`, `soonThresholdMin`, `peopleSetId`, `timeZone`, multi-rule cue `filters` (`[{ field, contains }]`), `overlayDelaySeconds`, and `autoAssignEnabled`.
- `POST / DELETE /api/ontime/catalog-links` (`/:linkId`) — Saves, upserts, or removes generic Variable Set catalog linkers (`people`, `systems`, `games`, `tags`, `custom`) with optional `multiValue` splitting (for `#speedrun #any%` or comma-separated lists) and auto-detected logo/cover-art and brand-color fields.
- `POST / DELETE /api/ontime/catalog-aliases` (`/:linkId/:rawValue`) — Associates any raw Ontime value (person, system, game, tag, or custom field) with an entry in its linked Variable Set across all cues, Schedule Overlays, and Variable Set syncs.
- `POST /api/ontime/catalog-entries` — 1-click helper to create a new entry inside a linked Variable Set directly from an unmatched Ontime value (`{ setId, linkId, rawValue, label }`) and immediately re-publish Schedule Feed & Variable Sets.
- `POST / DELETE /api/ontime/people-aliases` (`/:rawName`) — Shorthand alias endpoint for the People catalog linker.
- `POST /api/ontime/mappings` — Saves ordered Variable Set mapping rules (`linked` set supporting `text`/`ref`/`ref_list`/`tags`, `group` multi-entry `inGroup` membership sync, or direct `slots`). Linked rules can opt into `windowSync: true` and `syncCount: 1..24` for a current-and-upcoming lineup; existing rules retain Now/Next behavior until enabled. Additional occupied slots are left untouched with a warning.
- `POST /api/ontime/create-starter-set` — 1-click helper creating a 2-slot `Lineup` Variable Set (`Now`/`Next`) linked to a `People` set (and optional `systemsSetId`) and wiring default Ontime role mappings.
- `POST / PUT / DELETE /api/ontime/overrides/:cueId` — Saves or clears StreamPulse-owned role, catalog, and metadata overrides per cue (read-only to Ontime). Example: `{"metadata":{"system":"TI-92","year":"1995","coverArt":"/assets/cover.png"}}`. `metadata` replaces the cue's complete metadata override; `{}` clears just metadata, while DELETE clears all cue overrides. `GET /api/ontime/overrides/:cueId?metadata=%7B%22year%22%3A%221995%22%7D` is a Companion-friendly trigger. Success returns `{status:"ok", ...ontimeState}`; disabled integration returns 403 and invalid inputs return 400.

For each Ontime event, explicit cue metadata wins over linked cue catalog selections, reusable game metadata, and the original Ontime value. Blank metadata fields inherit instead of clearing the underlying value. Changes republish the rundown and schedule feed; enabled lineup mappings sync the corresponding fields. Twitch category selection remains independent, so a calculator game can use Retro while retaining its own cover, system, and year.

Disabling `ontime_enabled` closes the Ontime connection, aborts in-flight rundown requests, and clears only an Ontime-owned feed. Ontime configuration, mappings, and saved displays remain intact; external providers can still use `/api/schedule/feed`. Ontime-specific endpoints other than status return 403 while disabled.
- `GET / POST /api/ontime/resync` — Companion trigger to immediately re-apply the active cue to Variable Sets.
- `GET / POST /api/ontime/auto-assign?enabled=1|0|toggle` — Companion trigger to pause/resume automatic cue syncing.
- `GET /api/ontime/validate?lookupTwitch=1` — Pre-show validation report of matched/unmatched people and Twitch categories across all rundown cues.

---

## 2.5 Matchup Scoreboard & Versus Endpoints

Dedicated scoreboard system for fighting games, speedrun races, multi-player showdowns, and sports matches between 2, 3, or 4 competitors.

### Get Matchup State
- **Endpoint**: `GET /api/matchup`
- **Description**: Returns active matchup state including competitor names, sub-tags, colors, scores, game format, target score, and active winner status.

### Update Matchup Settings
- **Endpoint**: `POST /api/matchup`
- **Description**: Updates match title, phase, sub-details, series format (`points`, `bestOf`, `firstTo`), target score, competitor count (2, 3, or 4), or competitor metadata.
- **Body**:
  ```json
  {
    "title": "Capcom Pro Tour - Grand Finals",
    "phase": "Grand Finals",
    "details": "Best of 5 · First to 3",
    "format": "bestOf",
    "targetScore": 3,
    "competitors": [
      { "id": "c1", "name": "Daigo", "tag": "Ryu", "color": "#e5534b", "score": 2 },
      { "id": "c2", "name": "Justin Wong", "tag": "Chun-Li", "color": "#58a6ff", "score": 1 }
    ]
  }
  ```

### Increment or Set Competitor Score
- **Endpoint**: `POST /api/matchup/score`
- **Description**: Adjusts a competitor's score by a delta (`+1` or `-1`) or sets an absolute score. Reaching the required series target in Best-of / First-to formats automatically declares the set winner, triggers audio fanfare, and spawns celebratory confetti.
- **Body**: `{ "competitorId": "c1", "delta": 1 }` or `{ "competitorId": "c1", "score": 3 }`.

### Swap Player Sides (P1 ⇄ P2)
- **Endpoint**: `POST /api/matchup/swap`
- **Description**: Instantly swaps Player 1 and Player 2 names, character/sub-tags, custom team colors, and current scores. Ideal for fighting game side swaps (P1 side vs P2 side).

### Reset Matchup Scores
- **Endpoint**: `POST /api/matchup/reset-scores`
- **Description**: Resets all competitor scores to 0 and clears the winner state while keeping names, character tags, and format configuration intact for the next game or set.

### Reset Matchup
- **Endpoint**: `POST /api/matchup/reset`
- **Description**: Returns everything to its defaults, including the queue, match history and saved presets. Use `/api/matchup/reset-scores` to reset only the scores.

### Variable Set Sync & Live Follow (Requires `variable_sets_enabled`)
- **Get Source & Live Preview**: `GET /api/matchup/variable-source` — Returns `{ variableSetsEnabled, variableSource, preview }` showing the configured Variable Set binding and the resolved competitors/metadata preview.
- **Configure Source**: `POST /api/matchup/variable-source` (or `PUT`) — Saves the Variable Set link and optionally applies it immediately (`syncNow: true`). Supports `mode`: `"linked"` (follow `ref` / `ref_list` role fields on a parent set like `lineup` → `people`), `"slots"`, `"group"`, or `"all"`, plus `selector` (`"active"`, `"slot:1"`, `"entry:<id>"`), `roleFields`, `nameField`, `tagField`, `colorField`, optional `titleField` / `phaseField` / `detailsField` / `estimateField`, `autoCount` (2–4), and `resetOnLineupChange` (resets scores and race clocks only when resolved competitor IDs change). Returns HTTP `403` when Variable Sets are disabled.
- **Sync Competitors Now**: `GET` or `POST /api/matchup/variable-source/sync` — Pulls the latest competitors and mapped match metadata immediately (optional `?reset=1` or `{ "reset": true }`).
- **Toggle Live Follow**: `GET` or `POST /api/matchup/variable-source/follow?enabled=toggle|1|0` — Enables, pauses, or toggles automatic syncing whenever the linked Variable Set changes (manual Versus tweaks and side swaps remain intact until the Variable Set data actually changes).

### Matchup Fight Card / Exhibition Queue
- **Endpoint**: `GET /api/matchup/queue`
- **Description**: Returns all scheduled matches in the fight card queue and the current active queue index.

### Add Match to Queue
- **Endpoint**: `POST /api/matchup/queue`
- **Description**: Appends a new match to the fight card queue with optional immediate load.
- **Body**:
  ```json
  {
    "match": {
      "title": "Street Fighter 6",
      "phase": "Exhibition #1",
      "competitors": [
        { "name": "Player 1", "tag": "Ken", "score": 0 },
        { "name": "Player 2", "tag": "Ryu", "score": 0 }
      ]
    },
    "loadImmediately": false
  }
  ```

### Step / Select Queue Match
- **Endpoint**: `POST /api/matchup/queue/select` (Body: `{ "id": "queue-1" }`), `POST /api/matchup/queue/next`, `POST /api/matchup/queue/prev`
- **Description**: Advances, steps back, or directly loads a scheduled match from the fight card queue into the live scoreboard overlay.

### Delete Queue Match
- **Endpoint**: `DELETE /api/matchup/queue/:id`
- **Description**: Removes a scheduled match from the fight card queue.

### Matchup Presets & History
- **Get Presets**: `GET /api/matchup/presets` — Returns saved matchup configuration presets.
- **Save Preset**: `POST /api/matchup/presets` — Saves a named preset. Send the fields at the top level: `{ "name": "SF6 FT10", "format": "firstTo", "targetScore": 10 }`.
- **Load Preset**: `POST /api/matchup/presets/load` — Loads a preset directly to live scoreboard: `{ "id": "preset-1" }`.
- **Delete Preset**: `DELETE /api/matchup/presets/:id` — Deletes a saved preset.
- **Get History**: `GET /api/matchup/history` — Returns list of completed fight sets and exhibition results.
- **Restore Matchup**: `POST /api/matchup/history/restore` — Restores a past fight set to the live scoreboard: `{ "id": "mh-1" }`.
- **Delete History Record**: `DELETE /api/matchup/history/:id` — Deletes an archived matchup record.
- **Clear History**: `POST /api/matchup/history/clear` — Clears all matchup history.

### Match Clocks & Timers
Dual-mode match clocks (EVO fighting game round timer or GDQ marathon stopwatch) integrated with the live matchup scoreboard.
- **Start Clock**: `POST /api/matchup/clock/start` — Resumes or starts the active match clock.
- **Pause Clock**: `POST /api/matchup/clock/pause` — Pauses the match clock (auto-triggered when set winner condition is met).
- **Reset Clock**: `POST /api/matchup/clock/reset` — Resets the clock to configured mode duration or zero: `{ "seconds": 99 }`.
- **Set Clock Mode & Settings**: `POST /api/matchup/clock/set` — Configures mode and parameters:
  ```json
  {
    "mode": "countdown",
    "duration": 99,
    "estimate": "45:00"
  }
  ```

### Speedrun Battle Multi-Runner Race Clocks (GDQ Mode)
Synchronized multi-runner clocks for speedrun races with individual splits and delta calculations:
- **Sync Start All Runners**: `POST /api/matchup/clock/race/start-all` — Starts the master timer and all competitor split timers in perfect synchronization.
- **Pause All Runners**: `POST /api/matchup/clock/race/pause-all` — Pauses the master race clock and all runner split timers.
- **Reset All Runners**: `POST /api/matchup/clock/race/reset-all` — Resets all runner split clocks, finished states, and delta badges to zero.
- **Finish / Split Runner**: `POST /api/matchup/clock/race/finish` — `{ "index": 0 }` Locks a competitor's finish time and calculates their delta badge (`WINNER` for first finisher, `+MM:SS.ss` for subsequent finishers).
- **Toggle Individual Runner**: `POST /api/matchup/clock/race/toggle` — `{ "index": 0 }` Pauses or resumes an individual runner's timer.
- **Reset Individual Runner**: `POST /api/matchup/clock/race/reset` — `{ "index": 0 }` Resets an individual runner's split clock and clears their finish state.
- **Set Target Estimate**: `POST /api/matchup/clock/race/estimate` — `{ "estimate": "45:00" }` Sets the target estimated finish time shown on overlays and studio monitors.

---

## 3. Named Timers Endpoints

### Adjust / Toggle Timer
- **Endpoint**: `POST /api/timers/:id/control`
- **Description**: Pauses or resumes the specified countdown or stopwatch.
- **Body**:
  ```json
  { "action": "toggle" }
  ```
- **Response**: `{ "ok": true, "timer": {...} }`, including `state` and the applicable `remainingMs` or `elapsedMs`.
- Use `{"action":"start_if_stopped"}` (or `GET .../control?action=start_if_stopped`) for atomic overlay-load behavior: leave running timers untouched, resume paused timers, otherwise start.

### Reset Timer
- **Endpoint**: `POST /api/timers/:id/control`
- **Body**: `{ "action": "reset" }`.
- **Description**: Resets the timer back to its initial configured duration.

### Add / Subtract Time
- **Endpoint**: `POST /api/timers/:id/control`
- **Body**: `{ "action": "add_time", "seconds": 60 }` or `{ "action": "subtract_time", "seconds": 60 }`.

Control also accepts direct REST triggers like `POST`/`GET /api/timers/:id/toggle`, `POST`/`GET /api/timers/:id/start`, `POST`/`GET /api/timers/:id/pause`, `POST`/`GET /api/timers/:id/reset`, `GET /api/timers/:id/add_time?minutes=5`, and `GET /api/timers/:id/control?action=toggle`. Read an individual timer with `GET /api/timers/:id`. Plain-text fields for Companion button displays are available at `GET /api/timers/:id/field/:field` (e.g. `remaining`, `elapsed`, `state`, `label`, `progress`).

---

## 3.5. Broadcast Goals Endpoints

### Get Goals Snapshot & Metrics
- **Endpoint**: `GET /api/goals`
- **Description**: Returns the full normalized goals snapshot (`{ enabled, rotate_seconds, activeGoal, items, metrics, recentEvents }`).

### Get Companion Goals Status Summary
- **Endpoint**: `GET /api/goals/status`
- **Description**: Returns a compact status payload for Bitfocus Companion (`{ enabled, total, enabledCount, completedCount, activeGoal, items }`).

### Companion & Remote Goal Actions
- **Endpoint**: `POST /api/goals/:id/:action` or `GET /api/goals/:id/:action`
- **Add / Adjust Progress**: `GET /api/goals/:id/add?amount=5` or `POST /api/goals/:id/add` with `{ "amount": 5 }` (also accepts `increment` / `adjust` actions and `delta` / `value` parameter aliases; defaults to `1`, negative values subtract). Returns `{ ok, amount, goal, goals }`.
- **Supported `:action` values**:
  - `add` (or `increment` / `adjust`): Adjusts manual progress offset on the goal via `?amount=5` (or `delta` / `value`) or JSON `{ "amount": 5 }`.
  - `reset`: Resets a persistent goal's baseline (and clears its manual offset) to `0`.
  - `toggle`, `enable`, `disable`: Toggles or explicitly sets the goal's active visibility state.

---

## 4. Overlay Visibility & Remote Control

### Fade In / Fade Out Any Overlay
- **Endpoint**: `POST /api/overlay-visibility/:key`
- **Description**: Smoothly fades an overlay in or out in OBS without muting or unloading the browser source.
- **Keys**: `credits`, `goal`, `countdown`, `stopwatch`, `music`, `randomizer`, `game-plan`, or `custom:<id>`.
- **Body**:
  ```json
  { "action": "on" }   // Options: "on", "off", "toggle"
  ```

### List Overlay Visibility States
- **Endpoint**: `GET /api/overlay-visibility`
- **Description**: Returns `{ "overlays": [...] }`; each entry includes its `key`, label, and `visible` boolean.

### Multipage Overlay Navigation
- **Endpoints**:
  - `GET /api/custom-overlays/:id/page`: Returns `{ enabled, page, name, index, count, auto, goalReached, pages }`. Also supports Companion-friendly `?action=...` query parameters.
  - `POST /api/custom-overlays/:id/page`: Switches active page/scene state or triggers a Page Event Reaction takeover live across all connected browser sources.
- **Body**:
  ```json
  {
    "action": "goto",
    "page": "gameplay-scene"
  }
  ```
- **Actions**: `next`, `prev`, `first`, `last`, `goto`, `auto`, `enable`, `disable`, `toggle`, `trigger`. `page` accepts a page ID, name, or 1-based number (or array of page targets for enable/disable/toggle). For `action: "trigger"`, pass `kind` (`alert`, `featured`, `command`, `poll-active`, `poll-end`, or `goal-reached`), optional `name`/`goalId`, `seconds`, and for `goal-reached` optional goal metadata (`title`, `target`, `amount`, `unit`, `target_text`, `amount_text`) which populates `{{goal.reached.*}}` placeholders during the takeover. Dedicated web remote available at `/overlay-control.html?id=<id>`.

### Overlay Layout Variants (Size / Density Morphing)
- **Endpoints**:
  - `GET /api/custom-overlays/:id/variant`: Returns `{ enabled, variant, name, index, count, transitionMs, transitionEasing, variants }`. Also accepts Companion-friendly `?variant=<id|name|toggle|next|prev>&transitionMs=380` query parameters.
  - `POST /api/custom-overlays/:id/variant`: Smoothly morphs all elements (shared and per-page) to the target layout variant inside the overlay's fixed canvas while pages keep rotating.
  - `POST /api/obs-layout/layouts/:id/overlay-variants`: Saves `{ overlayVariants: [{ overlayId, variantId, transitionMs? }] }` bindings so applying that OBS Layout automatically morphs bound overlays in sync with OBS transition timing (`leadMs` + `overlayOffsetMs`).
- **Body**:
  ```json
  {
    "variant": "compact",
    "transitionMs": 380,
    "easing": "smooth"
  }
  ```

### Slideshow Element Remote Control
- **Endpoint**: `POST /api/custom-overlays/:id/slideshow`
- **Description**: Broadcasts cycling actions to slideshow layers across live browser sources.
- **Body**:
  ```json
  {
    "action": "next",
    "element": "sponsor-slideshow"
  }
  ```
- **Actions**: `next`, `prev`, `pause`, `play`, `toggle`. Omit `element` to target all slideshow layers on the overlay.

---

## 5. Media & YouTube Video Playback

### List Controllable Video Elements
- **Endpoint**: `GET /api/videos`
- **Description**: Returns `{ "videos": [...] }` for configured HTML5 videos and YouTube embeds across saved custom overlays. This is configuration discovery, not proof that a browser source is connected.

### Control Playback
- **Endpoint**: `POST /api/custom-overlays/:id/video`
- **Body**:
  ```json
  {
    "element": "bg-video",
    "action": "play"
  }
  ```
- **Actions**: `play`, `pause`, `toggle`, `restart`, `stop`, `mute`, `unmute`, `toggle-mute`. Omit `element` to target all videos in the overlay. Commands are broadcast to connected browser sources; the response is an acknowledgement, not a playback-state report.
- Autoplay settings and remote pause/stop/mute choices are preserved through ordinary live-data rerenders. Hiding a page temporarily suspends its videos without changing the requested playback state.

---

## 6. Chat Bot & Automation Endpoints

### Execute Command
- **Endpoint**: `POST /api/chatbot/run` (or `GET /api/chatbot/run?command=!shoutout&user=streamer`)
- **Description**: Directly triggers a chatbot command or action via HTTP request (useful for Bitfocus Companion buttons or external stream decks).
- **Body**:
  ```json
  {
    "command": "!game",
    "user": "FixtureBroadcaster",
    "arg": "",
    "bypassCooldown": true
  }
  ```
- HTTP execution uses trusted broadcaster/moderator permissions. `bypassCooldown` defaults to true; set it to false to honor cooldowns. There is no `silent` option.

### Send Message as Bot
- **Endpoint**: `POST /api/chatbot/send` (or `GET /api/chatbot/send?text=...`)
- **Description**: Sends a message (or multi-line sequence) to chat, expanding `{tokens}` and `{{placeholders}}` by default (`expand: false` to send literally).

### Run Timed Message Now
- **Endpoint**: `POST /api/chatbot/messages/:id/run` (or `GET /api/chatbot/messages/:id/run`)
- **Description**: Immediately expands and sends a saved timed message by ID.

### Test Word Trigger (Dry-Run)
- **Endpoint**: `POST /api/chatbot/test-trigger`
- **Description**: Tests `{ "text": "...", "user": "viewer" }` against enabled triggers without sending to chat unless `"send": true` is passed.

---

## 7. Community Directory & Viewer Dossiers

### Query Viewer Dossier
- **Endpoint**: `GET /api/chatters/:username`
- **Description**: Retrieves observed metrics, chat days (`sessionsAttended`, retained for compatibility), bits, gift subs, raids, and private notes. If Community insights are enabled, `community` contains the index status, optional `follow` snapshot, and `insights` (approximate streams and streak, observed hashtags and emotes, and last return). Emotes include `name`, `count`, and an optional `imageUrl`. `insights` is null until indexing completes; a missing follow date is unknown, not proof the viewer does not follow.

### Community Index Status
- **Endpoint**: `GET /api/community/insights/status`
- **Description**: Returns `enabled`, `phase` (`off`, `scanning`, `ready`, or `error`), `error`, and `progress` (`completed` and `total` files). Enable tracking through `PUT /api/config` with `{"community_insights_enabled": true}`; the default is false.

### Update Viewer Notes
- **Endpoint**: `POST /api/chatters/:username/notes`
- **Body**:
  ```json
  {
    "notes": "Fictional example: enjoys speedruns",
    "tags": ["speedrunner", "vip-candidate"],
    "pronouns": "they/them"
  }
  ```

---

## 8. Standalone Tier List & Chat Voting API

### `GET /api/tier-list`
Fetches the current active tier list state including `title`, `theme`, `tiers`, `items`, `activeVote`, `presets`, and `settings`.

### `GET /api/tier-list/status`
Returns a lightweight Bitfocus Companion summary (`{ title, chatVotingEnabled, tierCount, itemCount, placedCount, unrankedCount, voteStatus, activeVote }`). When `settings.chatVotingEnabled` is `false`, `chatVotingEnabled` is `false` and `voteStatus` reports `'disabled'`.

### `PUT /api/tier-list`
Updates tier list configuration (`title`, `theme`, `settings`, or `tiers`).

Saved `settings.chatVotingEnabled` (boolean, default `true`) globally enables or disables chat voting; turning it off cancels any running vote and rejects new `/api/tier-list/vote/start` triggers with HTTP `409`.

Saved `theme` fields drive `/overlays/tier-list.html` automatically (no OBS URL edits required), while explicit URL query parameters override any field per OBS scene:
- **Theme Preset**: `style` (`dark`, `transparent`, `light`, `card`, `glass`, `solid`, `minimal-dark`, `fgc-evo`, `championship`, `cyber`, `neon`, `retro`, `ember`, `aurora`, `ocean`, `sunset`, `violet`, `forest`, `border`, `pill`, `custom`, `?theme=` / `?overlay=`), `customThemeId`
- **Typography**: `headingFont` (`?headingfont=`), `fontFamily` (`?font=`), `fontWeight` (`300`..`900`, `?weight=`), `fontScale` (`0.5`..`2.5`, `?fontscale=`), `textTransform` (`none` | `uppercase` | `capitalize` | `lowercase`, `?transform=`), `textOutline` (`none` | `subtle` | `strong` | hex/css color, `?outline=`)
- **Colors & Surface Framing**: `backgroundColor` (`?bg=`), `rowBackgroundColor` (`?rowbg=` / `?cardbg=`), `borderColor` (`?border=`), `textColor` (`?text=`), `mutedColor` (`?muted=`), `accentColor` (`?accent=`), `borderRadius` (`?radius=`), `backdropBlur` (`0px`..`24px`, `?blur=`)
- **Banner & Header**: `bannerUrl` (`?banner=`), `bannerMode` (`replace` | `behind`, `?bannerMode=`), `bannerHeight` (`48..240` px, `?bannerHeight=`), `bannerFit` (`cover` | `contain`, `?bannerFit=`)
- **Layout & Scaling**: `layout` (`board` | `sidebar`, `?layout=`), `autoFit` (boolean, `?autoFit=0|1`), `hideUnranked` (boolean, `?hideUnranked=0|1`)
- **Cards & Captions**: `cardSize` (`compact` | `medium` | `large`, `?size=`), `cardAspect` (`1/1` | `3/4` | `16/9`, `?aspect=`), `cardFit` (`cover` | `contain` | `natural`, `?coverFit=`), `showCaptions` (boolean, `?captions=0|1`), `fitCaptions` (boolean, `?fitCaptions=0|1`), `focusEnlarge` (boolean, `?focusEnlarge=0|1`), `followZoom` (boolean, `?followZoom=0|1`)
- **Tier Sound Triggers**: Each entry in `tiers` supports an optional `soundUrl` (`/custom-overlay-assets/...` or `https://...`) played on `/overlays/tier-list.html` when an item is placed into that tier.
- **Voting Hint & Audio**: `howToVote` (`auto` | `always` | `0`, `?howtovote=`), `hintScale` (`0.85`..`1.5`, `?hintScale=`), `sfx` (boolean, `?sfx=0|1`)

### `POST /api/tier-list/focus` (or `GET`)
Focuses an item on the broadcast overlay without starting a vote (useful for manual tier lists or pre-vote discussion). Pass `{ "itemId": "..." }` or `?itemId=...` (omitting `itemId` focuses the next unranked item; `?clear=1` clears focus).

### `POST /api/tier-list/focus/clear` (or `GET`)
Clears the currently focused item on the broadcast overlay.

### `POST /api/tier-list/item`
Adds a single item to the tier list or unranked pool tray.
```json
{
  "name": "Chrono Trigger",
  "imageUrl": "/custom-overlay-assets/chrono.png",
  "tierId": null,
  "note": "Masterpiece JRPG"
}
```

### `POST /api/tier-list/items/batch`
Bulk adds items (e.g. from Asset Library selection).

### `POST /api/tier-list/move`
Moves an item to a tier or reorders items.
```json
{
  "itemId": "item-123",
  "toTier": "tier-s",
  "toIndex": 0
}
```

### `POST /api/tier-list/vote/start`
Starts audience chat voting on an item.
```json
{
  "itemId": "item-123",
  "duration": 60,
  "consensusMode": "weighted_mean"
}
```

### `POST /api/tier-list/vote/cast`
Casts a vote manually (for testing or external integrations).
```json
{
  "user": "StreamViewer",
  "userId": "viewer-123",
  "tierId": "tier-s",
  "isSub": false
}
```

### `POST /api/tier-list/vote/end`
Ends active vote and optionally moves the item into the winning consensus tier.
```json
{
  "applyConsensus": true
}
```

### `POST /api/tier-list/vote/cancel`
Cancels the active vote without moving the item.

### `POST /api/tier-list/tiers/reset` (or `GET`)
Restores the default `S`–`F` tiers independently of saved presets, returning any items from deleted custom tiers to the unranked pool.

### `POST /api/tier-list/presets/save`
Saves current tiers and optionally items as a custom preset.
```json
{
  "name": "Custom JRPG Ranking",
  "description": "Custom template",
  "includeItems": false
}
```

### `POST /api/tier-list/presets/:id/load`
Loads a saved or built-in preset by ID.

### `DELETE /api/tier-list/presets/:id`
Deletes a preset by ID.

### `POST /api/tier-list/presets/reset`
Restores the built-in default presets.

---

## 9. Interactive Trivia & Audience Chat Voting API

### `GET /api/trivia`
Returns the public trivia game state. Add query `?includeAnswers=true` for admin view including hidden correct indexes and fun facts.

### `GET /api/trivia/status`
Lightweight summary for Companion buttons and dashboard widgets (`status`, `currentIndex`, `totalQuestions`, `activeCategory`, `activeQuestionText`, `totalVotes`, `remainingSeconds`).

### `PUT /api/trivia`
Update `settings` and/or `theme`. `settings.revealDelay` (0–60 seconds) waits after the countdown before automatic reveal; `settings.advanceDelay` (0–300 seconds) holds the revealed answer before optional auto-advance. Zero is supported for both. During the pre-reveal delay, `status` remains `question`, `remainingSeconds` is zero, answers stay hidden, and votes are rejected.

`settings.defaultDuration` (`0` for indefinite/untimed manual mode, or `5–300` seconds) applies to every bank question unless the start request explicitly supplies a `duration` (including `duration=0`). Setting `defaultDuration: 0` automatically enables manual transition, sets `endsAt: null` and `untimed: true`, hides the overlay timer bar, and keeps audience chat voting open until Reveal/Clear/Next. `settings.randomizeChoices` shuffles choices per start and remaps the correct answer without modifying saved questions. Runtime choice indexes and letter votes refer to the displayed order.

Theme fields `timerColor`, `timerWarningColor`, and `timerCriticalColor` accept CSS colors, including `#RRGGBBAA`. `cardMaxWidth` accepts CSS maximum widths such as `1600px`, `85vw`, or `100%` for Cards & Boxes.

On `/overlays/trivia.html`, passing `?view=answer` keeps the card hidden while a question is still in the `question` phase so unrevealed choices are never dimmed as wrong; adding `&triggerReveal=1` shows the question and choices immediately in their unrevealed state when that Browser Source becomes active in OBS, waits `settings.answerTriggerDelay` seconds (default `0`, overridable per source via `&triggerDelay=<seconds>`), and then automatically fires `POST /api/trivia/question/reveal` to reveal the answer on screen (cancelled automatically if the scene is hidden before the delay finishes; disabled in `preview=1`).

### `POST /api/trivia/question/start` (or `GET`)
Starts the current or target question timer (or an indefinite manual round when `duration=0`) and opens audience chat voting. Supports query params `?id=<id>` or `?index=<index>` and `?duration=<seconds>`.

### `POST /api/trivia/question/quick` (or `GET`, alias `/api/trivia/quick`)
Launches an on-demand quick trivia question or direct Q&A directly onto `/overlays/trivia.html` without needing to pre-add it to the question bank (unless `saveToBank: true` is passed for multiple-choice / True-False questions).
- **Direct Q&A mode**: Provide `question` + `answer` (or `isDirectAnswer: true`). Defaults to untimed (`duration: 0`), hides the answer from `/overlays/trivia.html` and public `/api/trivia` responses during the `question` phase, shows a private `(Answer hidden on stream)` preview to Operator Mode, and reveals the answer card + optional `funfact` on `POST /api/trivia/question/reveal`.
- **Multiple Choice / True-False mode**: Provide `question` + `choices` (2–6 strings; pipe-separated `?choices=A|B|C` on `GET`), `correctIndex`, optional `category`, `funfact`, `duration` (`0` = manual untimed), and `saveToBank` (`true` appends to the bank).
```http
POST /api/trivia/question/quick
Content-Type: application/json

{ "question": "What year did the SNES launch in NA?", "answer": "1991", "category": "Quick Q&A", "funfact": "August 23, 1991." }
```
```http
GET /api/trivia/quick?question=Best+starter?&choices=Bulbasaur|Charmander|Squirtle&correctIndex=2&duration=20
```

### `POST /api/trivia/question/reveal` (or `GET`)
Immediately concludes question voting, cancels a pending reveal delay, displays the correct answer, broadcasts reveal fanfare, and reveals optional background fun facts. Accepts optional `correctIndex` (in JSON body or `?correctIndex=1` query param) to override which multiple-choice option is revealed as correct right before revealing.

### `POST /api/trivia/question/clear` (or `GET`)
Stops pending timers, clears votes and the active question, and broadcasts `trivia:state` with `status: "idle"`. The question bank, current index, and played/done marks are preserved.

### `POST /api/trivia/question/next` (or `GET`)
Advances to the next question in the bank (or random unplayed question if Random Order is enabled) and starts its countdown timer.

### `POST /api/trivia/question/prev` (or `GET`)
Returns to the previous question in the bank.

### `POST /api/trivia/question/toggle-done` (or `GET`)
Companion-friendly toggle for question played/done state. Accepts query `?id=<id>` (defaults to active question):
```http
GET /api/trivia/question/toggle-done?id=q_1731089201
```

### `POST /api/trivia/question/:id/done`
Sets whether a question has been played. Returns `{ "success", "id", "done", "unplayedCount" }`:
```json
{ "done": true }
```

### `POST /api/trivia/questions/reset-done` (or `GET`)
Marks all questions in the bank as unplayed (`done = false`).

### `POST /api/trivia/reset` (or `GET`)
Halts any active question timers, clears active votes, and resets trivia state to `idle`.

### `POST /api/trivia/vote`
Casts a vote manually or via API:
```json
{
  "choiceIndex": 1,
  "user": "CoolViewer",
  "userId": "cool_viewer_123"
}
```

### `POST /api/trivia/question`
Adds a new question to the bank (supports 2 to 6 choices, or True/False):
```json
{
  "category": "Gaming",
  "question": "What year was Super Mario World released in Japan?",
  "choices": ["1988", "1990", "1991", "1992"],
  "correctIndex": 1,
  "funfact": "Launch title for the Super Famicom in Japan on November 21, 1990."
}
```

### `PUT /api/trivia/question/:id`
Updates an existing question in the bank.

### `DELETE /api/trivia/question/:id`
Deletes a question by ID.

### `POST /api/trivia/question/:id/move`
Moves a question one place in the bank. `direction` is `-1` (earlier) or `1` (later). Returns `{ "success", "count" }`:
```json
{ "direction": -1 }
```

### `POST /api/trivia/questions/shuffle` (or `GET`)
Randomly shuffles the order of questions in the active bank.

### `POST /api/trivia/questions/reorder`
Reorders questions by array of IDs: `{ "ids": ["q-2", "q-1", "q-3"] }`.

### `POST /api/trivia/questions/import` (or `/api/trivia/import`)
Batch imports questions from JSON (`{ "questions": [...], "replace": false }`, export bundle, or raw array) or CSV spreadsheet text (`{ "csv": "...", "replace": false }` or `Content-Type: text/csv`). CSV accepts header columns (`Category, Question, ChoiceA..ChoiceF, CorrectAnswer, FunFact, Duration, Points`) where `CorrectAnswer` can be `A`–`F` or the exact choice text.

### `GET /api/trivia/export` (or `/api/trivia/questions/export`)
Downloads the current trivia question bank as JSON (`?format=json`, default) or a spreadsheet-compatible CSV file (`?format=csv`).

### `GET /api/trivia/leaderboard`
Returns ranked trivia standings. Supports `?scope=season|session`, `?sort=points|correct|accuracy`, and `?limit=1..500` (`0` returns all players).

### `GET /api/trivia/leaderboard/player`
Returns individual player stats across season and session scopes (`?user=PlayerName`).

### `POST /api/trivia/leaderboard/reset` (or `GET`)
Resets trivia standings (`?scope=session|season|both`, defaults to `session`).

### `GET /api/trivia/leaderboard/export`
Exports trivia leaderboard stats as JSON or CSV (`?scope=season|session&format=json|csv`).

### `POST /api/trivia/leaderboard/import`
Imports player leaderboard records (`{ "players": [...], "scope": "season", "replace": false }`).

### `PUT /api/trivia/leaderboard/theme` (or `POST`)
Updates customization for `/overlays/trivia-leaderboard.html`, or pass `{ "reset": true }` to restore default styling.

### `GET /api/trivia/presets`
Lists saved and built-in trivia question packs.

### `POST /api/trivia/presets/save`
Saves current questions and themes as a reusable preset pack: `{ "name": "Speedrun Lore", "description": "Custom questions" }`.

### `POST /api/trivia/presets/:id/load` (or `GET`)
Loads a preset quiz pack into the question bank.

### `DELETE /api/trivia/presets/:id`
Deletes a custom user preset pack.

---

## Alerts Replay & Queue Control

`GET /api/alerts` returns `{settings,rules,queue:{pending,current,paused,muted,history,events,state,machine},meta}`. Same-viewer Twitch subscription notifications within 120 seconds share one alert/count, while subsequent messages remain in chat history and enrich tenure. When EventSub is connected with `channel.subscription.gift` registered, native gift batches own alert giver/count; SSN can enrich pending recipients without creating another alert or increasing the count. Otherwise SSN remains the fallback. Anonymous gifts are never attributed to the recipient. No new request parameters, methods, polling or Companion controls are required.

**Prime subscription routing:** `channel.chat.notification` uses existing `user:read:chat` authorization and supplies `sub.is_prime` / `resub.is_prime`, cumulative/streak months and viewer text. SSN's explicit Prime subscription metadata/system text is also accepted. Basic `channel.subscribe` / `channel.subscription.message` tier `1000` is ambiguous and does not select an alert while native chat announcements are registered or SSN is connected. These basic events still update counts/goals immediately. The first announcement selects one Prime/paid alert; later same-viewer deliveries within 120 seconds enrich metadata without another alert or count. Silent renewals do not alert while an announcement source is available. If neither source is available, basic events remain a fallback without inferring Prime from `1000`. Existing rules use `conditions.tiers:["prime"]` versus `["1000"]`, and existing test/simulator `tier:"prime"` overrides remain unchanged.

- **Mute / Unmute Alerts**: `POST /api/alerts/mute` (also supports `GET /api/alerts/mute?muted=1|0`) with `{ "muted": true | false }` mutes or unmutes alert playback and returns `{ ok, muted, queue }`.
- **Queue Control**: `POST /api/alerts/queue/:action` (also supports `GET`) where `:action` is `pause`, `resume`, `clear`, or `skip`.
- **Replay Recent Alerts**: `POST /api/alerts/replay` or `GET /api/alerts/replay?count=3` replays the last `N` shown alerts from history in chronological order (defaults to `count=1` when omitted; capped at `50`). You can also pass `{ "alertId": "..." }` to re-queue an exact alert from history or `{ "eventId": "..." }` to re-evaluate a stored event through current rules.

History is not rewritten by ingestion fixes. Exact-alert replay reproduces the original recorded content; event replay re-evaluates the recorded event, not a newly fetched Twitch event.

### Correct Saved Alert History

**`POST /api/alerts/history/correct`**, JSON body; no query parameters or GET equivalent. This is administrative history maintenance, not a Companion live trigger. It does not enqueue, replay, broadcast or execute actions, and does not change subscription/gift totals, goals, rules, live queue/current state or the volatile playback history.

| Body field | Meaning |
|---|---|
| `reason` | Required nonblank string, maximum 500 characters; saved in the audit. |
| `dryRun` | Boolean, defaults to `false`. Use `true` to preview without any writes. |
| `corrections` | Required array of 1–50 corrections, with unique event IDs. |
| `corrections[].id` | Existing ID from `GET /api/alerts` → `queue.events`. |
| `corrections[].expected` | Complete current record from that response, including revisions. Must deep-equal the current saved record or the whole batch fails with 409. |
| `corrections[].event` | Required patch object. Only `user`, `recipient`, `tier`, `tierLabel`, `message` (strings, maximum 2000 characters each), and `months`, `streak`, `count`, `amount` (finite nonnegative numbers) are allowed. Other fields remain unchanged; type cannot change. |
| `corrections[].title` | Required literal corrected history title, string, maximum 2000 characters; no template evaluation. |
| `corrections[].ruleId` | Required existing rule matching the event type; a milestone rule is also accepted for a resub. `ruleName` is copied from that rule. Rules are not executed or edited. |
| `corrections[].duplicateOf` | Required `null` for a canonical corrected event, or another existing canonical event ID for a duplicate. Both records must have the same event type and case-insensitive corrected user. No self-reference, chains or cycles; a canonical event already referenced by duplicates cannot become a duplicate. |

IDs, original timestamps and event types are immutable. At most ten audit revisions are permitted per event. All entries are validated before writing. A successful response is:

```json
{
  "ok": true,
  "dryRun": false,
  "replayed": false,
  "backup": "backups/alert-events-before-repair-<UUID>.json",
  "events": [{
    "id": "event-id",
    "at": "2026-01-01T12:00:00.000Z",
    "event": {"type":"resub","user":"FictionalViewer","tier":"prime","tierLabel":"Prime","months":12},
    "status": "corrected",
    "title": "FictionalViewer resubscribed with Prime for 12 months!",
    "ruleId": "prime-rule-id",
    "ruleName": "Prime Subs",
    "duplicateOf": null,
    "revisions": [{"at":"2026-01-01T12:30:00.000Z","reason":"Confirmed Prime announcement","original":{"id":"event-id","at":"2026-01-01T12:00:00.000Z","event":{"type":"resub","user":"FictionalViewer","tier":"1000","months":12},"status":"shown","title":"FictionalViewer resubscribed!","ruleId":"paid-rule-id","ruleName":"Paid Subs"}}]
  }]
}
```

For `dryRun:true`, `backup` is `null`, with the same proposed records/audit shape; nothing is persisted. An apply creates a unique JSON backup of the full previous in-memory log under the configured data directory before atomic replacement of `alert-events.json`. Audit entries preserve each previous full record except its already-retained `revisions`, avoiding recursive nesting. Failed persistence leaves the engine's event list unchanged; the backup can remain available if replacement fails.

HTTP errors return `{error:"..."}`: **400** malformed JSON/invalid fields, incompatible rule or duplicate links, or revision limit; **404** correction event not found; **405** non-POST method; **409** stale `expected`; **500** backup/write failure. Refresh and re-preview after resolving any conflict.

After applying, refresh Alerts/queue dock (no live broadcast is sent). Corrected records have `status:"corrected"`; duplicates have `status:"duplicate"` and the canonical ID in `duplicateOf`. Duplicate event replay is rejected and its Replay button is hidden in both views. Explicit canonical replay still re-evaluates current rules; exact-alert/count replay uses the separate unchanged playback history, not corrected records. No new Companion action or variable is exposed.

**Preview/apply example:** in the StreamPulse browser console, substitute an actual saved event ID and matching rule name from the initial GET. The identity below is fictional.

```js
const snapshot = await (await fetch('/api/alerts')).json();
const original = snapshot.queue.events.find(e => e.id === 'event-id');
const primeRule = snapshot.rules.find(r => r.name === 'Prime Subs');
const repair = {
    reason: 'Confirmed Prime announcement; paid tier was recorded incorrectly',
    dryRun: true,
    corrections: [{
        id: original.id,
        expected: original,
        event: { tier: 'prime', tierLabel: 'Prime', months: 12 },
        title: 'FictionalViewer resubscribed with Prime for 12 months!',
        ruleId: primeRule.id,
        duplicateOf: null
    }]
};
const preview = await (await fetch('/api/alerts/history/correct', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(repair)
})).json();
console.log(preview);
```

Inspect every returned record. Only after approval, repeat the POST with `repair.dryRun = false`, retaining the same originals in `expected`. Refresh Studio or the OBS queue dock afterward. Keep repair requests separate from live Companion replay buttons; a history correction never requires replay.

---

## 10. WebSocket Live Push Protocol

Connect to `ws://localhost:3000` (or your configured host/port). Messages use a `{ "type": "...", "data": {...} }` envelope.

The server sends protocol ping frames every 30 seconds while connected; clients must answer with pong (browser WebSockets do this automatically). Dead or backlogged clients are disconnected and should reconnect for a fresh snapshot. Incoming reports have a 64 KiB message limit; outgoing snapshots are not subject to that limit. Slideshow reporting is bounded to 256 distinct keys per connection. See [live-state memory bounds](architecture.md#live-state-memory-bounds) for queue limits and cleanup. Reconnection does not replay missed transient alerts or control commands.

When overlays connect, they receive live event packets in real time:
- **`snapshot`**: Current collected session data, sent immediately on connection.
- **`update`**: Updated session data, including chatters and hashtags.
- **`alert`**: Trigger payload containing rule metadata, sound file, animations, and custom text.
- **`overlay-visibility`**: Overlay key and visibility state.
- **`timers-snapshot`**: Named timer state sent on connection.
- **`timer-update`**: A timer's changed state/settings. Clients derive clock ticks from timestamps; the server does not send millisecond tick packets.
- **`randomizer-spin`**: Spin settings and the server-selected outcome.
- **`custom-overlay-video`**: Playback command for an overlay and optional element.

Active custom-overlay alerts survive ordinary live-data rerenders. They end on completion, explicit skip/clear, page departure, or a change/removal of their layer definition.

## 11. Embedded Mode

With `STREAMPULSE_EMBEDDED=true`, `require('streampulse/server.js')` exports `startServer`, `stopServer`, `onBroadcast`, `getSnapshots`, `setExternalData`, `registerHostSource`, `getHostSources` and `ingestEvent`.

- **`registerHostSource({ id, label })`**: adds a donation source (for example `{ id: 'tiltify', label: 'Tiltify' }`) to the alert rule and chat bot announcement source pickers. Listed in `/api/status` as `hostSources`. `getHostSources()` returns the list.

- **`ingestEvent({ type: 'donation', id, user, amount, currency, message, source, avatar })`**: feeds an external donation (for example Tiltify) through the same path as Social Stream Ninja donations: donation feed and latest-event placeholders, donation goals, session stats and the alerts engine. Returns the alert payload, or `null` when no rule matched or the `id` was already ingested. Other types throw.

### Embedded Host Integration

Embedded host bundles share external variables as `{{rep.<bundle>.<name>.<path>}}` placeholders, forward external donations through `ingestEvent` with `source: 'tiltify'` and register external host sources. Chat bot `{total}`/`{goal}` can then use `rep.tiltify.total` and `rep.tiltify.campaignGoal`, and commands can show `{{rep.tiltify.total|money}}`.

---

## 12. Subathon Automation Engine

StreamPulse features a fully automated, modular Subathon Engine that dynamically drives countdown timers (Timer A + optional Timer B) and dedicated Donation/Bits Subathon Polls whenever Twitch or external events occur. When disabled in System Config (`subathon_enabled: false`), every `/api/subathon*` endpoint returns HTTP 404, all Subathon Studio tabs and Operator cards stay hidden, and the engine imposes zero performance footprint.

### Configuration, Modes & Timer Math
| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/subathon` | `GET` | Return `{ ok, config, state, rulesSummary, dynamicRules }`. Supports `?mode=auto\|timer\|poll\|both&timer=primary\|secondary\|<id>` |
| `/api/subathon` | `PUT` / `POST` | Update subathon configuration, Timer A / Timer B math profiles (linear, step, tiered brackets, diminishing returns, subtract-time rules, safety caps/floors), simultaneous Poll-mode timer events, and rules overlay appearance |
| `/api/subathon/mode` | `POST` / `GET` | Switch live Subathon mode: `?mode=timer\|poll\|toggle` (or JSON `{ "mode": "poll" }`). In `poll` mode, donations/bits route to the Subathon Poll while configured non-poll events (subs, follows, raids, channel points) simultaneously continue adding time to the Timer |
| `/api/subathon/decay/stage` | `POST` / `GET` | Override Diminishing Returns stage for Timer A or B: `?timer=primary\|secondary&stage=0\|1\|2\|auto` |
| `/api/subathon/toggle` | `POST` / `GET` | Turn the subathon on or off. Use `?mode=` or `?action=`, or send neither to switch |
| `/api/subathon/multiplier` | `POST` / `GET` | Start a Boost Period: `?factor=2&minutes=30` (factor 1–10, default 2; minutes default 60). `/api/subathon/boost` does the same |
| `/api/subathon/clear_multiplier` | `POST` / `GET` | End the Boost Period. `/api/subathon/clear_boost` does the same |
| `/api/subathon/undo` | `POST` / `GET` | Undo the last applied timer event and invert its delta on its target countdown timer |
| `/api/subathon/reset_stats` | `POST` / `GET` | Reset the event totals and start a fresh session clock for elapsed-hour diminishing returns |
| `/api/subathon/test` | `POST` | Send a live test event through the active mode (`type`: `sub`, `resub`, `gift`, `bits`, `donation`, `follow`, `raid`, `channel_points`; `amount`, `message`, etc.) |
| `/api/subathon/simulate` | `POST` | Dry-run math evaluator (returns exact breakdown without mutating timers, polls, or stats) |
| `/api/subathon/rules` | `GET` | Return `{ ok, rules, dynamicRules }` for `?mode=auto\|timer\|poll\|both&timer=primary\|secondary\|<id>` |
| `/api/subathon/field/:field` | `GET` | One plain-text value for Companion polling; unknown fields return 404 |

### Subathon Poll Endpoints (Donation & Bits Cent-Code Polls)
| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/subathon/poll` | `GET` | Return `{ ok, poll, widget, ledger, unassignedInbox, presets }` |
| `/api/subathon/poll` | `PUT` / `POST` | Update Subathon Poll title, options (with per-option `centCode`, `bitSuffix`, `color`, `keywords`), base dollar/bit unit (`$5.01` = 1 vote, `$10.01` = 2 votes), `multiplePolicy` (`strict_multiple`, `floor`, `proportional`, `flat`), `displayMode` (`votes`, `currency`, `both`), and `unmatchedPolicy` (`inbox`, `ignore`, `timer`) |
| `/api/subathon/poll/open` | `POST` / `GET` | Open the Subathon Poll (switches Subathon to `poll` mode unless `switchMode=0`) |
| `/api/subathon/poll/close` | `POST` / `GET` | Close the Subathon Poll, lock the winner(s), and archive the ballot & ledger to `pollHistory` |
| `/api/subathon/poll/reset` | `POST` / `GET` | Reset poll tallies and ledger back to `draft` |
| `/api/subathon/poll/vote` | `POST` / `GET` | Manually add votes to an option (`optionId`, `votes`, `amount`, `bits`, `user`) |
| `/api/subathon/poll/undo` | `POST` / `GET` | Undo the latest (or specific `entryId`) poll vote |
| `/api/subathon/poll/assign` | `POST` | Assign an entry from `unassignedInbox` (`{ inboxId, optionId, votes? }`) to a poll option |
| `/api/subathon/poll/assign-timer` | `POST` | Route an entry from `unassignedInbox` (`{ inboxId, timerSlot? }`) onto the Subathon Timer |
| `/api/subathon/poll/dismiss` | `POST` | Dismiss an entry from `unassignedInbox` (`{ inboxId }`) |
| `/api/subathon/poll/presets` | `POST` | Save a reusable Subathon Poll preset (`DELETE /api/subathon/poll/presets/:id` removes it) |
| `/api/subathon/poll/history` | `GET` | List archived Subathon Polls |
| `/api/subathon/poll/history/export` | `GET` | Download Subathon Poll history or a single poll ledger (`?format=csv\|json&id=...`) |

### Plain-Text Companion Fields (`/api/subathon/field/:field`)
- `enabled`, `status`, `mode` (`timer` or `poll`)
- `target_timer`, `secondary_timer`
- `multiplier`, `boost`, `boost_active`, `is_boost`, `happy_hour`
- `decay_stage`, `decay_multiplier`
- `total_added_seconds`, `total_added`, `subs_count`, `bits_total`, `donations_total`, `follows_total`, `raids_total`
- `poll_status`, `poll_title`, `poll_leader`, `poll_total_votes`, `poll_total_dollars`, `unassigned_count`
- `summary`: The active rules as text

All `/api/subathon` routes return 404 while the module is off.

### Dynamic Rules Overlay (`/overlays/subathon-rules.html`) & Shared Poll Overlay (`/overlays/poll.html?source=subathon`)
A standalone 60fps overlay that dynamically renders live Timer A/B math rules (linear/step/tiered rates, active diminishing-returns stage, subtract-time codes, exact amounts, safety caps, and boost banners) AND Subathon Poll voting codes (`$5.01 = 1 vote · $10.01 = 2 votes`, `501 bits = 1 vote`) alongside simultaneous non-poll timer rules:
- `?mode=auto|timer|poll|both`: `auto` follows the live Subathon mode; `timer`, `poll`, or `both` pins a specific view
- `?timer=primary|secondary|<timerId>`: Bind directly to Timer A or Timer B's math rules
- `?layout=grid|sheet|compact|ticker`: Display layout mode (card grid, stacked rule sheet, horizontal chips strip, or marquee ticker)
- `?theme=dark|glass|arcade|light|minimal|transparent`: Visual color theme preset (including pure-text borderless `transparent`)
- `?columns=0|2|3|4`, `?scale=1.0`, `?title=...`, `?header=0|1`, `?total=0|1`, `?boost=0|1`, `?decay=0|1`, `?caps=0|1`, `?icons=0|1`, `?notes=0|1`
- `?subs=0|1`, `?tips=0|1`, `?bits=0|1`, `?follows=0|1`, `?raids=0|1`: Granular card visibility toggles
- `?preview=1` / `?sample=1`: Render sample rules for styling when inactive
- **Shared Poll Overlay**: `/overlays/poll.html?source=subathon` (or `?source=auto`, the default for both standalone overlays and Custom Overlay Editor Poll elements) renders the live Subathon Poll with option cent/bit code chips, votes/currency totals, and auto-generated voting instructions.

## Variables & Variable Sets API

Manage global Custom Variables (`counter`, `number`, `text`, `list`, `select`, `tags`, `image`, `toggle`, `color`, `template`, `font`, `date`, `time`, `datetime`, `duration`) and multi-field Variable Sets (`text`, `number`, `counter`, `select`, `tags`, `image`, `color`, `toggle`, `date`, `time`, `datetime`, `duration`, `ref`, `ref_list`, `checklist`).

### Global Variables

Ordinary grouped variables use `{{var.<group_namespace>.<name>}}`: **Theme / accent** is `{{var.theme.accent}}`. Read/create/update responses include `name` (unchanged globally unique API/storage identity), `key` (derived placeholder path), `group`, `type`, `value`, `updatedAt` and type-specific metadata. Use `/api/variables/accent`, not `/api/variables/theme.accent`, for all value actions.

```sh
curl -X PUT http://localhost:3000/api/variables/accent \
  -H 'Content-Type: application/json' \
  -d '{"type":"color","group":"Theme","value":"#38bdf8"}'
curl http://localhost:3000/api/variables/accent
```

The record includes `{"name":"accent","key":"theme.accent","group":"Theme","type":"color","value":"#38bdf8",...}`. Text/image/color/font/template fields insert the full `{{var.theme.accent}}` token; Number style bindings store `theme.size` without `var.`. Use the typed picker rather than hand-entering paths. Companion uses qualified labels but retains `$(streampulse:var_accent)` IDs and API-name actions.

Namespaces lowercase group names, remove common accent marks, replace space/punctuation runs with underscores, trim edge underscores and limit to 60 characters. Empty or duplicate normalized namespaces and collisions with ungrouped/set-generated roots fail with HTTP 400 `{error}`. Names remain globally unique, including across groups.

Group management is **POST only**, body `{"name":"Theme","variables":["accent"],"createOnly":true}` for a new group or `{"name":"Broadcast Theme","originalName":"Theme","variables":["accent"]}` for rename. `variables` contains API names: selected members move in and omitted members become ungrouped. Success returns `{group,variables,groups}`; invalid names/members/namespaces return HTTP 400 `{error}` without partial changes.

**Breaking:** moving a variable or renaming its group changes `key` immediately. Old grouped flat tokens and old group paths no longer resolve; no aliases, automatic rewrites or migration are provided. Update saved overlay/template/chat references and Number bindings manually. Numeric bindings fall back to their saved static value when unresolved. Values, API names, ungrouped tokens and Variable Set paths remain unchanged.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/variables` | `GET` | Return `{ variables, groups, sets, setDirectoryOrder, values, variableSetsEnabled, variableSettingsEnabled }` |
| `/api/variables/values` | `GET` | Return flattened map of resolved variable values |
| `/api/variables/:name` | `GET`, `PUT`, `POST`, `DELETE` | Read, create/update, or delete a variable (`GET ?raw=1`, `?plain=1`, or `?format=text` returns plain text for Companion) |
| `/api/variables/:name/increment` | `GET`, `POST` | Increment a `counter` or `number` variable by `step` (or `?amount=` / `{ amount }`) |
| `/api/variables/:name/decrement` | `GET`, `POST` | Decrement a `counter` or `number` variable by `step` (or `?amount=` / `{ amount }`) |
| `/api/variables/:name/reset` | `GET`, `POST` | Reset variable to `resetValue` (or `initial`) |
| `/api/variables/:name/set` | `GET`, `POST` | Set variable `value` via `?value=` or `{ value }` |
| `/api/variables/:name/roll` | `GET`, `POST` | Pick a random item from a `list` variable |
| `/api/variables/:name/toggle` | `GET`, `POST` | Flip a `toggle` variable between `true` and `false`, or toggle a single option (`?value=` / `{ value }`) on a `tags` variable |
| `/api/variables/:name/next` | `GET`, `POST` | Cycle a `select` variable forward to its next preset option |
| `/api/variables/:name/prev` | `GET`, `POST` | Cycle a `select` variable backward to its previous preset option |
| `/api/variables/:name/clear` | `GET`, `POST` | Clear all active chips on a `tags` variable |
| `/api/variables/groups/manage` | `POST` | Create, rename, or update variable groups (`name`, `variables`, `createOnly`, `originalName`) |
| `/api/variables/import` | `POST` | Import a JSON bundle of variables and Variable Sets |

### Variable Sets, Slots, Group Roster & Rotation

Text-based field definitions, including Linked entry (`ref`) and Linked entries (`ref_list`), accept optional `shortLabel` (trimmed to 40 characters), e.g. `{ "key":"player_1", "label":"Player 1", "shortLabel":"P1", "type":"ref", "targetSet":"people" }`. GET `/api/variables/sets/lineup` returns the complete set; PUT or POST a `fields` array to that endpoint to update its schema and receive the complete normalized set. Include all existing fields you want to retain; omit `shortLabel` to preserve an existing value or send `""` to clear it. These labels do not change linked IDs, full labels, or placeholders.

Ordering modes are `manual`, `recent`, `name`, and `locked`. Plain GET `/api/variables/set-directory-order` returns `{setDirectoryOrder:{mode,manual,locked},sets:[...]}`. POST `{"mode":"name"}` changes directory mode; POST `{"from":"sponsors","to":"players"}` moves a set to the other set's position in Manual mode. GET triggers accept the same URL query parameters, e.g. `/api/variables/set-directory-order?mode=recent`. Directory ordering never changes placeholder values.

Plain GET `/api/variables/sets/team/order` returns `{ordering}`; GET with query parameters or POST JSON applies a change and returns the complete updated set. Examples: `POST {"mode":"recent"}` or `GET /api/variables/sets/team/order?mode=recent`; `POST {"kind":"roster","from":"alex","to":"sam"}` moves an entry; `POST {"kind":"slots","from":"slot_2","to":"slot_1"}` moves a slot. Use entry IDs from `roster[].id` and stable slot IDs from `ordering.slotIds` in the full set response. Moves require Manual mode. Unknown modes, IDs, kinds, or attempts to move in another mode return HTTP 400 `{error}`. Sorting slots moves the assignment, name, and queue together. Entry order affects numbered direct placeholders and group output; slot order affects numbered and first-slot aliases. Manual restores its saved order; Locked freezes sorting but does not stop live assignment or rotation. Edits in Recently Edited reorder immediately and persist; no Apply step is required.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/variables/sets` | `GET` | List all configured Variable Sets (`{ sets, setDirectoryOrder }`) |
| `/api/variables/set-directory-order` | `GET`, `POST` | Read or change shared set directory ordering |
| `/api/variables/sets/:setId/order` | `GET`, `POST` | Read or change one set's live entry and slot ordering |
| `/api/variables/sets/:setId` | `GET`, `PUT`, `POST`, `DELETE` | Inspect, create/update, or delete a Variable Set |
| `/api/variables/sets/:setId/dependencies` | `GET` | Inspect referencing sets, trackers, and Saved Displays (`?entry=&field=`) before deleting |
| `/api/variables/sets/:setId/export` | `GET` | Export Variable Set roster as downloadable `text/csv` (`?format=csv`, default) or JSON (`?format=json`) |
| `/api/variables/sets/:setId/import` | `POST` | Import or merge CSV / JSON roster entries (`text/csv` body or JSON `{ format, csv, json, entries, mode, columnMap, matchBy, overwriteBlanks, dryRun }`) |
| `/api/variables/sets/:setId/group` | `GET`, `POST`, `PUT` | Inspect or update Group Roster formatting (`separator`, `lastSeparator`, `itemTemplate`) |
| `/api/variables/sets/:setId/rotation` | `GET`, `POST`, `PUT` | Inspect or configure timed rotation (`enabled`, `intervalSeconds`, `mode`, `transition`, `durationMs`) |
| `/api/variables/sets/:setId/rotation/start` | `GET`, `POST` | Start timed rotation |
| `/api/variables/sets/:setId/rotation/stop` | `GET`, `POST` | Stop timed rotation |
| `/api/variables/sets/:setId/rotation/toggle` | `GET`, `POST` | Toggle timed rotation |
| `/api/variables/sets/:setId/rotation/next` | `GET`, `POST` | Advance timed rotation immediately |
| `/api/variables/sets/:setId/rotation/prev` | `GET`, `POST` | Rewind timed rotation immediately |
| `/api/variables/sets/:setId/assign` | `GET`, `POST` | Assign an entry to a slot (`?slot=1&entry=...`) |
| `/api/variables/sets/:setId/clear` | `GET`, `POST` | Clear a slot (`?slot=1`) |
| `/api/variables/sets/:setId/next` | `GET`, `POST` | Cycle a single slot forward (`?slot=1`) |
| `/api/variables/sets/:setId/prev` | `GET`, `POST` | Cycle a single slot backward (`?slot=1`) |
| `/api/variables/sets/:setId/swap` | `GET`, `POST` | Swap two slots (`?from=1&to=2`) |
| `/api/variables/sets/:setId/advance` | `GET`, `POST` | Cascade/shift slots forward (`?mode=shift`) |
| `/api/variables/sets/:setId/rewind` | `GET`, `POST` | Cascade/shift slots backward (`?mode=shift`) |
| `/api/variables/sets/:setId/entry/toggle` | `GET`, `POST` | Enable/disable an entry (`?entry=...&enabled=0\|1`) |
| `/api/variables/sets/:setId/entry/group-toggle` | `GET`, `POST` | Toggle an entry's `inGroup` roster membership (`?entry=...&inGroup=0\|1`) |
| `/api/variables/sets/:setId/column/reset` | `GET`, `POST` | Reset one field for every entry (`?field=score`, optional `&value=0` for number and counter fields) |
| `/api/variables/sets/:setId/entry/set` | `GET`, `POST`, `PATCH` | Set a single field on an entry (`?entry=...&field=...&value=...`, supports guarded `expected` checks) |
| `/api/variables/sets/:setId/entry/step` | `GET`, `POST`, `PATCH` | Step a `counter` or `number` field on an entry (`?entry=...&field=...&delta=1`) |
| `/api/variables/sets/:setId/entry/add` | `GET`, `POST`, `PATCH` | Add a new roster entry (`{ label, fields, ... }`) |
| `/api/variables/sets/:setId/entry/update` | `GET`, `POST`, `PATCH` | Patch multiple fields/flags on an entry (`{ entry, patch }`) |
| `/api/variables/sets/:setId/entry/remove` | `GET`, `POST`, `PATCH`, `DELETE` | Remove an entry (returns `409` with `dependencies` if referenced) |
| `/api/variables/sets/:setId/checklist/set` | `GET`, `POST` | Set a Tracker item's exact tier/level (`?entry=...&field=...&target=...&value=2`, or `?slot=1`) |
| `/api/variables/sets/:setId/checklist/toggle` | `GET`, `POST` | Cycle or toggle a Tracker item's tier (`?entry=...&field=...&target=...`) |
| `/api/variables/sets/:setId/checklist/step` | `GET`, `POST` | Increment or decrement a Tracker item's tier (`?entry=...&field=...&target=...&delta=1`) |
| `/api/variables/sets/:setId/checklist/reset` | `GET`, `POST` | Reset a Tracker for one owner (`?entry=...&field=...`) or all owners (`?field=...&all=1`) |
| `/api/variables/sets/:setId/queue/add` | `GET`, `POST` | Add an entry to the rotation queue (`?entry=...`) |
| `/api/variables/sets/:setId/queue/remove` | `GET`, `POST` | Remove an entry from the rotation queue (`?entry=...`) |
| `/api/variables/sets/:setId/queue/clear` | `GET`, `POST` | Clear the rotation queue |

See [Custom Variables & Variable Sets](variables-guide.md) for token syntax, Group Roster formatting, and overlay integration.

---

## Operator Mode (`/operator.html`)

Saved Operator Mode presets live in `data/operator-profiles.json` (included in full backups and restored via `operatorService.reload()`).

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/operator` | `GET` | Return full Operator state (`{ version, activeProfileId, profiles, runbooks }`) |
| `/api/operator/status` | `GET` | Lightweight status summary for Companion polling (`activeProfileId`, `activeProfileName`, `profileCount`, `cardCount`, `overlayCount`, `displayCount`, `runbookCount`) |
| `/api/operator/profiles` | `GET`, `POST` | List presets, or upsert a preset (`?select=1` or `{ activate: true }` activates it immediately) |
| `/api/operator/profiles/:id` | `GET`, `PUT`, `DELETE` | Fetch, save, or delete a specific preset (cannot delete the last remaining preset) |
| `/api/operator/profiles/:id/activate` | `GET`, `POST` | Activate preset by ID and broadcast `operator-active-profile` over WebSocket |
| `/api/operator/profile/select` | `GET`, `POST` | Companion trigger accepting `?id=<id>` or `?name=<name>` |
| `/api/operator/runbooks` | `GET`, `POST` | List all server-saved Runbooks or create/update a Runbook (`{ id?, name, description?, items }`) |
| `/api/operator/runbooks/:id` | `GET`, `PUT`, `DELETE` | Fetch, update, or delete a specific Runbook (broadcasts `operator-runbooks-update`) |
| `/api/operator/runbooks/:id/toggle` | `GET`, `POST` | Companion trigger to toggle or set a Runbook cue (`?index=0` or `?itemId=<id>`, optional `?done=0|1`) |
| `/api/operator/runbooks/:id/reset` | `GET`, `POST` | Companion trigger to uncheck all cues in a Runbook for a new broadcast |
| `/api/operator/runbooks/:id/duplicate` | `POST` | Duplicate an existing Runbook with a new slug ID |
| `/api/operator/export` | `GET` | Export preset & runbook JSON (`?id=<id>` for single preset, `?download=1` for attachment) |
| `/api/operator/import` | `POST` | Import JSON presets & runbooks (`?mode=merge` default or `?mode=replace`) |

WebSocket broadcasts: `operator-active-profile` updates normal `/operator.html` tabs live while keeping URL-pinned `?profile=<id>` docks locked; `operator-update` broadcasts preset additions, edits, deletions, and restores. See [Operator Mode Guide](operator-guide.md).

---

## Shared Color Palettes Library (`/api/palettes`)

Centralized custom multi-stop color palettes (2–8 stops, supporting hex, RGBA/HSLA, and `{{var.key}}` live color variables) shared across Custom Overlay Editor (Text Gradients, Box/Shape/Progress/Canvas Background Gradients, Border Gradients, and Procedural Patterns), OBS Pattern Studio, and OBS Border Studio. Persisted in `data/palettes.json` and included in full backups.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/palettes` | `GET` | Return `{ builtin, custom, palettes }` with all curated presets and user-created custom palettes |
| `/api/palettes/status` | `GET` | Lightweight count summary (`{ builtinCount, customCount, totalCount, customNames }`) |
| `/api/palettes/:id` | `GET` | Fetch a single built-in or custom palette by ID |
| `/api/palettes` | `POST` | Create a new custom palette (`{ name, colors: ["#...", "#...", ...], angle? }`) |
| `/api/palettes/:id` | `PUT`, `PATCH` | Update name, color stops (2–8), or default angle of a custom palette |
| `/api/palettes/:id/duplicate` | `POST`, `GET` | Duplicate any built-in or custom palette into a new editable custom palette (`{ name? }`) |
| `/api/palettes/:id` | `DELETE` | Delete a custom palette (built-in palettes are protected) |

WebSocket broadcasts: `palettes-update` notifies open studios and editors immediately whenever custom palettes are added, edited, duplicated, or deleted.

---

## Element Style Presets (`/api/custom-overlays/style-presets`)

Saved custom layer styles for Custom Overlay Studio, persisted in `data/style-presets.json` (up to 100 saved presets) and included in full backups.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/custom-overlays/style-presets` | `GET` | List all saved Element Style Presets |
| `/api/custom-overlays/style-presets` | `POST` | Create or update a saved Style Preset (upserts by `id`, requires a valid `name`) |
| `/api/custom-overlays/style-presets/:id` | `DELETE` | Delete a saved Style Preset by ID (`404` if not found) |

---

## Saved Displays & Bingo (`/api/variable-displays`)

Reusable **Display Library** designs (**Inventory**, **Table**, **Badge**, **Counter & Pips**, **Meter & Gauge**, **News Ticker**, and **Bingo Card**), persisted in `data/variable-displays.json`.

For each Badge `badge.imageGroup.fields[]`, `contentSource:"field-label"` displays the selected field's schema label instead of its entry value; `valueFormat:"short"` selects its optional `shortLabel`. The default `contentSource:"value"` displays the value; in short format it uses an optional `shortField` path first, then the entry's `shortValues[fieldKey]`, Select/Tags option `shortLabel`, or linked role field `shortLabel`, falling back to the full value. Omit `valueFormat` or use `"full"` for the default. Example: `{ "key":"$role", "valueFormat":"short", "slot":"leading" }` renders `P1` for the linking field `{ "label":"Player 1", "shortLabel":"P1" }`; `{ "key":"name", "valueFormat":"short", "shortField":"nickname" }` prefers `nickname`. Set entry `shortValues` with the existing entry update endpoint, e.g. `{ "entry":"console", "patch":{"shortValues":{"name":"SNES"}} }`, and set Select/Tags option `shortLabel` on the set schema. Table `table.memberSource.roleLabels:"short"` applies to `$role` columns. Filters and sorting continue to use full values. GET the design, update its fields, then PUT the complete definition to `/api/variable-displays/:id`.

Table text columns also accept `contentSource`, `valueFormat` (`"inherit"`, `"full"`, or `"short"`), and `shortField`. Other directly set-backed designs accept a top-level `textFormats` object keyed by text element (for example `{"label":"short","subtitle":"short-field-label"}`); supported values are `full`, `short`, `field-label`, and `short-field-label`, with omitted keys using full values. In expanded text placeholders, `{{var.people.1.name|format:short}}` requests the short entry value and `{{var.people.1.name|format:short-label}}` requests the short field label.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/variable-displays` | `GET` | Return full display state (`{ displays, usageCounts, ... }`) including placement usage counts |
| `/api/variable-displays/:id` | `GET` | Fetch a single Saved Display design (`404` if not found) |
| `/api/variable-displays/:id/dependencies` | `GET` | List saved overlays and presets referencing this display (`{ dependencies }`) |
| `/api/variable-displays` | `POST`, `PUT` | Create a new Saved Display design |
| `/api/variable-displays/:id` | `POST`, `PUT` | Update an existing Saved Display design by ID |
| `/api/variable-displays/:id` | `DELETE` | Delete a Saved Display (returns `409` with `{ error, dependencies }` if still placed in overlays/presets) |
| `/api/variable-displays/:id/table/row` | `GET`, `POST` | Update a manual Table cell or row visibility; see below |
| `/api/variable-displays/csv-source` | `GET` | Read a CSV source for a Table; see below |
| `/api/variable-displays/:id/bingo` | `GET` | Read persisted Bingo Card board state (`{ id, state }`) |
| `/api/variable-displays/:id/bingo/toggle` | `GET`, `POST` | Stamp or unstamp a square (`?cell=0`, optional `?stamped=0\|1` or JSON `{ cell, stamped }`) |
| `/api/variable-displays/:id/bingo/shuffle` | `GET`, `POST` | Shuffle prompt order (`?count=25` or `{ count }`) and clear stamps |
| `/api/variable-displays/:id/bingo/reset` | `GET`, `POST` | Clear all stamps on the Bingo Card without reshuffling |
| `/api/variable-displays/:id/live` | `GET` | Read current live broadcast state (`{ id, kind, state }`) for Lower-Third, Quote Card, Status Bug, Score Bug, Splits, Timeline, or Comparison displays |
| `/api/variable-displays/:id/live/:action` | `GET`, `POST` | Trigger live Companion/Operator actions (`show`, `hide`, `toggle`, `next`, `prev`, `cue`, `state`, `score`, `series`, `swap`, `round`, `start`, `split`, `skip`, `undo`, `jump`, `complete`, `left`, `right`, `reset`) via query params or JSON body |
| `/api/variable-displays/themes` | `GET`, `POST` | List or create/update Shared Display Library Themes (`fontFamily`, `bgMode`, `background`, `bgGradientTo`, `borderStyle`, `borderGlow`, `borderAnimation`, etc.) |
| `/api/variable-displays/themes/default` | `POST` | Set or clear the default Shared Theme (`{ themeId }`) inherited by newly created displays |

See [Display Library](variable-displays.md) for layout behavior and Operator Mode integration, including [live actions for counter, meter, leaderboard, KPI strip, inventory, badge, ticker and countdown displays](variable-displays.md#live-control-endpoints-for-data-bound-displays).

For manual Tables, `table.sourceMode` is `"manual"` and `table.manualRows` contains `{id, enabled, values:{columnId:value}}`. Row and column IDs are shown in the Table designer. Update a single cell with `POST /api/variable-displays/my-table/table/row` and `{"row":"row_1","field":"column_1","value":"Opening"}`, or show/hide it with `{"row":"row_1","enabled":false}`. A Companion-friendly equivalent is `GET /api/variable-displays/my-table/table/row?row=row_1&field=column_1&value=Opening` or `?row=row_1&enabled=0`. `enabled` accepts `true`, `false`, `1`, or `0`; an empty string is a valid cell value. Query parameters take precedence over JSON fields. Success returns `{ok:true,display:<complete updated display>}` and broadcasts the saved design; invalid IDs, missing updates, and invalid values return HTTP 400 `{error}`. This endpoint updates one row without replacing other rows or columns.

For CSV Tables, save `table.sourceMode:"csv"` and `table.csv:{mode:"library"|"file",path:"...",headers:true|false}`. `GET /api/variable-displays/csv-source?mode=file&path=%2Fpath%2Flineup.csv&headers=1` returns `{name,mtimeMs,fields:[{key,label,type}],rows:[{id,enabled,values}],truncated}`. Library paths use `/custom-overlay-assets/<encoded-name>`. `headers=0` names columns `Column 1`, etc.; omitted or `1` treats the first row as headers. Send the response `ETag` as `If-None-Match` for HTTP 304 when unchanged. Reads are limited to 512 KB, 100 columns and 2,000 rows, with HTTP 400 `{error}` for invalid data and 404 for a missing file. Remote computer-file reads require the exact path to be referenced by a saved CSV Table (403 otherwise); local/admin clients can preview unsaved paths. CSV rows are read-only through the Table row API. Upload a library copy using `POST /api/custom-overlays/assets` with `Content-Type: text/csv`, `X-Asset-Name`, and the CSV bytes.

---

## Graphics & Credits Studio (`/api/credit-suite`)

Layer preset library: `GET /api/credit-suite/layer-presets` returns `{ok:true,presets:[{id,name,composite}],revision}`. Create one with `POST /api/credit-suite/layer-presets` and `{"name":"Lower Third","composite":{"canvasWidth":1200,"canvasHeight":675,"elements":[{"id":"title","type":"text","text":"Fictional Host"}]}}`; the response is `{ok:true,preset,presets,revision}`. The body may alternatively wrap the object in `preset`. Each preset requires 1–64 elements; at most 100 presets are stored. Delete with `DELETE /api/credit-suite/layer-presets/:id`, returning `{ok:true,presets,revision}` or 404 `{error}`. Changes broadcast a `credit-suite-update` with `compositePresets` and `revision`, without sending projects or refreshing live output. The collection is stored with projects in `data/credit-suite/projects.json` and included in full backups. Studio insertion remaps IDs and creates independent copies; it does not change live output.

Composite element `locked` (boolean), `groupId`, and `groupName` are persisted through the complete-project API. Lock and grouping affect editor operations, not live transport. Local canvas zoom and snap preferences are not project or API fields.

For presentation projects, `presentation.layerDefaults` contains `enter` and `exit` effects, both defaulting to `{"type":"none"}`. For example, set `{"enter":{"type":"fade","durationSec":0.6},"exit":{"type":"fade","durationSec":0.6}}` on the fetched project's `presentation.layerDefaults` before saving the complete project. An absent composite element `motion.enter` or `motion.exit`, or `{"type":"inherit"}`, follows its corresponding default; explicit effects, including `{"type":"none"}`, override it. Cue-anchored media clips do not inherit these settings. Saved defaults do not replace captured on-air settings until Update Live Cue or a new take.

Main presentation cue commands and `GET`/`POST /api/credit-suite/cues/clear-all` accept an optional live-project precondition: GET `?project=show&requireLive=1`, or POST `{"projectId":"show","requireLive":true}`. The specified project must currently own the main live cue; otherwise the action returns 409 `{error}` without changing output. Omitting the project while requesting this guard returns 400. Without the guard, existing command behavior is unchanged. `clear-all` clears both the main cue and all independent layers. Operator applies the guard to non-Take main controls.

Presentation Studio show-control & templates endpoints:
- `GET`/`POST /api/credit-suite/cues/arm`, `/disarm`, and `/toggle-arm` toggle whether external slide/step show-control actions (Bitfocus Companion button presses, OBS Layout recalls, Overlay Layout Variants/Pages, Timers, Alerts, Variables, and HTTP webhooks) fire when live slides or steps advance or step back. Returns `{ok:true,action,transport}` with `actionsArmed`.
- `POST /api/credit-suite/cues/actions/test` accepts `{action:{type,when,delayMs,config}}` and runs a single action immediately (even when disarmed), returning `{ok:true|false,result}`.
- `GET /api/credit-suite/cues/actions/logs` returns `{ok:true,logs:[...]}` with the last 50 action execution records.
- `GET /api/credit-suite/slide-templates`, `POST /api/credit-suite/slide-templates`, and `DELETE /api/credit-suite/slide-templates/:id` list, save (up to 100), and remove reusable custom slide templates (persisted in `data/credit-suite/projects.json`).
- Presentation transport snapshots (`/api/credit-suite/cues/status` and WebSocket `credit-suite-transport`) also expose `actionsArmed`, `cueNotes`, `activeStepIndex`, `activeStepName`, `stepNotes`, `nextStepIndex`, `nextStepName`, `nextCueNotes`, and `upcomingActions` for Live Mode, Companion, and the synced Teleprompter (`/overlays/presentation-notes.html?mode=live|browse&mirror=h|v|hv&size=44&minimal=1&project=<id>&slide=<slideId>`).
- `PUT` / `POST /api/credit-suite/projects/:id/slides/:slideId/notes` (`{ title?, notes?, stepNotes?: { [stepIndex]: string } }`) saves slide titles and base/step speaker scripts directly from the Teleprompter's **Browse & Edit** mode and immediately live-syncs updated notes to connected Teleprompters without disrupting on-air OBS visuals.

### Audio projects

Audio edits are saved through the existing project API, not separate live cut/duck endpoints. Enable `credit_suite_enabled` in System Config first. `GET /api/credit-suite/projects/:id` returns `{ok:true,project}`; edit that complete project and send `PUT` (or `POST`) to the same URL with `{"project":{...},"setActive":true}`. The response is `{ok:true,project,state}` with the normalized saved project. A partial project is not a patch: preserve the existing canvas, blocks, tracks and other fields. `POST /api/credit-suite/projects` also creates a project; `DELETE /api/credit-suite/projects/:id` removes one.

An audio track uses `layer:"audio"` and audio clips use `elementType:"audio"`. Relevant clip fields:

| Field | Values / default |
|---|---|
| `startSec`, `durationSec` | Timeline position (0–36000s), length (0.01–36000s). Cutting pins affected clips to `timingMode:"timecode"` |
| `mediaUrl`, `audioStartSec` | Asset Library URL; source-file in-point in seconds (0–1e9, default 0). Trims/splits advance this by elapsed clip seconds × `audioRate` |
| `audioRate`, `audioLoop`, `audioMuted` | 0.25–4 (default 1), loop entire source file (default false), mute (default false) |
| `audioVolume` | Master volume 0–100, default 80 |
| `audioGainPoints` | Up to 64 numeric `{timeSec,volume,curve}` points. Time is 0–36000 seconds **relative to the clip**, gain is 0–100% of master Volume, `curve` is `"linear"` (default) or `"hold"` toward the next point. Points sort by time; duplicate times keep the last value. Empty/missing points mean constant 100%; outside the point range the nearest endpoint holds |
| `audioFadeInSec`, `audioFadeOutSec` | 0–30s; default music 0.5/1.5, SFX 0/0. Each fade is capped at half its fade span |
| `audioFadeOffsetSec`, `audioFadeDurationSec` | Editor-maintained original fade coordinates after cuts. Defaults 0/0 use the current clip's edges. Preserve these in round trips; resetting both to 0 deliberately reapplies the fade durations at current edges |

For example, after fetching a project, set an audio clip's `audioGainPoints` to `[{"timeSec":0,"volume":100,"curve":"hold"},{"timeSec":10,"volume":100,"curve":"linear"},{"timeSec":12,"volume":25,"curve":"hold"},{"timeSec":20,"volume":25,"curve":"linear"},{"timeSec":22,"volume":100,"curve":"hold"}]` and save the complete project. This keeps full volume to 10s, ramps down over 2s, holds 25% until 20s, then restores full volume over 2s. A 70% master Volume makes that dip 17.5% output before fades. Use a held 0% segment for an abrupt silent cut.

Studio **Split**, **Delete Range**, **Ripple Delete**, trims and point edits are non-destructive/undoable. Ripple affects only audio on the chosen track, including later disabled or block-anchored audio; it never shifts credit blocks, visual clips, or other tracks. Unaffected anchors stay intact. These are editor operations; no automatic ducking, external OBS music control or extra Companion action is introduced.

OBS: use `/overlays/credit-suite.html?project=<id>`. For an unpinned monitoring copy, `?mute=1&follow=1&preload=0` silences audio, follows the server transport instead of autoplaying paused credits, and skips startup preloading. Add `presentation=1` with `follow=1` to exclude the scrolling-credits main output but retain presentation cues and independent graphic layers. `follow=1` and `presentation=1` have no effect on pinned, export, or static URLs. Existing `GET`/`POST /api/credit-suite/play|pause|restart|stop|seek|jump|speed` controls follow the saved automation on seeks, resumes and loops. Video exports use the same gain model: `POST /api/credit-suite/export` with `{"projectId":"show-credits","format":"mp4","includeAudio":true}` returns a job; poll `GET /api/credit-suite/export/:jobId`, then download `/api/credit-suite/export/:jobId/download`. Formats with audio are MP4/AAC, WebM/Opus and ProRes/PCM. PNG/SRT exports have no audio. See [Credit Suite](credit-suite.md) for the UI workflow.

Presentation cue `advance: "media"` and `mediaClipId` select an enabled video clip anchored to that slide on a visible track. Taking or updating a cue without an eligible selection returns a validation error. Set `mediaAuthority=1` on exactly one production Browser Source URL. Visible outputs register over WebSocket; one matching designated output takes priority over Studio's visible Live Operation monitor (`monitorAuthority=1`) for reporting actual completion. The monitor can advance the same live transport when no designated output is active. Reload existing Browser Sources after updating the server. Legacy `POST /api/credit-suite/cues/media-ended` accepts `{"projectId":"show","cueId":"slide","clipId":"video","programRevision":1}` only when no sources are registered and returns `{"ok":true,"transport":{...}}`. Stale cue/revision/clip reports, paused transport and looping videos do not advance. `waitingForMedia` in presentation transport indicates the wait. Ordinary previews, static and export outputs never report completion. Without an available reporting source the slide holds; exports require `exportDurationSec` or a recorded rehearsal.

### Graphics & Credits placeholders and setting bindings

The same complete-project `PUT`/`POST /api/credit-suite/projects/:id` request saves expressions directly in text and media URL fields, e.g. `"title":"Thanks {{var.brand.sponsor|Our Community}}"`, `"mediaUrl":"{{var.brand.logo}}"`, or `"counterValue":"{{var.total|number:2:comma:%24:}}"`. Responses retain these expressions, not their current resolved values. Full grouped keys and the standard picker formats/Variable Set selectors are supported. Existing `var:<key>|<fallback>` font/color expressions remain valid.

Add a `variableBindings` object on the project, individual block or individual clip for typed settings. Keys are relative dot paths into that owner; values are placeholder expressions (maximum 256 bindings per owner, 2048 characters per expression, five path segments). For example:

```json
{
  "variableBindings": {
    "theme.headingSize": "{{var.brand.heading_size}}",
    "timing.speedPxPerSec": "{{var.roll_speed}}"
  }
}
```

Keep the corresponding literal setting in the project as its fallback. A block can use `{"variableBindings":{"duration":"{{var.card_hold}}","style.headingColor":"{{var.brand.accent}}"}}`; an audio clip can use `{"variableBindings":{"audioVolume":"{{var.music_level}}","audioMuted":"{{var.music_muted}}"}}`. Finite numeric values are clamped using existing field bounds; empty/invalid numbers retain the saved value. Booleans accept true/false, 1/0, yes/no or on/off (case-insensitive). Unknown paths and structural paths (IDs, types, arrays or data-source identities) are ignored. Media values are URL-validated after resolution.

For displayed currency, use **Var → Number formatting** beneath a Number-type variable or Variable Set field. Set Prefix to `$`, Decimal places to `2`, select the separator style and click **Insert formatted number**; an optional Suffix adds units. `1250` becomes `$1,250.00` without changing the source value. This placeholder formatting is independent of `numberAnim.enabled`; numeric settings such as font size or volume should still use unformatted numbers.

`theme.numberAnim` configures shared number animation globally; optional `block.style.numberAnim` and `clip.numberAnim` override it. Omit an override to inherit. In Studio, scroll the **Style & Timing** inspector or a selected item's content/style inspector to **Number Animation & Formatting**, then expand it. Settings: `enabled` (false), `mode` (`count|odometer|flip|pop|fade|scramble`, default `odometer`), `durationMs` (150–15000, default 900), `easing` (`ease-out|expo|smooth|linear`), `direction` (`auto|up|down`), `animateOnLoad` (false), `flashOnChange` (true), `flashColor` (`#22c55e`), `flashDownColor` (`#f43f5e`), `scalePulse` (true), `autoScaleDuration` (false), `decimals` (`auto|0|1|2|3`), and `thousandsSep` (`auto|comma|space|none`). A currency prefix/suffix comes from the formatted text/placeholder; animation keeps it intact.

No new transport endpoints or variable names are introduced. Existing `GET`/`POST` transport controls use the resolved saved timing; content/appearance changes update live, while timing/canvas/audio-video playback settings and audio URLs are captured for the current roll. Restart or return to zero to recapture. Exports capture one resolved project, use deterministic final number formatting, and do not subscribe to live changes. SRT export expands placeholders. Responses/errors/status codes for project, transport and export endpoints are unchanged.

### Global and local text effects

The existing complete-project `PUT`/`POST /api/credit-suite/projects/:id` stores `theme.textEffects`. Optional `block.style.textEffects`, `clip.textEffects` and `block.composite.elements[].textEffects` replace the inherited object (global → card → element). Omit a local object to inherit; an explicit object with both enable switches false disables inherited effects. Each object normalizes to:

| Property | Type, bounds and default |
|---|---|
| `outlineEnabled` | Boolean, false |
| `outlineWidth` | Number, 0–12 output-canvas px, 1 |
| `outlineColor` | Color, `#000000FF` |
| `shadowEnabled` | Boolean, false |
| `shadowX`, `shadowY` | Numbers, -100–100 px, 0 and 4 |
| `shadowBlur` | Number, 0–100 px, 20 |
| `shadowColor` | Color, `#000000BF` |

Colors support the usual opacity-aware color/variable tokens. Legacy `textShadow:true` preserves its former fixed shadow when no local `textEffects` exists; false/omitted permits inheritance. Outline paints behind the glyph fill. Only text/icon glyphs are affected, not image pixels or box borders.

```js
const id = 'show-credits';
const { project } = await fetch(`/api/credit-suite/projects/${id}`).then(r => r.json());
project.theme.textEffects = {
  outlineEnabled: true, outlineWidth: 1.5, outlineColor: '#071021FF',
  shadowEnabled: true, shadowX: 0, shadowY: 3, shadowBlur: 8, shadowColor: '#00000099'
};
const result = await fetch(`/api/credit-suite/projects/${id}`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ project, setActive: true })
}).then(r => r.json());
// result: { ok: true, project, state }
```

Typed bindings use owner-relative paths: project `{"theme.textEffects.outlineWidth":"{{var.brand.outline_width}}"}`, block `{"style.textEffects.shadowColor":"{{var.brand.shadow}}"}`, clip/element `{"textEffects.shadowEnabled":"{{var.effects_enabled}}"}` inside the owner's `variableBindings`. Keep literal fallback fields. Global settings/bindings also round-trip through existing theme CRUD (`POST /api/credit-suite/themes`, `PUT /api/credit-suite/themes/:id`, `GET /api/credit-suite` returns saved themes). Responses, status codes, transport endpoints, export requests, query parameters and generated variable names are unchanged. OBS and existing Companion Variables/Variable Set actions update bound effects live; PNG/video exports use the captured resolved styles.

### Composite credit cards

Use the existing complete-project `PUT` or `POST /api/credit-suite/projects/:id` with `{ "project": <complete project>, "setActive": true }`; first fetch `GET /api/credit-suite/projects/:id`. Append or edit a block like this:

```json
{
  "id": "community-card", "type": "composite", "title": "Community card",
  "presentation": "card", "duration": 8, "transitionIn": "fade", "transitionOut": "fade",
  "composite": {
    "canvasWidth": 1200, "canvasHeight": 540,
    "elements": [
      { "id": "label", "type": "text", "name": "Heading", "text": "COMMUNITY RAISED", "x": 25, "y": 10, "width": 70, "height": 15, "fontSize": 32, "fontWeight": "400" },
      { "id": "total", "type": "number", "name": "Total", "text": "{{var.campaign.total|number:2:comma:%24:}}", "x": 25, "y": 30, "width": 70, "height": 30, "fontSize": 100, "variableBindings": { "color": "{{var.brand.accent}}" }, "color": "#FFFFFFFF" },
      { "id": "logo", "type": "image", "name": "Sponsor logo", "mediaUrl": "{{var.brand.logo}}", "x": 2, "y": 25, "width": 18, "height": 40, "fit": "contain" }
    ]
  }
}
```

The response remains `{ok:true,project,state}` with the normalized complete project, and the existing `credit-suite-update` event carries the project. No new endpoints, query parameters, generated variables or Companion action IDs are introduced. `GET` reads projects; mutations use `POST`/`PUT`, not GET. Existing `GET`/`POST /api/credit-suite/play|pause|restart|stop|seek|jump|speed` operate the parent card exactly like other blocks.

| Field | Values / limits (defaults) |
| --- | --- |
| Block | `type:"composite"`; `title` labels the editor only; standard `enabled`, `presentation:"card"|"crawl"`, `duration`, transitions, padding, `style`, `marker` and `edgeAttachment` apply to the parent |
| `composite` | `canvasWidth`: 200–3840 (1200), `canvasHeight`: 100–2160 (540), `cardWidth`: 10–100% (100), `cardAlignX:"left"|"center"|"right"` (center), `cardAlignY:"top"|"center"|"bottom"` (center; timed cards only). Placement respects the credits/Auto-Reflow area. `elements`: at most 64 layers; omitted composite gets a three-text/number starter; explicit `elements:[]` stays empty |
| Element identity/content | Stable unique `id` (duplicates sanitized), `type:"text"|"number"|"image"|"icon"|"shape"`, `name` (up to 120 chars), `enabled:true`, `text` (up to 10000 chars, placeholders supported); number elements use the same formatted text and default to larger type |
| Geometry | `x`,`y`: percent, 0–99 (10); `width`: 1–100 (80), `height`: 1–100 (20), constrained to stay within the canvas; `opacity`: 0–1 (1). Array order is stacking order, last on top |
| Typography | `fontFamily:""` inherits block content font then theme; `fontSize`: 8–400 reference px (32 text / 96 number); `fontWeight`: 100–900 in 100 steps (400); `color:"#FFFFFFFF"`; `align:"left"|"center"|"right"` (center); `verticalAlign:"start"|"center"|"end"` (center); `lineHeight`: 0.7–3 (1.2); `letterSpacing`: -0.1–0.5 em (0); `italic:false`, `textShadow:false`; `textFit:"shrink"|"wrap"` (shrink wraps and reduces font size if necessary; wrap preserves size and permits overflow) |
| Images/icons | `mediaUrl` uses standard validated image URLs/placeholders; `fit:"contain"|"cover"|"fill"` (contain); `iconClass:"fa-solid fa-star"` uses the shared icon catalog. Images have no autonomous playback or audio |
| Surface | `bgMode:"transparent"|"solid"|"gradient"` (transparent); `bgColor:"#111827FF"`, `bgColor2:"#1E3A5FFF"`, `bgAngle`: 0–360 (135); `padding`: 0–100 reference px (0), `radius`: 0–200 reference px (0) |
| Border | `borderStyle`: shared border catalog (solid), `borderWidth`: 0–24 (0, no border), `borderColor:"#FFFFFFFF"`, `borderColor2:"#38BDF8FF"`, `borderAnim`: shared border animations (none), `borderAnimSpeed`: 0.1–30 (3) |
| Bindings/animation | Each element and the composite canvas may own `variableBindings` with the same limits/fallback semantics above; use child-relative paths such as `fontSize` or `color`, never array-index paths. Optional element `numberAnim` overrides `block.style.numberAnim`, then `theme.numberAnim`; explicit `enabled:false` disables only that scope |

Font size/padding/radius scale with the design canvas; percentage positions remain proportional in narrower Auto-Reflow columns and different output resolutions. `textFit:"shrink"` retains the chosen proportional font size whenever text fits the usable element box after padding, including compact line heights and animated currency; it only reduces text that exceeds those bounds. Enlarging the box allows the chosen size to return. The card owns timing and transitions; elements create no additional segments. Live variable changes retain unchanged sibling elements/media, and idle composites introduce no timer or rendering loop. Hidden elements and internal card names are excluded from SRT/plain text; visible text, numbers and shape text are included in layer order. Save, duplication, JSON import/export and deterministic video/PNG exports preserve the composition. Existing export requests and `{ok:true,job}` responses are unchanged.

## Multiplayer Bingo (LAN) (`/api/multiplayer-bingo`)

State responses default to complete archived card grids for compatibility. Add `?history=summary` to the root `GET` or any mutation returning `state` to request archive metadata without cell grids: `history[].cards` becomes `{id,name,color}[]` and `history[].pack` becomes `{id,name,size,claimMode}`; titles, dates, flags and standings are unchanged. For example, `POST /api/multiplayer-bingo/call?history=summary` with `{"prompt":0}` performs the normal caller action and returns `{ok:true,state}`. Fetch `GET /api/multiplayer-bingo/history/:id` for `{ok:true,entry}` with complete cards, or append `/pdf` for a printable export. Live state is journaled in `data/multiplayer-bingo-live.json` against the archive checkpoint in `data/multiplayer-bingo.json`; both files are included in full backups.

Opt-in LAN multiplayer Bingo studio (`multiplayer_bingo_enabled`, persisted in `data/multiplayer-bingo.json`) with Prompt Packs, Independent & Lockout claim modes, Host LAN IP share links, Four Corners wins, Host Caller, and Confirm Mode.

### Host & Companion Endpoints

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/multiplayer-bingo` | `GET` | Full host state including player tokens, `enabled`, and auto-detected `network: { lanIp, lanIps, port, lanOrigin }` |
| `/api/multiplayer-bingo/overlay` | `GET` | Sanitized broadcast state (tokens stripped) for `/overlays/multiplayer-bingo.html` |
| `/api/multiplayer-bingo/status` | `GET` | Companion-friendly summary (`enabled`, active pack, player counts, winners, pending calls) |
| `/api/multiplayer-bingo/packs` | `POST` | Create a new Prompt Pack (`{ name, size, freeSpace, freeSpaceLabel, claimMode, headerText, prompts }`) |
| `/api/multiplayer-bingo/packs/:id` | `PUT`, `POST`, `DELETE` | Update or delete a saved Prompt Pack |
| `/api/multiplayer-bingo/packs/select` | `GET`, `POST` | Switch the active Prompt Pack (`?id=<packId>` or `{ id }` / `{ packId }`) |
| `/api/multiplayer-bingo/appearance` | `POST`, `PUT` | Update broadcast overlay theme, stamp style, and visual settings |
| `/api/multiplayer-bingo/players/add` | `GET`, `POST` | Add a player (`?name=Alex&color=#3b82f6` or JSON body) and generate a LAN join token |
| `/api/multiplayer-bingo/players/remove` | `GET`, `POST` | Remove a player card (`?card=<cardId>` or `{ card }`) |
| `/api/multiplayer-bingo/players/regen` | `GET`, `POST` | Regenerate a player's join token (`?card=<cardId>`) to invalidate old links |
| `/api/multiplayer-bingo/players/toggle` | `GET`, `POST` | Host override to toggle/set a square on a player card (`?card=<cardId>&cell=0&stamped=1`) |
| `/api/multiplayer-bingo/flags` | `GET`, `POST` | Update live session flags: `hidden`, `locked`, `fourCorners`, `confirmCalls`, and `focusedCardId` (`0\|1` or booleans) |
| `/api/multiplayer-bingo/focus` | `GET`, `POST` | Focus/zoom a player card on the overlay (`?card=<cardId>&toggle=1`, omit `card` to clear) |
| `/api/multiplayer-bingo/call` | `GET`, `POST` | Host Caller trigger to mark or unmark a prompt index across cards (`?prompt=0`, optional `?called=0\|1`) |
| `/api/multiplayer-bingo/confirm` | `GET`, `POST` | Confirm pending player calls in Confirm Mode (`?id=<callId>`, `?prompt=0`, `?card=<cardId>`, or `?all=1`) |
| `/api/multiplayer-bingo/dismiss` | `GET`, `POST` | Dismiss pending player calls in Confirm Mode (`?id=<callId>`, `?prompt=0`, `?card=<cardId>`, or `?all=1`) |
| `/api/multiplayer-bingo/shuffle` | `GET`, `POST` | Shuffle all player cards cleanly for a new round |
| `/api/multiplayer-bingo/reset` | `GET`, `POST` | Clear stamps, claims, called prompts, and pending calls while keeping current card layouts |

### Scoped LAN Player Endpoints (`/api/bingo/play/:token`)

Token-scoped endpoints used by `/bingo-play.html?t=<token>` (return `403` when `multiplayer_bingo_enabled` is off, `404` for invalid/regenerated tokens):

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/bingo/play/:token` | `GET` | Fetch only the matching player's card, prompts, claims, and session status |
| `/api/bingo/play/:token/toggle` | `POST` | Stamp/claim a cell (`{ "cell": 0 }`) as that player (or queue a pending call when `confirmCalls` is enabled) |

See [Multiplayer Bingo (LAN)](multiplayer-bingo.md) for host setup and OBS overlay views.

---

## OBS Border Studio (`/api/obs-borders`)

Metal/OpenGL-compatible OBS Lua border filter manager (`obs_borders_enabled`, stored under `data/obs-borders/`).

Profile `autoScale` is a boolean (default `true`). `true` scales decoration with native source dimensions relative to `baseWidth`/`baseHeight`, before OBS placement scaling; `false` compensates for the active Program scene placement's effective scale, including bounds, crop and nested scenes/groups, within renderer safety limits. For example, `POST /api/obs-borders/profile` with `{"profile":{"id":"camera-fixed","name":"Camera Fixed","autoScale":false},"setActive":false}` creates a fixed-pixel profile and returns `{ok,state}`. Assign it using the existing assign/activate endpoints or select it when placing a Source Slot. `sceneScales` in discovery/manifest state are bounds-aware snapshots; the Lua filter refreshes its live cache on transform/scene-graph events without idle scale polling. Restart StreamPulse and reload the regenerated Border Lua script to install this behavior. Shared frames retain one filter output, so simultaneous differently sized copies cannot each have independent fixed-pixel decoration; duplicate the profile and place separate frames when required. No existing frames are automatically duplicated, and Companion action/feedback/variable IDs are unchanged.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/obs-borders` | `GET` | Return full studio state (profiles, assignments, transformLock, known scenes/sources) plus `palettes` |
| `/api/obs-borders/status` | `GET` | Companion status summary (`activeProfileId`, `activeProfileName`, `profilesCount`, `sourcesCount`, `scenesCount`, `revision`) |
| `/api/obs-borders/manifest` | `GET` | Return the resolved `manifest.json` read by `streampulse-borders.lua` |
| `/api/obs-borders/lua` | `GET` | View or download (`?download=1`) the generated `streampulse-borders.lua` script |
| `/api/obs-borders/profile` | `POST`, `PUT` | Create or update a border profile (`{ profile, setActive? }`) and push live sync to OBS |
| `/api/obs-borders/profile/:id/duplicate` | `POST` | Duplicate an existing border profile |
| `/api/obs-borders/profile/:id` | `DELETE` | Delete a border profile |
| `/api/obs-borders/activate` | `GET`, `POST` | Companion trigger to activate a global profile (`?profile=<id>`) or assign it to a source/scene (`?profile=<id>&target=<source>&scene=<optionalScene>`) |
| `/api/obs-borders/assign` | `POST` | Assign a profile per source or per scene+source (`{ sourceName, sceneName?, profileId }`) |
| `/api/obs-borders/standby` | `GET`, `POST` | Toggle or set a profile's Standby Fill mode (`?profile=<id>&enabled=1\|0\|toggle`) |
| `/api/obs-borders/settings` | `POST`, `PUT` | Update studio-wide settings such as `transformLock` (`{ enabled, mode: "outer-border" \| "inner-content" }`) |
| `/api/obs-borders/icon-atlas` | `POST` | Save rasterized Icon Border PNG atlas (`{ profileId, pngBase64 \| dataUrl }`) |
| `/api/obs-borders/atlases/:file` | `GET` | Serve a saved Icon Border PNG atlas |
| `/api/obs-borders/import-scenes` | `POST` | Import offline OBS Scene Collection JSON (`{ jsonData }` or loopback-only `{ filePath }`) |
| `/api/obs-borders/obs-status` | `GET` | Return live OBS WebSocket connection status |
| `/api/obs-borders/obs-sync` | `POST` | Discover live OBS scenes, visual sources, and existing `StreamPulse Border` filter status |
| `/api/obs-borders/obs-apply` | `POST` | Loopback-only: attach, update, or remove (`action: "remove"`) the `StreamPulse Border` filter on OBS sources via WebSocket |
| `/api/obs-borders/reset-defaults` | `GET`, `POST` | Reset built-in border profiles to factory defaults |

---

## OBS Pattern Studio (`/api/obs-patterns`)

Native OBS Lua GPU pattern background source manager (`obs_patterns_enabled`, stored under `data/obs-patterns/`).

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/obs-patterns` | `GET` | Return full OBS Pattern Studio state |
| `/api/obs-patterns/status` | `GET` | Companion status summary (`revision`, `activeProfileId`, `activeProfileName`, `profilesCount`, `assignmentsCount`, `knownScenesCount`, `knownPatternSourcesCount`) |
| `/api/obs-patterns/manifest` | `GET` | Return the resolved manifest read by `streampulse-patterns.lua` |
| `/api/obs-patterns/lua` | `GET` | View or download (`?download=1`) the generated `streampulse-patterns.lua` script |
| `/api/obs-patterns/profile` | `POST` | Create or update a pattern profile (`{ profile, setActive? }`) and live-sync OBS sources |
| `/api/obs-patterns/profile/:id/duplicate` | `POST` | Duplicate a pattern profile |
| `/api/obs-patterns/profile/:id` | `DELETE` | Delete a pattern profile |
| `/api/obs-patterns/activate` | `GET`, `POST` | Companion trigger to activate a profile (`?profile=<id>`) or assign it to a source/scene (`?profile=<id>&target=<source>&scene=<optionalScene>`) |
| `/api/obs-patterns/assign` | `POST` | Assign a pattern profile to a source/scene (`{ sourceName, sceneName?, profileId }`) |
| `/api/obs-patterns/palette` | `POST` | Upsert a studio custom palette (`{ palette }`) |
| `/api/obs-patterns/palette/:id` | `DELETE` | Delete a studio custom palette |
| `/api/obs-patterns/stamp` | `POST` | Save a rasterized Pattern Tile PNG stamp (`{ id, dataUrl }`) |
| `/api/obs-patterns/stamps/:file` | `GET` | Serve a saved Pattern Tile PNG stamp |
| `/api/obs-patterns/obs-status` | `GET` | Return live OBS WebSocket connection status |
| `/api/obs-patterns/obs-sync` | `POST` | Discover live OBS scenes and `StreamPulse Pattern Background` inputs |
| `/api/obs-patterns/obs-create` | `POST` | Loopback-only: create or update a `streampulse_pattern_source` input directly in an OBS scene (`{ sourceName, sceneName?, profileId?, width?, height? }`) |
| `/api/obs-patterns/reset-defaults` | `POST` | Reset built-in pattern profiles to defaults |

---

## OBS Layout & Aspect Studio (`/api/obs-layout`)

Opt-in visual OBS bounding-box editor and GPU aspect ratio morphing studio (`obs_layout_enabled`, persisted in `data/obs-layout.json`). Interactive and mutation routes return `403` while the module is disabled and `503` when OBS WebSocket is disconnected.

Manual Studio moves, nudges, Quick Align, resize edges and numeric X/Y/Width/Height edits use whole canvas pixels, including Source State target poses. Moving preserves source size. This is a local editing rule, not API validation: endpoints, untouched saved transforms and animation interpolation retain fractional precision. Rotated distance measurements and non-top-left OBS anchors may still be fractional.

| Endpoint | Methods | Description |
| --- | --- | --- |
| `/api/obs-layout` | `GET` | Return saved layout state plus `enabled`, `obsConnected`, `currentProgramScene`, `activeLayout`, and `activeLayoutsByScene` (`{ [sceneName]: { id, name, appliedAt } }`) |
| `/api/obs-layout/status` | `GET` | Companion status summary (`enabled`, `obsConnected`, `configuredSources`, `layoutsCount`, `sourceSlotsCount`, `sourcePoolsCount`, `currentProgramScene`, `activeLayout`, `activeLayoutsByScene`, `revision`) |
| `/api/obs-layout/lua` | `GET` | View or download (`?download=1`) the generated `streampulse-aspect.lua` filter script |
| `/api/obs-layout/scenes` | `GET` | List live OBS scenes, `currentProgramScene`, and canvas `baseWidth` / `baseHeight` |
| `/api/obs-layout/scene` | `GET` | Inspect all items, transforms, border reach guides, aspect configs, and item transitions in a scene (`?name=<sceneName>`) |
| `/api/obs-layout/screenshot` | `GET` | Capture a single on-demand `960×540` JPEG backdrop snapshot (`?scene=<sceneName>`) |
| `/api/obs-layout/transform` | `POST` | Loopback / admin-authorized: live-update an item's `transform`, optional `browserSize` (`{ width, height }` `16–8192`, sent via `SetInputSettings` with `overlay:true` before transform), `visible`, `locked`, or `sceneItemIndex` in OBS; returns `{ok:true}` or non-2xx `{error}` (`503` when disconnected, `409` when superseded before fully applying). Native unused bounds dimensions below 1 are omitted from writes: OBS reports zero bounds for unbounded items but rejects replaying them. Valid bounds, signed scales and native crops are preserved. The studio serializes per-item requests and coalesces queued drag/resize edits to the latest absolute pose (Browser Source Reflow commits once on pointer release); failed UI edits stay staged with the OBS error displayed in the pending bar. Explicit staged Apply sends the reviewed pose and clears only acknowledged items |
| `/api/obs-layout/aspect/attach` | `POST` | Loopback-only: attach `StreamPulse Aspect` (`streampulse_aspect_filter`) upstream of `StreamPulse Border` on `{ sourceName }` |
| `/api/obs-layout/aspect` | `GET`, `POST` | Set or cycle a source's aspect ratio, e.g. `?source=Webcam&ratio=custom&customW=320&customH=240&durationMs=350`; uses GPU filter when attached or falls back to native OBS crop. A Source Slot inside Frame wrappers is redirected to the wrappers (`redirectedFrom`, `targets`) |
| `/api/obs-layout/transition-kinds` | `GET` | List installed OBS transition kinds (`fade_transition`, `slide_transition`, `swipe_transition`, `wipe_transition`, `fade_to_color_transition`, `cut_transition`, etc.) |
| `/api/obs-layout/item-transition` | `GET`, `POST` | Configure native OBS Show/Hide transitions for a scene layer (`scene`, `source`, `scope`, `showKind`, `showDurationMs`, `showDir`, `hideKind`, `hideDurationMs`, `hideDir`) |
| `/api/obs-layout/layouts` | `POST` | Save a multi-element Scene Layout Preset (`{ id?, name, sceneName, durationMs, transitionType, pathType, pathCurve, easing, recallSlots?, slotSelections?, items }`; set `recallSlots: false` to leave Source Slots untouched when applied; each item may include optional `browserSize: { width, height }` for Browser Sources) |
| `/api/obs-layout/layouts/:id` | `DELETE` | Delete a saved Scene Layout Preset |
| `/api/obs-layout/layouts/transition` | `GET`, `POST` | Save/remove one directional Aspect/Move rule: `id` (destination), `fromLayoutId` (origin), `order=together\|aspect-move\|move-aspect`, `aspectDurationMs=0..3000` (default 450); `remove=1` / JSON `true` removes it. Returns `{ok:true,layout,state}`; saving never recalls OBS. |
| `/api/obs-layout/layouts/apply` | `GET`, `POST` | Companion trigger to smoothly morph all items in a saved layout (`?id=<layoutId>`, optional overrides `durationMs`, `transitionType`, `pathType`, `pathCurve`, `easing`, `reverseReturn=0\|1`, `skipSlots=1` / `recallSlots=0` to leave Source Slots unchanged) |

### Layout directional Aspect / Move sequencing

`GET|POST /api/obs-layout/layouts/transition` accepts query parameters or a JSON body. Query values take precedence:

```json
{"id":"camera-wide","fromLayoutId":"camera-square","order":"aspect-move","aspectDurationMs":250}
```

`id` and `fromLayoutId` must identify different saved layouts in the same scene. `order` is required when saving: `together`, `aspect-move` or `move-aspect`. `aspectDurationMs` defaults to 450 and must be finite, 0–3000ms. Remove only this direction with `GET /api/obs-layout/layouts/transition?id=camera-wide&fromLayoutId=camera-square&remove=1` or POST `{"id":"camera-wide","fromLayoutId":"camera-square","remove":true}`. Returns `{ok:true,layout,state}`; missing destination returns 404, invalid origins/order/duration return 400 with `{error}`. This endpoint saves configuration only and works without connected OBS.

The destination layout contains `transitions:[{fromLayoutId,order,aspectDurationMs}]` (at most 99 unique non-self origins). POST `/layouts` also accepts that array; omitting it preserves existing rules when updating a snapshot. Deleting an origin prunes references. Reverse directions are independent. `GET /api/obs-layout` exposes `features.directionalLayoutTransitions:true`.

Runtime example: apply square with `GET /api/obs-layout/layouts/apply?id=camera-square`, then wide with `POST /api/obs-layout/layouts/apply` body `{"id":"camera-wide","durationMs":450}`. The saved rule finishes 250ms of Aspect, then 450ms of Move. Configure the reverse direction separately with `{"id":"camera-square","fromLayoutId":"camera-wide","order":"move-aspect","aspectDurationMs":600}`. Together takes the longer duration; sequential phases add, with per-item delay once. Cut sets movement to zero. Both clocks use the destination easing; aspect progress is clamped for overshoot. Explicit rules use the destination path and suppress automatic reverse-path inference. Selection is based on the previous successfully applied layout for that scene, not preview selection; unknown/no matching origin keeps existing behavior.

Only visible-to-visible items with saved Aspect participate, using Move/Cut. Fade/Move + Fade overrides fail before changes. Native Show/Hide, canvas-edge visibility rules, saved endpoints and unrelated items stay unchanged. Current `streampulse-aspect.lua`, enabled Aspect filters and stable source UUIDs are required; check `/api/obs-layout/source-states/status?checkHelper=1` → `capabilities.itemFade.available` and `layoutMorph:true`. Missing readiness fails with `{error}` before slot/pose mutation. Shared-source duplicates need separate Frame wrappers; at most 32 Aspect sources run together. Jobs use one native clock with no frame-by-frame HTTP or manifest writes and stop their timer when idle. Cancellation persists actual partial Aspect without overwriting newer manual settings or saved endpoints. No new Companion variables/tokens are generated; existing Apply scene layout actions honor these rules.

**Alignment:** `/transform` and layout item `transform.alignment` use OBS bit values: Center `0`, Middle Left `1`, Middle Right `2`, Top Center `4`, Top Left `5`, Top Right `6`, Bottom Center `8`, Bottom Left `9`, Bottom Right `10`. Raw API changes do not compensate position automatically. Studio **Transform → OBS Positional Alignment** compensates position/rotation to preserve visual placement through staged editing or Live Sync; save each updated layout. GPU `aspect.anchor` is a separate framing anchor.

### Canvas-edge layout Show/Hide animations

The Studio's **Distances** toolbar checkbox is a separate, browser-local view aid. It displays the selected source box's Left/Top/Right/Bottom clearance in canvas pixels, including its rotated bounds; negative values are off-canvas. It follows staged/preview poses, not necessarily the live OBS pose. Its preference is stored locally, makes no API mutations, and exposes no new Companion action or variable.

`GET /api/obs-layout` advertises `features.canvasEdgeAnimations:true` when the running backend supports these rules. Native `slide_transition` reveals/conceals within source bounds; **`canvas_slide` moves the entire item beyond the broadcast canvas edge**. It is not an OBS transition kind and is not returned by `/transition-kinds`.

Save rules through `POST /api/obs-layout/layouts`, in the intended item's `itemTransition`:

```json
{
  "id": "camera-onscreen",
  "name": "Camera Onscreen",
  "sceneName": "Main",
  "durationMs": 450,
  "transitionType": "move",
  "items": [{
    "sceneItemId": 11,
    "containerName": "Main",
    "sourceName": "Fictional Camera",
    "visible": true,
    "transform": { "positionX": 1400, "positionY": 740, "scaleX": 0.25, "scaleY": 0.25 },
    "itemTransition": {
      "scope": "layout",
      "showKind": "canvas_slide",
      "showDir": "left",
      "showDurationMs": 500,
      "showEasing": "ease-out",
      "hideKind": "canvas_slide",
      "hideDir": "right",
      "hideDurationMs": 350,
      "hideEasing": "ease-in"
    }
  }]
}
```

Save returns `{ok:true,layout,state}` without changing OBS. `scope:"layout"` is required. `showDir` describes movement: `left` means enter **from the right**, `right` from the left, `up` from the bottom and `down` from the top. `hideDir` is the exit direction (`left|right|up|down`). Durations are clamped to 0–3000ms; zero is immediate. Easing is `linear|ease-in|ease-out|ease-in-out`, default Show `ease-out`, Hide `ease-in`. Native kinds such as `fade_transition`, `slide_transition` or `none` can be used on the other side. `/item-transition` is for native scene rules and rejects `canvas_slide`.

`GET /api/obs-layout/layouts/apply?id=camera-onscreen` or `POST /api/obs-layout/layouts/apply` with `{"id":"camera-onscreen"}` honors the saved rule when actual visibility changes. Apply a hidden layout first to trigger an entrance; put the Hide rule on the destination hidden layout for an exit. Items visible in both layouts use normal layout movement. Overall movement overrides do not replace per-side Show/Hide durations/easing. No new Companion action or variable is required: **Apply saved scene layout** honors the same definitions.

For ordinary native Show/Hide, outgoing items are disabled at their current pose, so the configured OBS Hide runs once without a preliminary move or source-wide opacity fade. Their hidden destination transforms are not applied. Incoming items are placed at the saved destination while disabled, then shown after any saved item delay. `none` is immediate; native Fade/Slide retains its configured timing independently of `durationMs`. Items present in the previous active layout but omitted from the destination are also hidden by exact scene/container/item identity; their previous layout-specific Hide rule is used if present, without inheriting an entrance delay. Deleted outgoing items/groups are ignored; ambiguous legacy targets fail. Items never managed by the previous layout remain untouched. Saved layouts are unchanged. This native visibility path does not require an additional Lua helper; explicit canvas-edge rules retain their existing helper requirement.

For an individual animated visibility change, `POST /api/obs-layout/transform` accepts `{"sceneName":"Main","containerName":"Main","sceneItemId":11,"sourceName":"Fictional Camera","visible":true,"visibilityLayoutId":"camera-onscreen"}`. This loopback-only operation returns `{ok:true}` and uses that layout's saved canvas-edge/mixed rule for the exact item, but preserves its current geometry rather than applying the saved pose. StreamPulse's layer eye sends this option using the layout selected in Motion. Ordinary transforms retain the instant fast path. Missing/ambiguous targets, stale definitions or unavailable helpers fail without instant fallback; the studio restores the eye on failure. `features.canvasEdgeVisibility:true` advertises this behavior. An OBS-native eye click is not intercepted.

Success retains `{ok:true,applied,cancelled,itemsAnimated,transitionType,pathType,durationMs}`; duration describes layout movement, not side-specific animations. Missing/outdated helpers, missing stable UUIDs or unsupported group-child targets return non-2xx `{error}`. Targets must be top-level in the selected scene; groups/nested scenes may be animated as whole items. Save/preview can be used before helper installation. Live motion uses current rotated/cropped/flipped OBS bounds and actual canvas dimensions, preserves final saved geometry and restores original native Show/Hide transitions. Interruptions retain the in-flight pose; helper shutdown/error restores the original pose and transition settings. Existing recovery fences apply if cleanup cannot be confirmed.

Download the current `/api/obs-layout/lua?download=1`, replace/reload the existing script in OBS Tools → Scripts, and check `GET /api/obs-layout/source-states/status?checkHelper=1` → `capabilities.itemFade.{available,reason}`. This shared helper readiness now covers Fade and canvas-edge layout animations.

### Independent source states

Source states affect **one scene-item instance**, not every occurrence of the OBS source. Their identity is `{ sceneName, containerName, sceneItemId, sourceName }`. `containerName` defaults to the scene and may identify a group contained in that scene. Coordinates for group children are group-local. A nested scene can itself be the targeted item. Missing, renamed or ambiguous targets fail rather than silently selecting the first source with that name; rebind explicitly with `PATCH`.

The Studio's **This source / All scene sources** controls both filter to the selected scene. The collection/status APIs still return definitions across scenes so Companion and API clients can discover their scene-specific targets; this does not make states shared across scenes. Clicking a Studio state name applies its saved ID; the pencil opens local editing, and the inspector can apply an unsaved draft separately. Preview-layer monitor controls are browser-local and never call mutation endpoints.

| Endpoint | Methods | Request / response |
|---|---|---|
| `/api/obs-layout/source-states` | `GET` | `{ states: [...] }`; the same definitions appear as `sourceStates` in `GET /api/obs-layout` |
| `/api/obs-layout/source-states` | `POST` | Save a definition below. Returns `{ ok:true, sourceState, state }`; an existing `id` updates that definition. Studio New state creates/names it in the left list; subsequent editor changes require explicit Save changes |
| `/api/obs-layout/source-states/:id` | `PATCH` | Partial definition, including name or target identity for explicit repair. Returns `{ ok:true, sourceState, state }` |
| `/api/obs-layout/source-states/:id` | `DELETE` | Delete definition, not the OBS item. Returns `{ ok:true, state }` |
| `/api/obs-layout/source-states/reorder` | `POST` | `{ ids:["state-b","state-a",...] }`, every saved ID exactly once. Returns `{ ok:true, state }` |
| `/api/obs-layout/source-states/status` | `GET` | `{ enabled, obsConnected, states, items, capabilities }`; `capabilities.itemFade` contains `{ available, reason }`; optional `checkHelper=1` awaits a fresh helper check; item entries contain identity, `status`, `activeStateIds`, `lastStateId`, `error` |
| `/api/obs-layout/source-states/apply` | `GET`, `POST` | Saved `id`, in query or JSON body; alternatively POST `{draft:{...definition}}` applies an unsaved definition without persisting it. Optional `animation=auto\|default` |
| `/api/obs-layout/source-states/cycle` | `GET`, `POST` | `id` identifies any saved state for the target; `dir=next\|prev` defaults to `next`. Cycles ordered states, starting first/last when modified. Optional `animation=auto\|default` |
| `/api/obs-layout/source-states/toggle` | `GET`, `POST` | `a` and `b` must be distinct states for the same item. If OBS matches A, apply B; otherwise A. Optional `animation=auto\|default` |
| `/api/obs-layout/source-pools` | `GET`, `POST` | List or save reusable Source Pools (`name`, `conflictMode`: `swap` / `exclusive` / `allow`, `sources` with up to 16 linked `audioSources` per input and `audioMode`: `follow` / `always-on`). Drag-and-drop input order sets Cycle Next/Prev order. Automatically syncs linked slot scenes in OBS when `syncObs !== false` |
| `/api/obs-layout/source-pools/:id` | `DELETE` | Delete a Source Pool and unlink any slots that referenced it (OBS scenes and slots are kept) |
| `/api/obs-layout/source-slots` | `GET`, `POST` | List (`{ sourceSlots, sourcePools, sourceSlotPresets }`) or save global nested-scene Source Slots (`slotScene`, optional `poolId`, `conflictMode`, `width`, `height`, `selectedSource`, `emptyMode`, `standbySource`, `standbyFit`, `sources`, `syncObs`). Updates accept `id` and changed fields; `syncObs:true` provisions/prunes standby inputs. Returns `{ok:true,sourceSlot,state,obsProvision,audioChanges}` |
| `/api/obs-layout/source-slots/thumbnails` | `GET`, `POST` | Capture low-resolution cached OBS JPEG previews for up to 16 sources (`sources` comma-separated query or JSON array, optional `width` `96`–`480`, default `240`, 1.5s TTL cache). Returns `{ ok:true, thumbnails, cachedAt }` |
| `/api/obs-layout/source-slots/obs-catalog` | `GET` | List live OBS scenes, inputs, and detected audio inputs for the Source Slots & Pools manager |
| `/api/obs-layout/source-slots/provision` | `POST` | Create or sync a global Source Slot's nested scene and child items directly in OBS, with optional placement (`placeInScene`, `placementMode`: `bare` / `bordered`, `borderProfileId`) |
| `/api/obs-layout/source-slots/place` | `POST` | Place a global slot into a host scene either `bare` (fullscreen/borderless) or `bordered` (reuses one frame per slot and `borderProfileId` across scenes) |
| `/api/obs-layout/source-slots/sync-obs` | `POST` | Ensure a slot's OBS nested scene exists and contains all configured inputs |
| `/api/obs-layout/source-slots/transition` | `POST` | Set OBS-native Show/Hide switch transitions (`showKind`, `showDurationMs`, `showDir`, `hideKind`, `hideDurationMs`, `hideDir`) for all inputs in a slot |
| `/api/obs-layout/source-slots/discover` | `GET` | Inspect an existing nested scene for child inputs (`slotScene`; optional `scene`, `sceneItemId`) |
| `/api/obs-layout/source-slots/select` | `GET`, `POST` | Select an allowed child input (`id`, `sourceName` or `source`, optional `emptyMode=hidden\|standby`, `toggle=1`, `skipConflict`, `skipAudio`), applying Swap/Exclusive rules across peer slots and syncing linked `follow` audio mute states. Empty `sourceName` selects Hidden by default or Standby explicitly; passing `toggle=1` (`{ toggle: true }`) when already in that empty mode restores `lastSelectedSource` (or the first source). Returns `{ok:true,sourceSlot,updatedSlots,audioChanges,state}` |
| `/api/obs-layout/source-slots/swap` | `GET`, `POST` | Swap active inputs directly between two Source Slots (`slotA` / `a`, `slotB` / `b`, optional `skipAudio=1`), reconciling linked audio mutes once. Returns `{ ok:true, swapped:[slotA,slotB], updatedSlots, audioChanges, state }` |
| `/api/obs-layout/source-slots/cycle` | `GET`, `POST` | Cycle a Source Slot to the next or previous allowed input (`id`, `dir=next\|prev`, optional `includeHidden=1`, `includeStandby=1`, `skipConflict`, `skipAudio`) following drag-and-drop input order |
| `/api/obs-layout/source-slots/reorder` | `POST` | Persist Global Source Slot display order (`{ ids: [...] }`, must include every saved slot ID exactly once). Broadcasts `obs-layout-update` across Layout Studio, Quick Swap, and Operator Mode. Returns `{ ok:true, state }` |
| `/api/obs-layout/source-slots/audio` | `GET`, `POST` | Toggle slot-level linked `follow` audio mute (`id`, `muted=0\|1\|toggle`) or per-scene PiP auto-mute (`scene`, `sceneMuted=0\|1\|toggle`, or POST `mutedScenes:[...]`). Linked scene-based audio inputs are auto-provisioned into `Slot:` scenes; OBS Program Scene changes and Saved Layouts automatically sync mute state. Returns `{ ok:true, sourceSlot, audioChanges, state }` |
| `/api/obs-layout/source-slots/:id` | `DELETE` | Remove the saved slot definition. Optional `?deleteObsScenes=1` (or JSON body `{ deleteObsScenes: true }`, default `false`) also deletes the unused helper `Slot:` scene and exclusive `Frame:` wrapper scenes in OBS. Returns `{ ok:true, state, obsDeletedScenes }` |
| `/api/obs-layout/source-slot-presets` | `GET`, `POST` | List saved multi-slot Routing Presets (`{ sourceSlotPresets }`) or create/update a Routing Preset (`name`, optional `description`, `assignments: [{ slotId, sourceName, emptyMode? }]` or `captureCurrent: true`; limit 60). Empty assignments default to Hidden; `emptyMode:"standby"` retains Standby. Returns `{ ok:true, preset, state }` |
| `/api/obs-layout/source-slot-presets/apply` | `GET`, `POST` | Recall a saved Routing Preset (`id`, optional `skipAudio=1`) across all configured slots in one call, reconciling linked audio mutes once. Returns `{ ok:true, preset, updatedSlots, skipped, audioChanges, state }` |
| `/api/obs-layout/source-slot-presets/:id` | `DELETE` | Delete a saved Routing Preset without altering live slots or OBS scenes. Returns `{ ok:true, state }` |
| `/api/obs-layout/framing-presets` | `GET`, `POST` | List global and per-source Framing / Crop / TATE Presets (optional `?source=<name>`) or save a named calibration (`name`, optional `sourceName`, `ratio`, `customW`, `customH`, `cropLeft`, `cropRight`, `cropTop`, `cropBottom`, `rotation` `0\|90\|180\|270`, `flipH`, `flipV`, `zoom`, `panX`, `panY`, `resizeMode`, `anchor`, `durationMs`; limit 200). Ideal for multi-console RetroTINK and TATE arcade profiles |
| `/api/obs-layout/framing-presets/apply` | `GET`, `POST` | Recall a Framing Preset (`id` or `name`, optional `source`/`sourceName` override to apply globally to any source, optional `durationMs`, `resizeMode`, `anchor` overriding the preset's saved values). Existing native crop returns `409` before changes; use query `replaceCrop=1` or JSON `replaceCrop:true` to authorize replacement. Fit Inside preserves each placement's current bounds and aligns content inside using the anchor; an unbounded (scale-only) item first gets its current on-screen size as an inner-bounds box. Non-fit recalls of already cropped GPU sources require the current `streampulse-aspect.lua`, otherwise return `503`. Returns `{ ok:true, preset, targetSource, mode, filterAttached, hasBorderFilter, aspect, state }`. On a Source Slot inside Frame wrapper scenes it applies to each wrapper, resets the Slot to native, and adds `redirectedFrom` and `targets` |
| `/api/obs-layout/framing-presets/:id` | `DELETE` | Delete a saved Framing Preset without altering OBS. Returns `{ ok:true, state }` |
| `/api/obs-layout/auto-crop` | `GET`, `POST` | Scan a live OBS screenshot (`source`/`sourceName` or `slotId`, optional `scene`, `sceneItemId`, `threshold=16` (`1–120`), `margin=0` (`0–100`), `evenPixels=1`, `resetFirst=0\|1`, `mode=auto\|gpu\|placement\|slot`, `dryRun=0\|1`, `savePreset=<name>`) to detect asymmetric black bars (unmapping active GPU TATE rotation/flip) and trim via `StreamPulse Aspect` GPU filter (upstream of borders, preserving Space Mode & Anchor Pin) or slot/placement fallback. Returns `{ ok:true, resolvedSourceName, scannedSourceName, cropLeft, cropRight, cropTop, cropBottom, activeWidth, activeHeight, detectedBars, preset, state }` |
| `/api/obs-layout/crop/reset` | `GET`, `POST` | Clear crop without scanning again; `mode=auto\|gpu\|placement\|slot` is required. Auto accepts `sourceName` (alias `source`: source, Slot scene or Frame wrapper) or `slotId`, plus optional `sourceName` for that Slot's input. It clears GPU crop and any configured active-input crop for the resolved Slot; `restoreNative` defaults true and also resets ratio, zoom and pan. GPU requires `sourceName`, saved Aspect settings and an enabled filter; Slot scenes resolve their Frame wrappers even when the Slot has neutral saved settings. GPU `restoreNative` defaults false. Placement requires `sceneName`, optional `containerName` (group), `sourceName`, exact `sceneItemId` and resets only native placement crop. Slot requires `slotId`, `sourceName` and updates its saved input crop too; `resetWrapper` defaults true to also clear its GPU wrappers (`false` in POST skips this). GET uses query parameters (`restoreNative=0\|1`); POST accepts JSON booleans. Returns `{ok:true,mode,slotId?,sourceName?,restoreNative,resetTargets,state}` for Auto; `{ok:true,mode,sourceName,aspect,state,redirectedFrom?,targets?}` for GPU, with `targets:[{sourceName,aspect}]` when redirected; or `{ok:true,mode,sceneName,containerName,sourceName,sceneItemId,state?}` for placement/slot. Auto `resetTargets` entries identify `kind:"gpu"\|"slot"\|"placement"` and the corresponding source/slot/item. GPU affects all uses of its targets; other sources are unchanged. OBS input errors fail instead of returning success and saved input settings are restored where possible. Missing saved GPU target: 404; missing enabled filter or concurrent Slot edit: 409; OBS disconnected: 503. |

For **Edge Crop & Auto-Trim (px)**, use `GET /api/obs-layout/crop/reset?mode=auto&sourceName=Slot%3A%20Game` or `POST /api/obs-layout/crop/reset` with `{"mode":"auto","slotId":"slot-main","restoreNative":true}`. This does not re-detect black bars. Use `mode=gpu&sourceName=Slot%3A%20Game` for GPU edges only, including that Slot's Frame wrappers. Advanced `{"mode":"placement","sceneName":"Gameplay","sourceName":"Retro","sceneItemId":42}` resets only that native OBS placement; `mode=slot&slotId=slot-main&sourceName=Camera` resets the chosen Slot input. Multi-target operations are not atomic; rollback after failed saves or OBS disconnects is best-effort. Inspect the item and saved settings before retrying.

Global Source Slot definitions contain `{id,name,slotScene,poolId,conflictMode,width,height,selectedSource,sources:[{sourceName,fit,zoom,panX,panY,cropLeft,cropRight,cropTop,cropBottom,audioSources,audioMode}]}`. Each input supports up to 16 linked `audioSources` and drag-and-drop ordering (which determines `Cycle Next/Prev` order). The nested scene is global across all OBS scenes; place it bare on fullscreen scenes or inside a reusable slot/border-profile frame when a scene needs a border. `fill` uses `OBS_BOUNDS_SCALE_OUTER`, `fit` uses `OBS_BOUNDS_SCALE_INNER`, and `stretch` uses `OBS_BOUNDS_STRETCH`, normalizing 4K, 1080p and other source resolutions to the slot's fixed width/height. Saved layouts include `slotSelections`, restoring active inputs and linked audio before scene-item motion begins. Multi-slot **Routing Presets** snapshot and recall assignments across multiple slots in one action.

To share a bordered slot, POST `{"slotId":"slot-main","sceneName":"Gameplay","mode":"bordered","borderProfileId":"neon"}` to `/api/obs-layout/source-slots/place`, then repeat with `"sceneName":"Talk Show"`. Both scenes use the same helper frame, while their position, size and visibility remain independent. Other slots and border profiles get separate frames. Repeating a placement on the same host returns `alreadyPlaced:true` without resetting its transform or visibility. Border edits affect all placements of that frame; input selection and linked audio remain owned by the global slot. Existing scene-local frames are left intact; new placements do not rename, remove or consolidate them automatically.

**Empty slot presentation:** Slots additionally return `emptyMode` (`hidden` by default, or `standby`), `standbySource` (existing OBS image/video/scene name, default `""` for the border background), and `standbyFit` (`fit` by default, `fill`, or `stretch`). These fields are also accepted by provisioning. A standby source cannot be the slot scene itself; OBS also rejects circular scene nesting. Placeholder media is not added to normal source choices or audio ownership. Bare placements require an explicit placeholder source to display anything; an existing active StreamPulse Border uses its Background Fill settings, falling back to Person Silhouette when none is configured.

1. Replace/reload the current `streampulse-borders.lua` in OBS Tools → Scripts. Existing border helpers read presentation changes on the manifest refresh, up to about one second. Sync badges check child inputs, not Lua readiness.
2. Optionally POST `{"id":"slot-main","standbySource":"Fictional Holding Scene","standbyFit":"fit","syncObs":true}` to `/api/obs-layout/source-slots` to provision an existing scene/image/video as its standby source. Use `standbySource:""` to return to the border background.
3. Use `GET /api/obs-layout/source-slots/select?id=slot-main&sourceName=&emptyMode=standby`, or POST `{"id":"slot-main","sourceName":"","emptyMode":"standby"}` to the same endpoint. Standby retains the border; Hidden uses `emptyMode:"hidden"` (or omits it) and suppresses all StreamPulse frame decoration.
4. Select a real input with POST `{"id":"slot-main","sourceName":"Facecam"}` to restore ordinary border settings. Save Layouts or Routing Presets to retain either empty mode; layout `slotSelections` uses the same `{slotId,sourceName,emptyMode?}` shape.

Both empty modes release real-source ownership and mute Follow audio unless another real selection needs it; Always on is untouched. Placeholder audio follows OBS configuration. Host placement visibility, transforms, manual filter enablement, and profile standby settings are preserved. Companion exposes action `obs_layout_source_slot_mode`, feedback `obs_source_slot_mode`, and variables `obs_slot_<slug>_mode` (`source|hidden|standby`), `_active` (input name/Hidden/Standby), `_audio`, `_audio_obs` (OBS-sanitized input name for `$(obs:volume_...)`), `_audio_sources`, `_audio_muted`, and `_standby_source` (placeholder name or empty).

**Standalone Scene Audio Rules (non-slot scenes):** Manage rules that auto-mute or auto-unmute OBS audio inputs whenever any listed scene (including nested scenes) is live, independent of Source Slots:
- `GET /api/obs-layout/scene-audio-rules` — returns `{ sceneAudioRules }`.
- `POST /api/obs-layout/scene-audio-rules` — creates or updates `{ id?, name, scenes[], muteSources[], unmuteSources[], restoreOnExit?, enabled? }` and reconciles live audio mutes (unless `syncObs: false`).
- `DELETE /api/obs-layout/scene-audio-rules?id=RULE_ID` — removes the rule and reconciles audio.
- `GET / POST /api/obs-layout/scene-audio-rules/toggle?id=RULE_ID&enabled=0|1` — toggles a rule on or off (`mode=enable|disable` also supported) and reconciles audio immediately.

The JSON body accepts `slotId` (or `id`), required `sceneName`, optional `mode` (`bare` by default), optional `borderProfileId` (`none` by default), and optional `frameSceneName` to explicitly choose a custom wrapper instead of automatic sharing. The response is `{ok:true,placement:{hostScene,placedSourceName,sceneItemId,alreadyPlaced,wrapperCreated,borderApplied}}`. Provisioning accepts the same optional `frameSceneName` and `borderProfileId`, using `placeInScene` and `placementMode` for the host and mode.

**OBS scene-list order is manual.** OBS inserts new scenes below the selected scene, not necessarily at the bottom. Arrange helper `Slot:` / `Frame:` scenes directly in OBS as needed. OBS WebSocket exposes no scene-list reorder request. Creation and Sync do not reorganize this list or switch program/preview scenes.

`GET /api/obs-layout/scene?name=Gameplay` returns `{sceneName,baseWidth,baseHeight,items}` for visual sources only. Audio-only mic/desktop/app-capture inputs are omitted before visual transform/filter inspection. Native `sceneItemIndex` values are preserved and may have gaps; visual layer dragging and keyboard ordering handle these gaps. Groups, nested scenes, cameras, browser/media sources and Pattern backgrounds remain available, including temporarily 0×0 visual sources. Audio inputs remain in OBS and linked-audio discovery (`GET /api/obs-layout/source-slots/obs-catalog`); no audio settings or existing saved layouts are changed.

Apply/cycle/toggle return `{ ok:true, applied:"state-id", cancelled:false, animation:{mode:"default",fromStateId:null} }`. When a specific transition is selected, `animation` is `{mode:"transition",fromStateId:"origin-id"}`. Superseded operations return `applied:null, cancelled:true`; failures are non-2xx `{ error }`. Disconnected apply returns `503`; definitions/status remain readable with items `unavailable`. Disabled module: `403`. Limits: 500 states, names 80 characters, IDs 60 characters, duration 0–3000ms, six waypoints per animation, 499 unique transition origins per state, 512KiB request bodies.

Draft Apply is POST-only and accepts the definition schema below in `draft`; `name` is optional. Preserve `draft.id` when editing a saved state so self-origin rules can be rejected; an absent ID defaults to `draft`. Providing both the outer `id` and `draft` is an error. Success returns `{ok:true,applied:true,cancelled:false,draft:true,animation:{...}}`; superseded drafts return `applied:null,cancelled:true,draft:true`. The same target validation, locks, masks, rules and Fade safeguards apply. It neither persists a definition nor records a saved-state ID as last applied. For example, POST `{"draft":{"sceneName":"Gameplay","sceneItemId":11,"sourceName":"Webcam","applyMask":{"transform":true,"crop":false,"visible":false},"transform":{"positionX":1200,"positionY":700},"transitionType":"cut"}}` moves only that item's position without saving. Companion continues to apply saved definitions by ID.

Example definition:

```json
{
  "name": "Corner",
  "sceneName": "Gameplay",
  "containerName": "Gameplay",
  "sceneItemId": 11,
  "sourceName": "Webcam",
  "applyMask": { "transform": true, "crop": true, "visible": false, "aspect": false, "border": false },
  "transform": {
    "positionX": 1400, "positionY": 740,
    "scaleX": 0.25, "scaleY": 0.25,
    "alignment": 5, "rotation": 0, "boundsType": "OBS_BOUNDS_NONE",
    "cropLeft": 420, "cropRight": 420, "cropTop": 0, "cropBottom": 0
  },
  "visible": true,
  "aspect": { "ratio": "1:1", "zoom": 1, "panX": 0, "panY": 0 },
  "border": { "profileId": "neon", "standby": false, "mode": "" },
  "durationMs": 450,
  "transitionType": "move",
  "easing": "ease-in-out",
  "pathType": "direct",
  "pathCurve": 0.28,
  "waypoints": [],
  "transitions": []
}
```

`transform` controls position, signed scale, rotation, alignment, bounds type/alignment/size and `cropToBounds`; `crop` controls the four native crop edges; `visible` controls enabled state; optional `aspect` (`ratio`, `zoom`, `panX`, `panY`) smoothly morphs the source's Aspect Ratio on apply; and optional `border` (`profileId`, `standby`, `mode`) updates the source's **StreamPulse Border** profile and video standby in the same action. Unchecked groups are never written. Read-only OBS fields such as `width`, `height`, `sourceWidth` and `sourceHeight` are not replayed. Motion uses `move`, `fade` or `cut`; Move easing is `ease-in-out`, `ease-out`, `ease-in`, `linear`, or `overshoot`. Paths apply to Move: `direct`, `arc-up`, `arc-down`, `s-curve`, `elbow-hv`, `elbow-vh`, or `custom`; custom waypoints are `{x,y}` in target-container OBS-anchor coordinates, with `pathCurve` between -1 and 1. The visual designer projects those points onto the displayed center path without rewriting their saved coordinate system.

Top-level motion fields remain the **default entrance**, preserving existing states unchanged. Optional `transitions` contains `{fromStateId,durationMs,transitionType,easing,pathType,pathCurve,waypoints}` overrides; omitted motion fields inherit destination defaults when saved. Origins must exist, differ from the destination and target the same scene/container/item/source. Duplicate or invalid origins fail validation. Deleting/rebinding a state prunes incompatible references.

With `animation=auto` (default), exactly one saved origin must match the actual native pose and visibility before its rule can be selected. No match, multiple matches or an interrupted animation uses the default entrance. `animation=default` bypasses rules; both modes start at actual current native geometry. The reverse journey is independent. Preview origin choices never configure live origins.

For example, after creating two states, replace these sample IDs with the IDs returned by POST or shown in the state library:

```http
PATCH /api/obs-layout/source-states/state-corner
Content-Type: application/json

{"transitions":[{"fromStateId":"state-large","transitionType":"move","durationMs":700,"pathType":"arc-up","easing":"ease-in-out","pathCurve":0.4,"waypoints":[]}]}
```

Then `GET /api/obs-layout/source-states/apply?id=state-corner` automatically uses that arc only from a uniquely matched `state-large`. `POST /api/obs-layout/source-states/apply` with `{"id":"state-corner","animation":"default"}` uses Corner's default entrance instead. Cycle/toggle accept the same `animation` query/body option. Companion exposes this as its Animation selector; existing buttons remain automatic.

`fade` uses a native, item-local fade out → hidden pose swap → fade in for two visible states, or a one-way fade when showing/hiding. It never creates a global source opacity filter. Live Fade requires the current generated `streampulse-aspect.lua` loaded/reloaded in OBS Tools → Scripts. Check `capabilities.itemFade.available` and display `reason` when false; an unavailable helper causes a non-2xx trigger failure, not a fallback. Saving a Fade definition and running the local designer preview do not require OBS helper availability.

Normal status reads do not wait for helper discovery: readiness/misses are cached for 10/30 seconds, and no probe starts without a saved Fade default or transition. `?checkHelper=1` bypasses the cache and awaits acknowledgement (approximately 1.8-second timeout), returning HTTP `200` with readiness/reason even when unavailable. Apply always checks fresh readiness. Helper failures return HTTP `400` with `{error}`. If Show/Hide restoration cannot be confirmed after interruption or a restart, only that item is fenced against further state writes; reload the helper and verify its original Show/Hide transitions before retrying. Other items remain usable. This is intentionally not an automatic Cut/Move fallback.

Status compares controlled properties with live OBS, rather than trusting the last trigger: `active`, `modified`, `transitioning`, or `unavailable`. Multiple states may match when they control different properties. An item lock prevents state application. Independent states never create global opacity/aspect filters. Existing source filters still affect every occurrence of that source; native OBS Show/Hide transitions already configured on the item remain effective.

Scene layouts remain snapshots, not linked references to source states. New snapshots include item IDs and container names; legacy name-only snapshots require an unambiguous match. Concurrent operations only replace motion on overlapping items, and errors are reported rather than silently acknowledged.

**Existing crops and Aspect:** `GET/POST /api/obs-layout/aspect` returns `409` before changing anything when a target has native crop. Explicit `replaceCrop=1` (query) or `replaceCrop:true` (JSON) authorizes replacement. This operation and source-level fade filters can affect other scenes; use native crop in source states for instance-local framing.

**Custom ratios and placement crop:** GET `/api/obs-layout/aspect?source=Retro&scene=Main&ratio=custom&customW=320&customH=240&durationMs=0` or POST `{"sourceName":"Retro","sceneName":"Main","ratio":"custom","customW":320,"customH":240,"durationMs":0}` uses the width/height ratio; dimensions are each 1–8192 and width ÷ height must be at least 0.1 (invalid values return `400` without changes). If omitted, saved custom dimensions default to `16` and `9`. Response is `{ok,mode,filterAttached,hasBorderFilter,sourceName,aspect,state}`; `mode` is `gpu-filter`, `native-crop` or `saved-only`. Cycle remains the existing preset sequence and excludes Custom. GPU filter changes affect every use of a source; native-crop fallback changes targeted scene items. For placement-only pixel adjustments, POST `/api/obs-layout/transform` with `{"sceneName":"Main","sceneItemId":12,"sourceName":"Retro","transform":{"cropLeft":10,"cropRight":12,"cropTop":4,"cropBottom":6}}`; it returns `{ok:true}` and requires loopback/connected OBS. Crop is after filters and may clip a border. These fields are saved in layouts and source states. Companion's existing `obs_layout_aspect` action supports Custom dimensions.

See [OBS Studios](obs-studios.md) for setup instructions and studio workflows.
