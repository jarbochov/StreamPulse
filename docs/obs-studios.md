# OBS Studios: Borders, Patterns & Layout

StreamPulse includes three dedicated GPU-accelerated studios built directly around **OBS Studio** (`Tools → OBS Studios`). Together they replace brittle manual shader tweaking, mismatched browser-source frames, and hand-nudged scene transforms with live-synced, reusable presets driven by native OBS Lua scripts and OBS WebSocket v5.

> [!NOTE]
> All three studios connect to OBS through the shared OBS WebSocket v5 setup under **System → Config → Connection & Security → OBS Connection**. You can enable or hide each studio independently under **System → Config → Modules & Services → OBS Studio Integrations**.

<div class="doc-gallery doc-gallery--2">
  <figure>
    <img src="images/obs-borders-studio.png" alt="OBS Border Studio showing dual rings, palettes, and live GPU border preview">
    <figcaption><strong>OBS Border Studio</strong>Design dual-ring GPU borders, Icon Borders, 3D bevels, and 4-mode drop shadows.</figcaption>
  </figure>
  <figure>
    <img src="images/obs-patterns-studio.png" alt="OBS Pattern Studio showing procedural pattern controls and live GPU canvas preview">
    <figcaption><strong>OBS Pattern Studio</strong>Build native OBS GPU procedural backgrounds and Pattern Tile wallpapers.</figcaption>
  </figure>
  <figure>
    <img src="images/obs-layout-studio.png" alt="OBS Layout and Aspect Studio showing fictional scene sources on a 1920x1080 bounding-box canvas">
    <figcaption><strong>OBS Layout &amp; Aspect Studio</strong>Arrange scene bounding boxes, morph aspect ratios, and animate Saved Layouts.</figcaption>
  </figure>
</div>

---

## 1. OBS Border Studio (`/tools/obs-borders.html`)

**OBS Border Studio** generates a single-pass, Metal- and OpenGL-compatible OBS Lua effect filter (`data/obs-borders/streampulse-borders.lua`) that draws crisp, hardware-accelerated borders around any camera, gameplay capture, or browser source without cropping your video.

- **Module toggle**: Enabled by default (`obs_borders_enabled`).
- **One-time OBS setup**: Load `data/obs-borders/streampulse-borders.lua` in OBS under **Tools → Scripts**, then attach the **StreamPulse Border** filter directly from the studio via OBS WebSocket (or manually on any source). Profile edits hot-reload live via `data/obs-borders/manifest.json`.
- **4-tab Hybrid Inspector**: Organized into **Shape & Fit**, **Border Layers**, **Shadow & FX**, and **Standby Fill**, with Preview Backdrop chips (*Checker*, *Light*, *Dark*), preview clock Pause/Restart, and live Synced status indicators.
- **31 Border Styles & Dual Rings**: Combine an independent **Inner** and **Outer** border ring with 31 procedural styles across Standard (`solid`, `dashed`, `dotted`, `double`), 3D Bevel (`groove`, `ridge`, `inset`, `outset` with 45° mitered bevels), Broadcast & Tech HUD (`neon-tube`, `double-ring`, `corner-brackets`, `tech-hud`, `chamfer`, `notched`, `crosshair`, `viewfinder-ticks`, `circuit-trace`, `segmented-bars`), and Stylized & Decorative (`hazard`, `chevron-track`, `scallop-stamp`, `ornate-filigree`, `pixel-arcade`, `film-sprocket`, `marquee-bulbs`, `art-deco`, `rivet-plate`, `braid-weave`, `zigzag`, `sine-wave`, `sketch-ink`), plus independent per-corner radii.
- **Shared Color Palettes**: Drive solid colors, 2–8 stop linear or perimeter gradients (Smooth or Stepped), and animated color flows from the centralized **Shared Color Palettes Library** (`/api/palettes`), shared across Custom Overlay Studio and OBS Pattern Studio.
- **Icon Borders**: Decorate corners or full perimeters using Font Awesome icons and Asset Library images with drag-and-drop icon ordering, clickable Corner/Edge role pills, Pinned Corners and Scrolling Edges modes, per-asset Monochrome & Contrast toggles, an independent 8-stop icon palette, 7 GPU blend modes (including Punchout), and dedicated Icon Motion.
- **Transform Auto-Align**: True outset canvas expansion grows the border outside your source frame so video edges stay untouched. Enable **OBS Transform Auto-Align** (`Pin Outer Border Edge` or `Pin Inner Content Box`) so changing border thickness, padding, or glow automatically compensates the OBS scene item transform without shifting your layout on screen.
- **4-Mode Drop Shadow & Outer Glow**: Layer an independent **Drop Shadow** (*Soft Drop*, *Hard Offset*, *Layered Elevation*, or *Inner Shadow* with Multiply blend) alongside configurable outer or inner glow.
- **17 GPU Animations**: Apply 60fps single-pass shader animations across Beams & Energy (`rotating`, `dual-beam`, `corner-sparks`, `laser-scan`, `shimmer-glint`, `plasma`, `glitch-split`), Glow & Pulse (`radial`, `pulsing`, `heartbeat`, `neon-flicker`, `strobe-flash`, `sparkle-twinkle`), and Color & Perimeter (`palette-flow`, `gradient`, `rainbow`, `marching`).
- **Standby Fill, Scene Rules & Variable Settings**: Switch any bordered source to a placeholder fill (*Person Silhouette*, *Solid*, *Gradient*, or *TV Static*) when a camera or guest feed goes offline, map per-scene Include/Exclude overrides or import offline OBS Scene Collection JSON, bind colors and sizes to live **Variable Settings** (`{}`), and trigger profile changes or standby toggles from **Bitfocus Companion** (`/api/obs-borders/activate`, `/api/obs-borders/standby`).

