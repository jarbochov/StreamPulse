export function createLayoutDirectionEditor({ api, getContext, setState, onDraftChange }) {
    const $ = id => document.getElementById(id);
    let key = '', busy = false, hasRule = false, dirty = false, supported = false;
    function render(force = false) {
        const { from, to } = getContext();
        const valid = from && to && from.id !== to.id && from.sceneName === to.sceneName;
        const rule = valid && to.transitions?.find(rule => rule.fromLayoutId === from.id);
        supported = valid && ['move', 'cut'].includes(to.transitionType);
        $('ol-direction-sequence').hidden = !valid || (!supported && !rule);
        $('ol-direction-order').closest('.ol-grid2').hidden = !supported;
        $('ol-direction-save').hidden = !supported;
        if (!valid) { key = ''; return; }
        const nextKey = JSON.stringify([from.id, from.name, to.id, to.name, to.transitionType, dirty ? null : (rule || null)]);
        if (!force && nextKey === key) return;
        key = nextKey;
        hasRule = Boolean(rule); dirty = false;
        $('ol-direction-label').textContent = `${from.name} → ${to.name}`;
        $('ol-direction-order').value = rule?.order || 'together';
        $('ol-direction-aspect-duration').value = rule?.aspectDurationMs ?? to.durationMs ?? 450;
        $('ol-direction-status').textContent = !supported && rule ? 'This saved direction requires Move or Cut. Change Layout Timing or use Default to remove it.'
            : rule ? 'Saved for this direction only.' : 'Default combined transition; no direction rule saved.';
        $('ol-direction-reset').hidden = !rule;
    }
    async function save(remove) {
        const { from, to } = getContext();
        if (busy || !from || !to || from.id === to.id || (!remove && !supported)) return;
        const duration = $('ol-direction-aspect-duration').valueAsNumber;
        if (!remove && (!Number.isFinite(duration) || duration < 0 || duration > 3000)) {
            $('ol-direction-status').textContent = 'Aspect duration must be between 0 and 3000ms.';
            return;
        }
        busy = true;
        $('ol-direction-save').disabled = $('ol-direction-reset').disabled = true;
        $('ol-direction-order').disabled = $('ol-direction-aspect-duration').disabled = true;
        try {
            const result = await api('/api/obs-layout/layouts/transition', {
                method: 'POST',
                body: JSON.stringify({ id: to.id, fromLayoutId: from.id, remove,
                    order: $('ol-direction-order').value, aspectDurationMs: duration })
            });
            setState(result.state);
            render(true);
            onDraftChange?.();
        } catch (error) {
            $('ol-direction-status').textContent = `Unable to save direction: ${error.message}`;
        } finally {
            busy = false;
            $('ol-direction-save').disabled = $('ol-direction-reset').disabled = false;
            $('ol-direction-order').disabled = $('ol-direction-aspect-duration').disabled = false;
        }
    }
    const saveClick = () => { void save(false); };
    const resetClick = () => { void save(true); };
    const change = () => { dirty = true; onDraftChange?.(); };
    $('ol-direction-save').addEventListener('click', saveClick);
    $('ol-direction-reset').addEventListener('click', resetClick);
    $('ol-direction-order').addEventListener('change', change);
    $('ol-direction-aspect-duration').addEventListener('change', change);
    return { render, get value() {
        const aspectDurationMs = $('ol-direction-aspect-duration').valueAsNumber;
        return key && supported && (hasRule || dirty) && Number.isFinite(aspectDurationMs) && aspectDurationMs >= 0 && aspectDurationMs <= 3000
            ? { order: $('ol-direction-order').value, aspectDurationMs } : null;
    }, dispose() {
        $('ol-direction-save').removeEventListener('click', saveClick);
        $('ol-direction-reset').removeEventListener('click', resetClick);
        $('ol-direction-order').removeEventListener('change', change);
        $('ol-direction-aspect-duration').removeEventListener('change', change);
    } };
}
