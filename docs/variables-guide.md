# Custom Variables & Variable Sets

Custom Variables let you create live, shared broadcast tokens (`{{var.name}}`) that update instantaneously across **Custom Overlays**, **Alert Studio**, **Promos**, and **Bitfocus Companion** without editing overlay layouts mid-stream.

**Variable Sets** extend this with structured multi-field rosters, reusable linked entries, per-owner progress, live per-slot tokens and dynamic group strings. Build reusable inventories, tables and member cards/strips in **Display Library**, then place them in Custom Overlays using **Saved Display**.

<div class="doc-gallery doc-gallery--2">
  <figure>
    <img src="images/variables-directory.png" alt="Variables Directory showing grouped custom variables">
    <figcaption><strong>Variables Studio</strong>Organize global counters, colors, lists, images, and formulas by group.</figcaption>
  </figure>
  <figure>
    <img src="images/variable-sets-roster.png" alt="Variable Sets roster with slots and live entries">
    <figcaption><strong>Variable Sets</strong>Manage reusable rosters for hosts, guests, schedules, and equipment.</figcaption>
  </figure>
</div>

---

## 1. Global Custom Variables

Manage global variables in **Tools → Data & Social → Placeholders & Variables** (or open the Variables drawer inside the **Custom Overlay Editor**).

### Variable Types

| Type | Behavior | Common Uses |
| :--- | :--- | :--- |
| **counter** | Integer with optional `min`, `max`, `step`, and `resetValue` | Death counters, win streaks, round trackers |
| **number** | Numeric value supporting decimals (`precision`) and bounds | Scores, speedrun splits, K/D ratios |
| **text** | Free-form single-line or short string | Current game, stream topic, guest name |
| **list** | Ordered array of choices that can be cycled or rolled | Map pool, challenge wheel, trivia topics |
| **select** | Preset single-choice dropdown with optional color and Font Awesome icon per option; auto-exposes `_color`, `_icon`, and `_value` tokens (`{{var.status_color}}`, `{{var.status_icon}}`, `{{var.status_value}}`) | Match status, difficulty tier, active mood, bracket phase |
| **tags** | Multi-select color/icon chip set with automatic `_count` token (`{{var.modifiers_count}}`) and formatting filters (`\|bullets`, `\|lines`) | Active challenge modifiers, player roles, content tags |
| **image** | Image URL or uploaded asset path | Sponsor logo, team crest, active emote |
| **toggle** | Boolean (`true` / `false`) that flips via API or Companion | Co-op mode, mic status, sub-only flag |
| **color** | Hex / Hex-Alpha color (`#RRGGBB` or `#RRGGBBAA`) | Team color, theme accent, alert border tint |
| **template** | Composite text formula referencing other `{{var.*}}` tokens | Scoreboards (`{{var.home}} - {{var.away}}`) |
| **font** | Font family name for dynamic typography | Per-segment theme font switching |
| **date** | Local calendar date, with a date picker | Broadcast date or deadline |
| **time** | Local time of day, with a time picker | Doors open or show start |
| **datetime** | Local date and time, with a combined picker | Scheduled event start |
| **duration** | Fixed duration text such as `45m` or `1:30:00` | Estimated run time or segment length |

These temporal types are available both here and in Variable Sets. Create one from **Add Variable**, edit its value inline, or select its name to open the inspector. The type filter includes each type. Values stay as entered (no automatic timezone conversion or countdown); `{{var.show_date}}` or `{{var.run_duration}}` can be inserted through the usual placeholder picker. Links and trackers belong to Variable Sets, not standalone Variables.

### Using Variables in Overlays & Alerts

#### Group-qualified paths

When a variable sits inside a group, its placeholder includes the group name — for example, putting `accent` inside the **Theme** group turns its token into `{{var.theme.accent}}` (**Broadcast Theme** becomes `broadcast_theme`).

1. Create a group via **New Group** (for example **Theme**), then create your Color, Font, Image, or Text variable inside it.
2. In **Custom Overlay Editor**, click any text, image, color, or font picker and select `theme.accent` from the placeholder picker.
3. Moving a variable between groups or renaming a group updates its placeholder name immediately, so remember to re-pick it in any overlays using the old name (your saved value stays intact).
4. In **Bitfocus Companion**, variables show their group path next to their name so you always know which one you're updating.

