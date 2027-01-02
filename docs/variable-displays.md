# Display Library

Design reusable data-driven OBS widgets once in **Overlays → Display Library**—then drop them into any **Custom Overlay** or paste their standalone OBS URL (`/overlays/display.html?id=<id>`) straight into a Browser Source.

Display Library is organized into **Saved Designs** and **Create New Display** tabs with search filtering, and supports **21 broadcast widget types**. In Saved Designs, switch between compact **Cards** and **List**; your choice is remembered in this browser, and both layouts retain the same actions, search, filters, and sorting. Ontime-specific rundown sources are available only while **Ontime Schedule Sync** is enabled in Config Editor. Disabling it preserves existing displays and mappings, but stops their Ontime data until re-enabled. The Timeline's provider-agnostic **Live Schedule** source remains available for external schedule feeds.

- **Data & Progress:** **Inventory**, **Table** (responsive width + live Operator editing), **Badge & Strip**, **Counter & Pips**, **Meter & Gauge**, **Checklist / Objectives**
- **Broadcast & Live Graphics:** **Lower-Third / Chyron**, **Featured Quote Card**, **Broadcast Status Bug**, **Speaker Badge** (OBS audio-reactive), **News Ticker**, **Showcase Carousel**
- **Competition & Timing:** **Leaderboard**, **Score Bug / Match HUD**, **Live Stat / KPI Strip**, **Splits / Segments**, **Run-of-Show Timeline**, **Head-to-Head Comparison**, **Clock & Date**, **Escalating Countdown**, **Bingo Card**

## Shared Display Themes

Keep your entire show visually cohesive without re-styling every widget by hand. Click **Themes** in the Display Library header to create reusable **Shared Display Themes** (`data/display-themes.json`, up to 50 themes):

- **What Themes Control:** Depending on the display kind, themes apply typography, background and surface colors, accents, borders and effects. The properties available for local override are shown in each display's builder.
- **Live-Linked vs Detached:** Link any display to a theme via the builder's theme bar—editing the theme updates every linked display live in OBS. Select properties under **Display-specific overrides** to use their local settings, or click **Apply & Detach** to bake the theme's values into the display as a standalone starting point.
- **Default Theme:** Mark any theme as your **Default Theme** so newly created displays inherit your show's look automatically.
- **Per-display overrides:** Expand **Theme overrides** in a linked display to choose which available properties stay local. Clear an override to follow the shared theme again.
- **Editing safely:** Switching themes or creating another theme asks before discarding unsaved edits. Blur and gradient-angle controls update their preview immediately; the native blend-color picker stays open while adjusting a color.
- **Transparent & Pure Text-Only Mode:** Broadcast-style designers include transparent backgrounds and a **Pure White Text (Transparent)** preset; available controls differ between display kinds.
- **Countdown surfaces:** Shared theme blur also applies to solid and gradient countdown surfaces and remains editable after **Apply & Detach**. Turn off **Shift colors & glow per stage** to show the selected theme gradient instead of stage backgrounds.
- **Inventory and Table surfaces:** Choose solid, transparent, or linear/radial/conic gradient backgrounds, font weight, blur, shadows, and text shadow in Appearance. **Pure White Text (Transparent)** removes the surface and borders; on linked displays it selects the necessary local overrides.
- **Counter, Meter, Ticker, Bingo and Checklist surfaces:** Use **Shared surface & effects** in Appearance for local typography, solid/transparent/gradient surfaces and effects. Set the border width to zero with a transparent background to remove the outer surface, blur and shadow without removing the widget's progress indicators.

