# Credit Suite Presentation Mode

**Status: implemented on `feat/credit-suite-presentation` for local user testing. Final regression testing, commits and publication are pending user feedback.**

## Recommended direction

Add **Presentation / Graphics** alongside **Scrolling Credits**, not another studio. Reuse Credit Suite's composite cards, variables, fonts, text effects, media/audio, stage editor and export infrastructure. A presentation is an ordered deck of cues: a cue is one existing block, normally a Composite Card when several independently styled items belong on screen together. Each cue has its own item timeline: elements can appear, animate and leave independently, without advancing to another slide.

Examples: an opening slide, a speaker introduction held until the operator advances, a sponsor graphic shown for 10 seconds, and a closing card. No continuous crawl is required. Existing credits projects and their current playback remain unchanged.

## Operator workflow

1. Choose the **Scrolling Credits** or **Presentation / Graphics** library tab; each filters the project picker and remembers its selected project. New creates in that library. The visible **Make Presentation Copy** action preserves existing credits. Preview and confirm timing/media mappings before saving the copy.
2. Build each cue with existing blocks/composite elements. A thumbnail deck supports grip-based ordering, descriptive names, disabled cues and the familiar inspector.
3. Each cue chooses **Hold Until Next** or **Auto After N Seconds**. Manual hold is the default; mixed manual/timed cues are supported.
4. Selecting a cue shows its all-items editing pose locally. **Play Slide** starts its transition/entrances; Pause/Play resumes, while Restart/Replay Slide reset builds. The docked item timeline offers ruler scrubbing, moving playheads, draggable entrance starts/durations and visible interval/order/build-group stagger controls. It scrolls independently and precedes the inspector on mobile. **Edit Layout** returns to the all-items pose. None of these local controls changes OBS. **Take Selected** in the separate **Live Output / OBS** strip captures the previewed cue on air; its summary shows Current, Next, elapsed time, manual-hold status or remaining time.
5. On-air controls: **Next Slide**, **Previous Slide**, **Next Build**, **Previous Build**, **Take Selected**, **Restart Cue**, **Pause/Resume** and **Stop/Clear**. A build reveals or animates a group inside the current slide; it never silently takes another slide. Disable Next Build when no build remains. Previous Build restores the previous build checkpoint rather than reversing audio/video. The first Take starts the deck. Keyboard activation uses normal focused controls; this is not a new global-hotkey/macro system.
6. On the final cue, follow explicit End Behavior: Hold, Clear or Loop. Stop/Clear always clears output immediately, cancels pending transitions and stops project audio.

Workspace refinement: a draggable preview/timeline divider, keyboard resizing and double-click reset; persistent 100–800% timeline zoom with Fit, adaptive ruler ticks and pinned item names. The preview auto-fits available space without modifying saved geometry or live output. Responsive stacked layouts place the resize handle below the timeline. Laptop layouts consolidate toolbars, narrow sidebars and offer persistent Slides/Inspector visibility toggles; secondary local controls live under View & Playback.

## Per-slide item timelines and staggered builds

- **Two levels of choreography:** whole-slide transitions and independent item tracks. A composite logo, heading, number, image or panel can each have an entrance, optional motion/emphasis and an exit, without duplicating slides. Cue-anchored video/audio clips use the same build timing; media starts at its item's trigger while preserving configured source trims, rate and fades.
- **Effect catalog:** Cut/Appear, Fade/Crossfade, directional Slide, Swipe and Wipe, plus editable motion paths. Slide translates the item; Wipe reveals stationary content with a mask; Swipe combines movement and reveal. Reuse other supported effects such as scale/pop where appropriate; every offered option must have a distinct, tested renderer, not an alias or placeholder.
- **Timing controls:** per-effect delay, duration, easing, direction and start/end pose. Support **With Previous**, **After Previous**, explicit cue-local offsets and **On Next Build**. Drag grips reorder tracks/build groups; a compact timeline edits timing without turning the inspector into a wall of controls.
- **Stagger groups:** select items and apply an interval and order, retaining individual duration/easing overrides. Example: logo enters at 0 seconds, heading at 0.25, amount at 0.5 and supporting text at 0.75. Display the resulting start/end times; grouping does not flatten independent styling or variable bindings.
- **Successive manual reveals:** One Item per Click assigns consecutive groups in forward/reverse order, keeping earlier items visible. Timed Stagger and Together on Click remain distinct options. Automatic slides require explicit confirmation before switching to a manual hold; setup is one undoable operation. Local Next Build and its back-build icon rehearse without touching program; live/Companion build controls use the same groups without advancing slides.
- **Motion paths:** edit straight or curved paths on the stage, with start/end points and control handles in proportional card coordinates. Preview/scrub the path without changing the saved layout position or taking it live. Use separate animation wrappers so path transforms compose with the item's layout and the whole-slide transition.
- **Clock rules:** by default, the item timeline starts after the whole-slide entrance finishes. Automatic groups play on that clock; an On Next Build group waits for its explicit trigger. A held slide still finishes its running builds; Pause freezes both clocks. Restart Cue resets builds, paths and cue-local media together. Timed slides must validate that their scheduled builds fit the dwell duration; unresolved manual build triggers need explicit timing before unattended playback/export.
- **Exit rules:** leaving a slide triggers configured item exits and the whole-slide transition on an explicit exit schedule, with a visible total transition duration. Do not silently truncate item animations or add unexplained dead time. Stop/Clear bypasses all scheduled exits immediately.

