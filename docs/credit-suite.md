# Credit Suite

> **Module toggle:** Credit Suite is an opt-in module disabled by default (`credit_suite_enabled: false`). Enable it under **System Config → Modules & Services → Production & Exports**, then open it from **Tools → Production & Exports → Credit Suite**. When disabled it disappears from navigation and Operator Mode, and its API returns `403` (except `GET /api/credit-suite/status`, which reports `enabled: false`).

**Credit Suite** (`/tools/credit-suite.html`) is an independent cinematic credits studio in StreamPulse built for feature-film-style credit sequences, event rollouts, documentary endings, and live OBS broadcast closings. It is completely separate from the automatic live-session Credits Studio and Custom Overlay Editor while sharing StreamPulse's Asset Library, Font Awesome icons, 31 border styles + 17 border animations, animated patterns, and live Variables.

---

## Core Capabilities

- **Hybrid Studio Workflow**: Combine a drag-and-drop **Sequence Outliner** (Credit Blocks + Floating/Audio Tracks), an interactive **16:9 / Multi-Aspect Live Stage**, a contextual **Inspector**, a distraction-free **Content & Proofread** sheet (add/reorder/edit cards & crawl blocks and toggle Card ↔ Crawl inline), and a docked NLE-style **Multi-Track Scrubbable Timeline**.
- **Mixed Choreography**: Any credit block can switch between **Fade / Title Card** (timed hero cards with Enter/Exit transitions) and **Continuous Crawl** (smooth bottom-to-top scroll with soft top/bottom edge-fade masks).
- **Dynamic Auto-Reflow**: Place a video, image, slideshow, or custom visual card on a **Side Showcase** track. When it enters on the left or right half of the frame, the scrolling credits column automatically glides smoothly to the opposite side — and glides right back to center as soon as the side clip finishes.
- **11 Cinema Block Types**:
  - **Featured Card** — Hero / billing lockups
  - **Composite Card** — One timed card with independently positioned text, numbers, logos/images, icons and panels, each with its own typography, colors and variable bindings
  - **Role & Name Split** — Classic Hollywood two-column paired table (`ROLE` right-aligned | `Name` left-aligned) with drag-and-drop rows and bulk paste
  - **Multi-Column Roster (1–4 Columns)** — Auto-fit name scaling (`scaleX`) so wide names never wrap awkwardly, plus live **Data Source Binding** (StreamPulse Variable Sets, List Variables, CSV/TXT paste, or live Stream Session Contributors with conflict-safe Refresh)
  - **Stacked Section**, **Paragraph / Legal**, **Inline Media** (Image/Video/Icon with full video playback controls: autoplay, loop, mute, volume, start offset, playback rate, **Match Video Length** for long videos up to 60 minutes, `cover` / `contain` / `contain-blur` / `fill` fit modes, and streamed 1 GB video asset uploads), **Logo / Sponsor Strip**, **Inline Split Row**, **8 Ornamental Dividers**, and **Spacers**
