import { createLiveTransformSync } from './obs-layout-live-sync.js';
import { snapCanvasRect } from './obs-layout-pixels.js';

const $ = id => document.getElementById(id);
const fields = { x: 'left', y: 'top', w: 'width', h: 'height' };
const cropKeys = new Set(['cropLeft', 'cropRight', 'cropTop', 'cropBottom']);

export function createStatePoseEditor(hooks) {
    let drag = null, frame = null, timer = null, error = '', pending = 0, synced = false, lastWrite = Promise.resolve();
    const listeners = new AbortController();
    const listen = (target, type, fn) => target.addEventListener(type, fn, { signal: listeners.signal });
    const canvas = hooks.getCanvas().element;
    const sync = createLiveTransformSync({
        send: (session, snapshot) => {
            if (session !== hooks.getSession() || (!snapshot.force && !hooks.isLive())) return { skipped: true };
            return hooks.api('/api/obs-layout/transform', { method: 'POST', body: JSON.stringify(snapshot.body) }).then(result => {
                if (result.ok !== true) throw new Error('OBS did not acknowledge the target edit');
                return result;
            });
        },
        acknowledge: (session, snapshot) => {
            hooks.acknowledgePose(snapshot.body);
            if (session === hooks.getSession()) synced = true;
        },
        fail: () => {}
    });

    function render() {
        const model = hooks.getModel(), state = hooks.getState();
        const editable = Boolean(model && state?.applyMask.transform && !model.item.locked);
        for (const [id, key] of Object.entries(fields)) {
            const input = $('ol-state-pose-' + id);
            input.disabled = !editable;
            if (model && document.activeElement !== input) {
                const value = String(Number(model.b[key].toFixed(2)));
                if (input.value !== value) input.value = value;
            }
        }
        $('ol-state-edit-pose').disabled = !model;
        $('ol-state-edit-pose').hidden = hooks.atTarget();
        const status = $('ol-state-pose-status');
        const text = error ? `OBS sync failed: ${error}. Your target draft is preserved; retry with Apply to OBS.`
            : !model ? 'Select this state\'s source in Layers to edit its target.'
            : model.item.locked ? 'This source is locked in OBS. Unlock it in Layers to edit its target.'
            : !state.applyMask.transform ? 'Enable Transform in captured properties to move or resize this target.'
            : !hooks.isPreviewVisible() ? 'Showing OBS. Edit target pose to resume.'
            : pending ? 'Sending target pose to OBS...'
            : hooks.isLive() ? synced ? 'Target live in OBS. Save changes to keep this definition.' : 'Live Sync on: pose edits update OBS immediately.'
            : 'Local edits. Apply sends this pose to OBS.';
        if (status.textContent !== text) status.textContent = text;
        const target = hooks.atTarget();
        $('ol-state-view-title').textContent = 'Animation preview';
        const badge = $('ol-state-view-badge');
        badge.textContent = target && hooks.isLive() ? 'Live edits ON' : 'Local preview';
        badge.className = `ol-pill ${target && hooks.isLive() ? 'live' : 'beta'}`;
        const box = model && canvas.querySelector(`.ol-item-box[data-id="${model.item.sceneItemId}"]`);
        if (!box) return;
        const handles = editable && hooks.atTarget();
        canvas.querySelectorAll('[data-motion-owner="state"].ol-ghost-box, [data-motion-owner="state"].ol-ghost-start-box').forEach(node => {
            const value = hooks.atTarget() ? 'none' : '';
            if (node.style.pointerEvents !== value) node.style.pointerEvents = value;
        });
        if (!handles) box.querySelectorAll('[data-state-pose-handle]').forEach(node => node.remove());
        else if (!box.querySelector('[data-state-pose-handle]')) {
            for (const direction of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
                const handle = document.createElement('div');
                handle.className = 'ol-handle';
                handle.dataset.h = direction;
                handle.dataset.statePoseHandle = direction;
                box.appendChild(handle);
            }
        }
        box.classList.toggle('is-state-hidden-target', hooks.atTarget() && !model.to.visible);
        if (hooks.atTarget()) {
            box.classList.remove('is-hidden');
            box.style.opacity = String(Math.max(0.35, Number(box.style.opacity) || 0));
        }
    }

    async function send(force = false) {
        const state = hooks.getState(), session = hooks.getSession();
        if (!state || (!force && !hooks.isLive())) return;
        const transform = Object.fromEntries(Object.entries(state.transform).filter(([key]) =>
            cropKeys.has(key) ? state.applyMask.crop : state.applyMask.transform));
        if (!Object.keys(transform).length && !state.applyMask.visible) return;
        const body = {
            sceneName: state.sceneName, containerName: state.containerName,
            sceneItemId: state.sceneItemId, sourceName: state.sourceName, transform,
            ...(state.applyMask.visible ? { visible: state.visible } : {})
        };
        pending++;
        error = '';
        render();
        const result = await sync(session, { body, force });
        if (session !== hooks.getSession()) return;
        pending--;
        if (result.error) { error = result.error.message; hooks.notice(`Source-state target: ${error}`); }
        render();
    }
    function push() { lastWrite = send(); }

    function changed(rect, final = false) {
        const state = hooks.getState(), model = hooks.getModel();
        if (!state || !model) return;
        Object.assign(state.transform, hooks.rectToTransform(model.to.transform, rect));
        hooks.changed();
        render();
        if (final) {
            clearTimeout(timer); timer = null;
            push();
        } else if (hooks.isLive() && timer === null) {
            timer = setTimeout(() => { timer = null; push(); }, 34);
        }
    }
    function move() {
        frame = null;
        if (!drag) return;
        const { scale } = hooks.getCanvas();
        const dx = (drag.x - drag.startX) / scale, dy = (drag.y - drag.startY) / scale;
        const rect = { ...drag.original }, mode = drag.mode;
        if (!dx && !dy && !drag.changed) return;
        drag.changed = true;
        if (mode === 'move') { rect.left += dx; rect.top += dy; }
        else {
            if (mode.includes('e')) rect.width = Math.max(16, rect.width + dx);
            if (mode.includes('s')) rect.height = Math.max(16, rect.height + dy);
            if (mode.includes('w')) { rect.width = Math.max(16, rect.width - dx); rect.left += drag.original.width - rect.width; }
            if (mode.includes('n')) { rect.height = Math.max(16, rect.height - dy); rect.top += drag.original.height - rect.height; }
        }
        changed(snapCanvasRect(rect, mode));
    }
    function finish(event) {
        if (!drag || (event && event.pointerId !== drag.pointerId)) return;
        if (frame !== null) { cancelAnimationFrame(frame); frame = null; move(); }
        const { pointerId, changed: edited } = drag;
        drag = null;
        if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
        clearTimeout(timer); timer = null;
        if (edited) push();
    }
    listen(canvas, 'pointermove', event => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.stopImmediatePropagation();
        drag.x = event.clientX; drag.y = event.clientY;
        if (frame === null) frame = requestAnimationFrame(move);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, type, finish);
    for (const [id, key] of Object.entries(fields)) listen($('ol-state-pose-' + id), 'change', event => {
        const model = hooks.getModel();
        if (!model || !Number.isFinite(event.target.valueAsNumber)) return;
        const rounded = Math.round(event.target.valueAsNumber);
        const value = ['width', 'height'].includes(key) ? Math.max(16, rounded) : rounded;
        event.target.value = String(value);
        changed({ ...model.b, [key]: value }, true);
    });
    listen($('ol-state-edit-pose'), 'click', () => { hooks.showTarget(); render(); });
    listen($('ol-live-sync'), 'change', render);

    return {
        render, syncPose: push,
        pointerDown(event) {
            const model = hooks.getModel();
            if (!model) return false;
            const selector = `.ol-item-box[data-id="${model.item.sceneItemId}"]`;
            const hit = event.target.closest(selector) || document.elementsFromPoint(event.clientX, event.clientY).map(node => node.closest(selector)).find(Boolean);
            if (!hit) return false;
            if (!hooks.atTarget()) { hooks.notice('Choose Edit target pose before moving the source. Playback and scrubbing are local previews.'); return true; }
            if (model.item.locked || !hooks.getState().applyMask.transform) { render(); return true; }
            event.preventDefault();
            canvas.setPointerCapture(event.pointerId);
            const handle = event.target.closest('[data-state-pose-handle]') || document.elementsFromPoint(event.clientX, event.clientY).find(node => node.hasAttribute('data-state-pose-handle'));
            drag = {
                pointerId: event.pointerId, mode: handle?.dataset.statePoseHandle || 'move',
                startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, original: { ...model.b }
            };
            return true;
        },
        suspend() { finish(); clearTimeout(timer); timer = null; },
        async flush() { finish(); clearTimeout(timer); timer = null; await lastWrite; },
        reset() { finish(); pending = 0; error = ''; synced = false; lastWrite = Promise.resolve(); },
        dispose() { finish(); clearTimeout(timer); listeners.abort(); }
    };
}
