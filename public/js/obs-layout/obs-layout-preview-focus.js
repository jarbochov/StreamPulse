const STORAGE_KEY = 'sp_obs_layout_preview_hidden';
const $ = id => document.getElementById(id);
const key = (item, scene) => JSON.stringify([item.containerName || scene, item.sceneItemId, item.sourceName]);

export function createPreviewFocus(hooks) {
    let scenes = new Map(), scene = '', hidden = new Set();
    const listeners = new AbortController();
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        if (Array.isArray(saved)) scenes = new Map(saved.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1])).slice(-20));
    } catch { /* Optional local preferences. */ }

    function current() {
        const next = hooks.getScene();
        if (next !== scene) {
            scene = next;
            hidden = new Set((scenes.get(scene) || []).filter(value => typeof value === 'string').slice(0, 500));
        }
        return hidden;
    }
    const visible = item => Boolean(item && !current().has(key(item, scene)));
    function changed() {
        const valid = new Set(hooks.getItems().map(item => key(item, scene)));
        hidden = new Set([...hidden].filter(id => valid.has(id)));
        scenes.delete(scene);
        if (hidden.size) scenes.set(scene, [...hidden]);
        while (scenes.size > 20) scenes.delete(scenes.keys().next().value);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...scenes])); } catch { /* Storage may be full or unavailable. */ }
        hooks.changed();
    }
    function toggle(item) {
        if (!item) return;
        const set = current(), id = key(item, scene);
        if (set.has(id)) set.delete(id); else set.add(id);
        changed();
    }
    function reset() { current().clear(); changed(); }
    const listen = (id, fn) => $(id).addEventListener('click', fn, { signal: listeners.signal });
    listen('ol-preview-focus-selected', () => {
        const selected = hooks.getSelected();
        if (!selected) return;
        current();
        hidden = new Set(hooks.getItems().filter(item => item !== selected).map(item => key(item, scene)));
        changed();
    });
    listen('ol-preview-show-all', reset);
    listen('ol-preview-reset', reset);
    listen('ol-preview-show-selected', () => { const item = hooks.getSelected(); if (item && !visible(item)) toggle(item); });
    $('ol-layer-list').addEventListener('click', event => {
        const button = event.target.closest('[data-preview-toggle]');
        if (!button) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        toggle(hooks.getItems().find(item => String(item.sceneItemId) === button.dataset.previewToggle));
    }, { capture: true, signal: listeners.signal });
    window.addEventListener('pagehide', event => { if (!event.persisted) listeners.abort(); }, { signal: listeners.signal });
    return {
        visible,
        render() {
            const items = hooks.getItems(), selected = hooks.getSelected();
            const shown = items.filter(visible).length, filtered = shown < items.length;
            $('ol-preview-focus-selected').disabled = !selected || !items.length;
            $('ol-preview-show-all').hidden = !filtered;
            $('ol-preview-focus-bar').hidden = !filtered;
            $('ol-preview-focus-count').textContent = filtered ? `${shown}/${items.length}` : 'Local only';
            const selectedHidden = selected && !visible(selected);
            $('ol-preview-focus-label').textContent = `Preview focus: ${shown}/${items.length} layers${selectedHidden ? ' — selected layer hidden' : ''}`;
            $('ol-preview-show-selected').hidden = !selectedHidden;
            $('ol-preview-backdrop-note').hidden = !hooks.hasBackdrop();
        },
        button(item) {
            const shown = visible(item);
            return `<button type="button" class="ol-icon-btn ol-preview-layer-toggle${shown ? '' : ' is-preview-hidden'}" data-preview-toggle="${item.sceneItemId}" aria-pressed="${!shown}" title="${shown ? 'Hide' : 'Show'} layer in preview only (OBS unchanged)" aria-label="${shown ? 'Hide' : 'Show'} layer in preview only"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4${shown ? '' : 'M2 2l20 20'}"/></svg></button>`;
        },
        dispose() { listeners.abort(); }
    };
}