- **Per-Element Style Overrides, Project-Wide Fonts & Copy/Paste Style**: Dedicated **Style** inspector sub-tabs (with active override count badges, **Copy Style** / **Paste Style** buttons + `Cmd/Ctrl+Alt+C` & `Cmd/Ctrl+Alt+V` shortcuts working across Blocks, multi-selected Clips, and Block ↔ Clip, plus one-click Reset) on every credit block and floating clip — project-wide fonts (Asset Library uploaded `.ttf/.otf/.woff/.woff2` fonts via `@font-face`, StreamPulse Font Variables `var:...`, full Google Fonts catalog, and System Fonts), sizes, weights, colors, subtitle/caption/icon colors, case, letter spacing, italic/underline/shadow, unconstrained full-canvas width scaling (default 1440px column, quick width presets, and one-click **Force Full Width (Center)** when Auto-Reflow narrows a block beside a side clip), opacity, padding, card background color/opacity/radius, color filters, and all 31 border styles + 17 border animations.
- **Section Edge Characters & Mascots**: Attach an image, animated GIF/sticker, transparent video, or Font Awesome icon to the edge of any credit section (`Hanging Off Top-Right`, `Hanging Off Top-Left`, `Peeking Left/Right`, `Perched Top`, `Dangling Bottom`) with deterministic idle animations (`Hang & Swing`, `Peek & Bob`, `Playful Bounce`, `Gentle Float`, `Wiggle`, `Walk Across Edge`) that ride locked to the section in both live OBS and FFmpeg exports.
- **11 Floating / Side / Background Visual Element Types & Scrolling Backdrop FX**: `image`, `video`, `slideshow`, `text`, `icon`, `shape`, `pattern` (all 31 procedural Pattern Studio presets with full controls), `badge`, `counter`, `meter`, and `cutout` (SVG punchout mask). Supports direct stage drag/resize, directional scrolling (`Bottom to Top`, `Top to Bottom`, `Left to Right`, `Right to Left`, diagonals, seamless repeating tiles, orbital/floating/pendulum drift, Ken Burns), Enter/Exit transitions, **Block-Sync Anchoring** (so side media automatically shifts if earlier credits grow), and all 31 border styles + 17 border animations.
- **Background Music & Timed SFX Tracks**: Add dedicated **Music & SFX** audio tracks (`+ Music / SFX` in the Timeline or Outliner) using `.mp3`, `.wav`, `.m4a`, `.aac`, or `.oga` assets from StreamPulse's Asset Library. Features cached timeline waveform strips for visual beat/cue alignment, **Fit Credits to Song** (auto-matches sequence duration to the song length), **Block-Sync Anchoring** for timed SFX/stingers (keeps stinger duration locked to a specific credit card), volume, fade-in/fade-out, start-trim, playback rate, loop, live OBS audio playback, and deterministic **FFmpeg audio muxing** into MP4 (AAC), WebM (Opus), and ProRes 4444 (PCM) exports.
- **Non-Destructive Audio Editing**: Split at the playhead, trim source-aware edges, remove ranges with silence or explicit track-only ripple, and draw manual linear/hold volume points for dips and hard cuts. Original audio files are never modified.
- **Dual Timing Modes**: Switch seamlessly between **Constant Reading Speed (`px/s`)** and **Exact Target Duration (seconds)** (e.g., match a 2-minute music track to the exact frame).
- **Multi-Aspect Canvases & 6 Starter Themes**: `1080p`, `4K`, `720p`, `9:16 Vertical`, `2.39:1 CinemaScope`, `1:1 Square`, or `Custom` at `24 / 30 / 60 fps`, with 6 one-click cinema themes (*Hollywood Classic*, *Modern Minimal*, *Sci-Fi Neon*, *Broadcast Documentary*, *Gold Prestige*, *Clean Light Studio*).

---

## Global typography, text outline and shadow

Open **Style & Timing**. **Global Typography & Colors** controls both font families, sizes, weights, normal/italic styles, heading case and tracking. Expand **Global Text Outline & Shadow** for:

- **Text Outline:** enable it, choose width (0–12 output-canvas px) and a color including 8-digit opacity.
- **Text Shadow:** enable it, choose horizontal/vertical offsets (-100–100 px), blur (0–100 px) and an opacity-aware color. Zero blur makes a crisp offset shadow; zero offsets make a centered glow.

The effects apply to credit headings/body/subtitles, composite text/numbers/icons, and floating text/icon/badge/counter/meter/caption text. Images themselves and card/shape borders are unaffected. Preview scaling scales the output canvas; effects use output-canvas pixels rather than a composite element's reference font pixels. Both effects start disabled, preserving existing projects.

Selected blocks and text-bearing clips have **Text Outline & Shadow** overrides; composite cards label this **Card Text Outline & Shadow**, and individual layers expose **Element Text Outline & Shadow** under their **Style** tab. Choose **Custom Outline & Shadow** to start from the resolved inherited appearance, then edit or explicitly turn either effect off. Choose **Inherit** to remove the override. Each custom object replaces the complete inherited effect configuration; it is not a partial per-field merge. The inheritance order is **Global → Card → Element**. Old enabled shadow toggles retain their original look until explicitly replaced or reset to inheritance.

Use the shared **Var** button to bind effect settings, including colors and enable switches. Unlink restores the saved fallback. Native color wells preserve existing hex opacity; use the adjacent text field for exact `#RRGGBBAA`. Saved Cinema Themes include the effects and bindings. Save before OBS playback/export; the same glyph styling renders live, in the Studio, and in PNG/video exports. These are native CSS effects with no new animation or polling loop.

## Building a composite card

