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

### Layout entrances and exits

Keep sources in their intended on-canvas positions. In the selected layer's **Motion → Show / Hide Animation** controls, choose **Independent for a specific layout** and pick the saved layout:

- **Slide within source (OBS)** is OBS's native reveal/conceal effect, relative to the source bounds.
- **Slide from canvas edge** moves the whole item in from outside the broadcast frame to its saved pose.
- **Slide to canvas edge** moves the whole item out, hides it, then restores its saved pose while hidden.

Choose Show/Hide direction, duration (0–3000ms) and, for canvas-edge slides, easing. **Preview show locally / Preview hide locally** runs only in the stage; **Exit preview** or Escape restores the normal stage without touching OBS. **Save to layout** saves the selected instance's animation, not a shared scene rule, and does not change live OBS. Updating layout positions preserves these saved animation settings.

For example, save layout A with the camera hidden and layout B with it visible in the lower-right corner. Give B **Show: Slide from canvas edge → From Right**, 500ms, Ease out. Apply A, then B: the camera enters from outside the right edge. Give A a Hide animation to control the exit when returning. Applying a layout that keeps the item visible uses its normal movement settings, not another entrance. Canvas-edge timing is independent of the overall layout movement duration and Companion's movement-duration override.

The **StreamPulse layer eye** also uses the saved canvas-edge Show/Hide rules from the layout selected in Motion's **Save To Layout** field. Unlike applying the whole layout, the eye preserves the item's current position and changes only visibility. **None** on either side remains instant. Missing helpers display an error and restore the eye instead of silently skipping the animation. OBS's own eye is not intercepted.

Live canvas-edge animations require the current **streampulse-aspect.lua**: download it from the inspector, replace/reload the existing script in **OBS → Tools → Scripts**, then choose **Check helper**. Missing/outdated helpers reject the operation rather than silently substituting an effect. OBS computes the actual rotated/cropped/flipped bounds and current canvas resolution. Temporary native transition overrides are restored afterward; interrupted slides leave the actual in-flight pose for the next command. No source-level fade filters or extra sources are created. Only active animations run the native timer.

Canvas-edge slides currently target **top-level scene items**, including groups or nested scenes as whole items. Animate a group itself rather than a child inside it; select a nested scene to animate its own top-level contents. Existing native Show/Hide effects remain available for other targets and shared scene rules. The two effects can be mixed, for example canvas-edge Show and native Fade Hide.

### Independent source states

Use **Scene Layouts** for a coordinated arrangement and **Source States** for one scene item, such as Webcam → Corner / Large / Hidden. The A/B motion designer previews transitions; it does not limit the number of saved states.