<div class="doc-gallery doc-gallery--2">
  <figure>
    <img src="images/display-library.png" alt="Display Library with saved display designs">
    <figcaption><strong>Display Library</strong>Browse, filter, export/import, and copy OBS or Operator Dock links.</figcaption>
  </figure>
  <figure>
    <img src="images/carousel-display-builder.png" alt="Showcase Carousel Builder with multi-card preview">
    <figcaption><strong>Showcase Carousel</strong>Auto-responsive cards, multi-card conveyor strips, weighted rotation, and Visual Field Zones.</figcaption>
  </figure>
  <figure>
    <img src="images/checklist-display-builder.png" alt="Checklist Objectives Builder">
    <figcaption><strong>Checklist / Objectives</strong>Track speedrun goals and challenge milestones live with progress bars.</figcaption>
  </figure>
  <figure>
    <img src="images/inventory-builder.png" alt="Inventory Builder using sample equipment and players">
    <figcaption><strong>Inventory Builder</strong>Arrange items, sections, and upgrade tiers for live co-op or RPG overlays.</figcaption>
  </figure>
  <figure>
    <img src="images/table-builder.png" alt="Table Builder with a sample schedule">
    <figcaption><strong>Table Builder</strong>Turn a Variable Set into a structured schedule, scoreboard, or leaderboard grid.</figcaption>
  </figure>
  <figure>
    <img src="images/badge-display-builder.png" alt="Badge Builder using sample members">
    <figcaption><strong>Badge &amp; Strip Builder</strong>Design member nameplates and call-in strips linked to live speakers or rosters.</figcaption>
  </figure>
  <figure>
    <img src="images/counter-display-builder.png" alt="Counter and Pips Builder showing hearts display">
    <figcaption><strong>Counter &amp; Pips Builder</strong>Track lives, hearts, pips, custom icons, or slashed 5-count tally marks.</figcaption>
  </figure>
  <figure>
    <img src="images/meter-display-builder.png" alt="Meter and Gauge Builder showing HP bar and hype gauge">
    <figcaption><strong>Meter &amp; Gauge Builder</strong>HP bars with damage-drain trails, segmented bars, and radial ring gauges.</figcaption>
  </figure>
  <figure>
    <img src="images/ticker-display-builder.png" alt="News Ticker Builder showing scrolling broadcast ribbon">
    <figcaption><strong>News Ticker Builder</strong>GPU-composited broadcast ribbons driven by custom items, lists, or Variable Sets.</figcaption>
  </figure>
  <figure>
    <img src="images/bingo-display-builder.png" alt="Bingo Card Builder showing 5x5 Stream Bingo board">
    <figcaption><strong>Bingo Card Builder</strong>Single-board 3×3, 4×4, or 5×5 Stream Bingo boards for any overlay.</figcaption>
  </figure>
</div>

**Variable Sets own the data.** Your equipment catalog contains reusable item names, images and optional upgrade levels. Each person's Tracker contains only that person's progress.

**The display owns the design.** Choose catalog items, put them in order, and organize them into named sections. Auto Grid packs items in that order. Fixed Slots keeps intentional gaps, so a missing item never moves another item into its place. Appearance controls are specific to those items, table cells or member badges.

**The overlay owns the placement.** Choose the saved design and whose tracker to follow, then position and resize it. Use the Custom Overlay Editor for overall opacity, outer borders, shadows and other placement effects, not the library. Text, borders and images scale together. Saving a shared design updates every placement; it does not reset anyone's progress.

## Two players, one design

1. In **Variables Studio → Sets**, create an Equipment catalog with Name and Image fields. Add your items and optional explicit upgrade labels/images.
2. Create People with an Equipment **Tracker** targeting that catalog. Add your players. Their progress maps are independent.
3. Optionally create Schedule with Player 1 and Player 2 **Linked entry** fields targeting People. Assign the players to an event and select that event in Schedule's first slot.
4. Open **Display Library**, create an Inventory design, choose Equipment, and add items. Reorder them, create sections, or choose Fixed Slots. Set columns, spacing and appearance; save.
5. In **Custom Overlay Editor → + Add → Saved Display**, choose your design. For the source, choose Schedule, Active entry, Player 1, and the Equipment tracker. Duplicate the element and choose Player 2 on the duplicate. Alternatively follow a fixed Person or occupied People slot directly.
6. Save the overlay and add its browser-source URL to OBS. Change progress in **Variable Set Operator → Tracker**, or use Companion's existing Tracker set/step/toggle/reset actions. Reassigning a Schedule role changes the displayed owner without changing People's live slots.

An unassigned role, missing catalog/design, incompatible tracker, or disabled Variable Sets module hides the production display instead of showing the wrong inventory. Whole catalog mode has no owner and shows the arranged items without progress filtering.

Show all items with unearned ones dimmed, or show earned items only. Auto Grid closes gaps in earned-only mode; Fixed Slots preserves the original cell positions. Fixed cells are zero-based, row-major within each section: cell 0 is the first position, cell 5 the sixth. Changing columns wraps those cell numbers onto the new grid without changing item order.

Preview owner and backdrop choices are local preferences, not shared design settings. Previewing a different player does not change anyone's progress or live selection.

## Tables for schedules and structured data

Create a **Table**, choose a Variable Set, then select and reorder its columns. A schedule might show Start, Event, Duration and Player 1's name. Linked Person fields read shared definitions directly: reassigning the role updates the row without copying a person's details into the schedule.

For a direct Ontime table, enable Ontime, connect its rundown, create a Table, and choose **Ontime schedule** as the source. Pick **Current**, **Current and upcoming**, or **Entire rundown**, select the columns and filters, and optionally include breaks. `0` maximum rows means all matching events. Fields include Ontime custom values and available linked person/catalog fields. The entire rundown includes past events but excludes events marked skipped. Schedule tables are read-only in Operator; edit the source in Ontime Studio.

Choose **Manual table** to create columns and enter rows without a Variable Set. Drag rows and columns to reorder them; disable a row to hide it. Operator can edit cell values or show and hide rows live, and Companion can target the row and column IDs shown in the designer. Up to 12 columns and 200 rows are saved with the display.