1. Choose **Add Credit Block → Composite Card**. Its starting label, currency total and thank-you text are separate elements. **Card Name** labels the outliner only; it is not broadcast.
2. In **Content**, select an element from the layer list or click it on the stage. Use **Add Element** for Text, Number / Currency, Logo / Image, Icon, or Shape / Panel. Choose an uploaded logo with **Choose Uploaded Image / Logo**, paste an image URL, or insert an image variable. Icons use the shared icon picker. Shape / Panel can also contain text.
3. Use the selected element's **Content / Layout / Style** tabs instead of scrolling through all settings. Content edits its name/text/logo/icon; Layout contains position, size, visibility, opacity and alignment; Style contains fonts, colors, backgrounds, borders, number formatting and text effects. The chosen tab and alignment target are remembered. Give each element its own font family (uploaded, Google, system or a Font variable), size/weight, opacity-aware color, spacing, padding and border. Text wraps and shrinks to fit by default; **Wrap at chosen font size** preserves size and permits overflow. Font size, padding and radius use reference pixels on the design canvas (1200 × 540 by default).
4. Select multiple elements with their selection checkboxes or Shift/Ctrl/Cmd-click in the layer list or on the stage. **Layout → Align & Distribute** aligns left/center/right/top/middle/bottom against the card canvas or the selected bounding rectangle. With at least three selected elements, distribute horizontally/vertically using equal edge gaps while retaining the outer endpoints. Drag a selected group to move it without changing relative offsets; a single selected element has a corner resize handle. These gestures pause the local preview and create one undo step; cancellation commits nothing. Variable-bound geometry must be unlinked first. Common Style changes apply to all selected elements, with **Mixed** values where they differ; bound settings cannot be overwritten by bulk edits. Edit individual content, number animation and text-effect overrides one element at a time. Duplicate/remove works on the selection. Drag grips to reorder layers; the last is on top. The scroll-bounded layer list supports 64 elements. Hidden layers are omitted from broadcast and text exports.
5. Click **Var** beside text, image URLs or settings. For a live dollar total, select a Number variable, expand **Number formatting**, choose two decimals, comma separators and `$` prefix, then insert. Each element owns its typed `variableBindings`; geometry bindings must be unlinked before dragging/resizing. The child **Element Number Animation & Formatting** section overrides the card's number settings, which otherwise inherit the project settings. An explicit disabled override keeps just that element static.
6. Expand **Card Layout & Canvas** for the internal card name, reference dimensions, **Card Width (10–100%)**, horizontal placement and timed-card top/center/bottom placement. Width/placement affect the complete card, including its outer styling, within the available credits/Auto-Reflow area; reduce width to leave horizontal room. Vertical placement is hidden in Continuous Crawl because the crawl controls its vertical position. **Card Timing & Transitions** is collapsed below the layer editor; the parent owns Card Hold and Enter/Exit transitions. The parent **Style** tab controls outer background/borders, padding, inherited font and text effects. Elements add no extra timeline segments or playback loops.
7. Edit text/image sources directly in **Content & Proofread**. Save before OBS playback or export. Undo/Redo, element/block duplication and project JSON import/export retain the complete composition. The OBS URL and existing Companion transport need no changes; existing Variables/Variable Set actions update the bound elements live. Unchanged sibling elements and media stay mounted. Video, PNG and SRT exports use the same resolved composition.

**Font sizing:** the selected reference-pixel size is retained whenever text fits the element's usable width/height after padding, including animated numbers and compact line heights. Shrink-to-fit only reduces text that exceeds that box; enlarging the box lets it return to the chosen size. For example, 200 reference px on a 1200-wide design renders as 100 output px when the card itself is 600 px wide, before Studio preview zoom. Use **Wrap at chosen font size** to retain that proportional size even when content overflows.

![Fictional composite credit card](images/credit-suite-composite.png)

## Cutting, splicing and manually ducking music

These controls affect audio clips belonging to this project, not Spotify, Apple Music, or unrelated OBS audio sources. There is no automatic ducking or microphone monitoring.

