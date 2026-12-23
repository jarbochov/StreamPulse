function round(value) {
    return Math.round(value * 1e6) / 1e6;
}

function curveAt(points, time) {
    const previous = points.findLast(point => point.timeSec <= time);
    return previous?.curve || 'hold';
}

function envelopeGeometry(clip, duration, width) {
    const engine = window.StreamPulseCreditSuiteEngine;
    const points = engine.normalizeAudioPoints(clip.audioGainPoints);
    const w = Math.max(24, width);
    const x = time => (time / duration * w).toFixed(3);
    const y = volume => (4 + (1 - volume / 100) * 36).toFixed(3);
    const nodes = [
        { timeSec: 0, volume: engine.evaluateAudioAutomation(points, 0) * 100, curve: curveAt(points, 0) },
        ...points.filter(point => point.timeSec > 0 && point.timeSec < duration),
        { timeSec: duration, volume: engine.evaluateAudioAutomation(points, duration) * 100 }
    ];
    let path = `M0 ${y(nodes[0].volume)}`;
    for (let i = 1; i < nodes.length; i++) {
        path += nodes[i - 1].curve === 'hold'
            ? ` H${x(nodes[i].timeSec)} V${y(nodes[i].volume)}`
            : ` L${x(nodes[i].timeSec)} ${y(nodes[i].volume)}`;
    }
    return { points, w, x, y, path };
}

export function audioEnvelopeSvg(clip, duration, width) {
    const { points, w, x, y, path } = envelopeGeometry(clip, duration, width);
    return `<svg class="cs-audio-envelope" data-audio-envelope viewBox="0 0 ${w} 44" preserveAspectRatio="none" aria-label="Clip volume automation">
        <path d="${path}" fill="none" vector-effect="non-scaling-stroke"></path>
        ${points.map((point, index) => point.timeSec > duration ? '' : `<circle
            data-audio-point="${index}" cx="${x(point.timeSec)}" cy="${y(point.volume)}" r="4"
            tabindex="0" role="button" aria-label="Volume point ${index + 1}: ${point.timeSec.toFixed(2)} seconds, ${point.volume.toFixed(1)} percent">
            <title>${point.timeSec.toFixed(2)}s: ${point.volume.toFixed(1)}% (${point.curve})</title></circle>`).join('')}
    </svg>`;
}

export function updateAudioEnvelope(element, clip, duration) {
    const svg = element.querySelector('[data-audio-envelope]');
    if (!svg) return;
    const { points, w, x, y, path } = envelopeGeometry(clip, duration, element.clientWidth);
    const visible = points.map((point, index) => ({ point, index })).filter(({ point }) => point.timeSec <= duration);
    if (svg.querySelectorAll('circle').length !== visible.length) {
        svg.outerHTML = audioEnvelopeSvg(clip, duration, element.clientWidth);
        return;
    }
    svg.setAttribute('viewBox', `0 0 ${w} 44`);
    svg.querySelector('path').setAttribute('d', path);
    [...svg.querySelectorAll('circle')].forEach((circle, i) => {
        const { point, index } = visible[i];
        circle.dataset.audioPoint = String(index);
        circle.setAttribute('cx', x(point.timeSec));
        circle.setAttribute('cy', y(point.volume));
        circle.setAttribute('aria-label', `Volume point ${index + 1}: ${point.timeSec.toFixed(2)} seconds, ${point.volume.toFixed(1)} percent`);
    });
}

function showError(message) {
    const error = document.getElementById('cs-audio-edit-error');
    if (error) {
        error.hidden = !message;
        error.textContent = message;
    }
}

function writePoints(state, trackId, clipId, points) {
    const engine = window.StreamPulseCreditSuiteEngine;
    state.mutateProject(project => {
        const clip = project.tracks.find(track => track.id === trackId)?.clips.find(item => item.id === clipId);
        if (clip) clip.audioGainPoints = engine.normalizeAudioPoints(points);
    }, { reason: 'audio-mix' });
}