Insert any variable into a **Text** element, **Image** URL, or **Color** field using the placeholder picker or double curly braces such as `{{var.deaths}}`, `{{var.score}}`, or `{{var.guest_name}}`.

#### Fallback Values

Provide a default fallback with `|` in case a variable is empty or not yet initialized, for example `{{var.guest_name|Solo Stream}}` or `{{var.sponsor_tagline|Support the channel!}}`.

#### Dynamic Actions

Counter, number, list, select, tags, and toggle variables support instant live mutations from the Variables Studio, Operator Mode, Companion buttons, or HTTP endpoints:

- **Increment / Decrement**: Adds or subtracts `step` (respecting `min` / `max` bounds).
- **Reset**: Restores `resetValue` (or `initial`).
- **Roll**: Picks a random item from a `list` variable.
- **Next / Prev**: Cycles a `select` variable forward (`/next`) or backward (`/prev`) through its preset options.
- **Toggle / Clear**: Flips a `toggle` variable between `true` and `false` (`/toggle`), toggles a specific option on or off in a `tags` variable (`/toggle?value=...`), or clears all active chips in a `tags` variable (`/clear`).

#### Community Lists (Session & Any Rolling Window)

Display full-session or time-windowed lists of chatters and supporters in any Custom Overlay, Alert, or Graphics & Credits Studio text element. Donations are kept strictly separate from bits, gift subs, subscribers, followers, and raiders:

- **Categories:** `chatters`, `donors` (donations only; alias `donations`), `bits` (alias `cheerers`), `gifters` (alias `gift_subs`), `subscribers` (alias `subs`), `followers`, `raiders` (alias `raids`).
- **Windows:** `session` (entire current session), `today`, `all` (or `lifetime`), or **any typed duration** `<N><m|h|d|w>` such as `30m`, `6h`, `24h`, `48h`, `3d`, `5d`, `7d`, `14d`, `30d`, `90d`.
- **Suffixes:** `.list` (names), `.amounts` (names with amounts/counts, e.g. `Alex ($25)` or `Jordan (500 bits)`), `.count` (unique people count), `.total` (numeric sum), `.total_text` (formatted sum, e.g. `$125.50`), `.top`, `.top.amount`, `.random`.
- **List Formatting:** Works with all built-in list formatters—for example `{{chatters.session.list|lines}}`, `{{donors.3d.amounts|bullets}}`, `{{bits.7d.list|10}}`, or `{{donors.session.list|sep:\s•\s}}`.

#### Embedded Tiltify Donor-Name Day Ranges (`{{rep.streampulse.donors.*}}`)

When running embedded inside NodeCG with the Tiltify donor bridge (`streampulse.donors` with `byDay` and configured event `timezone`), each placeholder in the **Placeholder Picker** includes an inline **Day range** chooser so separate overlays or text elements can show different event-calendar day ranges (unique alphabetical donor names, with no amounts):

- `{{rep.streampulse.donors.names}}` / `{{rep.streampulse.donors.text}}` — uses the bridge's default calendar-day setting.
- `{{rep.streampulse.donors.names|days:3}}` / `{{rep.streampulse.donors.text|days:3}}` — last 3 event-calendar days in the configured timezone.
- `{{rep.streampulse.donors.names|days:0}}` (or `|days:all`) — all-time unique alphabetical donor names.
- `{{rep.streampulse.donors.count|days:3}}` — unique donor count for that day range.
- Combine with list formatters after the range, e.g. `{{rep.streampulse.donors.names|days:3|bullets}}` or `{{rep.streampulse.donors.names|days:0|lines}}`.

---

## 2. Multi-Field Variable Sets

When tracking people, teams, or sponsors with multiple attributes (name, avatar, role, social handle, accent color, badge icon), use a **Variable Set** instead of juggling dozens of separate global variables.

Enable the module in **System → Config → Modules & Services** (`variable_sets_enabled`), then open **Tools → Data & Social → Placeholders & Variables → Sets**.