Choose **CSV file** to read tabular data without a Variable Set. Select a CSV in the Asset Library or upload a copy; edits to the original require another upload. Alternatively choose **File on computer** and enter an absolute path on the StreamPulse host (the Browse button is available locally on macOS). Enable **First row contains headers** or turn it off for numbered columns. Choose and reorder columns, configure types and filters, and save the display; use its OBS URL or place it in a Custom Overlay. Operator shows CSV rows read-only; edit the file to change them.

Computer files refresh automatically while visible. If a read fails, the preview reports the error and the overlay retains its last successfully loaded rows for that source until the overlay restarts. A different file never inherits those rows. The CSV limit is 512 KB, 100 source columns and 2,000 source rows; the designer reports truncation, and a display may select up to 12 columns and show up to 200 rows. Header names identify columns, so reordering uniquely named columns preserves mappings; changing a header requires remapping it. Duplicate headers are distinguished by occurrence.

All four Table sources support AND-combined row filters and sorting. Filters can compare full field values, including linked fields on Variable Set and Ontime sources; they do not use short display labels. Ontime start and end times sort chronologically, with missing times last.

Ticker and Carousel offer an Ontime schedule source with field and range selectors; their limits are 100 items and 30 slides respectively. Lower-Third and Quote Card can use the rundown as their cue list. Timeline offers both the provider-agnostic live feed and a separate Ontime rundown source, with an optional unlimited item count.

Choose column labels, proportions, alignment and presentation for text, images, colors or toggles. Arrange rows manually or sort by a field. In the overlay, choose all enabled entries, the active entry, occupied slots, grouped entries or explicitly ordered rows. A linked-entry list can supply a curated lineup. These are row selections, not inventory Trackers.

## Badge design belongs in the library

Choose **Badge** for reusable member cards and strips. Badge fields, images, zones, presets, typography (including badge-wide and per-field **Text Shadow** and **Outline**, automatic **Auto-Contrast** dark/light text selection on light or dark member/card/plate backgrounds, and single-line **Scale to fit** / **Fit & Fill width** text fitting with zero ellipses), **Auto-Fit to Box** modes (`Off`, `Shrink`, `Fit & Fill`, `Fit Vertical`, `Fit Horizontal` with optimal column packing and native font/avatar/card/padding scaling), visual styling (including chainable **Color Modifiers** on `@field` and `{{var.*}}` color bindings such as `@color|darken:35`, `@color|lighten:20|alpha:60`, `@color|mix:#ffffffdd`, `@color|hue:180`, and `@color|contrast` with a live Before → After modifier bar in the Color Placeholder Picker), and **Show / Hide & FLIP Reflow Animations** (GPU-composited **Pop**, **Fade**, **Slide Up/Down/Left/Right**, and **3D Flip** enter/exit transitions with configurable duration, easing, stagger, smooth sibling glide, and **Hide 1 / Show 1 / Toggle All / Shuffle** live preview test controls) live in Display Library rather than an overlay dialog. Place a Saved Display and choose its live source in the overlay inspector; use **Edit display** to return to the designer.

The **Card Zone Blueprint** follows the selected badge layout and avatar visibility. Choose an editing field or click its pill, then click a zone to move it. On laptop screens the blueprint and live preview have wider columns around a compact field inspector, so the map does not consume the field editor's height. Narrower screens stack the panels. **Strip** arranges multiple badges; **Appearance** styles the member cards, avatars and field defaults.

Use **Leading** for fields to the left of the badge content, including its avatar, and **Trailing** for fields on the right. Both zones support text and images.

Under **Badge image & text defaults**, **Missing images** supports six fallback behaviors: **Skip entries without an image**, **No image (show text only)**, **Show initials** (with custom text or `@field`, length, casing, size, font, weight, spacing, and color), **Show fallback icon** (Font Awesome icon picker or `@iconField` / `{{var.*}}`, icon size, and color), **Show fallback image** (URL or Asset Library upload), and **Keep empty frame**. Frame padding, image fit (`Cover` / `Contain`), and color fields (`Frame background`, `Card background`, borders, labels, pills, and fallback icons) all accept live color variables (`{{var.name}}`, grouped `{{var.group.name}}`, `var:name|fallback`, per-member `@colorField`, and `@selectField.color`).

Existing badge/strip layers are migrated to reusable designs while their placement-specific sources and geometry remain with the overlay. Sharing one design between scenes no longer requires separately maintaining every copy's field layout.

There is no separate Group Strip creation or editing workflow in Custom Overlay Editor. **Badge** designs cover both single cards and multi-member strips. Existing source settings are converted to the same source controls used by new Saved Displays, not kept in a hidden alternate configuration.

### Saved Linked Sources, Related Fields & Filter Rules

For **Badge** and **Table** displays, Step 1 (**Member source**) can either read **Direct from catalog** (using `rowScope` such as All, In Group, Live Slots, or Active Entry) or pull **From linked Variable Set** (`memberSource: { mode: "linked", setId, selector, path, fields, dedupe }`):