function addPoint(clip, duration, time, volume) {
    const engine = window.StreamPulseCreditSuiteEngine;
    if (time < 0 || time > duration) throw new Error('Place the playhead inside the selected audio clip.');
    const points = engine.normalizeAudioPoints(clip.audioGainPoints);
    if (!points.length) points.push({ timeSec: 0, volume: 100, curve: 'linear' }, { timeSec: duration, volume: 100, curve: 'linear' });
    const rounded = round(time);
    const existing = points.find(point => Math.abs(point.timeSec - rounded) < 1e-6);
    if (existing) {
        if (volume !== undefined) existing.volume = volume;
    } else {
        if (points.length >= engine.MAX_AUDIO_POINTS) throw new Error(`A clip supports up to ${engine.MAX_AUDIO_POINTS} volume points.`);
        points.push({ timeSec: rounded, volume: volume ?? engine.evaluateAudioAutomation(points, time) * 100, curve: 'linear' });
    }
    return engine.normalizeAudioPoints(points);
}

export function mountAudioEditControls({ host, state, stage, track, clip }) {
    const engine = window.StreamPulseCreditSuiteEngine;
    const rc = state.store.solved?.resolvedClips.find(entry => entry.clip.id === clip.id);
    if (!host || !rc) return;
    if (state.store.selectedClipIds.size > 1) {
        host.textContent = 'Select one audio clip to split, cut or edit its volume points.';
        return;
    }
    const duration = rc.durationSec;
    const points = engine.normalizeAudioPoints(clip.audioGainPoints);
    let expanded = false;
    try { expanded = localStorage.getItem('streampulse.credit-suite.audio-points-open') === '1'; } catch {}
    host.innerHTML = `
        <div class="cs-section-head">Cuts &amp; Splices</div>
        <p class="cs-audio-help">Edits preserve the source file. Cuts pin affected audio to timecode; credits and visuals stay put. Ripple Delete closes the range on this track only.</p>
        <fieldset class="cs-audio-controls" ${track.locked || clip.enabled === false ? 'disabled' : ''}>
            <button type="button" class="cs-btn cs-btn-sm" data-audio-edit="split">Split at Playhead</button>
            <div class="cs-grid-2">
                <label class="cs-field">Range In (clip seconds)<input id="cs-audio-range-in" type="number" min="0" max="${duration}" step="0.01" value="0"></label>
                <label class="cs-field">Range Out (clip seconds)<input id="cs-audio-range-out" type="number" min="0" max="${duration}" step="0.01" value="${duration}"></label>
            </div>
            <div class="cs-audio-actions">
                <button type="button" class="cs-btn cs-btn-sm" data-audio-mark="in">Mark In</button>
                <button type="button" class="cs-btn cs-btn-sm" data-audio-mark="out">Mark Out</button>
                <button type="button" class="cs-btn cs-btn-sm" data-audio-edit="delete">Delete Range</button>
                <button type="button" class="cs-btn cs-btn-sm" data-audio-edit="ripple">Ripple Delete</button>
            </div>
            ${clip.audioFadeDurationSec && (clip.audioFadeInSec || clip.audioFadeOutSec) ? '<button type="button" class="cs-btn cs-btn-sm" data-audio-reset-fades>Reapply Fades to Clip Edges</button>' : ''}
            <details class="cs-audio-points" ${expanded ? 'open' : ''}>
                <summary>Volume Points (${points.length})</summary>
                <p class="cs-audio-help">Gain is a percentage of the clip's Volume setting, multiplied by its fades. Linear ramps gradually; Hold keeps the level until the next point for abrupt cuts. Drag points on the waveform or edit below.</p>
                <div class="cs-audio-actions">
                    <button type="button" class="cs-btn cs-btn-sm" data-audio-add-point>Add at Playhead</button>
                    <button type="button" class="cs-btn cs-btn-sm" data-audio-reset-points ${points.length ? '' : 'disabled'}>Reset Points</button>
                </div>
                <div class="cs-audio-point-list">
                    ${points.map((point, index) => `<div class="cs-audio-point-row" data-audio-point-row="${index}">
                        <label>Time (s)<input type="number" min="0" max="${duration}" step="0.01" value="${point.timeSec}" data-point-field="timeSec" aria-label="Point ${index + 1} time in clip seconds"></label>
                        <label>Gain %<input type="number" min="0" max="100" step="1" value="${point.volume}" data-point-field="volume" aria-label="Point ${index + 1} gain percent"></label>
                        <label>To Next${index < points.length - 1 ? `<select data-point-field="curve" aria-label="Point ${index + 1} transition"><option value="linear" ${point.curve === 'linear' ? 'selected' : ''}>Linear</option><option value="hold" ${point.curve === 'hold' ? 'selected' : ''}>Hold</option></select>` : '<span>End</span>'}</label>
                        <button type="button" class="cs-btn cs-btn-sm" data-remove-point="${index}" aria-label="Remove volume point ${index + 1}">Remove</button>
                    </div>`).join('')}
                </div>
            </details>
        </fieldset>
        <p id="cs-audio-edit-error" class="cs-audio-error" role="alert" hidden></p>
        ${clip.audioFadeDurationSec ? '<p class="cs-audio-help">Original fade positions are preserved through this edit. Changing Fade In or Fade Out reapplies fades to this clip\\\'s current edges.</p>' : ''}
    `;
    host.querySelector('details')?.addEventListener('toggle', event => {
        try { localStorage.setItem('streampulse.credit-suite.audio-points-open', event.currentTarget.open ? '1' : '0'); } catch {}
    });
    const rangeKey = 'streampulse.credit-suite.audio-range';
    const rangeIdentity = `${state.store.project.id}:${clip.id}`;
    try {
        const saved = JSON.parse(localStorage.getItem(rangeKey) || 'null');
        if (saved?.id === rangeIdentity) {
            host.querySelector('#cs-audio-range-in').value = String(Math.max(0, Math.min(duration, saved.from || 0)));
            host.querySelector('#cs-audio-range-out').value = String(Math.max(0, Math.min(duration, saved.to ?? duration)));
        }
    } catch {}
    function rememberRange() {
        try {
            localStorage.setItem(rangeKey, JSON.stringify({
                id: rangeIdentity,
                from: Number(host.querySelector('#cs-audio-range-in').value),
                to: Number(host.querySelector('#cs-audio-range-out').value)
            }));
        } catch {}
    }
    host.querySelectorAll('#cs-audio-range-in, #cs-audio-range-out').forEach(input => input.addEventListener('change', rememberRange));
    const attempt = action => {
        showError('');
        try { action(); } catch (error) { showError(error.message); }
    };
    host.querySelectorAll('[data-audio-mark]').forEach(button => button.addEventListener('click', () => attempt(() => {
        const local = round(stage.getTime() - rc.startSec);
        if (local < 0 || local > duration) throw new Error('Place the playhead inside this audio clip first.');
        host.querySelector(`#cs-audio-range-${button.dataset.audioMark}`).value = String(local);
        rememberRange();
    })));
    host.querySelectorAll('[data-audio-edit]').forEach(button => button.addEventListener('click', () => attempt(() => {
        const action = button.dataset.audioEdit;
        const from = host.querySelector('#cs-audio-range-in').value;
        const to = host.querySelector('#cs-audio-range-out').value;
        if (action !== 'split' && (from === '' || to === '')) throw new Error('Enter both range boundaries.');
        const result = engine.editAudioTrack(state.store.project, state.store.solved, {
            trackId: track.id, clipId: clip.id, action: action === 'split' ? 'split' : 'delete',
            timeSec: stage.getTime(), fromSec: Number(from), toSec: Number(to), ripple: action === 'ripple'
        });
        stage.pause();
        state.mutateProject(project => {
            project.tracks.find(item => item.id === track.id).clips = result.clips;
        }, { reason: 'project-structure' });
        state.setSelection(result.selectedClipId ? 'clip' : null, result.selectedClipId || null, track.id);
    })));
    host.querySelector('[data-audio-add-point]')?.addEventListener('click', () => attempt(() => {
        const current = state.store.project.tracks.find(item => item.id === track.id)?.clips.find(item => item.id === clip.id);
        const updated = addPoint(current, duration, stage.getTime() - rc.startSec);
        writePoints(state, track.id, clip.id, updated);
    }));
    host.querySelector('[data-audio-reset-points]')?.addEventListener('click', () => writePoints(state, track.id, clip.id, []));
    host.querySelector('[data-audio-reset-fades]')?.addEventListener('click', () => {
        state.mutateProject(project => {
            const current = project.tracks.find(item => item.id === track.id)?.clips.find(item => item.id === clip.id);
            if (current) { current.audioFadeOffsetSec = 0; current.audioFadeDurationSec = 0; }
        }, { reason: 'audio-mix' });
    });
    host.querySelectorAll('[data-point-field]').forEach(input => input.addEventListener('change', () => attempt(() => {
        const index = Number(input.closest('[data-audio-point-row]').dataset.audioPointRow);
        const updated = points.map(point => ({ ...point }));
        const field = input.dataset.pointField;
        const value = field === 'curve' ? input.value : Number(input.value);
        if (field !== 'curve' && (input.value === '' || !Number.isFinite(value) || value < 0 || value > (field === 'timeSec' ? duration : 100))) {
            input.value = String(points[index][field]);
            throw new Error('Enter a gain from 0 to 100 and a time inside the clip.');
        }
        if (field === 'timeSec' && updated.some((point, i) => i !== index && Math.abs(point.timeSec - value) < 1e-6)) {
            input.value = String(points[index].timeSec);
            throw new Error('A volume point already exists at that time.');
        }
        updated[index][field] = value;
        points.splice(0, points.length, ...updated);
        writePoints(state, track.id, clip.id, updated);
        if (host.isConnected && field === 'timeSec') {
            const current = state.store.project.tracks.find(item => item.id === track.id).clips.find(item => item.id === clip.id);
            const newIndex = current.audioGainPoints.findIndex(point => point.timeSec === round(value));
            mountAudioEditControls({ host, state, stage, track, clip: current });
            host.querySelector(`[data-audio-point-row="${newIndex}"] [data-point-field="timeSec"]`)?.focus();
        }
    })));
    host.querySelectorAll('[data-remove-point]').forEach(button => button.addEventListener('click', () => {
        writePoints(state, track.id, clip.id, points.filter((_, index) => index !== Number(button.dataset.removePoint)));
    }));
}