You can export any Variable Set roster as **CSV** or **JSON** (`More → Export CSV` / `Export JSON`) and import or update entries in bulk using **More → Import CSV / JSON…**:

- **Non-Destructive Merge (Default) or Replace**: Choose **Merge** to add new entries and update matching entries while keeping existing roster members and unmapped fields untouched (for example, keeping hand-curated avatars, handles, or accent colors while re-importing a fresh volunteer or roster CSV). Choose **Replace** to swap the entire roster (subject to dependency checks).
- **Column Mapping & Auto-Map**: Map incoming CSV columns or JSON keys to Entry Label, Entry ID, Enabled, In Group, or any schema field—or ignore extra columns. Common roster export headers (such as `Display Name`, `Pronouns`, `Photo URL`, `Bio`, and `ID`) auto-map automatically, and your per-set mapping is remembered in your browser for repeat imports.
- **Match Existing Entries By**: Match incoming rows against existing entries using **Auto (ID, then Label)**, **Entry ID**, **Entry Label**, or any custom schema field (such as an external volunteer/member ID).
- **Blank Cell Preservation & Live Diff Preview**: Blank cells preserve existing values by default unless you check **Overwrite existing field values when imported cells are blank**. Every change runs a live dry-run preview showing exact `+N added`, `N updated`, `N unchanged`, and `-N removed` counts plus per-row changed fields before writing.

### Ordering sets, entries and slots

Open **Ordering** in Placeholder Studio or the Variable Set Operator. **Set directory** arranges only the list of sets and never changes placeholders. **Entries and slots** applies independently to the selected set: changing it can immediately change numbered roster placeholders such as `{{var.squad.1.name}}`, Group output, numbered slot tokens such as `{{var.squad_1_name}}`, and the first-slot shorthand.

Choose **Manual** and drag the grip in the Sets, Entries or Output slots list to move an item. **Name** sorts by entry label; **Recently Edited** puts changed entries first and immediately reorders their occupied slots, including edits made by other clients. **Locked** freezes the current order and disables entry/slot dragging without disabling button-based assignment or rotation. Ordering grips move slot names and queues with slots, so named slot aliases remain associated; dragging existing live slot cards onto each other instead swaps their assigned entries. Returning to Manual restores the separately saved manual order. New entries append to that saved order; existing entries without an edit timestamp retain their relative order until edited. Settings and manual order are shared across clients, survive restart, and are included in backups.

Operator column-header sorting and saved column layouts remain local, view-only controls; they do not change indexed placeholders. In OBS, verify any positional tokens before switching a set's live ordering mode.

### Variable Set Operator Console (`/operator.html`)

For fast live-show updates, open **Operator Grid** on any Variable Set (or navigate to `/operator.html#<setId>` — or the unified **Variables** tab in [Operator Mode](operator-guide.md)) to edit all entries and fields in a dense, spreadsheet-style console with live WebSocket sync:

- **Inline Field Editing**: Edit values directly, including native date/time controls, a Linked entry dropdown, and a searchable checkbox picker for Linked entries.
- **Tracker**: Select the tracker field to see reusable items as rows and their owners as columns. Click / Enter cycles `0 -> 1 -> ... -> maximum -> 0`; right-click or Shift+Enter decrements. Each item's explicit upgrade levels determine its maximum; **Default levels** applies to items without custom levels. **Reset** clears one owner's selected tracker, while **Reset everyone** clears it for all owners, including hidden owners, after confirmation. Other trackers and item definitions are untouched.
- **Column Chooser & Reordering**: Click **Columns** to show/hide specific schema fields or built-in columns (Entry, Slots, Group, Enabled) and move columns up or down.
- **Sorting**: Click any sortable column header to cycle ascending/descending order across entry names, slot assignments, numeric counters, booleans, and text fields.
- **Saved Layouts**: Save named column visibility, column order, and sort configurations per Variable Set (`localStorage`) and switch between operator presets in one click.

### Slots, Queues & Shorthand Tokens

A Variable Set supports **0 or more active slots** (`slotCount`):