- **Pick Exact Linked Roles or Whole Casts:** Point a People badge at a parent Variable Set (for example, `Marathon Lineup` → `Now` / `slot:1`, or any active/slotted/fixed entry) and check the exact linking fields you want—such as **Player 1** alone, **Player 1 + Player 2**, or all Players, Hosts, and Commentators together. Leave all checkboxes cleared to include every reference field targeting the catalog. This works identically whether the parent Variable Set is driven manually, via Operator Mode, via Bitfocus Companion, or via Ontime Schedule Sync.
- **Deduplication & Combined Role Labels:** When **Combine duplicate entries** (`dedupe: true`) is enabled, a person assigned to multiple checked roles appears once with their role labels merged (e.g., `Player 1 · Host 1`). Uncheck it to render one card/row per role assignment.
- **Short labels and values:** In **Edit Set**, give text-based fields optional short labels such as `Player 1` → `P1`. Edit an entry's **Short values** separately, or add `short: ...` to a Select/Tags option. For each Badge text field choose **Content → Entry value / Field label** and **Format → Full / Short**; a short entry value can optionally use another existing field. Add **Linked Role** to show combined short roles like `P1 · H`. A Table can choose **Linked role labels → Short labels**. Full remains the default and is used by filters; missing short values fall back to full.
- **Other Variable Set displays:** In a Table, choose the content and format independently for each text column. Inventory, Counter, Meter, Ticker, Bingo, Checklist, Carousel, Lower-Third, Quote, Leaderboard and set-sourced Timeline designs have **Variable Set text** controls for their set-backed text elements. Where a display accepts text placeholders, use `{{var.people.1.name|format:short}}` for the short value or `{{var.people.1.name|format:short-label}}` for the short field label. Empty short values fall back to full; these choices do not change the stored value.
- **Pull Related & Linked Fields:** Badge fields (including avatars and secondary images) and Table columns can read:
  - **`$role`** — the linking field’s label from the parent set (e.g., `Player 1`, `Host 1`, `Commentator 1`).
  - **`$parent.<fieldKey>`** — fields from the parent entry (e.g., `$parent.game`, `$parent.system_original`, `$parent.$label`).
  - **Chained `ref` fields** — dot-paths following reference fields on catalog entries up to 4 hops (e.g., `team.name`, `team.logo`, `sponsor.image`), working for both text and secondary images.
- **Composable Filter Rules (`memberFilters`):** Add optional AND-combined filter rules (`equals`, `not_equals`, `contains`, `not_contains`, `not_empty`, `empty`, `gt`, `lt`) against any catalog field, `$role`, `$parent.<fieldKey>`, or chained `ref` path.
- **Per-Placement & URL Overrides:** Standalone OBS URLs (`/overlays/display.html?id=<id>`) use Step 1’s saved `memberSource` and `memberFilters` automatically without extra query parameters. Individual Custom Overlay placements or URL parameters (`?set=`, `?selector=`, `?path=`, `?fields=`, `?rows=`, `?tracker=`) can still override the source per scene.

### Understand the live source

The source panel shows a readable path, for example **Schedule → Active entry → Player 1 → Equipment**, the resolved owner and the number of enabled items. Empty selections explain what to assign or enable in Variable Set Operator. These diagnostics appear only in editors, never on a production overlay.

For Table and Badge, choose a **Default rows / Default members** filter directly on the saved design — or override it per Custom Overlay placement or standalone OBS URL (`?rows=group`, `?rows=out-group`, `?rows=slots`, `?rows=out-slots`, `?rows=group-slots`, `?rows=out-group-slots`, `?rows=active`, `?rows=disabled`, `?rows=all-including-disabled`, or `?rows=all`). The same full group and slot filter options are available on every Variable Set–backed display (**Badge**, **Table**, **Counter & Pips**, **Meter & Gauge**, **News Ticker**, **Checklist**, **Showcase Carousel**, **Bingo**, **Lower-Third**, **Quote Card**, **Leaderboard**, and **Timeline**). For Table and Badge placements in Custom Overlay Editor, you can also bind **Linked members** (single-entry or multi-entry reference fields) or follow a compatible Progress tracker (with dimmed inactive or active-only items).

**Enabled** has the same meaning for Inventory, Table and Badge: disabled entries are excluded. It is separate from **In Group** (membership selection), live slots (on-air selection), and tracker levels (per-owner progress). Fixed inventory slots retain intentional gaps when an entry is disabled.

### Remove a design safely

Deleting a display first checks saved overlays and presets and names the placements using it. Remove or replace those placements before deleting the design.

## Backups and sharing

Saved displays, placements, and uploaded artwork are all included together when you create a **full backup** in **System → Backup & Restore**. (Standalone overlay export bundles cannot include external Saved Display references; use a full backup when transferring linked displays between setups.)