---

## 2. OBS Pattern Studio (`/tools/obs-patterns.html`)

**OBS Pattern Studio** powers a native, GPU-rendered OBS Lua video source (`data/obs-patterns/streampulse-patterns.lua` / **StreamPulse Pattern Background**) so animated backgrounds run straight on the OBS graphics pipeline instead of a heavy full-screen browser source.

- **Module toggle**: Enabled by default (`obs_patterns_enabled`).
- **One-time OBS setup**: Load `data/obs-patterns/streampulse-patterns.lua` in OBS under **Tools → Scripts**, then create or assign **StreamPulse Pattern Background** inputs directly into any OBS scene from the studio.
- **4-tab Hybrid Inspector**: Switch cleanly between **Setup & Canvas**, **Pattern / Tile Layout**, **Motion & Color**, and **FX & Filters**, with live WebGL preview, canvas gradients (*Solid*, *Linear*, *Radial*, *Conic*, or *Transparent Cutout*), and preview clock Pause/Restart controls.
- **31 Procedural Patterns & 22 Palettes**: Shares the exact same catalog as Custom Overlay Studio and Promo Creator — 31 geometric, organic, particle, and seasonal patterns paired with 22 curated palettes plus custom multi-stop palettes from the **Shared Color Palettes Library**. Configure fill style (*Translucent Tint*, *Solid Color*, *Wireframe Outlines*), density, spacing, line width, element spin, color layout, and in-place or canvas motion.
- **Pattern Tiles**: Build repeating wallpaper mosaics from 1 to 4 uploaded images or icons with Grid, Brick, Stagger, Alternating, and Checkerboard layouts, 4-Way Mirror and Radial Kaleidoscope symmetry, 10 motion and track modes, PNG stamp rasterization, and mutually exclusive **Master Tint & Hue Shift** vs **Palette Set & Gradients** (*Per-Tile* or *Smooth Gradient* placement with Multiply Tint or Luminance Recolor blending).
- **Single-Pass GPU Filters**: Apply real-time Brightness, Contrast, Saturation, Grayscale, Hue Shift, Blur, Duotone, Tint, and animated Film Grain — or pick from built-in filter presets like *Soft Frosted Backdrop*, *Moody Dim*, *Vibrant Neon Pop*, *Retro Noir + Film Grain*, and *Cyber Duotone*.
- **Variable Settings & Companion Control**: Bind colors and parameters with `{}` Variable Settings tokens, manage per-source or per-scene profile assignments, and switch active pattern profiles live from **Bitfocus Companion** (`/api/obs-patterns/activate`).

