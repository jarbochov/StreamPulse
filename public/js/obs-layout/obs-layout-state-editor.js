import { createMotionPlayback, renderMotionPaths } from './obs-layout-motion-view.js';

const $ = id => document.getElementById(id);
const copy = value => JSON.parse(JSON.stringify(value));
const cropKeys = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'];
const identity = item => JSON.stringify([item.sceneName, item.containerName || item.sceneName, item.sceneItemId, item.sourceName]);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';
const REMOVE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';

export function createStateMotionEditor(hooks) {
    const panel = $('ol-state-dialog');
    const inspector = document.querySelector('.ol-inspector-sticky');
    const inspectorFields = document.createElement('div');
    inspectorFields.className = 'ol-source-inspector';
    while (inspector.firstChild) inspectorFields.appendChild(inspector.firstChild);
    inspector.appendChild(inspectorFields);
    const host = $('ol-state-editor-host');
    host.appendChild(panel);
    inspector.appendChild(host);
    const listeners = new AbortController();
    let editing = null, baseline = '', fromId = '', model = null, pathView = null;
    let capabilities = {}, saving = false, drag = null, dragFrame = null, pointDrag = null;
    let returnFocus = null;
    const listen = (target, event, handler, options = {}) => target?.addEventListener(event, handler, { ...options, signal: listeners.signal });
    const peers = () => editing ? hooks.getStates().filter(state => identity(state) === identity(editing)) : [];
    const dirty = () => editing && JSON.stringify(editing) !== baseline;
    const playback = createMotionPlayback({
        duration: () => editing?.transitionType === 'cut' ? 0 : editing?.durationMs || 0,
        draw: percent => drawFrame(percent / 100),
        onPlaying: playing => { $('ol-state-play').textContent = playing ? 'Pause' : 'Play'; },
        onProgress: percent => {
            $('ol-state-scrub').value = String(percent);
            const duration = editing?.transitionType === 'cut' ? 0 : editing?.durationMs || 0;
            $('ol-state-time').textContent = `${Math.round(duration * percent / 100)} / ${duration}ms`;
        }
    });

    function effective(state, transform, visible) {
        const next = { ...transform };
        for (const [key, value] of Object.entries(state?.transform || {})) {
            if (state.applyMask?.[cropKeys.includes(key) ? 'crop' : 'transform'] !== false) next[key] = value;
        }
        return { transform: next, visible: state?.applyMask?.visible !== false && state ? state.visible !== false : visible };
    }

    function buildModel() {
        const { item, sceneName } = hooks.getContext();
        if (!editing || !item || identity({ ...item, sceneName }) !== identity(editing)) return null;
        const fromState = peers().find(state => state.id === fromId);
        const from = effective(fromState, hooks.captureTransform(item), item.visible);
        const to = effective(editing, from.transform, from.visible);
        return { item, from, to, a: hooks.getTargetRect(item, from.transform), b: hooks.getTargetRect(item, to.transform) };
    }

    function sample(progress, eased = true) {
        const { from, to, a, b } = model;
        const transition = editing.transitionType;
        if (transition === 'cut') return { ...(progress > 0 ? b : a), rotation: (progress > 0 ? to : from).transform.rotation || 0, visible: (progress > 0 ? to : from).visible, opacity: (progress > 0 ? to : from).visible ? 1 : 0 };
        if (transition === 'fade') {
            const swap = !from.visible || (to.visible && progress >= 0.5) || progress >= 1;
            const opacity = !from.visible ? (to.visible ? progress : 0) : !to.visible ? 1 - progress : Math.abs(2 * progress - 1);
            return { ...(swap ? b : a), rotation: (swap ? to : from).transform.rotation || 0, visible: true, opacity };
        }
        const t = eased ? hooks.easing(progress, editing.easing) : progress;
        const x0 = Number(from.transform.positionX) || 0, y0 = Number(from.transform.positionY) || 0;
        const x1 = Number(to.transform.positionX) || 0, y1 = Number(to.transform.positionY) || 0;
        const point = hooks.path(x0, y0, x1, y1, t, editing.applyMask.transform ? editing : { pathType: 'direct' });
        return {
            left: a.left + (b.left - a.left) * t + point.x - (x0 + (x1 - x0) * t),
            top: a.top + (b.top - a.top) * t + point.y - (y0 + (y1 - y0) * t),
            width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t,
            rotation: (Number(from.transform.rotation) || 0) + ((Number(to.transform.rotation) || 0) - (Number(from.transform.rotation) || 0)) * t,
            visible: progress < 1 ? from.visible || to.visible : to.visible,
            opacity: (progress < 1 ? from.visible || to.visible : to.visible) ? 1 : 0
        };
    }

    function drawFrame(progress) {
        if (model) hooks.setPreview({ sceneItemId: model.item.sceneItemId, ...sample(progress) });
    }

    function pointOffset(index, count) {
        const t = (index + 1) / (count + 1);
        const { a, b, from, to } = model;
        return {
            x: (a.left + a.width / 2 - (Number(from.transform.positionX) || 0)) * (1 - t) + (b.left + b.width / 2 - (Number(to.transform.positionX) || 0)) * t,
            y: (a.top + a.height / 2 - (Number(from.transform.positionY) || 0)) * (1 - t) + (b.top + b.height / 2 - (Number(to.transform.positionY) || 0)) * t
        };
    }

    function pathDescriptor() {
        const { a, b, item } = model;
        return {
            id: item.sceneItemId, name: item.sourceName, selected: true, showStart: true, from: a, to: b,
            drawPath: editing.transitionType === 'move' && editing.applyMask.transform,
            x0: a.left + a.width / 2, y0: a.top + a.height / 2, x1: b.left + b.width / 2, y1: b.top + b.height / 2,
            pathType: editing.pathType, pathCurve: editing.pathCurve,
            waypoints: editing.waypoints.map((point, index, all) => { const offset = pointOffset(index, all.length); return { x: point.x + offset.x, y: point.y + offset.y }; }),
            sample: progress => { const rect = sample(progress, false); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; }
        };
    }

    function renderOverlay(canvas) {
        pathView = null;
        if (!editing || !model) return;
        const { width, height, scale } = hooks.getCanvas();
        pathView = renderMotionPaths(canvas, { width, height, scale, owner: 'state', paths: [pathDescriptor()], evaluatePath: hooks.path });
    }

    function refreshGeometry() {
        model = buildModel();
        $('ol-state-motion-bar').hidden = !editing;
        $('ol-state-play').disabled = !model;
        $('ol-state-restart').disabled = !model;
        $('ol-state-scrub').disabled = !model;
        $('ol-state-motion-label').textContent = editing ? `${peers().find(state => state.id === fromId)?.name || 'Current stage'} → ${editing.name || 'New state'}` : '';
        $('ol-state-path-hint').textContent = !model ? 'Select this state’s source in Layers to preview it. No OBS changes are made.' : editing.transitionType === 'move' ? 'Drag the curve to bend it. Apply starts from live OBS, not the preview’s From state.' : editing.transitionType === 'fade' ? 'Fade out, change pose while hidden, fade in. Apply starts from live OBS.' : 'Cut changes the pose instantly. Preview never changes OBS.';
        playback.seek(0);
        hooks.refreshCanvas();
    }

    function refreshControls() {
        const fade = editing?.transitionType === 'fade';
        const move = editing?.transitionType === 'move';
        const mask = editing?.applyMask.transform;
        for (const key of ['durationMs', 'easing', 'pathType', 'pathCurve']) {
            const show = key === 'durationMs' ? editing?.transitionType !== 'cut' : key === 'easing' ? move : key === 'pathType' ? move && mask : move && mask && ['arc-up', 'arc-down', 's-curve'].includes(editing?.pathType);
            const input = $('ol-state-' + key);
            input.closest('label').hidden = !show;
            input.disabled = !show;
        }
        $('ol-state-waypoints-wrap').hidden = !move || !mask || editing?.pathType !== 'custom';
        $('ol-state-waypoints').querySelectorAll('input').forEach(input => { input.disabled = $('ol-state-waypoints-wrap').hidden; });
        $('ol-state-fade-note').hidden = !fade;
        $('ol-state-fade-warning').hidden = !fade || capabilities.itemFade?.available === true;
        $('ol-state-fade-reason').textContent = capabilities.itemFade?.reason || 'The current OBS helper has not acknowledged item-local fade support.';
        $('ol-state-save').disabled = saving || !dirty();
        $('ol-state-save').textContent = saving ? 'Saving…' : dirty() ? 'Save changes' : 'Saved';
        $('ol-state-apply').disabled = saving || !editing?.id || dirty() || !hooks.canApply(editing) || (fade && !capabilities.itemFade?.available);
        $('ol-state-apply').title = dirty() ? 'Save this state before applying it to OBS' : fade && !capabilities.itemFade?.available ? $('ol-state-fade-reason').textContent : 'Explicitly confirm before changing this live OBS item';
        $('ol-state-swap').hidden = !editing?.id || !fromId || fromId === editing.id;
        $('ol-state-dialog-title').textContent = editing?.name || 'New source state';
    }

    function renderPoints() {
        $('ol-state-waypoint-count').textContent = `${editing.waypoints.length}/6`;
        $('ol-state-waypoint-add').hidden = editing.waypoints.length >= 6;
        $('ol-state-waypoints').innerHTML = editing.waypoints.map((point, index) => `<div class="ol-state-waypoint" data-point="${index}"><button type="button" class="ol-state-grip" draggable="true" data-point-grip aria-label="Drag point ${index + 1}">${GRIP}</button><input class="input" type="number" step="any" value="${point.x}" data-coordinate="x" aria-label="Point ${index + 1} X" required><input class="input" type="number" step="any" value="${point.y}" data-coordinate="y" aria-label="Point ${index + 1} Y" required><button type="button" class="ol-icon-btn" data-point-remove aria-label="Remove point ${index + 1}">${REMOVE}</button></div>`).join('');
    }

    function renderChoices() {
        const choices = peers();
        const option = state => `<option value="${esc(state.id)}">${esc(state.name)}</option>`;
        $('ol-state-from').innerHTML = '<option value="">Current stage</option>' + choices.map(option).join('');
        if (!choices.some(state => state.id === fromId)) fromId = '';
        $('ol-state-from').value = fromId;
        $('ol-state-to').innerHTML = (editing?.id ? '' : '<option value="">New state</option>') + choices.map(option).join('');
        $('ol-state-to').value = editing?.id || '';
    }

    function canLeave() {
        return !saving && (!dirty() || window.confirm('Discard unsaved source-state changes? Your staged scene and live OBS are unchanged.'));
    }
    function stopPreview() {
        playback.pause();
        finishDrag();
        hooks.setPreview(null);
    }
    function close(force = false) {
        if (!editing || (!force && !canLeave())) return !editing;
        editing = null;
        model = null;
        baseline = '';
        stopPreview();
        panel.hidden = true;
        inspectorFields.hidden = false;
        inspector.classList.remove('is-state-editor');
        $('ol-state-motion-bar').hidden = true;
        (returnFocus?.isConnected ? returnFocus : $('ol-state-capture')).focus();
        hooks.refreshCanvas();
        hooks.onClose?.();
        return true;
    }
    function open(state = null, duplicate = false) {
        if (editing && !canLeave()) return false;
        const { sceneName, item } = hooks.getContext();
        if (!state && !item) return false;
        stopPreview();
        editing = state ? copy(state) : {
            name: '', sceneName, containerName: item.containerName || sceneName, sceneItemId: item.sceneItemId, sourceName: item.sourceName,
            transform: hooks.captureTransform(item), visible: item.visible, durationMs: 450, transitionType: 'move', easing: 'ease-in-out', pathType: 'direct', pathCurve: 0.28, waypoints: []
        };
        if (duplicate) { delete editing.id; editing.name += ' (Copy)'; }
        editing.applyMask = { transform: true, crop: true, visible: true, ...editing.applyMask };
        editing.waypoints ||= [];
        baseline = JSON.stringify(editing);
        if (!editing.id) baseline = '';
        fromId = '';
        try { const saved = JSON.parse(localStorage.getItem('sp_obs_layout_state_from') || '{}'); if (saved.id === editing.id) fromId = saved.from || ''; } catch { /* Optional storage. */ }
        $('ol-state-name').value = editing.name;
        for (const key of ['durationMs', 'transitionType', 'easing', 'pathType', 'pathCurve']) $('ol-state-' + key).value = String(editing[key]);
        for (const key of ['transform', 'crop', 'visible']) $('ol-state-mask-' + key).checked = editing.applyMask[key];
        $('ol-state-dialog-target').textContent = `${editing.sceneName} / ${editing.sourceName} · #${editing.sceneItemId}`;
        $('ol-state-form-error').textContent = '';
        $('ol-state-details').open = !editing.id;
        returnFocus = document.activeElement;
        panel.hidden = false;
        inspectorFields.hidden = true;
        inspector.classList.add('is-state-editor');
        hooks.onOpen();
        renderChoices();
        renderPoints();
        refreshControls();
        refreshGeometry();
        if (!editing.name) $('ol-state-name').focus();
        return true;
    }

    function pointChanged() {
        renderPoints();
        refreshControls();
        model = buildModel();
        playback.pause();
        if (pathView && model) pathView.updatePath(model.item.sceneItemId, pathDescriptor());
        else hooks.refreshCanvas();
        drawFrame(playback.percent / 100);
    }
    function finishDrag() {
        const pointerId = drag?.pointerId;
        if (dragFrame !== null) cancelAnimationFrame(dragFrame);
        dragFrame = null;
        drag = null;
        if (pointerId !== undefined && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    }
    function movePoint() {
        dragFrame = null;
        if (!drag || !model || !editing) return;
        const { element, scale } = hooks.getCanvas();
        const bounds = element.getBoundingClientRect();
        const offset = pointOffset(drag.index, editing.waypoints.length);
        editing.waypoints[drag.index] = { x: Math.round((drag.x - bounds.left) / scale - offset.x), y: Math.round((drag.y - bounds.top) / scale - offset.y) };
        if (pathView) pathView.updatePath(model.item.sceneItemId, pathDescriptor());
        drawFrame(playback.percent / 100);
    }
    const canvas = hooks.getCanvas().element;
    listen(canvas, 'pointerdown', event => {
        if (!editing || !model) return;
        event.stopImmediatePropagation();
        if (event.button !== 0) return;
        const point = event.target.closest('[data-motion-owner="state"][data-cp-index]');
        const curve = event.target.closest('[data-motion-owner="state"].ol-curve-hit');
        if (!point && !curve) return;
        event.preventDefault();
        playback.pause();
        let index = point ? Number(point.dataset.cpIndex) : -1;
        if (index < 0) {
            if (editing.waypoints.length >= 6) { hooks.notice('Maximum six bend handles. Drag an existing handle instead.'); return; }
            editing.pathType = 'custom';
            $('ol-state-pathType').value = 'custom';
            index = editing.waypoints.length;
            editing.waypoints.push({ x: 0, y: 0 });
        }
        drag = { index, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
        movePoint();
        refreshControls();
    }, { capture: true });
    listen(canvas, 'pointermove', event => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.stopImmediatePropagation();
        drag.x = event.clientX; drag.y = event.clientY;
        if (dragFrame === null) dragFrame = requestAnimationFrame(movePoint);
    }, { capture: true });
    function endPointer(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.stopImmediatePropagation();
        if (dragFrame !== null) { cancelAnimationFrame(dragFrame); dragFrame = null; movePoint(); }
        const id = drag.pointerId;
        finishDrag();
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
        renderPoints();
        refreshControls();
    }
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, event, endPointer, { capture: true });
    function removePoint(event) {
        const point = event.target.closest('[data-motion-owner="state"][data-cp-index]');
        if (!editing || !point) return;
        if (event.type === 'keydown' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault(); event.stopImmediatePropagation();
            const value = editing.waypoints[Number(point.dataset.cpIndex)], step = event.shiftKey ? 10 : 1;
            value.x += event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
            value.y += event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
            pointChanged();
            return;
        }
        if (event.type === 'keydown' && !['Delete', 'Backspace'].includes(event.key)) return;
        event.preventDefault(); event.stopImmediatePropagation();
        editing.waypoints.splice(Number(point.dataset.cpIndex), 1);
        if (!editing.waypoints.length) { editing.pathType = 'direct'; $('ol-state-pathType').value = 'direct'; }
        pointChanged();
    }
    for (const event of ['dblclick', 'contextmenu', 'keydown']) listen(canvas, event, removePoint, { capture: true });
    listen($('ol-state-form'), 'input', event => {
        if (!editing) return;
        const input = event.target;
        const coordinate = input.dataset.coordinate;
        if (coordinate) {
            const point = editing.waypoints[Number(input.closest('[data-point]').dataset.point)];
            if (point && Number.isFinite(input.valueAsNumber)) { point[coordinate] = input.valueAsNumber; model = buildModel(); if (pathView && model) pathView.updatePath(model.item.sceneItemId, pathDescriptor()); drawFrame(playback.percent / 100); }
        } else if (input.id === 'ol-state-name') editing.name = input.value.trim();
        else if (input.id.startsWith('ol-state-mask-')) editing.applyMask[input.id.slice(14)] = input.checked;
        else if (['durationMs', 'transitionType', 'easing', 'pathType', 'pathCurve'].includes(input.id.slice(9))) {
            const key = input.id.slice(9);
            editing[key] = input.type === 'number' ? (Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0) : input.value;
        } else return;
        refreshControls();
        if (!coordinate && input.id !== 'ol-state-name') refreshGeometry();
        else if (input.id === 'ol-state-name') $('ol-state-motion-label').textContent = `${peers().find(state => state.id === fromId)?.name || 'Current stage'} → ${editing.name || 'New state'}`;
    });
    listen($('ol-state-form'), 'submit', async event => {
        event.preventDefault();
        if (!editing || saving || !dirty()) return;
        $('ol-state-form-error').textContent = '';
        if (!editing.name || !Object.values(editing.applyMask).some(Boolean)) { $('ol-state-form-error').textContent = 'Enter a name and select at least one captured property.'; $('ol-state-details').open = true; return; }
        saving = true; refreshControls();
        const saved = await hooks.save(copy(editing));
        saving = false;
        if (saved) {
            editing = copy(saved); baseline = JSON.stringify(editing);
            $('ol-state-name').value = editing.name;
            renderChoices(); refreshControls(); refreshGeometry();
            hooks.notice(`Saved "${editing.name}". No live OBS changes were made.`);
        } else $('ol-state-form-error').textContent = 'Could not save this state. Your edits are preserved; check the studio notice.';
        refreshControls();
    });
    listen($('ol-state-cancel'), 'click', () => close());
    listen($('ol-state-apply'), 'click', () => { if (!dirty() && editing?.id) { stopPreview(); hooks.apply(editing); } });
    listen($('ol-state-helper-check'), 'click', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        $('ol-state-fade-reason').textContent = 'Checking the OBS helper…';
        try { await hooks.checkHelper(); }
        finally { button.disabled = false; }
    });
    listen($('ol-state-from'), 'change', event => {
        fromId = event.target.value;
        try { localStorage.setItem('sp_obs_layout_state_from', JSON.stringify({ id: editing.id, from: fromId })); } catch { /* Optional storage. */ }
        refreshControls(); refreshGeometry();
    });
    listen($('ol-state-to'), 'change', event => {
        const state = peers().find(candidate => candidate.id === event.target.value);
        if (state && open(state)) return;
        event.target.value = editing?.id || '';
    });
    listen($('ol-state-swap'), 'click', () => {
        const target = peers().find(state => state.id === fromId), previous = editing?.id;
        if (target && open(target)) { fromId = previous; renderChoices(); refreshControls(); refreshGeometry(); }
    });
    listen($('ol-state-play'), 'click', () => playback.play());
    listen($('ol-state-restart'), 'click', () => { playback.seek(0); playback.play(); });
    listen($('ol-state-scrub'), 'input', event => playback.seek(event.target.value));
    listen($('ol-state-waypoint-add'), 'click', () => {
        if (!editing || editing.waypoints.length >= 6) return;
        const last = editing.waypoints.at(-1) || model?.from.transform || editing.transform;
        editing.waypoints.push({ x: ((last.x ?? last.positionX) + (editing.transform.positionX || 0)) / 2, y: ((last.y ?? last.positionY) + (editing.transform.positionY || 0)) / 2 - 80 });
        pointChanged();
    });
    const points = $('ol-state-waypoints');
    listen(points, 'click', event => {
        if (!editing || !event.target.closest('[data-point-remove]')) return;
        editing.waypoints.splice(Number(event.target.closest('[data-point]').dataset.point), 1);
        pointChanged();
    });
    listen(points, 'dragstart', event => {
        if (!event.target.closest('[data-point-grip]')) { event.preventDefault(); return; }
        pointDrag = Number(event.target.closest('[data-point]').dataset.point);
        event.dataTransfer.setData('text/plain', String(pointDrag));
        event.dataTransfer.effectAllowed = 'move';
    });
    listen(points, 'dragover', event => { if (pointDrag !== null) event.preventDefault(); });
    listen(points, 'drop', event => {
        const row = event.target.closest('[data-point]');
        if (!row || pointDrag === null || !editing) return;
        event.preventDefault();
        const [point] = editing.waypoints.splice(pointDrag, 1);
        editing.waypoints.splice(Number(row.dataset.point), 0, point);
        pointDrag = null; pointChanged();
    });
    listen(points, 'dragend', () => { pointDrag = null; });
    listen(panel, 'keydown', event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); $('ol-state-form').requestSubmit(); }
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        event.stopPropagation();
    });
    listen($('ol-state-form'), 'invalid', event => { if ($('ol-state-details').contains(event.target)) $('ol-state-details').open = true; }, { capture: true });
    listen(window, 'beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
    listen(document, 'visibilitychange', () => { if (document.hidden) { finishDrag(); playback.pause(); } });
    listen(window, 'pagehide', event => { finishDrag(); playback.pause(); if (!event.persisted) { playback.dispose(); listeners.abort(); } });
    return {
        open, close, canLeave, stopPreview, renderOverlay, refreshControls, play: playback.play,
        get active() { return Boolean(editing); },
        get id() { return editing?.id; },
        updateContext() { if (editing) { playback.pause(); model = buildModel(); refreshGeometry(); } },
        updateStates() {
            if (editing) {
                const previousFrom = fromId;
                renderChoices(); refreshControls();
                if (previousFrom !== fromId) refreshGeometry();
            }
        },
        setCapabilities(next) { capabilities = next || {}; if (editing) refreshControls(); },
        suspend() { playback.pause(); finishDrag(); },
        dispose() { finishDrag(); playback.dispose(); listeners.abort(); }
    };
}