1. Add **Music / SFX**, choose an audio file from **Library**, and select its clip on the timeline. Use **Mix, Fades & Trim** for the clip's overall Volume, fades, source In-Point Trim, rate, loop and mute.
2. Move the playhead inside the clip and choose **Cuts & Splices → Split at Playhead**. Both pieces retain the correct song position, playback rate, original fades and volume automation; splitting does not restart the song or insert a new fade at the join.
3. To remove an internal passage, enter **Range In** and **Range Out** in seconds measured from this clip's start. **Mark In / Mark Out** copy the current playhead position. **Delete Range** leaves silence and keeps subsequent clips at their existing times. **Ripple Delete** removes the same time range across audio on this track and shifts the later audio left to close it. Other tracks, credit blocks and visuals stay put. Split or delete ranges must leave pieces at least **0.01 seconds** long.
4. Drag a clip's top label to reposition it or an edge handle to trim. Left trimming advances the source in-point according to playback rate; it does not merely move the clip and replay its original beginning. A cancelled trim changes nothing. Timing edits pause the local preview; each action/gesture creates one undo step.
5. Expand **Volume Points**, position the playhead, and choose **Add at Playhead**, or double-click the selected clip's yellow waveform envelope. Drag a point or enter its exact **Time** and **Gain %** in the inspector. Use **Linear** for gradual transitions and **Hold** to keep a level until the next point, then cut abruptly. Keyboard-focus a waveform point and use arrows (0.01 seconds / 1%); Delete removes that point, not the clip. Each clip supports up to 64 points.
6. For a manual dip, keep points at 100% before the dip, add a lower point where it should reach its reduced level, hold it through the passage, and add a final 100% point to restore the bed. Set a point to **0%** for silence. Gain is relative to the clip's overall Volume and is multiplied by its fades; a 50% point on a 70% clip produces 35% output before fades.
7. Drag separate clips together to splice them, leave a gap for silence, or overlap a fading-out clip with a fading-in clip for a manual crossfade. Existing fades remain attached to their original audio positions after cuts; **Reapply Fades to Clip Edges**, or changing Fade In/Out, intentionally anchors them to the new piece's edges. **Reset Points** removes automation without changing the source or master Volume.
8. Use **Undo / Redo**, then **Save**. Saved points, source trims and fade positions survive reloads and project JSON export/import. The same saved gain model runs in Studio, the live OBS Browser Source, and MP4/WebM/ProRes audio exports; enable **Include Audio Tracks** when exporting video. Companion's existing Play, Seek, Restart and Speed transport actions require no new buttons.

Cuts and ripple-shifted clips become **Absolute Timecode** clips so their edited timing is unambiguous. Unaffected block-synced clips retain their anchors. A locked track must be unlocked before cutting or editing points. The last edited range and the Volume Points panel's open state are remembered locally. Waveform surfaces and point counts are bounded; envelope editing adds no idle animation or polling loop.

![Fictional Credit Suite audio editing](images/credit-suite-audio.png)

---

## Placeholders, variable settings and animated numbers

1. Select a block or clip and click **Var** beside a text, media URL or setting. The standard StreamPulse placeholder picker includes project-wide variables, grouped variables, Variable Set fields, stream information, timers, goals and formatted values. The same picker is available beside text in **Content & Proofread**.
2. In text and URL fields, place the cursor or select existing text before inserting. For example, use `Thanks {{var.brand.sponsor}}`, `{{stream.title}}`, or `{{var.brand.logo}}` as an image URL. Logos, slideshow images, edge characters, background media, videos and audio URLs accept placeholders too. An empty value can use `{{var.brand.sponsor|Our Community}}`; existing compact font/color expressions such as `var:brand.accent|#38BDF8FF` remain supported. Grouped keys use their full `var.<group_slug>.<name>` path, not an unqualified alias.
3. For numbers, colors, fonts, checkboxes and choice settings, **Var** creates a binding while retaining the literal saved value as a fallback. The field shows its resolved value and binding; **Unlink** restores the saved fallback. This supports typography, dimensions, positions, opacity, borders, effects, timing, media playback and audio mix settings. Numeric values retain the normal bounds; use numeric variables rather than formatted strings such as `$50` for numeric settings. Boolean values accept `true/false`, `1/0`, `yes/no` and `on/off`. IDs, element types, data-source identities, row inclusion and volume-point arrays remain structural data, not variable settings.
4. Text, images, visual settings and positioning update live in Studio and OBS without restarting the roll or reloading the page. Unreferenced variable changes do no rendering work; unchanged media nodes are retained. Timing, canvas dimensions/FPS and audio/video playback settings are captured when a roll starts and retained through pause/resume. Audio clip URLs are captured too. **Restart**, or return to time zero before playing, to capture new playback values. Explicit OBS URL overrides take priority over corresponding saved bindings.
5. In **Style & Timing**, scroll the inspector to **Number Animation & Formatting** and expand it to enable the existing shared animated-number controls. Choose Smooth Count-Up, Odometer Roll, Split-Flap Flip, Pop/Bounce, Crossfade or Slot-Spin, duration, easing, direction, initial count-up, increase/decrease flash colors, scale bounce, automatic duration, decimal places and thousands separators. Blocks and visual clips have the same scrollable section below their content/style controls for local overrides; **Use Global Number Settings** restores inheritance. Animation applies to the primary numeric token in each text readout, preserving surrounding labels, currency symbols, signs and suffixes; clock text is not treated as a number.
6. To display dollars, click **Var** beside a text field, find a **Number** variable or Number-type Variable Set field, and expand **Number formatting** beneath its picker entry. Set **Decimal places** to **2**, **Separators** to **1,234.56**, and **Prefix** to **$**, then click **Insert formatted number**. **Suffix** can add text such as ` USD` or ` points`. For example, `{{var.total|number:2:comma:%24:}}` renders a numeric `1250` as `$1,250.00`, including the trailing `.00`. This works with animation disabled and does not change the stored numeric value; enable number animation separately to animate live changes. `%24` is the URL-encoded dollar prefix inside the shared number-format token, not part of the variable name.
7. Save the project. Bindings and number settings survive Undo/Redo, duplication and JSON import/export. Existing Companion **Variables** and **Variable Set** actions update these credits; the existing Credit Suite transport actions are unchanged. Video/still exports capture resolved values once and render final formatted numbers deterministically, without wall-clock digit animations. SRT and copied plain text use resolved content.