For developer details and dependency-check contracts, see [Variable Operations](variable-operations.md) or open **API Reference** in the StreamPulse app navigation.


## Counter & Pips displays

Use **Counter & Pips** to visualize live **Counter** / **Number** variables or numeric fields in a **Variable Set** as:

- **Markers**: Pips, **Hearts** (solid filled + crisp outlined empty hearts), Stars, Diamonds, Squares, or Bars.
- **Tally Marks**: Classic 5-count tallies (`||||` with a diagonal slash through every 5th mark) in clean vector (`tally`) or organic chalk (`tally-chalk`) styles.
- **Numeric Readout**: Optional fraction (`2 / 3`), value (`7`), or text (`2 of 3`) readout alongside or instead of markers.

### Caps & dynamic growth

- **Auto**: Uses the counter variable's (or Variable Set numeric field's) configured `max` cap when set (rendering empty outlined slots up to the cap); uncapped variables grow dynamically as counts increase. You can configure `Min`, `Cap / Max`, and `Step` directly on Variable Set `counter` and `number` fields in **Placeholders & Variables → Sets**.
- **Custom cap**: Forces a fixed slot cap (`1`–`100`) with configurable overflow behavior (`+N` badge, extra overflow-colored markers, or clamped at cap).
- **Uncapped**: Always grows dynamically, wrapping cleanly at your configured markers-per-row limit.

### Broadcast themes

Switch to the **Appearance** tab to pick from 7 built-in broadcast themes (**Modern Glass**, **Esports Broadcast**, **Broadcast Sports**, **Retro Arcade**, **Minimal HUD**, **RPG Hearts**, and **Chalkboard**), then customize any color, marker size, stroke width, padding, or animation.

### Operating live counters

Pin any saved Counter & Pips display directly onto an **Operator Mode** Live Board using the **Counter & Pips Display** card type for one-click `-1` / `+1` / `Reset` controls with a live mini pip/heart/tally preview (supporting both standalone variables and Variable Set roster fields), or drive them from Bitfocus Companion and Chat Bot commands.

## Meter & Gauge displays

Use **Meter & Gauge** to turn live `counter` / `number` variables or Variable Set numeric fields into animated broadcast meters:

- **Styles**: **HP / Progress Bar** (with optional delayed white/tinted damage-drain trail when values drop), **Segmented Bar** (discrete ticks), **Radial Ring Gauge**, or **Vertical Bar**.
- **Readouts & Thresholds**: Display fractions (`75 / 100`), percentages (`75%`), both, raw values, or clean label-only bars. Enable **Color Thresholds** to automatically shift fill colors across healthy, mid-warning, and low-danger zones.
- **Themes & Uniform Layout**: Pick from 6 built-in themes (**Modern Glass**, **Esports Broadcast**, **Broadcast Sports**, **Retro Arcade**, **Minimal HUD**, and **Cozy**) with non-clipping CSS Grid layouts, per-player `@color` bindings, and live **Meter & Gauge Controls** cards in **Operator Mode**.

## News Ticker displays

Use **News Ticker** to create GPU-composited, infinitely scrolling broadcast ribbons powered by either a **List** variable or any **Variable Set** roster:

- **Live Sources**: Stream headline items from a `list` variable or from Variable Set entries (all enabled, active entry, live slots, or In Group entries), with optional primary label, subtitle field, and thumbnail/icon field.
- **Styling & Themes**: Choose from 5 built-in themes (**Esports Broadcast**, **Broadcast Sports**, **Modern Glass**, **Retro Arcade**, and **Minimal HUD**), configurable scroll speed, item separators (`dot`, `diamond`, `slash`, `bar`, or `none`), and an optional pinned headline badge.
- **Operator Control**: Pin a **News Ticker Feed** card in **Operator Mode** to review or edit live headlines mid-stream without opening the Display Library.

## Bingo Card displays

Use **Bingo Card** to build interactive **3×3**, **4×4**, or **5×5** Stream Bingo boards that can be placed straight into any Custom Overlay:

- **Prompt Sources**: Enter custom prompts line-by-line, bind to a **List** variable, or draw from a **Variable Set** (with optional item artwork on each square).
- **Gameplay & Stamp Styling**: Configure the optional center **Free Space** label, top header text, **BINGO!** win banner, 5 stamp styles (`dauber`, `check`, `x`, `star`, `fill`), and 7 themes (**Modern**, **Esports**, **Sports**, **Arcade**, **Minimal**, **Cozy**, **Chalkboard**). Completed rows, columns, and diagonals highlight automatically.
- **Live Stamping & Companion**: Stamp squares, shuffle prompts, or reset the card from a **Bingo Stamp Card** widget in **Operator Mode** or via Bitfocus Companion (`/api/variable-displays/:id/bingo/toggle`, `/shuffle`, `/reset`). For multi-player co-op or Lockout bingo races over your local network, see [Multiplayer Bingo (LAN)](multiplayer-bingo.md).