1. Connect OBS globally in System Config and enable the Layout module. In OBS, crop a camera or nested scene as desired, then **Sync Live OBS**.
2. Select the item in **Layers**, then open the adjacent **States** tab (or the compact **Source states** shortcut in the inspector). The **This source / All scene sources** buttons show either that scene-item instance or every source in the selected scene. Both scopes stay within that scene; changing scenes replaces the visible states, including when item IDs and source names are identical.
3. Choose **New state**, name it in the left list, then **Create state**. This immediately saves the captured stage pose without changing OBS and opens its editor on the right. Drag/resize its target or use X/Y/Width/Height. **Live Sync on** sends deliberate pose edits to OBS immediately; off keeps them local. An **Unsaved changes** badge and **Save changes** button distinguish editing from creation. Save changes explicitly to update the stored definition; Apply does not save edits.
4. Click a state name to apply its saved definition to OBS. Use its separate **pencil** to edit without applying it; another saved-state click does not discard unsaved inspector edits. **Pose** contains the target geometry, visibility and captured-property masks. Hidden targets remain editable as dimmed, dashed local ghosts. **Animation** configures the **default entrance** into the selected state: Move, Fade or Cut. Move supports duration, easing, direct/arc/S-curve/elbow paths and six waypoints. Irrelevant controls are hidden.
5. To give one journey a different animation, expand **Specific transitions**, select an origin and choose **Add**. For example, Lower Left → Upper Right can use a curved 700ms Move while Upper Right's default entrance remains a 450ms Move. The heading identifies the journey being edited. **Default entrance** returns to the general animation; removing an override restores that default for its journey. Save changes explicitly. The reverse journey is independent, not automatically mirrored.
6. Choose **Edit path** for A/B ghosts and bend handles. Drag the curve to add a bend; drag numbered handles to adjust it; double-click, right-click or press Delete to remove a handle. Arrow keys move a focused handle by one pixel (Shift: ten). **Advanced coordinates** exposes OBS-anchor coordinates and drag-grip ordering. **Preview motion** opens the local transport: Play/Pause, Restart, Preview from and scrubbing. A specific transition fixes its preview origin; the default entrance can be previewed from the current OBS pose or any saved pose. Changing that preview selection never creates a transition rule.
7. The inspector footer's **Apply to OBS** sends the visible state; **Apply draft to OBS** includes unsaved edits without saving them. State-name buttons always apply saved definitions instead. Actual OBS geometry uniquely matching an origin selects its specific transition; an unmatched/ambiguous pose or an interrupted animation uses the destination default. Motion always starts from the actual current pose, never the preview selection. Other sources continue independently; clicking another state can retarget an in-flight transition. With Live Sync off, Confirm Apply controls confirmation; Cancel sends nothing. Live Sync on bypasses confirmation. Scene drafts remain separate: applying a state displays its acknowledged pose without discarding staged scene edits; return to Layers to resume those edits.
8. In Companion, select **OBS Studio: Apply source state**, **Cycle source state**, or **Toggle source states**. The **Animation** option defaults to **Auto (matching route or default)**; choose **Default entrance only** to bypass specific rules. Existing buttons retain automatic behavior. Add **Source state active** feedback for observed OBS matching, not just last-button feedback.

**Exit preview** (or Escape) dismisses the local-only view without discarding unsaved edits. Return to **Pose** to edit the target; after Apply, **Edit target pose** resumes editing. Successful Apply exits preview and displays the acknowledged OBS pose. Switching tabs pauses playback and preserves edits. Playback, scrubbing, path editing and rule configuration never send OBS writes, even with Live Sync on. Discarding edits does not revert deliberate pose changes already sent to OBS.

**Item-local Fade:** Choose **Fade** to fade this item out, change its pose while fully hidden, then fade it back in. Showing or hiding uses the corresponding one-way fade. Move follows its path; Cut is instantaneous. Fade deliberately does not use a shared source opacity filter or restructure your OBS scene. For live Fade, download the current script from the inspector's helper warning (or the Setup tab), replace the existing `streampulse-aspect.lua` on disk and reload it in **OBS → Tools → Scripts**, then choose **Check helper**. OBS must be able to access this StreamPulse installation's shared data folder. Move/Cut and local previews do not require this helper. The inspector reports helper readiness; live Fade fails instead of silently falling back when it cannot be acknowledged.

Fade temporarily installs native item transitions and restores the original Show/Hide configuration afterward. If restoration cannot be confirmed after interruption or restart, StreamPulse blocks further state writes to that item instead of risking another mutation. Reload the helper and verify the item's original Show/Hide transitions before retrying; unrelated items remain usable.

The compact list marks observed matches with a green dot; selection uses an accent outline. Unavailable targets have a warning with the reason. The status API retains **active**, **modified**, **transitioning** and **unavailable** detail. Use **Sync Live OBS** after external edits; unavailable states can be rebound explicitly from their menu under **All scene sources**. Deleting/rebinding an origin removes incompatible transition rules. State order determines cycling and is changed by dragging its grip. Layer grips separately change live stacking order; neither list uses reorder arrow buttons. **How states work** contains secondary help. Layers, States, Layouts and History share the same stage sizing and position. On narrow screens their browser stays above the stage in a bounded, scrollable panel rather than moving when tabs change. Pose/Animation preference and state search/scope are remembered.