For a **Stacked Section**, choose **Columns: 2, 3 or 4** under Content to distribute one entry per resolved line across the grid. A text/template variable such as `{{var.people_group}}` can already contain real line breaks; no extra formatting is required. For a List variable, choose the picker's **Lines** format (`{{var.people_group|lines}}`) instead of the default comma-separated output. Column selection is saved independently of the content expression.

Unlink bound geometry before dragging a clip on the stage, and bound timing/source trims before timeline moves, trims or manual audio cuts. These gestures do not silently discard a binding.

---

## Live OBS Dynamic Overlay

Add a Browser Source in OBS pointing to:

```text
http://localhost:3000/overlays/credit-suite.html?project=cinematic-feature
```

### Supported URL Query Overrides
| Parameter | Values | Purpose |
| :--- | :--- | :--- |
| `project` | Project ID | Which Credit Suite project to load (defaults to active project) |
| `autoplay` | `1` \| `0` | Start rolling immediately on load |
| `loop` | `0` \| `1` | Loop seamlessly after finishing |
| `end` | `hold` \| `clear` \| `loop` | Behavior at sequence end |
| `bg` | `transparent` \| `solid` \| `chroma` | Override background fill |
| `chroma` | `#00FF00FF` | Chroma key background color when `bg=chroma` |
| `speed` | `0.25`–`4.0` | Playback speed multiplier |
| `preload` | `1` \| `0` | Preload audio into RAM Blobs and decode images/videos before starting frame 0 (default `1`) |
| `preloadTimeout` | `1500`–`60000` | Max milliseconds to wait for media preload before starting (default `15000`) |

---

## Frame-Accurate Video & Asset Exports

From the **Export** tab in Credit Suite Studio, StreamPulse renders deterministically frame-by-frame via headless Chromium and local FFmpeg (zero dropped frames):

- **MP4 (H.264 `yuv420p`)** — Universal opaque/gradient/pattern/video/chroma background export
- **WebM (VP9 `yuva420p`)** — True alpha transparency for OBS Studio and web
- **ProRes 4444 (`.mov`, `yuva444p10le`)** — Studio-grade true alpha transparency for DaVinci Resolve, Final Cut Pro, and Premiere Pro
- **PNG Frame Sequence (`.zip`)** — Lossless transparent frames
- **Full Tall Credits (`.png`)** & **Individual Section PNGs (`.zip`)** — High-res static plates
- **SRT Subtitles (`.srt`)** & **Plain Text Copy** — Exact timeline-synced captions

---

## Bitfocus Companion & Operator Mode Triggers

All transport triggers support both `GET` and `POST`:

- `GET /api/credit-suite/status` — Poll active project, playing state, timecode, duration, and jump markers
- `GET /api/credit-suite/play?project=ID`
- `GET /api/credit-suite/pause?project=ID`
- `GET /api/credit-suite/toggle?project=ID`
- `GET /api/credit-suite/restart?project=ID`
- `GET /api/credit-suite/stop?project=ID`
- `GET /api/credit-suite/seek?project=ID&t=12.5`
- `GET /api/credit-suite/jump?project=ID&marker=Cast`
- `GET /api/credit-suite/speed?project=ID&rate=1.25`

You can also add the **Credit Suite Transport** card directly to your Operator Mode Live Board (`/operator.html`).
