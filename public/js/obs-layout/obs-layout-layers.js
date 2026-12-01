export function bindLayerReordering(list, { getItems, getScene, reorder, notice }) {
    let drag = null;
    let frame = null;
    let busy = false;
    const listeners = new AbortController();
    const clearTarget = () => list.querySelectorAll('.is-drop-before, .is-drop-after').forEach(row => row.classList.remove('is-drop-before', 'is-drop-after'));

    function updateTarget() {
        frame = null;
        if (!drag) return;
        const row = document.elementFromPoint(drag.x, drag.y)?.closest('[data-layer-id]');
        clearTarget();
        drag.target = null;
        if (!row || !list.contains(row) || Number(row.dataset.layerId) === drag.id) return;
        const bounds = row.getBoundingClientRect();
        drag.after = drag.y > bounds.top + bounds.height / 2;
        drag.target = Number(row.dataset.layerId);
        row.classList.add(drag.after ? 'is-drop-after' : 'is-drop-before');
    }

    function finish() {
        const result = drag;
        drag = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        clearTarget();
        result?.handle.classList.remove('is-dragging');
        if (result?.handle.hasPointerCapture(result.pointerId)) result.handle.releasePointerCapture(result.pointerId);
        return result;
    }

    list.addEventListener('pointerdown', event => {
        const handle = event.target.closest('[data-layer-grip]');
        if (!handle || busy || event.button !== 0) return;
        event.preventDefault();
        drag = {
            id: Number(handle.closest('[data-layer-id]').dataset.layerId), scene: getScene(),
            handle, pointerId: event.pointerId, x: event.clientX, y: event.clientY, target: null
        };
        handle.setPointerCapture(event.pointerId);
        handle.classList.add('is-dragging');
    }, { signal: listeners.signal });
    list.addEventListener('pointermove', event => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (frame === null) frame = requestAnimationFrame(updateTarget);
    }, { signal: listeners.signal });
    list.addEventListener('pointerup', async event => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (frame !== null) { cancelAnimationFrame(frame); frame = null; updateTarget(); }
        const result = finish();
        if (result.target === null || result.scene !== getScene()) return;
        const order = [...getItems()].reverse().map(item => item.sceneItemId);
        if (!order.includes(result.id) || !order.includes(result.target)) return;
        const original = order.indexOf(result.id);
        order.splice(original, 1);
        const position = order.indexOf(result.target) + (result.after ? 1 : 0);
        order.splice(position, 0, result.id);
        if (original === position) return;
        const source = getItems().find(item => item.sceneItemId === result.id);
        const target = getItems().find(item => item.sceneItemId === result.target);
        const sourceIndex = source.sceneItemIndex ?? getItems().indexOf(source);
        const targetIndex = target.sceneItemIndex ?? getItems().indexOf(target);
        const sceneItemIndex = targetIndex - (sourceIndex < targetIndex ? 1 : 0) + (result.after ? 0 : 1);
        busy = true;
        try {
            await reorder({ sceneName: result.scene, sceneItemId: result.id, sceneItemIndex });
            notice('Layer order updated in OBS.');
        } catch (error) {
            notice(`Could not reorder layer: ${error.message}`);
        } finally { busy = false; }
    }, { signal: listeners.signal });
    for (const event of ['pointercancel', 'lostpointercapture']) list.addEventListener(event, finish, { signal: listeners.signal });
    const dispose = () => { finish(); listeners.abort(); };
    window.addEventListener('pagehide', event => { if (!event.persisted) dispose(); else finish(); }, { signal: listeners.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); }, { signal: listeners.signal });
    return dispose;
}