## Checklist / Objectives displays

Use **Checklist** to display live stream objectives, challenge-run milestones, or speedrun goals with progress bars and active-next highlighting:

- **Sources**: Enter custom objectives, bind to boolean/toggle **Variables**, or pull entries from a **Variable Set** (optionally mapped to a completion field).
- **Presentation**: Configure header title, `X / Y` progress counter, animated progress bar, strikethrough on completed items, active-next accent highlight, hide-completed mode, 4 check styles (`check`, `box`, `circle`, `dot`), and 6 themes.
- **Live Control & Companion**: Toggle items, click **Check Next**, or **Reset** directly from a **Checklist Objectives** card in **Operator Mode**, or trigger via Bitfocus Companion (`/api/variable-displays/:id/checklist/toggle?index=0`, `/next`, `/reset`).

## Showcase Carousel displays

Use **Showcase Carousel** to cycle smoothly through sponsor cards, team rosters, featured items, or custom broadcast slides:

- **Sources**: Build custom slides (title, subtitle, badge, image via URL or Asset Library picker, optional weight, per-slide duration override, and per-slide accent/background/gradient palette overrides) with drag-and-drop reordering, or bind directly to any **Variable Set** roster (with optional numeric duration and weight fields) using one of three card modes: **Standard Card**, **Visual Field Zones** (interactive 14-zone card blueprint to place and style any number of Variable Set fields — headlines, subtitles, badges, stats/metrics, inline images, or color swatches), or **Saved Badge Design** (reuse any saved Badge display inside Carousel transitions and rotation).
- **Arrangements, Animations & Rotation**: Choose from 10 responsive arrangements (`auto`, `image-only`, `horizontal`, `horizontal-reverse`, `vertical`, `vertical-reverse`, `overlay`, `compact`, `multi` 2–6 card strip, `grid` 2–6 card grid) using CSS container queries so any OBS width/height adapts cleanly, plus element order, inline/corner badge placement, dot & progress bar positioning, 10 transitions (`fade`, `slide`, `slide-right`, `slide-up`, `slide-down`, `zoom`, `zoom-out`, `flip`, `blur`, `none`), and 3 rotation methods (`sequential`, `random`, `weighted`). Auto-pauses cleanly in hidden tabs.
- **Typography, Alignment & Surface Styling**: Independent Broadcast & Google Font pickers for title and subtitle, font sizes, weights, case transform, letter spacing, text shadows, optional line clamping (`0` = no ellipses), and **Auto-Fit Text Scaling** (`Fill box` scale up & down by default, `Shrink to fit` without ellipses, or `Fixed pixel sizes`), plus horizontal/vertical alignment, image fit (`cover`/`contain`/`scale-down`), 9-point focal position, image padding/backdrop/radius, **Shared Color Palettes & Linear/Radial Gradients** (2–8 color stops, angle/radial center, smooth/hard-stepped bands, spread %, repeat, animated sweep, and background-only brightness/contrast/saturation controls matching Custom Overlay Editor), backdrop blur, accent stripes, card shadows, overlay scrim controls, and `#RRGGBBAA` / variable-bound colors.
- **Live Control & Companion**: Step forward/back, jump to a slide, or pause/resume from a **Showcase Carousel** card in **Operator Mode**, directly in the Display Library live preview bar, or via Bitfocus Companion (`/api/variable-displays/:id/carousel/next`, `/prev`, `/goto?index=0`, `/pause?paused=1`).

## Escalating Countdown displays

Use **Escalating Countdown** (`kind: "countdown"`) to bind to any existing StreamPulse timer (or pass `?timer=<timerId>` in the OBS URL) and smoothly grow the timer across configurable stages as it approaches `00:00`:

In the display's Appearance tab, select uploaded Asset Library fonts, Google fonts, or a font variable. Use **Refresh fonts** after uploading a font. To start or resume the timer when the standalone OBS source loads, check **Start or resume the bound timer** before copying the OBS URL, or append `&autostart=true`. A running timer is left untouched; `&timer=<id>` overrides the saved binding. This is opt-in, applies to standalone URLs only, and is suppressed with `preview=1` or `preview=true`.

Inside a Custom Overlay, select the named timer on the saved design; start, pause, adjust and reset it from Timer Manager, Operator or Companion. The placement follows that live timer without reloading. Score-variable and Variable Set roster changes likewise update their bound displays without a forced refresh. Removing or replacing a display disposes its local timers and listeners.

