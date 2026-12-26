import { escapeMotionHtml as esc } from '../motion-controls.js';
import { createPresentationTimingControls } from './credit-suite-presentation-timing.js';
import { createPresentationBuildControls } from './credit-suite-presentation-builds.js';

export function mountPresentationTimeline({ root, state, stage }) {
    const engine = window.StreamPulseCreditSuiteEngine;
    let blockId = '', info = null, duration = 8, axisDuration = 8, timer = 0, drag = null, raf = 0, plotWidth = 0;
    let cursors = [], clock = null, timeInput = null, buildButton = null, previousBuildButton = null;
    let renderedKey = '';
    let inView = true;
    let zoom = 100, zoomRaf = 0, lastTicks = '';
    const zoomKey = 'streampulse.credit-suite.presentation-timeline-zoom';
    try { zoom = Math.max(5, Math.min(800, Number(localStorage.getItem(zoomKey)) || 100)); } catch {}
    const timingControls = createPresentationTimingControls({ state, stage });
    const buildControls = createPresentationBuildControls({ state, stage });
    const advancedKey = 'streampulse.credit-suite.advanced-timing';
    let advanced = false;
    try { advanced = localStorage.getItem(advancedKey) === 'true'; } catch {}
    const helpKey = 'streampulse.credit-suite.timing-help';
    let helpOpen = false;
    try { helpOpen = localStorage.getItem(helpKey) === 'true'; } catch {}
    root.setAttribute('aria-label', 'Slide item timeline');

    function layoutZoom(preserveAnchor = true) {
        const viewport = root.querySelector('.cs-cue-timeline-scroll'), grid = root.querySelector('.cs-cue-timeline-grid');
        const ruler = root.querySelector('[data-cue-ruler]');
        if (!viewport || !ruler || !viewport.clientWidth) return;
        const anchor = preserveAnchor ? viewport.scrollLeft / Math.max(1, plotWidth) * axisDuration : 0;
        axisDuration = zoom < 100 ? Math.max(duration, Math.min(3600, duration * 100 / zoom)) : duration;
        const fixed = ruler.parentElement.clientWidth - ruler.clientWidth;
        const fitted = Math.max(parseFloat(getComputedStyle(grid).minWidth) || 0, viewport.clientWidth);
        const width = Math.round(fixed + (fitted - fixed) * Math.max(100, zoom) / 100);
        if (grid.style.width !== `${width}px`) grid.style.width = `${width}px`;
        plotWidth = ruler.clientWidth;
        if (preserveAnchor) viewport.scrollLeft = anchor / axisDuration * plotWidth;
        root.querySelector('[data-timeline-zoom]').value = zoom;
        root.querySelector('[data-zoom-value]').textContent = `${zoom}% · ${Number(axisDuration.toFixed(1))}s`;
        root.querySelector('[data-zoom-fit]').setAttribute('aria-pressed', String(zoom === 100));
        root.querySelector('[data-zoom-out]').disabled = zoom === 5;
        root.querySelector('[data-zoom-in]').disabled = zoom === 800;
        ruler.setAttribute('aria-valuemax', String(axisDuration));
        root.querySelectorAll('[data-timing-item]').forEach(bar => {
            const track = info.tracks.find(item => item.id === bar.dataset.timingItem);
            if (!track) return;
            bar.style.left = `${(track.startSec + track.motion.enter.delaySec) / axisDuration * 100}%`;
            bar.style.width = `${Math.max(.08, track.motion.enter.durationSec) / axisDuration * 100}%`;
        });
        const targetStep = Math.max(axisDuration * 80 / Math.max(1, plotWidth), axisDuration / 200);
        const step = [.01, .02, .05, .1, .2, .5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 3600].find(value => value >= targetStep) || 7200;
        const signature = `${axisDuration}:${step}`;
        if (lastTicks !== signature) {
            lastTicks = signature;
            ruler.querySelectorAll('span').forEach(node => node.remove());
            const ticks = document.createDocumentFragment();
            for (let index = 0; index * step <= axisDuration + .001; index++) {
                const at = index * step, tick = document.createElement('span');
                tick.style.left = `${at / axisDuration * 100}%`;
                tick.textContent = `${at.toFixed(step < .1 ? 2 : step < 1 ? 1 : 0)}s`;
                if (Math.abs(at - axisDuration) < .001) tick.dataset.cueTickEnd = '';
                ticks.append(tick);
            }
            ruler.prepend(ticks);
            grid.style.setProperty('--cs-cue-tick-width', `${step / axisDuration * 100}%`);
        }
        updateClock();
    }
    function setZoom(value, reset = false) {
        zoom = Math.max(5, Math.min(800, Math.round(Number(value) / 5) * 5 || 100));
        layoutZoom(!reset);
        if (reset) root.querySelector('.cs-cue-timeline-scroll').scrollLeft = 0;
        try { localStorage.setItem(zoomKey, String(zoom)); } catch {}
    }
    function stopClock() { clearTimeout(timer); timer = 0; }
    function updateClock() {
        stopClock();
        if (document.hidden || !inView || root.hidden || state.store.studioView !== 'timing' || !info) return;
        const preview = stage.renderer.getPreviewState();
        if (!preview || preview.cueId !== blockId) return;
        const t = preview.layout ? 0 : preview.timeSec;
        const next = info.builds.find(build => !Number.isFinite(preview.buildTimes[build]));
        const completed = info.builds.filter(build => Number.isFinite(preview.buildTimes[build])).length;
        if (clock) {
            const text = preview.layout ? `Edit layout / all items shown${info.builds.length ? ` / ${info.builds.length} click builds` : ''}`
                : `${preview.playing ? 'Playing' : 'Paused'} / ${t.toFixed(1)}s${info.builds.length ? ` / Reveals ${completed}/${info.builds.length}${next ? ` / Next: Build ${next}` : ''}` : ''}`;
            if (clock.textContent !== text) clock.textContent = text;
        }
        if (timeInput && document.activeElement !== timeInput) timeInput.value = t.toFixed(1);
        if (buildButton) buildButton.disabled = !preview.layout && !next;
        if (previousBuildButton) previousBuildButton.disabled = preview.layout || !completed;
        for (const cursor of cursors) {
            const build = Number(cursor.dataset.build || 0);
            const anchor = build ? preview.buildTimes[build] : 0;
            cursor.hidden = preview.layout || !Number.isFinite(anchor) || t < anchor;
            cursor.style.transform = `translateX(${Math.max(0, Math.min(1, (t - (anchor || 0)) / axisDuration)) * plotWidth}px)`;
        }
        const ruler = root.querySelector('[data-cue-ruler]');
        if (ruler) ruler.setAttribute('aria-valuenow', t.toFixed(1));
        if (preview.playing && !drag) timer = setTimeout(updateClock, 80);
    }

    function changeTiming(item, value, resize = false) {
        state.mutateProject(project => {
            const block = project.blocks.find(block => block.id === blockId);
            const target = item.isClip ? project.tracks.flatMap(track => track.clips).find(clip => clip.id === item.id)
                : block?.composite?.elements.find(element => element.id === item.id);
            if (!target) return;
            const motion = item.isClip ? engine.normalizeItemMotion(target.motion || { startMode: 'at' }) : engine.normalizeLayerMotion(target.motion);
            if (resize) {
                if (motion.enter.type === 'inherit') motion.enter = { ...item.motion.enter };
                motion.enter.durationSec = Math.max(.05, Math.min(30, value));
            }
            else if (item.buildIndex) {
                motion.startMode = 'build'; motion.buildIndex = item.buildIndex;
                motion.delaySec = Math.max(0, value);
            } else {
                motion.startMode = 'at'; motion.atSec = Math.max(0, value); motion.delaySec = 0;
            }
            if (!resize) {
                if (motion.enter.type === 'inherit' && item.motion.enter.delaySec) motion.enter = { ...item.motion.enter };
                motion.enter.delaySec = 0;
                if (item.isClip) target.anchorOffsetSec = 0;
            }
            target.motion = motion;
        }, { reason: 'project-structure' });
    }

    function seconds(event, bounds) {
        return Math.max(0, Math.min(3600, (event.clientX - bounds.left) / bounds.width * axisDuration));
    }
    function finishDrag(event) {
        if (!drag) return;
        const current = drag; drag = null;
        if (raf) cancelAnimationFrame(raf); raf = 0;
        window.removeEventListener('pointermove', moveDrag);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);
        if (event.type !== 'pointercancel') {
            if (current.projectId === state.store.project?.id) {
                if (current.item) changeTiming(current.item, current.value, current.resize);
                else stage.seek(current.value);
            } else refresh();
        } else refresh();
        updateClock();
    }
    function moveDrag(event) {
        if (!drag) return;
        if (drag.item) {
            const delta = (event.clientX - drag.startX) / drag.bounds.width * axisDuration;
            drag.value = Math.round(Math.max(drag.resize ? .05 : 0, Math.min(drag.resize ? 30 : 3600, drag.initial + delta)) * 100) / 100;
        } else drag.value = Math.round(seconds(event, drag.bounds) * 100) / 100;
        if (!raf) raf = requestAnimationFrame(() => {
            raf = 0;
            if (!drag) return;
            if (!drag.item) stage.seek(drag.value);
            else {
                const start = drag.resize ? drag.item.startSec + drag.item.motion.enter.delaySec : drag.value;
                const width = drag.resize ? drag.value : drag.item.motion.enter.durationSec;
                drag.bar.style.left = `${start / axisDuration * 100}%`;
                drag.bar.style.width = `${Math.max(.08, width) / axisDuration * 100}%`;
                drag.bar.textContent = `${drag.value.toFixed(2)}s`;
            }
        });
    }
    function startDrag(event) {
        if (event.button !== 0 || drag) return;
        const bar = event.target.closest('[data-timing-item]');
        const ruler = event.target.closest('[data-cue-ruler]');
        if (!bar && !ruler) return;
        event.preventDefault(); stage.pause(); stopClock();
        const item = bar ? info.tracks.find(track => track.id === bar.dataset.timingItem) : null;
        const bounds = (bar ? bar.parentElement : ruler).getBoundingClientRect();
        const resize = Boolean(event.target.closest('[data-duration-handle]'));
        const initial = item ? resize ? item.motion.enter.durationSec : item.startSec + item.motion.enter.delaySec : seconds(event, bounds);
        drag = { item, bar, bounds, resize, initial, value: initial, startX: event.clientX, projectId: state.store.project.id };
        if (!item) stage.seek(initial);
        window.addEventListener('pointermove', moveDrag);
        window.addEventListener('pointerup', finishDrag);
        window.addEventListener('pointercancel', finishDrag);
    }
    root.addEventListener('pointerdown', startDrag);
    root.addEventListener('keydown', event => {
        const bar = event.target.closest('[data-timing-item]');
        if (!bar || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation(); stage.pause();
        const item = info.tracks.find(track => track.id === bar.dataset.timingItem), resize = event.target.hasAttribute('data-duration-handle');
        const value = (resize ? item.motion.enter.durationSec : item.startSec + item.motion.enter.delaySec) + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : .1);
        changeTiming(item, value, resize);
        const next = root.querySelector(`[data-timing-item="${CSS.escape(item.id)}"] ${resize ? '[data-duration-handle]' : '[data-start-handle]'}`);
        next?.focus();
    });

    function refresh() {
        if (drag) return;
        stopClock();
        const project = state.store.project;
        if (project?.mode !== 'presentation' || state.store.studioView !== 'timing') { root.hidden = true; info = null; return; }
        root.hidden = false;
        const selected = state.getSelectedBlock();
        const clip = state.getSelectedClip()?.clip;
        const block = selected?.enabled && selected.type !== 'spacer' ? selected : project.blocks.find(block =>
            block.enabled && block.type !== 'spacer' && block.id === (clip?.anchorBlockId || stage.renderer.getPreviewState()?.cueId || blockId));
        if (!block) { info = null; root.innerHTML = '<div class="cs-cue-empty">Select or add a slide to edit its item timeline.</div>'; return; }
        blockId = block.id; info = engine.cueInfo(project, block);
        info.tracks = info.tracks.map(track => {
            const offset = track.isClip ? project.tracks.flatMap(track => track.clips).find(clip => clip.id === track.id)?.anchorOffsetSec || 0 : 0;
            return { ...track, startSec: track.startSec + offset, endSec: track.endSec + offset };
        });
        duration = Math.max(5, info.automaticEndSec + 1, ...info.tracks.map(track => track.endSec + 1),
            block.cue.advance === 'auto' ? block.cue.dwellSec : block.cue.exportDurationSec || 0);
        const names = new Map([...(block.composite?.elements || []).map(element => [element.id, element.name || element.id]),
            ...project.tracks.flatMap(track => track.clips.map(clip => [clip.id, clip.name || clip.id]))]);
        const selectedIds = state.store.compositeElementOwner === `${project.id}:${blockId}` ? state.store.compositeElementIds || [] : [];
        const key = `${project.id}:${blockId}`, oldScroll = root.querySelector('.cs-cue-timeline-scroll');
        const scroll = renderedKey === key ? { top: oldScroll?.scrollTop || 0, left: oldScroll?.scrollLeft || 0 } : { top: 0, left: 0 };
        renderedKey = key;
        root.classList.toggle('cs-simple-builds', !advanced);
        root.innerHTML = `<div class="cs-timeline-head"><div><strong>${advanced ? 'Slide Timeline' : 'Reveal Steps'}</strong><span class="cs-cue-subtitle">${esc(block.title || block.id)} / ${info.tracks.length} items</span></div>
            <div class="cs-topbar-group"><button type="button" class="cs-btn cs-btn-sm" data-advanced-timing aria-pressed="${advanced}">${advanced ? 'Simple Reveals' : 'Advanced Timeline'}</button><div class="cs-cue-zoom" role="group" aria-label="Timeline scale">
            <button type="button" class="cs-btn cs-btn-sm" data-zoom-fit title="Fit the complete slide timeline">Fit</button>
            <button type="button" class="cs-btn cs-btn-sm" data-zoom-out aria-label="Zoom timeline out"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14"/></svg></button>
            <label>Zoom <input type="range" min="5" max="800" step="5" value="${zoom}" data-timeline-zoom aria-label="Timeline zoom"></label><output data-zoom-value>${zoom}%</output>
            <button type="button" class="cs-btn cs-btn-sm" data-zoom-in aria-label="Zoom timeline in"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg></button></div>
            <button type="button" class="cs-btn cs-btn-sm" data-preview-run>Replay Slide</button>
            ${info.builds.length ? '<button type="button" class="cs-btn cs-btn-sm" data-preview-build-back title="Undo the last reveal locally, not in OBS">Previous Reveal</button><button type="button" class="cs-btn cs-btn-sm" data-preview-build title="Reveal the next group locally, not in OBS">Next Reveal</button>' : '<span class="cs-cue-subtitle">Assign a reveal step to enable preview controls</span>'}
            <button type="button" class="cs-btn cs-btn-sm" data-preview-reset>Edit Layout</button>
            <label class="cs-tl-inline-num">Time<input type="number" min="0" max="3600" step=".1" value="0" data-preview-time aria-label="Preview cue time in seconds">s</label></div></div>
            ${buildControls.html(info, names)}
            <div class="cs-cue-timing-help"><span data-preview-clock></span><details class="cs-cue-help"${helpOpen ? ' open' : ''}><summary>Timing Help</summary><p>Drag bars for independent starts and their right edges for duration. Click the ruler to scrub; scroll for more tracks. For manual reveals, choose <strong>One Item per Click</strong> below and <strong>Set Click Builds</strong>. Play Slide, then Next Build reveals one item per click; earlier items remain shown. Use matching group numbers to reveal items together. This timeline is local; Live Output / OBS controls broadcast output.</p></details></div>
            <div class="cs-cue-timeline-scroll"><div class="cs-cue-timeline-grid">
            <div class="cs-cue-row cs-cue-ruler"><span>Item / trigger</span><div data-cue-ruler role="slider" tabindex="0" aria-label="Slide preview playhead" aria-valuemin="0" aria-valuemax="${duration}">
                <i class="cs-cue-playhead" data-build="0"></i></div><span>Entrance</span></div>
            ${info.tracks.map(track => {
                const start = track.startSec + track.motion.enter.delaySec, selected = selectedIds.includes(track.id);
                return `<div class="cs-cue-row${selected ? ' selected' : ''}"><button type="button" class="cs-cue-item-name" data-track-select="${esc(track.id)}">${esc(names.get(track.id))}<small>${track.buildIndex ? `Build ${track.buildIndex} / relative to its trigger` : 'After slide entrance'}</small></button>
                    <div class="cs-cue-lane"><div class="cs-cue-entrance${track.buildIndex ? ' manual' : ''}" role="group" data-timing-item="${esc(track.id)}" style="left:${start / duration * 100}%;width:${Math.max(.08, track.motion.enter.durationSec) / duration * 100}%">
                    <span data-start-handle tabindex="0" role="slider" aria-label="${esc(names.get(track.id))} entrance start" aria-valuemin="0" aria-valuemax="3600" aria-valuenow="${start}">${esc(track.motion.enter.type === 'none' ? 'Appear' : track.motion.enter.type)}</span>${track.motion.enter.type !== 'none' ? `<button type="button" data-duration-handle aria-label="${esc(names.get(track.id))} entrance duration ${track.motion.enter.durationSec.toFixed(2)} seconds" title="Drag or use Left/Right to change entrance duration"></button>` : ''}</div>
                    <i class="cs-cue-playhead" data-build="${track.buildIndex}"></i></div><span class="cs-cue-timing-value">${start.toFixed(2)}-${track.endSec.toFixed(2)}s</span></div>`;
            }).join('') || '<p class="cs-cue-empty">This slide has no independent items. Add a Composite Card for staggered text, logos and numbers.</p>'}
            </div></div>
            ${timingControls.html(block, selectedIds)}`;
        clock = root.querySelector('[data-preview-clock]'); timeInput = root.querySelector('[data-preview-time]');
        buildButton = root.querySelector('[data-preview-build]'); cursors = [...root.querySelectorAll('.cs-cue-playhead')];
        previousBuildButton = root.querySelector('[data-preview-build-back]');
        const viewport = root.querySelector('.cs-cue-timeline-scroll');
        root.querySelector('[data-advanced-timing]').onclick = () => {
            advanced = !advanced;
            try { localStorage.setItem(advancedKey, String(advanced)); } catch {}
            refresh();
            root.dispatchEvent(new Event('cs-presentation-layout', { bubbles: true }));
        };
        buildControls.bind(root, block, info);
        lastTicks = ''; layoutZoom(false);
        viewport.scrollTop = scroll.top; viewport.scrollLeft = scroll.left;
        root.querySelector('[data-zoom-fit]').onclick = () => setZoom(100, true);
        root.querySelector('[data-zoom-in]').onclick = () => setZoom(zoom < 100 ? Math.min(100, zoom * 2) : zoom + 50);
        root.querySelector('[data-zoom-out]').onclick = () => setZoom(zoom <= 100 ? Math.max(5, zoom / 2) : zoom - 50);
        const zoomInput = root.querySelector('[data-timeline-zoom]');
        zoomInput.oninput = () => {
            zoom = Number(zoomInput.value);
            if (!zoomRaf) zoomRaf = requestAnimationFrame(() => { zoomRaf = 0; layoutZoom(); });
        };
        zoomInput.onchange = () => {
            if (zoomRaf) cancelAnimationFrame(zoomRaf); zoomRaf = 0;
            setZoom(zoomInput.value);
        };
        timingControls.bind(root, block, selectedIds);
        root.querySelector('[data-preview-run]').onclick = () => stage.renderer.restartPreview();
        if (buildButton) buildButton.onclick = () => { stage.renderer.previewBuild(); stage.play(); updateClock(); };
        if (previousBuildButton) previousBuildButton.onclick = () => { stage.renderer.previewBuild(true); updateClock(); };
        root.querySelector('.cs-cue-help').ontoggle = event => {
            if (!event.currentTarget.isConnected) return;
            helpOpen = event.currentTarget.open;
            try { localStorage.setItem(helpKey, String(helpOpen)); } catch {}
            root.dispatchEvent(new Event('cs-presentation-layout', { bubbles: true }));
        };
        root.querySelector('[data-preview-reset]').onclick = () => stage.renderer.previewCue(blockId);
        timeInput.onchange = event => { stage.pause(); stage.seek(Number(event.target.value)); updateClock(); };
        root.querySelector('[data-cue-ruler]').onkeydown = event => {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation(); stage.pause(); stage.seek(Math.max(0, stage.getTime() + (event.key === 'ArrowLeft' ? -.1 : .1))); updateClock();
        };
        root.querySelectorAll('[data-track-select]').forEach(button => button.onclick = event => {
            const id = button.dataset.trackSelect;
            if (info.tracks.find(track => track.id === id)?.isClip) {
                state.setSelection('clip', id, project.tracks.find(track => track.clips.some(clip => clip.id === id))?.id); return;
            }
            const ids = new Set(event.shiftKey || event.metaKey || event.ctrlKey ? selectedIds : []);
            if (ids.has(id)) ids.delete(id); else ids.add(id);
            state.store.compositeElementId = id; state.store.compositeElementIds = [...ids];
            state.store.compositeElementOwner = `${project.id}:${blockId}`; state.store.compositeTab = 'motion';
            state.setSelection('block', blockId, null, { composite: true }); state.emit('ui');
        });
        updateClock();
    }
    const unsubscribe = stage.subscribePlayback(reason => { if (reason === 'state' || !timer) updateClock(); });
    const resize = new ResizeObserver(() => {
        layoutZoom();
    });
    resize.observe(root);
    const visibility = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; updateClock(); });
    visibility.observe(root);
    document.addEventListener('visibilitychange', updateClock);
    return { refresh, destroy() {
        if (drag) finishDrag({ type: 'pointercancel' });
        stopClock(); unsubscribe(); resize.disconnect(); visibility.disconnect(); document.removeEventListener('visibilitychange', updateClock);
        if (raf) cancelAnimationFrame(raf);
        if (zoomRaf) cancelAnimationFrame(zoomRaf);
    } };
}
