# Credit Suite Presentation Mode

**Status: proposal for review; not implemented.**

## Recommended direction

Add **Presentation / Graphics** alongside **Scrolling Credits**, not another studio. Reuse Credit Suite's composite cards, variables, fonts, text effects, media/audio, stage editor and export infrastructure. A presentation is an ordered deck of cues: a cue is one existing block, normally a Composite Card when several independently styled items belong on screen together. Moving to a cue changes the complete graphic; its elements do not advance individually.

Examples: an opening slide, a speaker introduction held until the operator advances, a sponsor graphic shown for 10 seconds, and a closing card. No continuous crawl is required. Existing credits projects and their current playback remain unchanged.

## Operator workflow

1. Choose the project mode when creating a project. Converting existing credits creates a **Presentation Copy** by default, preserving the original. Preview and confirm timing/media mappings before saving the copy.
2. Build each cue with existing blocks/composite elements. A thumbnail deck supports grip-based ordering, descriptive names, disabled cues and the familiar inspector.
3. Each cue chooses **Hold Until Next** or **Auto After N Seconds**. Manual hold is the default; mixed manual/timed cues are supported.
4. Selecting a cue previews it locally. It never changes OBS. **Take** puts the previewed cue on air. A separate, clearly labeled **On Air** controller shows Current, Next, elapsed time, manual-hold status or remaining time.
5. On-air controls: **Next**, **Previous**, **Take Selected**, **Restart Cue**, **Pause/Resume** and **Stop/Clear**. The first Take starts the deck. Keyboard activation uses normal focused controls; this is not a new global-hotkey/macro system.
6. On the final cue, follow explicit End Behavior: Hold, Clear or Loop. Stop/Clear always clears output immediately, cancels pending transitions and stops project audio.

## Timing and transitions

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
- The server owns on-air cue ID, local-time anchor, phase, pause state, sequence and pending destination. OBS and Operator clients follow snapshots and reconnect to the current cue/time rather than replaying from the beginning. Timed progression must work with Studio closed.
- Keep Studio preview state separate from program. Saving edits does not silently take a different cue or replace the active presentation's structural configuration. Take uses a captured cue revision; an explicit **Update Live Cue** can apply saved structural edits. Bound content/appearance variables remain live. Preserve existing credits-mode update behavior.
- Reuse existing block-synced tracks and shared media playback. Reserve global-bed timing explicitly; do not fake an infinite global timeline or introduce sentinel durations.
- Render only the active/outgoing/incoming cue and a bounded thumbnail cache. Preload the next cue conservatively, dispose departed media/effects/listeners, and do no animation work for hidden previews or static held slides. Active media/number transitions retain their intended quality.

## API, Operator and Companion

Proposed new GET/POST triggers under `/api/credit-suite/cues`: `/next`, `/previous`, `/take?cue=<id>`, and `/restart`. Existing Stop/Pause/Play dispatch to the active project's mode with documented semantics. Studio's local cue selection is not a live API command.

Extend status/WebSocket snapshots with mode, current/next/pending cue IDs/names, cue-local elapsed time, phase and advance mode. For indefinite holds, remaining time and total deck duration are `null`, never invented countdowns. Keep existing fields compatible for credits projects.

Update the dedicated Operator card/deep link and Companion module in the same release: cue choices, Take/Next/Previous/Restart actions, current/next/manual-hold feedbacks and variables. Add human-readable errors for unknown/disabled cues and unsupported mode commands. Document every method, body/query parameter, response and compatibility rule before shipping.

## Exports

Stills can export any cue immediately. A fully timed deck has deterministic video/SRT duration. Manual holds require explicit per-cue export durations or a saved rehearsal timing take; reject video/SRT export with a clear missing-timings report rather than assigning arbitrary durations. Export uses recorded cue order, transitions and captured variable values; rehearsals remain optional and non-destructive.

## Delivery plan and acceptance

1. **Engine and transport:** normalized mode/cue schema, manual/timed advancement, directional transitions, pause/restart/end behavior, reconnect/state synchronization. Unit-test boundaries and command ordering before UI integration.
2. **Studio and live workflow:** deck thumbnails, preview/program separation, Take/Current/Next controller, existing composite editing and cue-local media/audio. Add Operator and Companion parity plus comprehensive in-app/API documentation.
3. **Export and hardening:** explicit hold timings, optional rehearsal recording, deterministic output, conversion safeguards and performance checks.

Acceptance: existing credits fixtures render and transport identically; selecting/editing a cue never takes it live; timed cues advance with Studio closed; indefinite holds keep media/variables working; forward/backward/jump transitions are deterministic; two controllers/reconnecting OBS converge on the same state; hidden previews and static holds introduce no idle loops; old/new browser and export tests have zero pageerrors.

**Defaults proposed for approval:** one existing block per cue (Composite Card for multi-item graphics), manual advancement, directional horizontal slide transitions, preview selection separate from Take, and non-destructive copy-based conversion.