- **Configurable Escalation Stages & Linked Boundaries**: Defaults to 3 stages (**10:00 → 1:00** gentle grow, **1:00 → 0:10** dramatic build-up, **0:10 → 0:00** full-screen takeover), with up to 6 custom stages—each with `MM:SS` time ranges, fit-to-canvas screen size `%` growth (optionally linked so Stage 1's end automatically matches Stage 2's start), per-stage colors, glow intensity, screen vignette, motion (`Pulse`, `Heartbeat`, `Shake`), and per-stage tick sound with 1-click audition buttons.
- **9-Point Position Glide, Digit Roll & Digital Colon**: Choose a **Start position** and optional **Move to (end position)** across all 9 canvas points (e.g. `Top Right → Center`), smooth per-digit **Slide Down (Odometer)**, **Slide Up**, **3D Flip**, **Pop/Punch**, **Fade**, or **Instant** transitions, auto-trimmed single-number seconds under 1:00, and **Colon (`:`) style** (`Static`, `Digital Blink`, or `Smooth Pulse`).
- **Full Appearance & Operator Controls**: Includes a 1-click **Clean White** transparent text preset, single-color or per-stage color shifting, 60+ Google & uploaded fonts, opt-in borders (31 border styles, border glow, 17 border animations), Shared Color Palettes & gradients, background images, custom completion text/audio at `00:00`, a live preview timeline scrubber (**Play 1× / 15×**), and a live **Escalating Countdown** controller card in **Operator Mode** (Start/Pause, Reset, ±1m/±10s, and Stage Jump).

## Speaker Badge displays (OBS audio-reactive)

Use **Speaker Badge** (`kind: "speaker-badge"`) to build OBS audio-reactive speaker nameplates and avatars directly in Display Library—complete with Shared Theme support, full font/border/gradient controls, and three layouts (`horizontal-card`, `vertical-card`, `avatar-only`):

- **OBS Audio Gate:** Select any discovered OBS audio input (e.g. `Mic/Aux` or a guest audio source), configure threshold dB, hold time, and speaking ring/glow/bounce effects, and test the active speaking state right inside the designer preview.
- **Live Control & Companion:** Update speaker name, role, avatar, OBS audio input, or visibility from **Operator Mode** or via `GET`/`POST /api/variable-displays/:id/speaker`.

## Broadcast, Competition & Timing displays

All 10 broadcast & timing kinds share full transparent/solid/gradient surface styling, 31 border styles + 17 border animations, Shared Display Themes, normal `400` default font weights with configurable weight pickers, **in-designer live preview test controls** (so you can test cues, scores, splits, swaps, and clock modes before saving), dedicated **Operator Mode** live control cards (with `#display=<id>` dock deep links), and Companion triggers via `/api/variable-displays/:id/live/:action`:

- **Lower-Third / Chyron (`lower-third`):** Multi-cue animated lower-thirds (`classic`, `split`, `stacked`, `ribbon`, `minimal-bar`) with slide/wipe/fade/scale transitions, optional Variable Set roster binding, accent bar, avatar, kicker/tag pills, and auto-hide timers. Companion: `/live/show`, `/hide`, `/toggle`, `/next`, `/prev`, `/cue?index=0` or `?headline=...&kicker=...`.
- **Featured Quote Card (`quote-card`):** Highlight viewer Q&A, chat quotes, or editorial callouts across 4 distinct layouts (`editorial`, `callout`, `spotlight`, `minimal`) with optional quote marks (toggleable), quote deletion down to an empty queue, and on-the-fly **Quick Quote** firing from Operator Mode. Companion: `/live/show`, `/hide`, `/toggle`, `/next`, `/prev`, `/cue?quote=...&author=...`.
- **Broadcast Status Bug (`status-bug`):** Multi-state corner pills (`pill`, `tag`, `split-clock`, `compact`) with pulsing indicator dots, optional live clock, or live binding to any `select` Variable. Companion: `/live/show`, `/hide`, `/toggle`, `/next`, `/prev`, `/state?index=0` or `?id=...`.
- **Leaderboard (`leaderboard`):** Auto-sorted live standings driven by any numeric Variable Set field with ascending/descending order, Top-3 gold/silver/bronze highlights, proportional progress bars, and `list`, `podium`, `compact`, or `table` layouts.
- **Score Bug / Match HUD (`score-bug`):** Compact TV-style match bar (`bar`, `split`, `stacked`, `compact`) with Side A vs B logos, colors, Best-Of series pips, round label, optional Variable binding, and 1-click Operator scoring & side swapping. Companion: `/live/score?side=a&delta=1`, `/series?side=a&delta=1`, `/swap`, `/round?label=...`, `/reset`.
- **Live Stat / KPI Strip (`kpi-strip`):** Combine multiple live Variables, Timers, and `{{...}}` templates (such as `{{donations.total}}`, `{{goal.<id>.current_text}}`, or `{{rep.*}}`) into a single responsive broadcast telemetry strip with custom prefixes, suffixes, accent colors, and optional **Number & Count-Up Animation** (**Smooth Count-Up**, **Odometer Roll**, **3D Split-Flap Flip**, **Pop / Bounce**, **Crossfade**, or **Slot-Spin Scramble** with glow/color flash, scale bounce, and in-designer `+25` / `+250` / `-10` test buttons). The same shared **Number & Count-Up Animation** engine is also available on **Counter & Pips** (big-number & readout values) and **Meter & Gauge** (value and percentage readouts animated in lockstep).
- **Splits / Segments (`splits`):** Track speedrun or show segments against PB and Gold Best times with automatic ahead/behind/gold delta coloring. Companion: `/live/start`, `/split`, `/skip`, `/undo`, `/reset`.
- **Run-of-Show Timeline (`timeline`):** Live segment tracker (`horizontal`, `vertical`, `compact`) showing completed, active (`NOW`), and upcoming segments with optional duration badges and completion progress, from custom segments or a Variable Set. Companion: `/live/next`, `/prev`, `/jump?index=0`, `/complete`, `/reset`.
- **Head-to-Head Comparison (`comparison`):** Compare two Variable Set entries side-by-side (`bars`, `versus`, `compact`) with opposing numeric stat bars and automatic winner highlighting. Companion: `/live/left?entry=...`, `/right?entry=...`, `/swap`.
- **Clock & Date (`clock`):** Fully customizable **Digital**, **Analog SVG** (ticks, numbers, Roman numerals, minimal dots; stepping or smooth sweeping second hand), or **Hybrid (Analog + Digital)** broadcast clock with IANA timezone & locale support, 8 date verbosity presets + custom format tokens (`YYYY`, `MMMM`, `ddd`, `DD`), colon animations (`static`, `blink`, `pulse`), independent AM/PM and Timezone font scaling, and `split`, `stacked`, `inline`, or `minimal` layouts. Reuse one saved Clock across multiple scenes/timezones via URL overrides: `&mode=digital|analog|analog-digital`, `&tz=America/New_York`, `&hour12=0|1`, `&seconds=0|1`, and `&date=none|short|medium|long|full|iso|weekday-short`.