These are proposed presentation-mode capabilities, not changes to existing scrolling-credit composites.

## Custom Overlay Editor parity and shared code

The Custom Overlay Editor is the baseline for applicable creative controls, not a separate design system to imitate with a reduced set of inputs. Before implementation, map its controls to supported presentation item types and identify genuine gaps. Reuse shared implementations or extract reusable pieces; do not copy large inspector/rendering branches into Credit Suite.

| Area | Presentation requirement and reuse |
| --- | --- |
| Typography and content | Shared uploaded/Google/system/variable font pickers, weights, spacing, alignment, wrapping/fitting, colors/opacity, outline/shadow and placeholder formatting. Preserve independent settings per item. |
| Surfaces and media | Applicable transparent/solid/gradient fills, borders/glow/animation, corner radii, shadows and supported media filters. Use shared catalogs and `public/js/overlay/` render helpers; show image/video-specific controls only on corresponding item types. |
| Animation | Reuse applicable whole-text, per-word/per-character motion and number animation options from the Custom Overlay Editor. Keep cue entrance/exit, decorative text motion and changing-number animation distinct, with explicit priority/composition rules rather than competing transforms or duplicate digit animation. |
| Timing and easing | Use `public/js/motion-easing.js` for shared curves. Extract a shared effect catalog and clock-driven evaluation for slide/item effects; adapt existing runtime effects where needed instead of copying CSS timers that cannot seek or pause deterministically. |
| Geometry and paths | Continue using `public/js/editor-geometry.js` for alignment/distribution. New path geometry, evaluation and handles belong in reusable modules usable by both editors, not in presentation-only math or another isolated path editor. |
| Inspector UI | Extract reusable field/section builders and option definitions from the editor where appropriate. Existing `editor-form.js` depends on editor state, so do not import the entire stateful editor/inspector into Credit Suite; pass values, capabilities and change callbacks into shared controls. |

Credit Suite should own only its deck/cue/build workflow, cue-local timing and adapters between saved schemas and shared rendering. The Custom Overlay Editor keeps its existing saved-data behavior. New shared primitives need compatibility tests in both consumers; do not force a breaking schema migration merely to achieve code sharing.

Hide irrelevant controls rather than disabling whole sections. Start with calm defaults, collapse advanced options, retain full meaningful customization and expose no dead/no-op options. Validate equivalent configured effects in both editors, Studio preview, live OBS URLs and deterministic export; use one bounded animation scheduler, pause hidden previews and dispose completed effects.

## Slide timing and transitions

- **Next:** outgoing cue slides left, incoming cue enters from the right. **Previous** reverses both directions. Take/Jump infers direction from the destination's deck position. Fade and Cut are alternatives; direction, duration and easing can be overridden per cue.
- A timed cue's dwell timer starts after its entrance completes. The next entrance and current exit overlap as one bounded transition; there is no unintended blank frame. The inspector explains whether displayed duration is dwell or total time.
- **Hold is not Pause.** Hold prevents automatic cue advancement while videos, animation, live variables and looped music continue. Pause freezes cue/transition/media time; variable values remain current. Restart Cue restarts that cue's media and dwell timer without restarting a project-wide music bed.
- During a transition, keep only the latest pending destination, apply it after the current transition, and show that pending cue. Stop bypasses this queue. Sequence numbers prevent stale commands/snapshots from replaying transitions.
- Media clips anchored to a block use that cue's local clock and existing offset/trim/rate/fade settings. Non-looping media ends or freezes at its configured end; it does not restart merely because a manual hold continues. Offer a separate project-wide music bed that continues across cue changes.
- Absolute-time clips cannot be silently reinterpreted when a deck contains indefinite holds. The conversion preview identifies them and asks for cue anchoring, project-bed placement or omission in the copy, especially for audio spanning several cues.