- **1+ Slots** (e.g., Spotlight / Host & Guest): Assign entries to numbered slots (`Slot 1`, `Slot 2`, ...) or give slots custom names (e.g., `Host`, `Guest`).
- **0 Slots (Group Roster Only)**: Skip numbered slot assignment and use **In Group** membership or explicit linked members as the source for a saved display.

For a set with ID `squad` and fields `name`, `avatar`, `role`, and `accent`, StreamPulse automatically materializes the following live tokens:

- **Numbered Slot Tokens**: `{{var.squad_1_name}}`, `{{var.squad_1_avatar}}`, `{{var.squad_1_slot_name}}`, `{{var.squad_1_active}}`
- **Slot 1 Shorthand**: `{{var.squad_name}}`, `{{var.squad_avatar}}` (mirrors Slot 1 for quick single-spotlight overlays)
- **Named Slot Aliases**: If Slot 2 is named `Guest`, you can reference `{{var.squad_guest_name}}` and `{{var.squad_guest_avatar}}`
- **Linked fields**: Use the placeholder picker for readable paths such as **Squad → Guest → Partner → Name**. `{{var.squad_2_partner.field.name}}` reads the linked Name field; repeat `.field.<key>` for nested links, up to four reference hops. Linked target edits refresh the result without changing linked sets' slots.
- **Group Summary Tokens**:
  - `{{var.squad_group}}`: Formatted text list of all entries marked **In Group**
  - `{{var.squad_group_count}}`: Total count of active **In Group** entries
  - `{{var.squad_group_members}}`: Comma-separated list of active member names
  - `{{var.squad_group_<field>}}` / `{{var.squad_joined_<field>}}`: Delimited list of a single field across all group members

### Direct Item Placeholders (By Position or Pinned Entry)

You can reference **any item in a Variable Set directly** — even when it is not assigned to an active slot — using dot notation resolved lazily on demand (without bloating your variable list):

| Token Pattern | What It Returns | Example |
| :--- | :--- | :--- |
| `{{var.<set>.1}}` / `{{var.<set>.2}}` | 1st, 2nd, … **enabled** entry's label (skips disabled items) | `{{var.sponsors.1}}` |
| `{{var.<set>.1.<field>}}` | Field value on the Nth enabled entry | `{{var.sponsors.2.name}}` |
| `{{var.<set>.all.1.<field>}}` | Field value by position across **all** entries (including disabled) | `{{var.sponsors.all.2.enabled}}` |
| `{{var.<set>.<slug>.<field>}}` | Stable lookup by entry ID or slugified label (immune to reordering) | `{{var.sponsors.northstar_audio.accent}}` |
| `{{var.<set>.count}}` / `{{var.<set>.total}}` | Count of enabled entries / total roster entries | `{{var.sponsors.count}}` |

All field features work automatically on direct item tokens:
- **Fallbacks**: `{{var.sponsors.4.name|Open Slot}}`
- **Select & Tags Metadata**: `{{var.sponsors.1.tier_color}}`, `{{var.sponsors.1.tier_icon}}`, `{{var.sponsors.1.tier|withIcon}}`, `{{var.sponsors.1.tags|bullets}}`, `{{var.sponsors.1.tags_count}}`
- **Number & Date Formatting**: `{{var.sponsors.2.score|number:2:comma:$:}}`
- **Color & Numeric Style Bindings**: Bind element colors (`{{var.teams.1.color}}`), images (`{{var.teams.1.logo}}`), and numeric style properties directly to any item via the **Direct Variable Set Item** picker inside **Placeholder Picker**, or build and copy tokens inside **Placeholders → Variable Sets → Direct Item Placeholders** (enabled roster rows also display clickable `#1`, `#2`, … positional copy badges).

### Rotation & Studio Sets Follow

Variable Sets include a built-in **Timed Rotation** controller (`intervalSeconds`, `mode`, `transition`, `durationMs`) to cycle through queued or enabled entries automatically:

- **Rotation Modes**: Cycle `enabled` entries or work through the dedicated **Queue** (`queue/add`, `queue/remove`, `queue/clear`).
- **Shift / Advance**: Call `advance?mode=shift` or `rewind?mode=shift` to cascade slots (e.g., moving Slot 2 into Slot 1 while pulling the next queued entry into Slot 2).
- **Studio Sets Follow**: In **Custom Overlay Editor**, enable follow toggles so spotlight elements automatically track the currently rotating or active slot.

---

## 3. Saved Badges, Strips & Linked Sources

Create a **Badge** in **Overlays → Display Library**, choose its Variable Set, and design the member cards/strip there. Add a **Saved Display** in Custom Overlay Editor and select that design plus its live source. Existing Image Group layers migrate to saved designs; badge design is no longer an overlay dialog.

![Member Badge Builder Studio](images/badge-builder-studio.png)

### Linked sources & trackers

In the Saved Display's Content panel, choose the source for your saved Badge:

- **Members**: Choose All enabled entries, Active entry, Live slots, In Group entries or In Group live slots. **Enabled** controls eligibility for every display type; **In Group** and live slots are independent selections.
- **Linked members**: Choose a source set and its active entry, named/numbered slot or fixed entry. Check one or more single-entry/list fields targeting the design catalog. Lists retain their explicit order; repeated members appear once, including entries not marked In Group. Optional **Linked role** controls follow up to four single-entry links before choosing members or a tracker.
- **Progress tracker**: Choose an owner's source and a compatible tracker. **Untracked items** can be dimmed or shown only when active. Item upgrade definitions supply current labels/images with base-value fallbacks; no special field-name conventions are needed.

The source summary shows a readable path, resolved owner and enabled item/member count. An empty selection explains what to assign in Operator. This guidance is editor-only; production overlays remain clean. Group Strip is no longer a separate element or inspector workflow.

An empty or deleted source entry shows no linked entries, rather than falling back to the full catalog. Editing a shared person's avatar or an item's level definition updates every consumer; assignments and per-owner progress remain separate.

#### Short role labels

In **Placeholder Studio → Variable Sets**, open the parent set's **Edit Set**. For each Linked entry or Linked entries field, set an optional **Short label**: for example, `Player 1` → `P1`, `Host 1` → `H`, and `Commentator` → `C`. Save the set; full labels, linked people, and slots do not change.

Open a Badge in Display Library, select **From linked Variable Set**, add **Linked Role**, and set that field's **Format** to **Short**. A person assigned to Player 1 and Host 1 can now display `P1 · H`; **Full** shows `Player 1 · Host 1`. A Table can instead choose **Short labels** under **Linked role labels**. Unset short labels fall back to their full label. Each display chooses independently, and linked-role filters continue matching full labels.

For text-based fields, **Edit Set** can store a short field label independently of its full label, such as `Platform` → `Plat`. Edit an entry and expand **Short values** to supply a different per-entry value, such as `Super Nintendo Entertainment System` → `SNES`. Select and Tags choices can also have an optional `short: ...` label in their preset options. A linked field's entry-level short value overrides its linked names even when the selection changes; otherwise linked entries use their first field's short value when it matches the entry label.

In each Badge text field choose **Content → Entry value** or **Field label**, then **Format → Full / Short**. For a short entry value, optionally choose an **Alternate short field** (for example Name → Short Name); its nonempty value takes precedence, then the entry's short value or choice short label, then the full value. Other displays and placeholders retain their existing full values.

#### Example: schedule roles or production assignments

1. Create a **People** set (`people`) with Name and Avatar fields and add your reusable people.
2. Create a **Schedule** set (`schedule`) with Date, Time, Duration, Game, Image and Linked entry fields `player_1`, `player_2`, `host`, each pointing to People. Add Linked entries `guests` if needed. Assign people in the entry editor or Operator table.
3. Give Schedule one live slot and activate an event. Create a Badge using People in Display Library, choose its Name / Avatar fields, and save.
4. Add a Saved Display in Custom Overlay Editor. Select that Badge, follow Schedule's active entry, and select Player 1 / Player 2 (or Host in a separate placement). Save and add the overlay's browser URL to OBS. Activating another event updates its people without touching People's slots.
5. For a single Text element, open its placeholder picker and search Schedule, Player 1, Name or the currently assigned person's name. Select **Schedule → Slot 1 → Player 1 → Name** to insert `{{var.schedule_1_player_1.field.name}}`. For an Image source use `{{var.schedule_1_host.field.avatar}}`. Slot names appear in readable labels; the picker advertises one numeric-slot token instead of repeating every alias.