## Operator Mode 21/21 Parity & Live Table Editing

Every Display Library type has a dedicated live control card in **Operator Mode** and supports direct dock deep links via **Open in Operator** or **Copy Operator Dock Link** (`/operator.html?dock=1&bare=1&preset=default#display=<id>`):

- **Live Table Editing:** Edit Variable Set table cells directly inline from the Operator **Table** card, add new rows, reorder, or toggle visibility without leaving your control deck.
- **Inventory & Badge Controls:** Adjust per-owner tracker progress, switch active slots, and toggle membership directly from Operator Mode.

### Live control endpoints for data-bound displays

`GET` or `POST /api/variable-displays/:id/live/:action` accepts query parameters or a JSON body and writes through the bound Variable, Variable Set or Timer. It returns `{ok:true,id,state}`, or HTTP 400 `{error}`. `GET /api/variable-displays/:id/live` returns `{id,kind,state}`.

| Kind | Actions |
|---|---|
| `counter` | `step` (`row`, `delta`), `set` (`row`, `value`), `reset` (`row` or `all=1`) |
| `meter` | Counter actions plus `full` and `zero` (`row`) |
| `leaderboard` | `step` (`entry`, `delta`), `set` (`entry`, `value`), `reset` (`entry` or `all=1`) |
| `kpi-strip` | `step` (`item`, `delta`), `set` (`item`, `value`), `reset` (`item` or `all=1`) |
| `inventory` | `toggle` (`item`), `set` (`item`, `value`), `step` (`item`, `delta`), `reset`. Choose the tracker with `set`, `field`, and `owner` or `slot` |
| `badge` | `next`, `prev`, `clear` (`slot`), `assign` (`slot`, `entry`) |
| `ticker` | `add` (`text`), `remove` (`index`, starting at 0), `clear`. List Variable sources only |
| `countdown` | `start`, `pause`, `resume`, `toggle`, `reset`, and `add`, `subtract`, `set` (`seconds`, `minutes`, `hours`, `days` or `durationMs`) |

`row`, `item` and `entry` accept an ID or label and can be omitted when there is only one target; `assign` always needs `entry`. `slot` is a 1-based number or slot name. Inventory without a Tracker field supports only `toggle` and `set`. Examples: `/api/variable-displays/deaths/live/step?delta=1`, `/api/variable-displays/news/live/add?text=Back%20soon`.

## Standalone OBS Browser Source URL

Every saved display can be used either inside a **Custom Overlay** or directly as a standalone OBS Browser Source via **`/overlays/display.html?id=<display-id>`** (available via **Copy OBS URL** on every library card and in the builder header). Optional query parameters include `&timer=<timerId>`, `&set=<setId>`, `&slot=<slot>`, `&entry=<entryId>`, `&tracker=<field>`, `&var=<varName>`, `&mode=`, `&tz=`, `&hour12=`, `&seconds=`, `&date=`, `&scale=<factor>`, `&pad=<px>`, and `&backdrop=<color>`.