---

## 3. OBS Layout & Aspect Studio (`/tools/obs-layout.html`)

### Independent source states

Use **Scene Layouts** for a coordinated arrangement and **Source States** for one scene item, such as Webcam → Corner / Large / Hidden. The A/B motion designer previews transitions; it does not limit the number of saved states.

1. Connect OBS globally in System Config and enable the Layout module. In OBS, crop a camera or nested scene as desired, then **Sync Live OBS**.
2. Select the item in **Layers**, then open the adjacent **States** tab (or the compact **Source states** shortcut in the inspector). The default **Selected source** scope shows saved appearances for that scene-item instance; **All sources** opens the complete library.
3. Choose **Save state** to open the inline state inspector. Name it under **State details & captured properties**, choose transform/native crop/visibility masks, and save. Save Corner and Large separately; a visibility-only Hidden state need not move anything.
4. Choose **Motion** beside a saved state. Pick **From (preview)** and **To (saved state)**, or compare the current staged pose with a saved state. The same visual path layer used by scene layouts shows A/B ghost poses and draggable bend handles. Move states support duration, easing, direct/arc/S-curve/elbow paths and up to six custom waypoints. Drag the curve to add a bend; drag numbered handles to adjust it; double-click, right-click or press Delete to remove a handle. Arrow keys move a focused handle by one pixel (Shift: ten). **Advanced coordinates** exposes OBS-anchor coordinates and drag-grip ordering.
5. Use **Play**, **Pause**, **Restart** and the timeline scrubber above the stage to preview while editing. **Swap From / To** changes which saved state is being edited; unsaved edits require confirmation before they can be discarded. Save changes, then explicitly **Apply to OBS**. Previewing and saving never apply to OBS, even with Live Sync enabled. The preview's From selection is not part of the saved trigger: Apply always starts from the actual live item.
6. In Companion, select **OBS Studio: Apply source state**, **Cycle source state**, or **Toggle source states**. Choose entries by scene/source/item ID. Add **Source state active** feedback for live OBS matching, not just last-button feedback.

**Item-local Fade:** Choose **Fade** to fade this item out, change its pose while fully hidden, then fade it back in. Showing or hiding uses the corresponding one-way fade. Move follows its path; Cut is instantaneous. Fade deliberately does not use a shared source opacity filter or restructure your OBS scene. For live Fade, download the current script from the inspector's helper warning (or the Setup tab), replace the existing `streampulse-aspect.lua` on disk and reload it in **OBS → Tools → Scripts**, then choose **Check helper**. OBS must be able to access this StreamPulse installation's shared data folder. Move/Cut and local previews do not require this helper. The inspector reports helper readiness; live Fade fails instead of silently falling back when it cannot be acknowledged.

Fade temporarily installs native item transitions and restores the original Show/Hide configuration afterward. If restoration cannot be confirmed after interruption or restart, StreamPulse blocks further state writes to that item instead of risking another mutation. Reload the helper and verify the item's original Show/Hide transitions before retrying; unrelated items remain usable.

The UI distinguishes observed **Active**, **Modified**, **Transitioning**, and **Unavailable** states. Use **Sync Live OBS** after external edits; unavailable states can be rebound explicitly from their menu under **All sources**. State order determines cycling and is changed by dragging the grip. Layer grips separately change the live OBS stacking order, with the top row drawn in front; neither list uses reorder arrow buttons. Secondary explanations live under **About source states**, not in the inspector.