**Preview-only layer focus:** In Layers, use a row's **monitor** icon to hide its local stage box and guides without changing OBS. **Focus selected** hides other local boxes; toggle another monitor to add it back. **Show selected** recovers a hidden selection and **Show all** resets the view. These preferences are browser-local and remembered separately per scene, including with Live Sync enabled. The separate **eye** remains the OBS visibility control. The Backdrop is a flattened OBS screenshot: preview hiding does not remove source pixels from that image. Turn Backdrop off for an uncluttered geometry-only view.

**Editing safely:** The toolbar explicitly shows **Staged** or **Live Sync**. Staged mode retains changes for review before Apply and shows a persistent modified-source bar; **Sync Live OBS** asks before replacing staged work with a fresh live snapshot. Confirm Apply is hidden while Live Sync is on because live edits apply immediately. View controls remain browser-local. On tablet and mobile, the stage takes priority and the Layer Browser and Inspector can collapse independently.

**Canvas edge distances:** Enable **Distances** in the compact toolbar above the canvas, then select a source. Its 12px control labels and compact checkboxes keep desktop controls together; the toolbar wraps on smaller screens. Four dimension lines show **Left / Top / Right / Bottom** clearance in canvas pixels, not scaled preview pixels. Measurements follow the displayed source box through drag/resize, layout previews and Source State previews, accounting for its crop, size and rotated bounding box. Negative amber values mean that edge extends outside the canvas; zero is flush. These are source-box measurements, not separate green Border-filter outlines. Hiding the selected source locally hides its measurements. The toggle is remembered in this browser, creates no OBS changes or Companion state, and uses no animation loop while idle.

**Whole-pixel editing:** Manual layer moves, arrow-key nudges, Quick Align and Source State pose moves snap to whole canvas pixels, regardless of preview zoom and even with **Snap** disabled. Dragged resize edges and numeric X/Y/Width/Height edits use the same pixel grid; rotation remains independent. Moving does not resize the source. Existing saved poses are not rounded on load, capture, Apply or playback; animations retain smooth subpixel interpolation. Rotated bounding-box distances and OBS center/right/bottom anchor coordinates can still be fractional even when the edited source-box edges are pixel-aligned.

**Source State pose editing:** A state's target can be edited directly with X/Y/Width/Height, rotation and four native crop edges. **Capture current stage pose** copies the selected layer's complete transform—including alignment, bounds and advanced fields—into the unsaved state definition without applying it to OBS. Save changes updates the definition; Apply to OBS applies the visible draft; Apply draft remains separate from Save. Active, Modified, Transitioning and Unavailable status are shown in the state browser. Delete and Rebind confirmations call out any specific transition overrides that will be removed.

**Show / Hide scope:** **Shared across all layouts (scene)** stores an OBS-native source rule for that scene. **Independent for a specific layout** can use layout-owned native or whole-canvas movement. When switching a canvas-edge rule to Shared, the canvas-edge Show/Hide sides explicitly reset to None because OBS-native scene rules cannot move an item beyond the broadcast canvas; other native settings are retained.

States are scene-scoped and target instances by ID; sharing a source name does not share state. Nested scenes are treated as scene items; edit a nested scene's own contents by selecting that scene. Group children use group-local coordinates through the API. Aspect and legacy scene-layout opacity filters belong to the underlying source and remain shared across instances. Independent states use native scene-item crop/visibility and item-local Fade instead; existing source filters still affect their rendered output. Applying Aspect to a natively cropped item requires explicit permission to replace its crop.

