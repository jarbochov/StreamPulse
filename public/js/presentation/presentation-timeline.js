import { esc, state, displayName, setSelection, changed } from '../editor/editor-state.js';
import { createCreditSuiteRenderer } from '../credit-suite/credit-suite-renderer.js';

const OPEN_KEY = 'streampulse.presentation-studio.timeline-open';
const ZOOM_KEY = 'streampulse.presentation-studio.timeline-zoom';
const SCOPE_KEY = 'streampulse.presentation-studio.timeline-scope';

export function createPresentationTimeline({
    root,
    previewHost,
    getContext,
    getCanonicalElements = () => state.overlay?.elements || [],
    getLiveStatus = () => state.liveStatus || {},
    getActiveStep = () => 0,
    getStepsList = () => [],
    onPreviewModeChange,
    onMotionChange
}) {
    const engine = window.StreamPulseCreditSuiteEngine;
    let renderer = null;
    let previewActive = false;
    let open = false;
    let scope = 'step'; // 'step' = Active Step | 'all' = All Steps
    let zoom = 100;
    let duration = 8;
    let axisDuration = 8;
    let info = null;
    let tracks = [];
    let morphRows = [];
    let plotWidth = 0;
    let lastTicks = '';
    let drag = null;
    let raf = 0;
    let zoomRaf = 0;
    let clockTimer = 0;
    let cursors = [];
    let destroyed = false;

    try { open = localStorage.getItem(OPEN_KEY) === 'true'; } catch {}
    try { zoom = Math.max(25, Math.min(800, Number(localStorage.getItem(ZOOM_KEY)) || 100)); } catch {}
    try {
        const savedScope = localStorage.getItem(SCOPE_KEY);
        if (savedScope === 'all' || savedScope === 'step') scope = savedScope;
    } catch {}

    function stopClock() {
        if (clockTimer) { clearTimeout(clockTimer); clockTimer = 0; }
    }

    function stepLabelOf(idx, stepsList = getStepsList()) {
        if (!idx) return 'Base';
        const def = stepsList.find(s => Number(s.index) === Number(idx));
        const custom = def?.name?.trim();
        if (custom && custom !== `Step ${idx}`) return `Step ${idx} · ${custom}`;
        return `Step ${idx}`;
    }

    function ensureCueStepExists(ctx, idx) {
        if (!ctx?.slideCue || !(idx > 0)) return;
        if (!Array.isArray(ctx.slideCue.steps)) ctx.slideCue.steps = [];
        if (!ctx.slideCue.steps.some(s => Number(s.index) === idx)) {
            ctx.slideCue.steps.push(engine.normalizeCueStep({ index: idx, name: `Step ${idx}` }, idx));
            ctx.slideCue.steps.sort((a, b) => a.index - b.index);
        }
    }

    function buildVariablesMap(status = {}) {
        const out = {};
        const vars = Array.isArray(status?.customVars) ? status.customVars : [];
        for (const v of vars) {
            if (!v) continue;
            const key = v.key || v.name;
            if (!key) continue;
            const val = v.value ?? '';
            out[key] = val;
            out[`var.${key}`] = val;
            if (v.name && v.name !== key) {
                out[v.name] = val;
                out[`var.${v.name}`] = val;
            }
        }
        const sets = Array.isArray(status?.variableSets) ? status.variableSets : [];
        for (const s of sets) {
            if (!s?.id) continue;
            const roster = Array.isArray(s.roster) ? s.roster : (Array.isArray(s.entries) ? s.entries : []);
            const slot0 = s.slots?.[0];
            const activeId = typeof slot0 === 'string' ? slot0 : (slot0?.entryId || s.activeEntry || '');
            const entry = roster.find(e => e.id === activeId) || roster[0];
            if (entry?.values) {
                for (const [k, val] of Object.entries(entry.values)) out[`set.${s.id}.${k}`] = val;
            }
            if (entry?.label) out[`set.${s.id}.label`] = entry.label;
        }
        return out;
    }

    function buildVirtualSlide() {
        const ctx = getContext();
        if (!ctx?.project || !ctx?.slide || !state.overlay) return null;
        const elements = getCanonicalElements() || [];
        const slideElements = elements.filter(el => !el.shared);
        const activeShared = elements.filter(el => el.shared);
        const slideCopy = {
            ...JSON.parse(JSON.stringify(ctx.slide)),
            title: (state.overlay.name || '').trim() || ctx.slide.title || 'Slide',
            cue: JSON.parse(JSON.stringify(ctx.slideCue || ctx.slide.cue || { advance: 'hold', dwellSec: 8, exportDurationSec: 8 })),
            nativeCanvas: {
                version: 1,
                replacesLegacy: Boolean(ctx.slideReplacesLegacy),
                elements: JSON.parse(JSON.stringify(slideElements))
            }
        };
        const projectCopy = JSON.parse(JSON.stringify(ctx.project));
        projectCopy.blocks = projectCopy.blocks.map(b => (b.id === ctx.slide.id ? slideCopy : b));
        projectCopy.sharedLayers = JSON.parse(JSON.stringify(activeShared));
        const normalized = engine.normalizeProject(projectCopy);
        const normalizedSlide = normalized.blocks.find(b => b.id === ctx.slide.id) || slideCopy;
        return { project: normalized, slide: normalizedSlide };
    }

    function ensureRenderer() {
        if (!renderer) {
            renderer = createCreditSuiteRenderer(previewHost, {
                interactive: false,
                muteOutput: false,
                getNativeStatus: () => getLiveStatus() || {},
                variables: buildVariablesMap(getLiveStatus())
            });
        }
        return renderer;
    }

    function syncPreviewProject(keepTime = false) {
        const virtual = buildVirtualSlide();
        if (!virtual) return null;
        previewHost.style.width = `${virtual.project.canvas.width}px`;
        previewHost.style.height = `${virtual.project.canvas.height}px`;
        const r = ensureRenderer();
        const prev = keepTime ? r.getPreviewState?.() : null;
        r.setProject(virtual.project, { variables: buildVariablesMap(getLiveStatus()) });
        r.previewCue?.(virtual.slide.id, { allBuilds: false });
        r.refit?.(true);
        if (prev && prev.cueId === virtual.slide.id && !prev.layout) {
            r.seek?.(prev.timeSec || 0);
        }
        return virtual;
    }

    function refreshVariables() {
        if (!renderer || !previewActive) return;
        renderer.setVariables?.(buildVariablesMap(getLiveStatus()));
        renderer.refit?.(true);
    }

    function setPreviewActive(active) {
        if (previewActive === active) return;
        previewActive = active;
        previewHost.hidden = !active;
        if (!active) {
            stopClock();
            renderer?.pause?.();
        }
        onPreviewModeChange?.(active);
        updateHeaderButtons();
    }

    function enterPreview(restart = false) {
        setPreviewActive(true);
        const virtual = syncPreviewProject(!restart);
        if (!virtual) {
            setPreviewActive(false);
            return;
        }
        if (restart) {
            renderer.previewCue?.(virtual.slide.id, { allBuilds: false });
            renderer.refit?.(true);
            renderer.play?.();
        } else {
            const st = renderer.getPreviewState?.();
            if (!st || st.layout || st.cueId !== virtual.slide.id) {
                renderer.previewCue?.(virtual.slide.id, { allBuilds: false });
                renderer.refit?.(true);
                renderer.play?.();
            } else {
                renderer.play?.();
            }
        }
        updateClock();
    }

    function exitPreview() {
        if (!previewActive) return;
        setPreviewActive(false);
        const ctx = getContext();
        if (ctx?.slide) renderer?.previewCue?.(ctx.slide.id);
        updateClock();
    }

    function togglePlay() {
        if (!previewActive) {
            enterPreview(true);
            return;
        }
        const st = renderer?.getPreviewState?.();
        if (st?.playing) {
            renderer.pause?.();
        } else {
            renderer?.play?.();
        }
        updateClock();
    }

    function seekTo(sec) {
        const clamped = Math.max(0, Math.min(3600, Number(sec) || 0));
        if (!previewActive) {
            setPreviewActive(true);
            const virtual = syncPreviewProject(false);
            if (!virtual) {
                setPreviewActive(false);
                return;
            }
            renderer.previewCue?.(virtual.slide.id, { allBuilds: false });
            renderer.refit?.(true);
            renderer.pause?.();
        } else {
            renderer?.pause?.();
        }
        renderer?.seek?.(clamped);
        updateClock();
    }

    function stepBuild(back = false) {
        if (!previewActive) {
            setPreviewActive(true);
            const virtual = syncPreviewProject(false);
            if (!virtual) {
                setPreviewActive(false);
                return;
            }
            renderer.previewCue?.(virtual.slide.id, { allBuilds: false });
            renderer.refit?.(true);
            renderer.seek?.(0);
        }
        renderer?.previewBuild?.(back);
        if (!back) renderer?.play?.();
        updateClock();
    }

    function updateHeaderButtons() {
        const st = previewActive ? renderer?.getPreviewState?.() : null;
        const playBtn = root.querySelector('[data-tl-play]');
        const editBtn = root.querySelector('[data-tl-edit]');
        if (playBtn) {
            const playing = Boolean(previewActive && st?.playing);
            playBtn.textContent = playing ? 'Pause' : 'Play';
            playBtn.setAttribute('aria-pressed', String(playing));
        }
        if (editBtn) {
            editBtn.classList.toggle('primary', !previewActive);
            editBtn.setAttribute('aria-pressed', String(!previewActive));
        }
    }

    function updateClock() {
        stopClock();
        if (destroyed || document.hidden || !open) return;
        updateHeaderButtons();
        const st = previewActive ? renderer?.getPreviewState?.() : null;
        const t = previewActive && st && !st.layout ? (st.timeSec || 0) : 0;
        const clockEl = root.querySelector('[data-tl-clock]');
        const timeInput = root.querySelector('[data-tl-time]');
        const prevBtn = root.querySelector('[data-tl-build-prev]');
        const nextBtn = root.querySelector('[data-tl-build-next]');
        const builds = info?.builds || [];
        const completed = st ? builds.filter(b => Number.isFinite(st.buildTimes?.[b])).length : 0;
        const next = st ? builds.find(b => !Number.isFinite(st.buildTimes?.[b])) : builds[0];

        if (clockEl) {
            if (!previewActive) {
                clockEl.textContent = builds.length ? `${builds.length} step${builds.length === 1 ? '' : 's'} on slide` : 'Base slide only';
            } else {
                clockEl.textContent = `${st?.playing ? 'Playing' : 'Paused'} · ${t.toFixed(1)}s${builds.length ? ` · Steps ${completed}/${builds.length}${next ? ` (Next: Step ${next})` : ''}` : ''}`;
            }
        }
        if (timeInput && document.activeElement !== timeInput) {
            timeInput.value = t.toFixed(1);
        }
        if (prevBtn) prevBtn.disabled = !previewActive || !completed;
        if (nextBtn) nextBtn.disabled = !builds.length || (previewActive && !next);

        for (const cursor of cursors) {
            const build = Number(cursor.dataset.build || 0);
            const anchor = build && st ? st.buildTimes?.[build] : 0;
            const hidden = !previewActive || (build && (!Number.isFinite(anchor) || t < anchor));
            cursor.hidden = hidden;
            if (!hidden) {
                const rel = Math.max(0, Math.min(1, (t - (anchor || 0)) / Math.max(0.01, axisDuration)));
                cursor.style.transform = `translateX(${rel * plotWidth}px)`;
            }
        }
        const ruler = root.querySelector('[data-tl-ruler]');
        if (ruler) ruler.setAttribute('aria-valuenow', t.toFixed(1));
        if (previewActive && st?.playing && !drag) {
            clockTimer = setTimeout(updateClock, 70);
        }
    }

    function layoutZoom(preserveAnchor = true) {
        if (!open) return;
        const viewport = root.querySelector('.ps-tl-scroll');
        const grid = root.querySelector('.ps-tl-grid');
        const ruler = root.querySelector('[data-tl-ruler]');
        if (!viewport || !grid || !ruler || !viewport.clientWidth) return;
        const anchor = preserveAnchor && plotWidth ? (viewport.scrollLeft / plotWidth) * axisDuration : 0;
        axisDuration = zoom < 100 ? Math.max(duration, Math.min(3600, (duration * 100) / zoom)) : duration;
        const fixed = 350; // 140px layer + 124px step + 86px timing columns
        const viewportWidth = viewport.clientWidth;
        const basePlot = Math.max(200, viewportWidth - fixed);
        const width = Math.round(fixed + basePlot * (Math.max(100, zoom) / 100));
        if (grid.style.width !== `${width}px`) grid.style.width = `${width}px`;
        plotWidth = ruler.clientWidth;
        if (preserveAnchor && axisDuration > 0) viewport.scrollLeft = (anchor / axisDuration) * plotWidth;

        const zoomOut = root.querySelector('[data-tl-zoom-out]');
        const zoomIn = root.querySelector('[data-tl-zoom-in]');
        const zoomRange = root.querySelector('[data-tl-zoom]');
        const zoomLabel = root.querySelector('[data-tl-zoom-val]');
        if (zoomRange) zoomRange.value = String(zoom);
        if (zoomLabel) zoomLabel.textContent = `${zoom}%`;
        if (zoomOut) zoomOut.disabled = zoom <= 25;
        if (zoomIn) zoomIn.disabled = zoom >= 800;
        ruler.setAttribute('aria-valuemax', String(axisDuration));

        root.querySelectorAll('[data-tl-item]').forEach(bar => {
            const track = tracks.find(tr => tr.id === bar.dataset.tlItem);
            if (!track) return;
            const start = track.startSec + track.motion.enter.delaySec;
            bar.style.left = `${(start / axisDuration) * 100}%`;
            bar.style.width = `${(Math.max(0.08, track.motion.enter.durationSec) / axisDuration) * 100}%`;
        });
        root.querySelectorAll('[data-tl-morph]').forEach(bar => {
            const row = morphRows.find(item => item.elId === bar.dataset.tlMorph);
            if (!row) return;
            bar.style.left = '0%';
            bar.style.width = `${(Math.max(0.08, row.durationSec) / axisDuration) * 100}%`;
        });

        const targetStep = Math.max((axisDuration * 75) / Math.max(1, plotWidth), axisDuration / 200);
        const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(v => v >= targetStep) || 600;
        const sig = `${axisDuration}:${step}`;
        if (lastTicks !== sig) {
            lastTicks = sig;
            ruler.querySelectorAll('span').forEach(node => node.remove());
            const frag = document.createDocumentFragment();
            for (let i = 0; i * step <= axisDuration + 0.001; i++) {
                const at = i * step;
                const tick = document.createElement('span');
                tick.style.left = `${(at / axisDuration) * 100}%`;
                tick.textContent = `${at.toFixed(step < 1 ? 1 : 0)}s`;
                if (Math.abs(at - axisDuration) < 0.001) tick.dataset.end = '';
                frag.append(tick);
            }
            ruler.prepend(frag);
            grid.style.setProperty('--ps-tl-tick-w', `${(step / axisDuration) * 100}%`);
        }
        updateClock();
    }

    function setZoom(val, reset = false) {
        zoom = Math.max(25, Math.min(800, Math.round(Number(val) / 5) * 5 || 100));
        layoutZoom(!reset);
        if (reset) {
            const vp = root.querySelector('.ps-tl-scroll');
            if (vp) vp.scrollLeft = 0;
        }
        try { localStorage.setItem(ZOOM_KEY, String(zoom)); } catch {}
    }

    function setScope(nextScope) {
        scope = nextScope === 'all' ? 'all' : 'step';
        try { localStorage.setItem(SCOPE_KEY, scope); } catch {}
        refresh();
    }

    function commitTiming(track, value, resize = false) {
        const el = (state.overlay?.elements || []).find(item => item.id === track.elId);
        if (!el) return;
        const motion = engine.normalizeLayerMotion(el.motion);
        if (resize) {
            if (motion.enter.type === 'inherit') motion.enter = { ...track.motion.enter };
            motion.enter.durationSec = Math.max(0.05, Math.min(30, value));
        } else if (track.buildIndex) {
            motion.startMode = 'build';
            motion.buildIndex = track.buildIndex;
            motion.delaySec = Math.max(0, value);
            motion.enter.delaySec = 0;
        } else {
            motion.startMode = 'at';
            motion.atSec = Math.max(0, value);
            motion.delaySec = 0;
            motion.enter.delaySec = 0;
        }
        el.motion = engine.normalizeLayerMotion(motion);
        changed(true);
        if (previewActive) syncPreviewProject(true);
        onMotionChange?.();
        refresh();
    }

    function syncExportBuildTimes(ctx) {
        if (!ctx?.slideCue) return;
        const builds = [...new Set((state.overlay?.elements || [])
            .filter(el => el.visible !== false && el.motion?.startMode === 'build')
            .map(el => Number(el.motion?.buildIndex) || 1))].sort((a, b) => a - b);
        if (!builds.length) {
            ctx.slideCue.exportBuildTimes = [];
            return;
        }
        const existing = Array.isArray(ctx.slideCue.exportBuildTimes) ? ctx.slideCue.exportBuildTimes.slice() : [];
        const dur = Math.max(builds.length + 1, Number(ctx.slideCue.exportDurationSec) || 8);
        ctx.slideCue.exportDurationSec = dur;
        const step = dur / (builds.length + 1);
        ctx.slideCue.exportBuildTimes = builds.map((_, i) => {
            const prev = Number(existing[i]);
            if (Number.isFinite(prev) && prev > (i > 0 ? Number(existing[i - 1]) || 0 : 0) && prev < dur) return prev;
            return Math.round((step * (i + 1)) * 100) / 100;
        });
    }

    function setLayerStep(elId, value) {
        const el = (state.overlay?.elements || []).find(item => item.id === elId);
        if (!el) return;
        const ctx = getContext();
        const motion = engine.normalizeLayerMotion(el.motion);
        if (value === 'slide') {
            motion.startMode = 'at';
            motion.atSec = 0;
            motion.delaySec = 0;
            motion.enter.delaySec = 0;
        } else if (value.startsWith('step:')) {
            const idx = Math.max(1, Number(value.slice(5)) || 1);
            motion.startMode = 'build';
            motion.buildIndex = idx;
            motion.atSec = 0;
            motion.delaySec = 0;
            motion.enter.delaySec = 0;
            ensureCueStepExists(ctx, idx);
            if (ctx?.slideCue && ctx.slideCue.advance === 'auto') {
                ctx.slideCue.advance = 'hold';
            }
        }
        el.motion = engine.normalizeLayerMotion(motion);
        syncExportBuildTimes(ctx);
        changed(true);
        if (previewActive) syncPreviewProject(true);
        onMotionChange?.();
        refresh();
    }

    function applySequentialSteps() {
        const elements = (state.overlay?.elements || []).filter(el => el.visible !== false && !el.shared);
        if (!elements.length) return;
        const ctx = getContext();
        elements.forEach((el, idx) => {
            const stepNum = idx + 1;
            const motion = engine.normalizeLayerMotion(el.motion);
            motion.startMode = 'build';
            motion.buildIndex = stepNum;
            motion.atSec = 0;
            motion.delaySec = 0;
            motion.enter.delaySec = 0;
            el.motion = engine.normalizeLayerMotion(motion);
            ensureCueStepExists(ctx, stepNum);
        });
        if (ctx?.slideCue && ctx.slideCue.advance === 'auto') ctx.slideCue.advance = 'hold';
        syncExportBuildTimes(ctx);
        scope = 'all';
        try { localStorage.setItem(SCOPE_KEY, scope); } catch {}
        changed(true);
        if (previewActive) syncPreviewProject(true);
        onMotionChange?.();
        refresh();
    }

    function clearAllSteps() {
        const elements = (state.overlay?.elements || []).filter(el => !el.shared);
        if (!elements.length) return;
        elements.forEach(el => {
            const motion = engine.normalizeLayerMotion(el.motion);
            motion.startMode = 'at';
            motion.atSec = 0;
            motion.delaySec = 0;
            motion.enter.delaySec = 0;
            el.motion = engine.normalizeLayerMotion(motion);
        });
        const ctx = getContext();
        if (ctx?.slideCue && Array.isArray(ctx.slideCue.steps)) {
            const morphSteps = new Set();
            for (const el of elements) {
                for (const k of Object.keys(el.stepStates || {})) {
                    const n = Number.parseInt(k, 10);
                    if (Number.isInteger(n) && n > 0) morphSteps.add(n);
                }
            }
            ctx.slideCue.steps = ctx.slideCue.steps.filter(s =>
                morphSteps.has(Number(s.index))
                || (Array.isArray(s.actions) && s.actions.length > 0)
                || Boolean(String(s.notes || '').trim())
            );
        }
        syncExportBuildTimes(ctx);
        changed(true);
        if (previewActive) syncPreviewProject(true);
        onMotionChange?.();
        refresh();
    }

    function secondsFromPointer(event, bounds) {
        return Math.max(0, Math.min(3600, ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * axisDuration));
    }

    function moveDrag(event) {
        if (!drag) return;
        if (drag.track) {
            const delta = ((event.clientX - drag.startX) / Math.max(1, drag.bounds.width)) * axisDuration;
            drag.value = Math.round(Math.max(drag.resize ? 0.05 : 0, Math.min(drag.resize ? 30 : 3600, drag.initial + delta)) * 100) / 100;
        } else {
            drag.value = Math.round(secondsFromPointer(event, drag.bounds) * 100) / 100;
        }
        if (!raf) {
            raf = requestAnimationFrame(() => {
                raf = 0;
                if (!drag) return;
                if (!drag.track) {
                    seekTo(drag.value);
                } else {
                    const start = drag.resize ? drag.track.startSec + drag.track.motion.enter.delaySec : drag.value;
                    const dur = drag.resize ? drag.value : drag.track.motion.enter.durationSec;
                    drag.bar.style.left = `${(start / axisDuration) * 100}%`;
                    drag.bar.style.width = `${(Math.max(0.08, dur) / axisDuration) * 100}%`;
                    const readout = drag.bar.closest('.ps-tl-row')?.querySelector('.ps-tl-val');
                    if (readout) readout.textContent = `${start.toFixed(2)}–${(start + dur).toFixed(2)}s`;
                }
            });
        }
    }

    function finishDrag(event) {
        if (!drag) return;
        const current = drag;
        drag = null;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        window.removeEventListener('pointermove', moveDrag);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);
        if (event.type !== 'pointercancel') {
            if (current.track) commitTiming(current.track, current.value, current.resize);
            else seekTo(current.value);
        } else {
            refresh();
        }
    }

    function onPointerDown(event) {
        if (event.button !== 0 || drag || !open) return;
        const bar = event.target.closest('[data-tl-item]');
        const ruler = event.target.closest('[data-tl-ruler]');
        if (!bar && !ruler) return;
        event.preventDefault();
        stopClock();
        const track = bar ? tracks.find(tr => tr.id === bar.dataset.tlItem) : null;
        const bounds = (bar ? bar.parentElement : ruler).getBoundingClientRect();
        const resize = Boolean(event.target.closest('[data-tl-resize]'));
        const initial = track
            ? (resize ? track.motion.enter.durationSec : track.startSec + track.motion.enter.delaySec)
            : secondsFromPointer(event, bounds);
        drag = { track, bar, bounds, resize, initial, value: initial, startX: event.clientX };
        if (!track) seekTo(initial);
        window.addEventListener('pointermove', moveDrag);
        window.addEventListener('pointerup', finishDrag);
        window.addEventListener('pointercancel', finishDrag);
    }

    function onKeyDown(event) {
        const bar = event.target.closest('[data-tl-item]');
        if (!bar || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const track = tracks.find(tr => tr.id === bar.dataset.tlItem);
        if (!track) return;
        const resize = event.target.hasAttribute('data-tl-resize');
        const step = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : 0.1);
        const cur = resize ? track.motion.enter.durationSec : track.startSec + track.motion.enter.delaySec;
        commitTiming(track, Math.round((cur + step) * 100) / 100, resize);
    }

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('keydown', onKeyDown);

    function refresh(resyncPreview = false) {
        if (destroyed || drag) return;
        stopClock();
        const virtual = buildVirtualSlide();
        if (!virtual) {
            root.innerHTML = '';
            return;
        }
        if (resyncPreview && previewActive) {
            syncPreviewProject(true);
        }
        info = engine.cueInfo(virtual.project, virtual.slide);
        const elements = state.overlay?.elements || [];
        const byId = new Map(elements.map(el => [el.id, el]));
        const stepsList = getStepsList();
        const activeStep = getActiveStep() || 0;
        const activeStepDef = activeStep > 0 ? stepsList.find(s => Number(s.index) === activeStep) : null;
        const activeStepLabel = activeStep === 0 ? 'Base (Slide Entry)' : stepLabelOf(activeStep, stepsList);

        tracks = (info.tracks || [])
            .filter(tr => tr.isNative && !tr.isClip)
            .map(tr => ({ ...tr, elId: tr.id.startsWith('native:') ? tr.id.slice(7) : tr.id }))
            .filter(tr => byId.has(tr.elId));

        const visibleTracks = scope === 'step'
            ? tracks.filter(tr => (tr.buildIndex || 0) === activeStep)
            : tracks;

        const visibleTrackElIds = new Set(visibleTracks.map(tr => tr.elId));
        morphRows = [];
        if (scope === 'step' && activeStep > 0) {
            const morphDurSec = Math.max(0.08, (Number(activeStepDef?.transitionMs) || 420) / 1000);
            const key = String(activeStep);
            for (const el of elements) {
                if (!el || el.shared || visibleTrackElIds.has(el.id)) continue;
                const patch = el.stepStates?.[key];
                if (!patch) continue;
                const keys = [
                    ...Object.keys(patch).filter(k => k !== 'style'),
                    ...Object.keys(patch.style || {})
                ];
                morphRows.push({
                    elId: el.id,
                    el,
                    durationSec: morphDurSec,
                    summary: keys.slice(0, 3).join(', ') + (keys.length > 3 ? ` +${keys.length - 3}` : '')
                });
            }
        }

        const cue = virtual.slide.cue || {};
        duration = Math.max(
            5,
            (info.automaticEndSec || 0) + 1,
            ...tracks.map(tr => (tr.endSec || 0) + 1),
            ...morphRows.map(m => m.durationSec + 1),
            cue.advance === 'auto' ? (Number(cue.dwellSec) || 8) : (Number(cue.exportDurationSec) || 8)
        );

        const prevScroll = root.querySelector('.ps-tl-scroll');
        const scrollTop = prevScroll?.scrollTop || 0;
        const scrollLeft = prevScroll?.scrollLeft || 0;

        const maxStep = Math.min(32, Math.max(
            activeStep,
            ...(info.builds || []),
            ...stepsList.map(s => Number(s.index) || 0),
            0
        ) + 1);

        const visibleCount = visibleTracks.length + morphRows.length;
        root.classList.toggle('is-collapsed', !open);
        root.innerHTML = `
            <div class="ps-tl-head">
                <button type="button" class="ps-tl-toggle" data-tl-toggle aria-expanded="${open}" title="${open ? 'Collapse Timing & Motion drawer' : 'Expand Timing & Motion drawer'}">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="${open ? '6 9 12 15 18 9' : '9 6 15 12 9 18'}"/></svg>
                    <strong>Timing &amp; Motion</strong>
                    <span class="ps-tl-step-badge">${esc(scope === 'step' ? activeStepLabel : 'All Steps')}</span>
                    <span class="ps-tl-count">${visibleCount} layer${visibleCount === 1 ? '' : 's'}</span>
                </button>
                ${open ? `
                <div class="ps-tl-scope" role="tablist" aria-label="Timing scope">
                    <button type="button" role="tab" data-tl-scope="step" aria-selected="${scope === 'step'}" title="Show only layers entering or morphing on ${esc(activeStepLabel)}">Active Step</button>
                    <button type="button" role="tab" data-tl-scope="all" aria-selected="${scope === 'all'}" title="Show all layers across Base and every Step">All Steps</button>
                </div>` : ''}
                <span class="ps-tl-clock" data-tl-clock></span>
                <span class="spacer"></span>
                ${open ? `
                <div class="ps-tl-controls">
                    <button type="button" data-tl-edit title="Return to interactive layout editing">Edit Layout</button>
                    <button type="button" data-tl-play title="Play or pause slide animation preview">Play</button>
                    <button type="button" data-tl-replay title="Replay slide from 0.0s">Replay</button>
                    <span class="divider"></span>
                    <button type="button" data-tl-build-prev title="${info.builds.length ? 'Step backward in preview' : 'Assign a layer to a Step first'}"${info.builds.length ? '' : ' disabled'}>Prev Step</button>
                    <button type="button" data-tl-build-next title="${info.builds.length ? 'Advance to next Step in preview' : 'Assign a layer to a Step first'}"${info.builds.length ? '' : ' disabled'}>Next Step</button>
                    ${tracks.length ? `<button type="button" data-tl-stagger-builds title="Assign one layer per Step (Step 1, Step 2, ...)">1-by-1 Steps</button>` : ''}
                    ${info.builds.length ? `<button type="button" data-tl-clear-builds title="Move all layer entrances back to Base">All on Base</button>` : ''}
                    <span class="divider"></span>
                    <label class="ps-tl-time-wrap">t<input type="number" min="0" max="3600" step="0.1" value="0.0" data-tl-time aria-label="Preview time in seconds">s</label>
                    <button type="button" data-tl-zoom-fit title="Fit slide duration">Fit</button>
                    <button type="button" data-tl-zoom-out aria-label="Zoom out">-</button>
                    <input type="range" min="25" max="800" step="5" value="${zoom}" data-tl-zoom aria-label="Timeline zoom">
                    <span class="ps-tl-zoom-val" data-tl-zoom-val>${zoom}%</span>
                    <button type="button" data-tl-zoom-in aria-label="Zoom in">+</button>
                </div>` : ''}
            </div>
            ${open ? `
            <div class="ps-tl-scroll">
                <div class="ps-tl-grid">
                    <div class="ps-tl-row ps-tl-ruler-row">
                        <span class="ps-tl-label-head">Layer</span>
                        <span class="ps-tl-label-head">Step</span>
                        <div class="ps-tl-ruler" data-tl-ruler role="slider" tabindex="0" aria-label="Slide playhead" aria-valuemin="0" aria-valuemax="${duration}" aria-valuenow="0">
                            <i class="ps-tl-playhead" data-build="0" hidden></i>
                        </div>
                        <span class="ps-tl-val-head">Timing</span>
                    </div>
                    ${visibleCount ? `
                        ${visibleTracks.map(tr => {
                            const el = byId.get(tr.elId);
                            const name = displayName(el);
                            const selected = state.selectedIds.has(tr.elId);
                            const start = tr.startSec + tr.motion.enter.delaySec;
                            const dur = Math.max(0.08, tr.motion.enter.durationSec);
                            const enterLabel = tr.motion.enter.type === 'none' ? 'Appear' : tr.motion.enter.type;
                            const stepVal = tr.buildIndex ? `step:${tr.buildIndex}` : 'slide';
                            const morphCount = Object.keys(el?.stepStates || {}).length;
                            return `<div class="ps-tl-row${selected ? ' selected' : ''}">
                                <button type="button" class="ps-tl-name" data-tl-select="${esc(tr.elId)}">
                                    <span class="ps-tl-name-text">${esc(name)}</span>
                                    ${scope === 'all' && morphCount ? `<small>Morphs in ${morphCount} step${morphCount === 1 ? '' : 's'}</small>` : ''}
                                </button>
                                <div class="ps-tl-reveal-cell">
                                    <select class="ps-tl-reveal" data-tl-reveal="${esc(tr.elId)}" aria-label="Entry step for ${esc(name)}">
                                        <option value="slide"${stepVal === 'slide' ? ' selected' : ''}>Base (entry)</option>
                                        ${Array.from({ length: maxStep }, (_, i) => {
                                            const idx = i + 1;
                                            const hasDef = stepsList.some(s => Number(s.index) === idx);
                                            const lbl = hasDef ? stepLabelOf(idx, stepsList) : `Step ${idx} (+ New)`;
                                            return `<option value="step:${idx}"${stepVal === `step:${idx}` ? ' selected' : ''}>${esc(lbl)}</option>`;
                                        }).join('')}
                                    </select>
                                </div>
                                <div class="ps-tl-lane">
                                    <div class="ps-tl-bar${tr.buildIndex ? ' is-build' : ''}" data-tl-item="${esc(tr.id)}" style="left:${(start / duration) * 100}%;width:${(dur / duration) * 100}%">
                                        <span class="ps-tl-bar-label" tabindex="0" role="slider" aria-label="${esc(name)} start time" aria-valuemin="0" aria-valuemax="3600" aria-valuenow="${start.toFixed(2)}">${esc(enterLabel)}</span>
                                        ${tr.motion.enter.type !== 'none' ? `<button type="button" class="ps-tl-resize" data-tl-resize aria-label="${esc(name)} entrance duration" title="Drag to resize entrance duration"></button>` : ''}
                                    </div>
                                    <i class="ps-tl-playhead" data-build="${tr.buildIndex || 0}" hidden></i>
                                </div>
                                <span class="ps-tl-val">${start.toFixed(2)}–${tr.endSec.toFixed(2)}s</span>
                            </div>`;
                        }).join('')}
                        ${morphRows.map(mr => {
                            const name = displayName(mr.el);
                            const selected = state.selectedIds.has(mr.elId);
                            return `<div class="ps-tl-row is-morph-row${selected ? ' selected' : ''}">
                                <button type="button" class="ps-tl-name" data-tl-select="${esc(mr.elId)}">
                                    <span class="ps-tl-name-text">${esc(name)}</span>
                                    <small>${esc(mr.summary || 'Morph')}</small>
                                </button>
                                <div class="ps-tl-reveal-cell">
                                    <span class="ps-tl-morph-pill" title="This layer morphs its position or style on ${esc(activeStepLabel)}">Morphs</span>
                                </div>
                                <div class="ps-tl-lane">
                                    <div class="ps-tl-bar is-morph" data-tl-morph="${esc(mr.elId)}" style="left:0%;width:${(mr.durationSec / duration) * 100}%" title="Morph transition (${mr.durationSec.toFixed(2)}s — edit in Step Settings)">
                                        <span class="ps-tl-bar-label">Morph · ${mr.durationSec.toFixed(2)}s</span>
                                    </div>
                                    <i class="ps-tl-playhead" data-build="${activeStep}" hidden></i>
                                </div>
                                <span class="ps-tl-val">0.00–${mr.durationSec.toFixed(2)}s</span>
                            </div>`;
                        }).join('')}
                    ` : `<div class="ps-tl-empty">
                        ${tracks.length && scope === 'step'
                            ? `No layers enter or morph on <strong>${esc(activeStepLabel)}</strong>. Add a layer while on this Step, move an existing layer to morph it, or <button type="button" class="ps-tl-link-btn" data-tl-show-all>View All Steps</button>.`
                            : 'Add layers to this slide to adjust entrance timing, morphs, and step progression.'}
                    </div>`}
                </div>
            </div>` : ''}
        `;

        cursors = [...root.querySelectorAll('.ps-tl-playhead')];
        root.querySelector('[data-tl-toggle]')?.addEventListener('click', () => {
            open = !open;
            try { localStorage.setItem(OPEN_KEY, String(open)); } catch {}
            if (!open && previewActive) exitPreview();
            refresh();
        });

        if (open) {
            root.querySelectorAll('[data-tl-scope]').forEach(btn => {
                btn.addEventListener('click', () => setScope(btn.dataset.tlScope));
            });
            root.querySelector('[data-tl-show-all]')?.addEventListener('click', () => setScope('all'));
            root.querySelector('[data-tl-edit]')?.addEventListener('click', exitPreview);
            root.querySelector('[data-tl-play]')?.addEventListener('click', togglePlay);
            root.querySelector('[data-tl-replay]')?.addEventListener('click', () => enterPreview(true));
            root.querySelector('[data-tl-build-prev]')?.addEventListener('click', () => stepBuild(true));
            root.querySelector('[data-tl-build-next]')?.addEventListener('click', () => stepBuild(false));
            root.querySelector('[data-tl-stagger-builds]')?.addEventListener('click', applySequentialSteps);
            root.querySelector('[data-tl-clear-builds]')?.addEventListener('click', clearAllSteps);
            root.querySelectorAll('[data-tl-reveal]').forEach(sel => {
                sel.addEventListener('change', () => setLayerStep(sel.dataset.tlReveal, sel.value));
            });
            root.querySelector('[data-tl-time]')?.addEventListener('change', e => seekTo(e.target.value));
            root.querySelector('[data-tl-zoom-fit]')?.addEventListener('click', () => setZoom(100, true));
            root.querySelector('[data-tl-zoom-out]')?.addEventListener('click', () => setZoom(zoom <= 100 ? Math.max(25, zoom - 25) : zoom - 50));
            root.querySelector('[data-tl-zoom-in]')?.addEventListener('click', () => setZoom(zoom < 100 ? Math.min(100, zoom + 25) : zoom + 50));
            const zoomInput = root.querySelector('[data-tl-zoom]');
            zoomInput?.addEventListener('input', () => {
                zoom = Number(zoomInput.value);
                if (!zoomRaf) zoomRaf = requestAnimationFrame(() => { zoomRaf = 0; layoutZoom(); });
            });
            zoomInput?.addEventListener('change', () => {
                if (zoomRaf) { cancelAnimationFrame(zoomRaf); zoomRaf = 0; }
                setZoom(zoomInput.value);
            });
            root.querySelectorAll('[data-tl-select]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (previewActive) exitPreview();
                    setSelection([btn.dataset.tlSelect]);
                });
            });
            root.querySelectorAll('[data-tl-morph]').forEach(bar => {
                bar.addEventListener('click', () => {
                    if (previewActive) exitPreview();
                    setSelection([bar.dataset.tlMorph]);
                });
            });
            lastTicks = '';
            layoutZoom(false);
            const vp = root.querySelector('.ps-tl-scroll');
            if (vp) { vp.scrollTop = scrollTop; vp.scrollLeft = scrollLeft; }
        }
        updateClock();
    }

    const resizeObserver = new ResizeObserver(() => { if (open && !destroyed) layoutZoom(); });
    resizeObserver.observe(root);

    const onVisibilityChange = () => {
        if (document.hidden) {
            stopClock();
            renderer?.pause?.();
        } else if (open) {
            updateClock();
        }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return {
        refresh,
        refreshVariables,
        exitPreview,
        isPreviewing: () => previewActive,
        destroy() {
            destroyed = true;
            stopClock();
            if (raf) cancelAnimationFrame(raf);
            if (zoomRaf) cancelAnimationFrame(zoomRaf);
            resizeObserver.disconnect();
            document.removeEventListener('visibilitychange', onVisibilityChange);
            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('keydown', onKeyDown);
            renderer?.destroy?.();
            renderer = null;
        }
    };
}