States are scene-scoped and target instances by ID; sharing a source name does not share state. Nested scenes are treated as scene items; edit a nested scene's own contents by selecting that scene. Group children use group-local coordinates through the API. Aspect and legacy scene-layout opacity filters belong to the underlying source and remain shared across instances. Independent states use native scene-item crop/visibility and item-local Fade instead; existing source filters still affect their rendered output. Applying Aspect to a natively cropped item requires explicit permission to replace its crop.

Source state data is backed up in `data/obs-layout.json`. See the in-app API reference or [API reference](api-reference.md#independent-source-states) for masks, responses, repair, and trigger examples.

**OBS Layout & Aspect Studio** is an opt-in visual scene layout editor and real-time GPU aspect ratio controller for rearranging OBS scenes and smoothly morphing cameras or gameplay sources between aspect ratios during a live broadcast.

> [!NOTE]
> **Opt-In Module**: OBS Layout & Aspect Studio is disabled by default. Enable **OBS Layout & Aspect Studio** under **System → Config → Modules & Services → OBS Studio Integrations** (`obs_layout_enabled: true`), then open **Tools → OBS Studios → OBS Layout & Aspect Studio**.

- **Visual Scene Bounding-Box Editor**: Inspect any connected OBS scene on an interactive canvas with live-synced drag, resize, arrow-key nudging, layer visibility/lock toggles, magnetic edge and center snapping, outer **StreamPulse Border** reach guides, and an optional on-demand scene screenshot backdrop.
- **Live Sync**: Enable **Live Sync**, select a layer, then drag/resize it or edit its inspector fields. Updates are serialized per item and coalesced to the newest pose so slower OBS responses cannot cancel every drag update. Releasing the pointer sends the final pose; a successful sync is reported below the stage. Errors remain visible and keep the edit staged for retry. With Live Sync off, pose edits stay staged until **Apply to OBS**. Motion-path playback and scrubbing remain local-only regardless of this setting.
- **GPU Aspect Ratio Morphing (`streampulse-aspect.lua`)**: Load `data/obs-layout/streampulse-aspect.lua` in OBS under **Tools → Scripts** to attach the **StreamPulse Aspect** filter upstream of **StreamPulse Border** (so borders always wrap the newly cropped shape cleanly). Morph sources smoothly between `native`, `16:9`, `4:3`, `1:1`, `4:5`, `9:16`, `21:9`, or custom ratios with live **Pan X / Pan Y** framing and **Zoom**. If the Lua filter is not attached, StreamPulse gracefully falls back to native OBS scene-item crop values.
- **9-Point Anchor Pinning & Resize Modes**: Choose which edge or corner stays locked on screen (`top-left`, `top-center`, `top-right`, `middle-left`, `center`, `middle-right`, `bottom-left`, `bottom-center`, `bottom-right`) together with Resize Modes (`Lock Width`, `Lock Height`, `Fit Slot`, `Keep Area`) so changing a webcam from `16:9` to `1:1` or `9:16` stays aligned to your HUD.
- **Multi-Waypoint Motion Paths & Item Transitions**: Animate scene changes using direct, curved, elbow, or custom multi-waypoint motion paths with configurable duration, delay, easing, and transition styles (`move`, `fade`, `move-fade`, `cut`), plus per-layer native OBS Show/Hide transitions (`fade_transition`, `slide_transition`, `swipe_transition`, `wipe_transition`, `fade_to_color_transition`, `cut_transition`) and automatic reverse-return trajectories when switching back to a previous layout.
- **Saved Layouts & Companion Triggers**: Save multi-element **Scene Layout Presets** per OBS scene and trigger smooth layout morphs (`/api/obs-layout/layouts/apply?id=<layout-id>`) or single-source aspect ratio changes and cycles (`/api/obs-layout/aspect?source=Webcam&ratio=1:1` or `?source=Webcam&action=cycle`) directly from **Bitfocus Companion**.

---

Explore more [StreamPulse features](features.md) or [Bitfocus Companion controls](companion.md). Already installed? Open **Docs** and **API Reference** from the app navigation for every endpoint and query parameter.