Source state data is backed up in `data/obs-layout.json`. See the in-app API reference or [API reference](api-reference.md#independent-source-states) for masks, responses, repair, and trigger examples.

**OBS Layout & Aspect Studio** is an opt-in visual scene layout editor and real-time GPU aspect ratio controller for rearranging OBS scenes and smoothly morphing cameras or gameplay sources between aspect ratios during a live broadcast.

> [!NOTE]
> **Opt-In Module**: OBS Layout & Aspect Studio is disabled by default. Enable **OBS Layout & Aspect Studio** under **System → Config → Modules & Services → OBS Studio Integrations** (`obs_layout_enabled: true`), then open **Tools → OBS Studios → OBS Layout & Aspect Studio**.

- **Visual Scene Bounding-Box Editor**: Inspect any connected OBS scene on an interactive canvas with live-synced drag, resize, arrow-key nudging, layer visibility/lock toggles, magnetic edge and center snapping, outer **StreamPulse Border** reach guides, and an optional on-demand scene screenshot backdrop.
- **Live Sync**: Enable **Live Sync**, select a layer, then drag/resize it or edit its inspector fields. Updates are serialized per item and coalesced to the newest pose so slower OBS responses cannot cancel every drag update. Releasing the pointer sends the final pose; a successful sync is reported below the stage. Errors remain visible and keep the edit staged for retry. With Live Sync off, pose edits stay staged until **Apply to OBS**. Motion-path playback and scrubbing remain local-only regardless of this setting.
- **Confirm Apply**: With Live Sync off, this controls confirmation for explicit Apply actions. Live Sync on bypasses confirmation and disables this checkbox. The modal freezes the reviewed target/pose, blocks background editing, and supports Cancel/Escape without writing to OBS. Only acknowledged staged changes are cleared; failed items remain staged with their error for retry. Undo/Redo/Revert also respect Live Sync-off staging.
- **GPU Aspect Ratio Morphing (`streampulse-aspect.lua`)**: Load `data/obs-layout/streampulse-aspect.lua` in OBS under **Tools → Scripts** to attach the **StreamPulse Aspect** filter upstream of **StreamPulse Border** (so borders always wrap the newly cropped shape cleanly). Morph sources smoothly between `native`, `16:9`, `4:3`, `1:1`, `4:5`, `9:16`, `21:9`, or custom ratios with live **Pan X / Pan Y** framing and **Zoom**. If the Lua filter is not attached, StreamPulse gracefully falls back to native OBS scene-item crop values.
- **9-Point Anchor Pinning & Resize Modes**: Choose which edge or corner stays locked on screen (`top-left`, `top-center`, `top-right`, `middle-left`, `center`, `middle-right`, `bottom-left`, `bottom-center`, `bottom-right`) together with Resize Modes (`Lock Width`, `Lock Height`, `Fit Slot`, `Keep Area`) so changing a webcam from `16:9` to `1:1` or `9:16` stays aligned to your HUD.
- **Multi-Waypoint Motion Paths & Item Transitions**: Animate scene changes using direct, curved, elbow, or custom multi-waypoint motion paths with configurable duration, delay, easing, and transition styles (`move`, `fade`, `move-fade`, `cut`), plus per-layer native OBS Show/Hide transitions (`fade_transition`, `slide_transition`, `swipe_transition`, `wipe_transition`, `fade_to_color_transition`, `cut_transition`) and automatic reverse-return trajectories when switching back to a previous layout.
- **Saved Layouts & Companion Triggers**: Save multi-element **Scene Layout Presets** per OBS scene and trigger smooth layout morphs (`/api/obs-layout/layouts/apply?id=<layout-id>`) or single-source aspect ratio changes and cycles (`/api/obs-layout/aspect?source=Webcam&ratio=1:1` or `?source=Webcam&action=cycle`) directly from **Bitfocus Companion**.

---

Explore more [StreamPulse features](features.md) or [Bitfocus Companion controls](companion.md). Already installed? Open **Docs** and **API Reference** from the app navigation for every endpoint and query parameter.