export function mountAudioEnvelopeEditing({ state, stage, grid }) {
    let drag = null;
    let pending = null;
    let raf = 0;
    const engine = window.StreamPulseCreditSuiteEngine;
    function findContext(target) {
        const element = target.closest('[data-tl-clip]');
        if (!element || state.store.selectedClipIds.size !== 1) return null;
        const track = state.store.project?.tracks.find(item => item.id === element.dataset.tlTrack);
        const clip = track?.clips.find(item => item.id === element.dataset.tlClip);
        const rc = state.store.solved?.resolvedClips.find(item => item.clip.id === clip?.id);
        if (!clip || !rc || track.locked || clip.enabled === false) return null;
        return { track, clip, rc, element };
    }
    function flush() {
        raf = 0;
        if (!drag || !pending) return;
        const { rect, points, index, rc } = drag;
        const lo = index > 0 ? points[index - 1].timeSec + 1e-6 : 0;
        const hi = index + 1 < points.length ? Math.min(rc.durationSec, points[index + 1].timeSec - 1e-6) : rc.durationSec;
        points[index] = {
            ...points[index],
            timeSec: round(Math.max(lo, Math.min(hi, (pending.clientX - rect.left) / rect.width * rc.durationSec))),
            volume: Math.max(0, Math.min(100, (1 - ((pending.clientY - rect.top) / rect.height * 44 - 4) / 36) * 100))
        };
        updateAudioEnvelope(drag.element, { ...drag.clip, audioGainPoints: points }, rc.durationSec);
        stage.previewAudioMix(drag.clip.id, { audioGainPoints: points });
        pending = null;
    }
    function pointerDown(event) {
        if (event.button !== 0 || drag) return;
        const svg = event.target.closest('[data-audio-envelope]');
        if (!svg) return;
        const context = findContext(event.target);
        if (!context) return;
        event.preventDefault();
        event.stopPropagation();
        const point = event.target.closest('[data-audio-point]');
        if (!point) return;
        point.focus();
        drag = {
            ...context, rect: svg.getBoundingClientRect(),
            points: engine.normalizeAudioPoints(context.clip.audioGainPoints),
            index: Number(point.dataset.audioPoint), projectId: state.store.project.id, pointerId: event.pointerId
        };
    }
    function pointerMove(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        pending = event;
        if (!raf) raf = requestAnimationFrame(flush);
    }
    function finish(cancelled = false) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        if (!cancelled) flush();
        const current = drag;
        drag = null;
        pending = null;
        if (!current) return;
        if (state.store.project?.id !== current.projectId) return;
        if (cancelled) {
            const live = state.store.project.tracks.find(track => track.id === current.track.id)?.clips.find(clip => clip.id === current.clip.id);
            if (live) stage.previewAudioMix(current.clip.id, live);
            return;
        }
        if (JSON.stringify(current.points) !== JSON.stringify(engine.normalizeAudioPoints(current.clip.audioGainPoints))) {
            writePoints(state, current.track.id, current.clip.id, current.points);
        }
    }
    function doubleClick(event) {
        const svg = event.target.closest('[data-audio-envelope]');
        const context = svg && findContext(event.target);
        if (!context) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = svg.getBoundingClientRect();
        try {
            const time = Math.max(0, Math.min(context.rc.durationSec, (event.clientX - rect.left) / rect.width * context.rc.durationSec));
            const volume = Math.max(0, Math.min(100, (1 - ((event.clientY - rect.top) / rect.height * 44 - 4) / 36) * 100));
            writePoints(state, context.track.id, context.clip.id, addPoint(context.clip, context.rc.durationSec, time, volume));
        } catch (error) { showError(error.message); }
    }
    function keyDown(event) {
        const point = event.target.closest('[data-audio-point]');
        const context = point && findContext(event.target);
        if (!context) return;
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Backspace'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const index = Number(point.dataset.audioPoint);
        const points = engine.normalizeAudioPoints(context.clip.audioGainPoints);
        if (event.key === 'Delete' || event.key === 'Backspace') points.splice(index, 1);
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            points[index].volume = Math.max(0, Math.min(100, points[index].volume + (event.key === 'ArrowUp' ? 1 : -1)));
        } else {
            const lo = index > 0 ? points[index - 1].timeSec + 1e-6 : 0;
            const hi = index + 1 < points.length ? Math.min(context.rc.durationSec, points[index + 1].timeSec - 1e-6) : context.rc.durationSec;
            points[index].timeSec = round(Math.max(lo, Math.min(hi, points[index].timeSec + (event.key === 'ArrowRight' ? 0.01 : -0.01))));
        }
        writePoints(state, context.track.id, context.clip.id, points);
        grid.querySelector(`[data-tl-clip="${CSS.escape(context.clip.id)}"] [data-audio-point="${Math.min(index, points.length - 1)}"]`)?.focus();
    }
    const up = event => { if (!drag || event.pointerId === drag.pointerId) finish(); };
    const cancel = () => finish(true);
    const unsubscribe = state.subscribe(reason => {
        if (drag && ['selection', 'project-switched', 'project-structure', 'studio-view'].includes(reason)) finish(true);
    });
    grid?.addEventListener('pointerdown', pointerDown, true);
    grid?.addEventListener('dblclick', doubleClick);
    grid?.addEventListener('keydown', keyDown, true);
    window.addEventListener('pointermove', pointerMove);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    return {
        destroy() {
            finish(true);
            unsubscribe();
            grid?.removeEventListener('pointerdown', pointerDown, true);
            grid?.removeEventListener('dblclick', doubleClick);
            grid?.removeEventListener('keydown', keyDown, true);
            window.removeEventListener('pointermove', pointerMove);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('blur', cancel);
        }
    };
}