The same model works for a production rundown's presenters, a team's roster, or a project's assigned equipment.

#### Driving Versus Scoreboards & Tournaments from Variable Sets

Ontime Studio's linked Marathon Lineup mapping can sync 1–24 current and upcoming runs. Set **Sync Count** in the mapping editor; missing output slots are created automatically. Choose Manual or Locked ordering. Extra slots already assigned to another entry are left alone with a warning; when runs end, only the mapping's own assignments are cleared and roster entries are retained.

For a game without a suitable Twitch category, open Ontime Studio's **Twitch Category Sync**, choose **Fix / Map** for the game, and select a broader category such as Retro or Just Chatting. In the same editor save reusable system, hardware, year and cover-art overrides independently of that category. In **Live Rundown**, expand **Override metadata for this cue** to change those values for one occurrence. Blank fields inherit; cue metadata takes priority over game metadata and Ontime. Lineup mappings must include the corresponding fields to copy them into the Variable Set.

Disabling Ontime Schedule Sync in System → Config stops its connection and sync, clears its live feed, and hides new Ontime-specific Display Library choices. Existing displays, mappings, and overrides are preserved for re-enabling; an external provider's Live Schedule Feed is unaffected.

When **Variable Sets** (`variable_sets_enabled`) is enabled, **Versus Studio** (`/versus.html`) automatically reveals three Variable Set tools (completely hidden when the module is disabled):

1. **Matchup Variable Set Sync**: Open the **Variable Set Sync** drawer on the Matchup tab to bind Versus either to **Linked Role Fields** (for example, `Lineup` Slot 1 → `player_1..player_4` → `People`) or directly to a set's **Live Slots**, **In Group**, or **All Enabled** entries. Map **Name**, **Tag**, **Color**, and optional **Match Title / Phase / Details / Race Estimate**, choose whether to auto-adjust competitors (2–4), and either click **Sync Now** or enable **Live Follow**. Manual edits and `Swap P1 ↔ P2` stay untouched until the Variable Set actually changes, and scores/race clocks stay intact unless you opt into **Reset scores & race clocks when lineup changes** (which only triggers when the player IDs change, never on typo/pronoun/color edits).
2. **Per-Competitor Quick Picker**: Click the compact **Set** button on any exhibition competitor card to search and load a single entry's Name, Tag, and Color directly from any Variable Set.
3. **Tournament Bracket Import**: Click **From Variable Set…** in the Tournament Entrants toolbar to populate up to 32 entrants (All Enabled, In Group, or Live Slots) with optional tags.

Operator Mode's Versus card and Bitfocus Companion (`matchup_general` + `matchup_variable_follow` feedback + `$(streampulse:matchup_variable_set)` / `$(streampulse:matchup_variable_follow)`) also expose live Sync and Follow controls.

#### Example: reusable equipment, achievements or badges

1. Create an **Equipment** set with Name and Image. Add Sword, Shield and Badge entries. In Sword's entry editor, add Wood / Steel / Legendary upgrade levels with their own images.
2. Add a **Tracker** field `gear` to People, linked to Equipment. Default levels `1` makes ordinary items on/off; Sword uses its three custom levels.
3. Open People's **Tracker** view. Click Alex's Sword cell to advance its level; Sam's Sword remains independent.
4. Create an Inventory in Display Library using Equipment. Arrange items into sections or fixed cells and save. Add it as a Saved Display, follow People, a fixed person (or active entry), and Gear. Choose dimmed inactive items for an equipment board, or earned-only items for unlocked rewards.
5. Use the per-person Reset before a new run, or Reset everyone. There is deliberately no historical/run record.

- **Tracker**: Trackers keep each person or owner's current progress on reusable catalog items (like items collected, upgrades unlocked, or goals checked off), updated directly in **Operator Mode** or via **Bitfocus Companion** actions. Wait for your overlay to load live Variable Sets before filtering rosters so unselected entries never flash briefly on startup.

