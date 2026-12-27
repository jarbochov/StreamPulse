import { createCreditSuiteRenderer } from './credit-suite-renderer.js';
import { mountCompositeStageControls } from './credit-suite-composite.js';
import { mountPresentationPathStage } from './credit-suite-presentation-path.js';

function fmtTimecode(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const rem = (s % 60).toFixed(1).padStart(4, '0');
    return `${String(m).padStart(2, '0')}:${rem}`;
}

export function mountCreditSuiteStage({ state, onTimeTick }) {
    const areaEl = document.getElementById('cs-stage-canvas-area');
    const frameEl = document.getElementById('cs-stage-frame');
    const scalerEl = document.getElementById('cs-stage-scaler');
    const overlayEl = document.getElementById('cs-stage-overlay');
    const reflowPill = document.getElementById('cs-reflow-pill');
    const audioPill = document.getElementById('cs-audio-pill');
    const timecodeEl = document.getElementById('cs-timecode');
    const playBtn = document.getElementById('cs-btn-play');
    const restartBtn = document.getElementById('cs-btn-restart');
    const stepBackBtn = document.getElementById('cs-btn-step-back');
    const stepFwdBtn = document.getElementById('cs-btn-step-fwd');
    const speedSel = document.getElementById('cs-playback-speed');
    const guidesBtn = document.getElementById('cs-btn-guides');
    const snapBtn = document.getElementById('cs-btn-snap');
    const zoomSelect = document.getElementById('cs-stage-zoom');
    const backdropBtns = document.querySelectorAll('[data-cs-backdrop]');
    let stageZoom = 1, snapping = true;
    try {
        const savedZoom = localStorage.getItem('sp_cs_stage_zoom');
        if (zoomSelect && [...zoomSelect.options].some(option => option.value === savedZoom)) stageZoom = Number(savedZoom);
        snapping = localStorage.getItem('sp_cs_snap') !== 'off';
    } catch {}
    if (zoomSelect) zoomSelect.value = String(stageZoom);
    state.store.compositeSnapEnabled = snapping;

    const disposeCompositeControls = mountCompositeStageControls(scalerEl, state, {
        onDragStart: () => { renderer.pause(); updatePlayButton(); }
    });
    let currentScale = 0.5;
    let lastReflowZone = '';
    let lastPlayingUi = null;
    let dragState = null;
    let dragRafId = 0;
    let pendingDragRect = null;
    let needsStageSync = false;
    let disposePath = null;

    let audioReadyState = { total: 0, loaded: 0, ready: true };
    const playbackListeners = new Set();

    const renderer = createCreditSuiteRenderer(scalerEl, {
        interactive: true,
        deterministic: false,
        resolveVariable: value => state.variableFeed.resolve(value),
        getNativeStatus: () => state.variableFeed.getStatus(),
        onSolved: solved => {
            state.setSolved(solved);
            fitStage();
            renderGizmo();
        },
        onStateChange: () => {
            updatePlayButton();
            playbackListeners.forEach(listener => listener('state'));
        },
        onAudioLoadStatus: status => {
            audioReadyState = status || { total: 0, loaded: 0, ready: true };
            if (!audioPill) return;
            if (!audioReadyState.total) {
                audioPill.style.display = 'none';
                return;
            }
            audioPill.style.display = '';
            if (audioReadyState.ready) {
                audioPill.textContent = audioReadyState.total === 1 ? 'Audio Ready' : `Audio Ready (${audioReadyState.total})`;
                audioPill.className = 'cs-pill saved';
            } else {
                audioPill.textContent = `Buffering Audio ${audioReadyState.loaded}/${audioReadyState.total}…`;
                audioPill.className = 'cs-pill dirty';
            }
        },
        onTimeUpdate: frame => {
            window.__csStudioTime = frame.timeSec;
            if (timecodeEl) {
                timecodeEl.textContent = renderer.getPreviewState?.()?.layout ? 'Layout' : `${fmtTimecode(frame.timeSec)} / ${frame.durationSec == null ? 'Hold' : fmtTimecode(frame.durationSec)}`;
            }
            if (reflowPill && frame.reflow.zone !== lastReflowZone) {
                lastReflowZone = frame.reflow.zone;
                if (frame.reflow.zone === 'right') {
                    reflowPill.textContent = 'Reflow: Right';
                    reflowPill.className = 'cs-pill saved';
                } else if (frame.reflow.zone === 'left') {
                    reflowPill.textContent = 'Reflow: Left';
                    reflowPill.className = 'cs-pill dirty';
                } else {
                    reflowPill.textContent = 'Column: Center';
                    reflowPill.className = 'cs-pill';
                }
            }
            if (onTimeTick) onTimeTick(frame);
            playbackListeners.forEach(listener => listener('time'));
        },
        onClipSelect: (trackId, clipId) => {
            state.setSelection('clip', clipId, trackId);
        }
    });

    function updatePlayButton() {
        if (!playBtn) return;
        const playing = renderer.isPlaying();
        const presentation = state.store.project?.mode === 'presentation';
        const signature = `${playing}:${presentation}`;
        if (signature === lastPlayingUi) return;
        lastPlayingUi = signature;
        playBtn.innerHTML = playing
            ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Pause'
            : `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg> ${presentation ? 'Play Slide' : 'Play'}`;
        playBtn.title = presentation ? 'Play or pause this local slide preview (Space); never changes OBS' : 'Play / Pause (Space)';
        const previewLabel = document.getElementById('cs-preview-label');
        if (previewLabel) previewLabel.hidden = !presentation;
        if (restartBtn) restartBtn.title = presentation ? 'Restart this local slide, including its item builds' : 'Restart from 00:00';
    }

    function fitStage() {
        const proj = renderer.getProject() || state.store.project;
        if (!proj || !areaEl || !frameEl || !scalerEl) return;
        const cw = proj.canvas.width || 1920;
        const ch = proj.canvas.height || 1080;
        const rect = areaEl.getBoundingClientRect();
        const availW = Math.max(200, rect.width - 28);
        const availH = Math.max(proj.mode === 'presentation' ? 1 : 140, rect.height - 28);
        const scale = Math.min(availW / cw, availH / ch) * stageZoom;
        currentScale = scale;

        frameEl.style.width = `${Math.round(cw * scale)}px`;
        frameEl.style.height = `${Math.round(ch * scale)}px`;
        scalerEl.style.width = `${cw}px`;
        scalerEl.style.height = `${ch}px`;
        scalerEl.style.transform = `scale(${scale})`;
    }

    function applyBackdropAndGuides() {
        if (frameEl) {
            frameEl.classList.remove('backdrop-checker', 'backdrop-dark', 'backdrop-light');
            frameEl.classList.add(`backdrop-${state.store.backdrop}`);
        }
        backdropBtns.forEach(btn => {
            const active = btn.dataset.csBackdrop === state.store.backdrop;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });
        guidesBtn?.classList.toggle('cs-btn-primary', state.store.showGuides);
        snapBtn?.classList.toggle('cs-btn-primary', state.store.compositeSnapEnabled);
        snapBtn?.setAttribute('aria-pressed', String(state.store.compositeSnapEnabled));
        renderGizmo();
    }

    function snapPercent(val, targets = [0, 5, 50, 95, 100], threshold = 1.2) {
        for (const t of targets) {
            if (Math.abs(val - t) <= threshold) return t;
        }
        return Number(val.toFixed(2));
    }

    function renderGizmo() {
        disposePath?.(); disposePath = null;
        scalerEl.querySelectorAll('.cs-composite-element').forEach(element => {
            const ids = state.store.compositeElementIds || [state.store.compositeElementId];
            const isSelectedBlock = element.closest('.cs-block')?.dataset.blockId === state.store.selection.id;
            element.classList.toggle('cs-composite-multi-selected', isSelectedBlock && ids.length > 1);
            element.classList.toggle('cs-composite-selected', isSelectedBlock && ids.includes(element.dataset.compositeId));
        });
        if (!overlayEl || !state.store.project) return;
        let html = '';
        if (state.store.showGuides) {
            html += '<div class="cs-guide-safe"></div><div class="cs-guide-center-v"></div><div class="cs-guide-center-h"></div>';
        }
        const sel = state.getSelectedClip();
        if (sel?.clip && sel.clip.enabled !== false && sel.clip.elementType !== 'audio' && sel.track?.layer !== 'audio') {
            const c = renderer.getProject()?.tracks.flatMap(track => track.clips).find(clip => clip.id === sel.clip.id) || sel.clip;
            html += `
                <div class="cs-clip-gizmo" id="cs-active-gizmo" style="left:${c.x}%;top:${c.y}%;width:${c.width}%;height:${c.height}%;">
                    <div class="cs-gizmo-handle" data-dir="nw"></div>
                    <div class="cs-gizmo-handle" data-dir="n"></div>
                    <div class="cs-gizmo-handle" data-dir="ne"></div>
                    <div class="cs-gizmo-handle" data-dir="e"></div>
                    <div class="cs-gizmo-handle" data-dir="se"></div>
                    <div class="cs-gizmo-handle" data-dir="s"></div>
                    <div class="cs-gizmo-handle" data-dir="sw"></div>
                    <div class="cs-gizmo-handle" data-dir="w"></div>
                </div>
            `;
        }
        overlayEl.innerHTML = html;
        disposePath = mountPresentationPathStage({ root: overlayEl, scaler: scalerEl, state });

        const gizmo = overlayEl.querySelector('#cs-active-gizmo');
        if (gizmo && sel?.clip) {
            if (['x', 'y', 'width', 'height'].some(key => sel.clip.variableBindings?.[key])) {
                gizmo.title = 'Unlink variable-bound geometry in the inspector before dragging or resizing.';
                gizmo.querySelectorAll('.cs-gizmo-handle').forEach(handle => { handle.hidden = true; });
                return;
            }
            gizmo.addEventListener('pointerdown', ev => {
                ev.preventDefault();
                ev.stopPropagation();
                const handle = ev.target.closest('.cs-gizmo-handle');
                const dir = handle ? handle.dataset.dir : 'move';
                const frameRect = frameEl.getBoundingClientRect();
                dragState = {
                    dir,
                    trackId: sel.track.id,
                    clipId: sel.clip.id,
                    startX: ev.clientX,
                    startY: ev.clientY,
                    frameW: frameRect.width || 1,
                    frameH: frameRect.height || 1,
                    orig: { x: sel.clip.x, y: sel.clip.y, width: sel.clip.width, height: sel.clip.height },
                    recorded: false
                };
            });
        }
    }

    function applyLiveDragGeometry() {
        dragRafId = 0;
        if (!dragState || !pendingDragRect) return;
        const { x, y, width, height } = pendingDragRect;
        const gizmo = overlayEl?.querySelector('#cs-active-gizmo');
        if (gizmo) {
            gizmo.style.left = `${x}%`;
            gizmo.style.top = `${y}%`;
            gizmo.style.width = `${width}%`;
            gizmo.style.height = `${height}%`;
        }
        const clipEl = scalerEl?.querySelector(`.cs-track-clip[data-clip-id="${CSS.escape(dragState.clipId)}"]`);
        if (clipEl) {
            clipEl.style.left = `${x}%`;
            clipEl.style.top = `${y}%`;
            clipEl.style.width = `${width}%`;
            clipEl.style.height = `${height}%`;
        }
    }

    function handlePointerMove(ev) {
        if (!dragState) return;
        const dxPct = ((ev.clientX - dragState.startX) / dragState.frameW) * 100;
        const dyPct = ((ev.clientY - dragState.startY) / dragState.frameH) * 100;
        const { dir, orig, trackId, clipId } = dragState;
        let nx = orig.x;
        let ny = orig.y;
        let nw = orig.width;
        let nh = orig.height;

        if (dir === 'move') {
            nx = snapPercent(orig.x + dxPct);
            ny = snapPercent(orig.y + dyPct);
        } else {
            if (dir.includes('e')) nw = Math.max(4, orig.width + dxPct);
            if (dir.includes('s')) nh = Math.max(4, orig.height + dyPct);
            if (dir.includes('w')) {
                const maxShift = orig.width - 4;
                const shift = Math.min(maxShift, dxPct);
                nx = orig.x + shift;
                nw = orig.width - shift;
            }
            if (dir.includes('n')) {
                const maxShift = orig.height - 4;
                const shift = Math.min(maxShift, dyPct);
                ny = orig.y + shift;
                nh = orig.height - shift;
            }
        }

        const recordUndo = !dragState.recorded;
        dragState.recorded = true;
        const rx = Number(nx.toFixed(2));
        const ry = Number(ny.toFixed(2));
        const rw = Number(nw.toFixed(2));
        const rh = Number(nh.toFixed(2));
        pendingDragRect = { x: rx, y: ry, width: rw, height: rh };
        state.mutateProject(p => {
            const tr = p.tracks.find(t => t.id === trackId);
            const c = tr?.clips.find(x => x.id === clipId);
            if (c) {
                c.x = rx;
                c.y = ry;
                c.width = rw;
                c.height = rh;
            }
        }, { reason: 'clip-transform', recordUndo });
        if (!dragRafId) dragRafId = requestAnimationFrame(applyLiveDragGeometry);
    }

    function finishDrag() {
        if (!dragState) return;
        if (dragRafId) {
            cancelAnimationFrame(dragRafId);
            dragRafId = 0;
        }
        dragState = null;
        pendingDragRect = null;
        state.emit('project');
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);

    async function startPlaybackBuffered() {
        if (!audioReadyState.ready && audioReadyState.total > 0) {
            if (playBtn) playBtn.disabled = true;
            try { await renderer.preloadAudioReady({ timeoutMs: 10000 }); } catch {}
            if (playBtn) playBtn.disabled = false;
        }
        renderer.play();
        updatePlayButton();
    }

    // Transport bindings
    playBtn?.addEventListener('click', () => {
        if (renderer.isPlaying()) {
            renderer.pause();
            updatePlayButton();
        } else {
            startPlaybackBuffered();
        }
    });
    restartBtn?.addEventListener('click', () => {
        if (state.store.project?.mode === 'presentation') { renderer.restartPreview(); return; }
        renderer.seek(0);
        startPlaybackBuffered();
    });
    stepBackBtn?.addEventListener('click', () => {
        renderer.pause();
        renderer.seek(Math.max(0, renderer.getTime() - 1));
        updatePlayButton();
    });
    stepFwdBtn?.addEventListener('click', () => {
        renderer.pause();
        renderer.seek(renderer.getTime() + 1);
        updatePlayButton();
    });
    speedSel?.addEventListener('change', () => {
        renderer.setSpeedRate(Number(speedSel.value) || 1);
    });
    guidesBtn?.addEventListener('click', () => {
        state.setShowGuides(!state.store.showGuides);
    });
    snapBtn?.addEventListener('click', () => {
        state.store.compositeSnapEnabled = !state.store.compositeSnapEnabled;
        try { localStorage.setItem('sp_cs_snap', state.store.compositeSnapEnabled ? 'on' : 'off'); } catch {}
        applyBackdropAndGuides();
    });
    zoomSelect?.addEventListener('change', () => {
        stageZoom = Number(zoomSelect.value) || 1;
        try { localStorage.setItem('sp_cs_stage_zoom', String(stageZoom)); } catch {}
        fitStage();
    });
    backdropBtns.forEach(btn => {
        btn.addEventListener('click', () => state.setBackdrop(btn.dataset.csBackdrop));
    });

    const ro = new ResizeObserver(() => {
        fitStage();
        if (state.store.project?.mode === 'presentation' && state.store.presentationPath) renderGizmo();
    });
    if (areaEl) ro.observe(areaEl);

    function syncProjectToRenderer(resetTime = false) {
        if (!state.store.project) return;
        if (state.store.studioView === 'content') {
            needsStageSync = true;
            return;
        }
        needsStageSync = false;
        const prevT = resetTime ? 0 : renderer.getTime();
        const wasPlaying = !resetTime && renderer.isPlaying();
        if (resetTime && renderer.isPlaying()) renderer.pause();
        renderer.setProject(state.store.project, { variables: state.store.variablesMap });
        if (state.store.project.mode !== 'presentation') renderer.seek(prevT);
        else if (state.store.selection.kind === 'block') renderer.previewCue(state.store.selection.id);
        if (wasPlaying) renderer.play();
        fitStage();
        applyBackdropAndGuides();
        updatePlayButton();
    }

    state.subscribe(reason => {
        if (reason === 'init' || reason === 'project-switched') {
            syncProjectToRenderer(true);
        } else if (reason === 'variables') {
            if (state.store.studioView !== 'content') renderer.setVariables(state.store.variablesMap);
            else needsStageSync = true;
        } else if (reason === 'project' || reason === 'project-structure' || reason === 'fonts') {
            syncProjectToRenderer(false);
        } else if (reason === 'audio-mix') {
            const selected = state.getSelectedClip();
            if (selected) renderer.updateAudioMix(selected.clip.id, selected.clip);
        } else if (reason === 'selection' || reason === 'ui') {
            if (reason === 'selection' && state.store.project?.mode === 'presentation') {
                const cueId = state.store.selection.kind === 'block' ? state.store.selection.id : state.getSelectedClip()?.clip.anchorBlockId;
                if (cueId) renderer.previewCue(cueId);
            }
            applyBackdropAndGuides();
        }
    });

    return {
        renderer,
        previewAudioMix: (clipId, values) => renderer.updateAudioMix(clipId, values),
        seek: t => renderer.seek(t),
        play: () => startPlaybackBuffered(),
        pause: () => { renderer.pause(); updatePlayButton(); },
        togglePlay: () => {
            if (renderer.isPlaying()) {
                renderer.pause();
                updatePlayButton();
            } else {
                startPlaybackBuffered();
            }
        },
        flushIfStale: () => {
            if (needsStageSync) syncProjectToRenderer(false);
            else fitStage();
        },
        getTime: () => renderer.getTime(),
        subscribePlayback(listener) { playbackListeners.add(listener); return () => playbackListeners.delete(listener); },
        getScale: () => currentScale,
        destroy: () => {
            disposePath?.();
            disposeCompositeControls();
            if (dragRafId) cancelAnimationFrame(dragRafId);
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', finishDrag);
            window.removeEventListener('pointercancel', finishDrag);
            ro.disconnect();
            playbackListeners.clear();
            renderer.destroy();
        }
    };
}