## Architecture and compatibility

- Add project `mode: "credits" | "presentation"`, defaulting to `credits`. Preserve existing `block.presentation: "crawl" | "card"` semantics in credits mode; do not overload that field.
- Use block IDs as stable cue IDs and block ordering as deck ordering. Add cue advancement/transition settings to blocks rather than maintaining a second disconnected content model. In presentation mode, supported blocks render as stationary cue content; composites provide arbitrary multi-item layouts.
- Keep normalization, cue timing and deterministic transition evaluation in shared Credit Suite engine modules. Add a dedicated cue-transport service used by `server/services/credit-suite.js`, and dedicated route/Studio/controller modules. Do not scatter presentation conditionals through the scrolling solver.
- The server owns on-air cue ID, local-time anchor, phase, pause state, sequence and pending destination, plus the active build/checkpoint and manual build trigger timestamps. OBS and Operator clients reconstruct the same item poses from snapshots rather than replaying entrances on reconnect. Timed progression must work with Studio closed. Use bounded, acyclic build dependencies and deterministic shared animation evaluation; do not create a timer per element.
- Keep Studio preview state separate from program. Saving edits does not silently take a different cue or replace the active presentation's structural configuration. Take uses a captured cue revision; an explicit **Update Live Cue** can apply saved structural edits. Bound content/appearance variables remain live. Preserve existing credits-mode update behavior.
- Reuse existing block-synced tracks and shared media playback. Reserve global-bed timing explicitly; do not fake an infinite global timeline or introduce sentinel durations.
- Render only the active/outgoing/incoming cue and a bounded thumbnail cache. Preload the next cue conservatively, dispose departed media/effects/listeners, and do no animation work for hidden previews or static held slides. Active media/number transitions retain their intended quality.

## API, Operator and Companion

Proposed new GET/POST triggers under `/api/credit-suite/cues`: `/next`, `/previous`, `/take?cue=<id>`, `/restart`, `/builds/next` and `/builds/previous`. Cue Next/Previous always move between slides; build triggers operate only inside the current slide. Existing Stop/Pause/Play dispatch to the active project's mode with documented semantics. Studio's local cue selection is not a live API command.

Extend status/WebSocket snapshots with mode, current/next/pending cue IDs/names, cue-local elapsed time, phase, advance mode, current build and remaining build count. For indefinite holds, remaining time and total deck duration are `null`, never invented countdowns. Keep existing fields compatible for credits projects.

Update the dedicated Operator card/deep link and Companion module in the same release: cue choices, Take/Next Slide/Previous Slide/Next Build/Previous Build/Restart actions, current/next/manual-hold/build feedbacks and variables. Add human-readable errors for unknown/disabled cues and unsupported mode commands. Document every method, body/query parameter, response and compatibility rule before shipping.

## Exports

Stills can export any cue at a selected build/time checkpoint. A fully timed deck has deterministic video/SRT duration. Manual holds and manual builds require explicit export timings or a saved rehearsal timing take; reject video/SRT export with a clear missing-timings report rather than assigning arbitrary durations. Export uses recorded cue/build order, trigger times, transitions, paths and captured variable values; rehearsals remain optional and non-destructive.

## Delivery plan and acceptance

1. **Engine and transport:** normalized mode/cue/build schema, manual/timed advancement, shared slide/item animation evaluation, staggering, pause/restart/end behavior and reconnect/state synchronization. Unit-test boundaries and command ordering before UI integration.
2. **Studio and live workflow:** Custom Overlay Editor capability/parity mapping and shared-control extraction, deck thumbnails, preview/program separation, separate slide/build controls, per-item timing/effect tracks, reusable on-stage path handles, existing composite editing and cue-local media/audio. Add Operator and Companion parity plus comprehensive in-app/API documentation.
3. **Export and hardening:** explicit hold timings, optional rehearsal recording, deterministic output, conversion safeguards and performance checks.

Acceptance: existing credits fixtures render and transport identically; selecting/editing a cue never takes it live; timed cues advance with Studio closed; indefinite holds keep media/variables working; forward/backward/jump transitions, staggered item tracks, wipes/swipes and motion paths are deterministic; Next Build never advances a slide; Pause/scrub/reconnect reconstruct the same item poses; two controllers/reconnecting OBS converge on the same state; hidden previews, completed paths and static holds introduce no idle loops; old/new browser and export tests have zero pageerrors.

**Defaults proposed for approval:** one existing block per cue (Composite Card for multi-item graphics), manual slide advancement, separate manual build controls, optional per-item effects/staggering, directional horizontal slide transitions, preview selection separate from Take, and non-destructive copy-based conversion.