### Formatting Group Text & Empty Wrappers

Configure how `{{var.<id>_group}}` renders using `separator`, `lastSeparator`, and an `itemTemplate` (for example, `{{name}} ({{role}})`). Empty wrapper tokens such as `()`, `[]`, or trailing punctuation around blank optional fields are stripped automatically so missing handles or roles never leave stray brackets on screen.

### Member Badge Builder & Secondary Images

Open the saved **Badge** in **Display Library** to edit its member fields and appearance. The overlay placement's **Edit display** link returns here:

- **Live Preview**: Inspect layout, padding, corner icons, and typography against selectable backdrops at real-time scale.
- **Field & Layout Controls**:
  - **Placement Zones**: Use `main`, `header`, `footer`, `trailing`, `avatar-top`, `avatar-bottom`, the four `avatar-tl/tr/bl/br` corners, or the four `corner-tl/tr/bl/br` card corners. Main fields follow the selected text placement relative to the avatar. Without an avatar, its top/bottom zones fall back to the card header/footer and its corners to the corresponding card corners.
  - **Secondary Image / Icon Fields**: Click **+ Image / Icon** to attach platform badges, rank emblems, or static assets (`kind`: Variable Set image field vs static asset from the **Asset Picker**), with dedicated `imgSize`, `imgFit`, `imgShape`, and `imgBorderW` controls.
  - **Card & Field Spacing**: Adjust `cardPaddingX` / `cardPaddingY`, `cornerInset` for corner badges, per-field `padX` / `padY`, and explicit `fontSize` (px) and `fontFamily`.
  - **11 Built-in Presets**: Start from curated badge templates (Compact Pill, Esports Card, Corner Crest, Minimal Tag, Podcast Nameplate, and more) and fine-tune from there.

### Find linked values without memorizing tokens

In a Custom Overlay Text element, place the cursor and open **Insert placeholder**. Search by set name, custom slot name, linked role, field label or current value. The chooser shows readable breadcrumbs, current previews and unassigned/missing-link states. Selecting a result inserts its token at the cursor. The Placeholders directory and inline text autocomplete use the same discovery labels.

![Linked placeholder discovery using fictional schedule and player data](images/linked-placeholders.png)

For People slot 2 with an Items field:

| Placeholder | Text output |
| --- | --- |
| `{{var.people_2_items}}` | Readable linked item names, not internal IDs or JSON |
| `{{var.people_2_items.field.name}}` | The linked Name values |
| `{{var.people_2_items.count}}` | Number of resolved list entries |
| `{{var.people_2_items|lines}}` | One linked item name per line |
| `{{var.people_2_items|sep:\s/\s}}` | Names joined with ` / ` |
| `{{var.people_2_items.started}}` | Tracker items with a positive level |
| `{{var.people_2_items.completed}}` | Tracker items at their maximum level |
| `{{var.people_2_items.total}}` | Enabled items in the tracker's catalog |
| `{{var.people_2_items.progress}}` | Tracker summary such as `2/8` |

`.count` counts resolved linked entries; `.started`, `.completed`, `.total` and `.progress` apply to Trackers. Completion uses each item's maximum tier, or the tracker's maximum when no item tiers exist. A single Linked entry resolves one name; follow its fields using `.field.<key>`. For example `{{var.schedule_1_player_1.field.team.field.name}}` follows Player 1 and then Team. Linked-list order is preserved. Missing, disabled or unassigned entries resolve empty rather than showing IDs or another entry's data. An assigned empty list has count `0`. Existing shorthand/named-slot aliases continue resolving but are not duplicated in the chooser.

Use the list/name output for lightweight text. Use a saved **Table**, **Inventory** or **Badge** when you need rows, artwork or independently styled fields. Stored link IDs and tracker maps remain API data, not the default broadcast text.

### Safe operations and deletion

Variable Set Operator edits individual cells and flags rather than replacing an entire roster. Concurrent changes to different cells survive. A same-cell conflict remains visibly unsaved and requires explicit review/retry; it is never silently called saved. Linked-entry pickers let you search, add/remove and move selected entries Up/Down without losing list order. Search, filters and saved views are remembered.

Deletion checks list affected linked fields, trackers, designs and saved placements. Remove or replace those references first. Server-side checks also protect roster replacement, CSV import and schema removal/retargeting. See [Variable operations](variable-operations.md) for precise API contracts and examples.

---

## 4. Variable Colors & Color Placeholder Picker

Any color property in the **Custom Overlay Editor** inspector (text color, background fill, border color, accent tint, or Member Badge field colors) supports live variable tokens:

- **Global Color Variables**: `{{var.team_color}}`
- **Per-member badge colors in Display Library**: `@accent` resolves each member's own color field.

Instead of cluttering color inputs with full variable lists, click the **`{}`** button next to any color picker to open the **Color-Only Placeholder Picker**, which filters down exclusively to `color` global variables and `@fieldKey` member color fields.

---

## 5. Variable Settings in URL Wizards & Studio Overlays

When **Variable Settings** (`variable_settings_enabled`) is turned on in **System → Config**, you can bind fonts, colors, numeric sizes/scales/radiuses/blurs, and titles to variables across all standalone **URL Wizards** (`overlay-url-wizard.html`, `timer-url-wizard.html`, `milestone-url-wizard.html`, `music-url-wizard.html`, `game-plan-url-wizard.html`) and **Studio Overlay & Theming Builders** (**Polls Studio**, **Versus Studio**, **Tier List Maker**, **Trivia Studio**, and **Subathon Rules Studio**):

- **Inline `{}` Bind Button**: Click the **`{}`** button next to any eligible font, color, number/slider, or title control to open the **Bind Variable Setting** modal (filtered to matching types first — `font`, `color`, `number`/`counter`, plus active-slot **Variable Set** fields — followed by `text` and `template` variables). If **Variable Settings** is disabled in **Config Editor**, the `{}` buttons are hidden automatically.
- **URL Parameter Token Syntax**:
  - Compact syntax: `var:<key>` or `var:<key>|<fallback>` (for example, `?accent=var:brand_color|#3b82f6&font=var:heading_font|Oswald&scale=var:ui_scale|1.25`).
  - Curly-brace syntax (`{{var.<key>}}` and `{{var.<key>|<fallback>}}`) is also accepted.
- **Zero-Overhead Load/Refresh Resolution**:
  - Overlays resolve `var:<key>` URL parameters and server-saved theme tokens **on load or refresh only** via `GET /api/variables`, with zero WebSocket listener overhead during broadcast and zero network requests when no variable tokens are present in the URL or theme.

---

## 6. Variable & Field Icons (Inline Text & Badge Builder)

Attach a Font Awesome icon (such as `fa-brands fa-twitch` or `fa-brands fa-youtube`) to any **Global Variable** (in the Variable Inspector) or any **Variable Set Field** (in the Set Schema modal):

- **Keep plain values safe**: `{{var.twitch}}` and `{{var.squad_1_twitch}}` continue to resolve as plain text so URLs, QR codes, and links like `https://twitch.tv/{{var.twitch}}` never break.
- **Inline in Text & Markdown elements**:
  - `{{var.twitch.icon}}` — renders the variable's icon inline in Text / Random Text / Markdown elements (or resolves to the Font Awesome class name inside an **Icon** element).
  - `{{var.twitch|withIcon}}` — renders the icon followed by the value, and outputs nothing if the handle is empty.
  - `{{icon:fa-brands fa-twitch}}` — inserts any Font Awesome icon directly inline with text (use **Insert icon…** in the Text inspector).
- **Member Badge Builder**: Text fields in the Badge Builder automatically inherit the Variable Set field's icon (`Auto`), or you can override/hide it per field with **Inline icon**.

---

## 7. Bitfocus Companion & Technical Automation

Stream Deck buttons and HTTP triggers can update counters, cycle selects, toggle tags, switch slots, step trackers, and read live values automatically. See **[Bitfocus Companion](companion.md)**, **[Variable Operations](variable-operations.md)**, or open **API Reference** from the StreamPulse app navigation.
