const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export function createSourceSlotsStudio(hooks) {
    let slot = null, discovered = [], dirty = false, busy = false, borderState = null;
    const listen = (element, event, handler) => element?.addEventListener(event, handler);
    const selected = () => hooks.getContext().item;
    const state = () => hooks.getState();
    const sourceFor = sceneItem => (state().sourceSlots || []).find(candidate =>
        candidate.sceneName === hooks.getContext().sceneName
        && candidate.slotScene === sceneItem?.sourceName
        && candidate.sceneItemId === sceneItem?.sceneItemId);

    function sourceRows() {
        return slot?.sources.map((source, index) => `<div class="ol-slot-source" data-slot-source="${index}">
            <span class="ol-slot-source-name" title="${esc(source.sourceName)}">${esc(source.sourceName)}</span>
            <select class="input" data-slot-fit aria-label="Fit mode for ${esc(source.sourceName)}"><option value="fill"${source.fit === 'fill' ? ' selected' : ''}>Fill / Crop</option><option value="fit"${source.fit === 'fit' ? ' selected' : ''}>Fit</option><option value="stretch"${source.fit === 'stretch' ? ' selected' : ''}>Stretch</option></select>
            <details><summary>Framing</summary><div class="ol-grid2">
                ${[['zoom', 'Zoom', 1, 5, 0.05], ['panX', 'Pan X %', -100, 100, 1], ['panY', 'Pan Y %', -100, 100, 1], ['cropLeft', 'Crop left', 0, 8192, 1], ['cropRight', 'Crop right', 0, 8192, 1], ['cropTop', 'Crop top', 0, 8192, 1], ['cropBottom', 'Crop bottom', 0, 8192, 1]]
                    .map(([key, label, min, max, step]) => `<label class="ol-field">${label}<input class="input" type="number" min="${min}" max="${max}" step="${step}" data-slot-field="${key}" value="${Number(source[key]) || 0}"></label>`).join('')}
            </div></details>
        </div>`).join('') || '';
    }

    function render() {
        const item = selected();
        slot = item ? sourceFor(item) : null;
        $('ol-slot-title').textContent = slot?.name || item?.sourceName || 'Replaceable Source Slot';
        $('ol-slot-summary').textContent = slot
            ? `Nested scene "${slot.slotScene}" · outer transform and border stay fixed`
            : item?.inputKind === 'scene' ? 'This nested scene can contain the selectable camera, capture or media inputs.'
                : 'Select a nested scene layer first. Direct sources remain unchanged.';
        $('ol-slot-empty').hidden = Boolean(slot);
        $('ol-slot-editor').hidden = !slot;
        $('ol-slot-create').disabled = busy || !item || item.inputKind !== 'scene';
        if (!slot) return;
        $('ol-slot-border-link').href = `/tools/obs-borders.html?source=${encodeURIComponent(slot.slotScene)}&scene=${encodeURIComponent(slot.sceneName)}`;
        $('ol-slot-border-status').classList.toggle('is-warning', !item.hasBorderFilter);
        $('ol-slot-border-status').querySelector('span:last-child').textContent = item.hasBorderFilter
            ? 'Border profile is attached to this stable slot source and will not change with the selected input.'
            : 'No StreamPulse Border is attached to this slot yet. Assign the border profile to the nested scene source in OBS Border Studio.';
        $('ol-slot-selected').innerHTML = slot.sources.map(source => `<option value="${esc(source.sourceName)}">${esc(source.sourceName)}</option>`).join('');
        $('ol-slot-selected').value = slot.selectedSource;
        $('ol-slot-sources').innerHTML = sourceRows();
        $('ol-slot-count').textContent = String(slot.sources.length);
        $('ol-slot-width').value = String(slot.width);
        $('ol-slot-height').value = String(slot.height);
        $('ol-slot-save').disabled = busy || !dirty;
        if (borderState) {
            const profile = borderState.assignments?.[slot.slotScene]?.defaultProfileId || 'none';
            $('ol-slot-border-profile').innerHTML = '<option value="none">No Border</option>' + (borderState.profiles || [])
                .map(item => `<option value="${esc(item.id)}">${esc(item.name || item.id)}</option>`).join('');
            $('ol-slot-border-profile').value = profile;
        }
        $('ol-slot-border-apply').disabled = busy || !borderState;
    }

    async function refreshBorders() {
        const response = await fetch('/api/obs-borders', { cache: 'no-store' });
        if (!response.ok) throw new Error('Could not load Border Studio profiles');
        borderState = await response.json();
        render();
    }

    async function create() {
        const item = selected();
        if (!item || item.inputKind !== 'scene') return;
        busy = true; render();
        try {
            const data = await hooks.api(`/api/obs-layout/source-slots/discover?scene=${encodeURIComponent(hooks.getContext().sceneName)}&sceneItemId=${item.sceneItemId}&slotScene=${encodeURIComponent(item.sourceName)}`);
            discovered = data.sources || [];
            const visible = discovered.find(source => source.visible)?.sourceName;
            const draft = {
                name: `${item.sourceName} Slot`, sceneName: hooks.getContext().sceneName,
                slotScene: item.sourceName, sceneItemId: item.sceneItemId,
                width: hooks.getCanvasSize().width || 1920,
                height: hooks.getCanvasSize().height || 1080,
                selectedSource: visible || discovered[0]?.sourceName,
                sources: discovered.map(source => ({ sourceName: source.sourceName, fit: 'fill', zoom: 1, panX: 0, panY: 0 }))
            };
            const result = await hooks.api('/api/obs-layout/source-slots', { method: 'POST', body: JSON.stringify(draft) });
            hooks.setState(result.state);
            dirty = false;
            hooks.notice(`Created "${draft.name}". Its outer transform and border now stay fixed while the selected input changes.`);
            render();
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    }

    async function refresh() {
        const item = selected();
        if (!slot || !item || busy) return;
        busy = true; render();
        try {
            const [data] = await Promise.all([
                hooks.api(`/api/obs-layout/source-slots/discover?scene=${encodeURIComponent(hooks.getContext().sceneName)}&sceneItemId=${item.sceneItemId}&slotScene=${encodeURIComponent(item.sourceName)}`),
                refreshBorders()
            ]);
            discovered = data.sources || [];
            const known = new Set(slot.sources.map(source => source.sourceName));
            const added = discovered.filter(source => !known.has(source.sourceName));
            if (added.length) {
                slot.sources.push(...added.map(source => ({ sourceName: source.sourceName, fit: 'fill', zoom: 1, panX: 0, panY: 0 })));
                dirty = true;
                hooks.notice(`Found ${added.length} new input${added.length === 1 ? '' : 's'} in "${slot.slotScene}". Click Save Slot Settings to keep the updated list.`);
            }
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    }

    listen($('ol-slot-create'), 'click', create);
    listen($('ol-slot-refresh'), 'click', refresh);
    listen($('ol-slot-border-apply'), 'click', async () => {
        if (!slot || busy) return;
        busy = true; render();
        try {
            const profileId = $('ol-slot-border-profile').value;
            const assigned = await fetch('/api/obs-borders/assign', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sourceName: slot.slotScene, sceneName: '', profileId })
            });
            const assignment = await assigned.json();
            if (!assigned.ok) throw new Error(assignment.error || 'Could not assign slot border');
            const applied = await fetch('/api/obs-borders/obs-apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targets: [slot.slotScene],
                    action: profileId === 'none' ? 'remove' : 'apply',
                    ...(profileId !== 'none' ? { profileId } : {})
                })
            });
            const result = await applied.json();
            const failure = result.results?.find(item => !item.ok);
            if (!applied.ok || result.applied !== result.total || failure) {
                throw new Error(result.error || failure?.error || 'OBS did not attach the slot border');
            }
            await refreshBorders();
            await hooks.refreshScene();
            hooks.notice(profileId === 'none'
                ? `Removed the wrapper border from "${slot.slotScene}".`
                : `Applied "${borderState.profiles.find(profile => profile.id === profileId)?.name || profileId}" to the stable "${slot.slotScene}" wrapper. Inner sources do not need separate borders.`);
        } catch (error) { hooks.notice(`Source Slot border: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-selected'), 'change', async event => {
        if (!slot || busy) return;
        const sourceName = event.target.value;
        busy = true; render();
        try {
            const result = await hooks.api('/api/obs-layout/source-slots/select', { method: 'POST', body: JSON.stringify({ id: slot.id, sourceName }) });
            hooks.setState({ ...hooks.getState(), sourceSlots: hooks.getState().sourceSlots.map(candidate => candidate.id === slot.id ? result.sourceSlot : candidate) });
            hooks.notice(`Switched "${slot.name}" to ${result.sourceSlot.selectedSource}. Slot border and outer geometry are unchanged.`);
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-sources'), 'input', event => {
        if (!slot) return;
        const row = event.target.closest('[data-slot-source]');
        if (!row) return;
        const source = slot.sources[Number(row.dataset.slotSource)];
        if (event.target.dataset.slotFit !== undefined) source.fit = event.target.value;
        if (event.target.dataset.slotField) source[event.target.dataset.slotField] = event.target.valueAsNumber;
        dirty = true;
        $('ol-slot-save').disabled = false;
    });
    listen($('ol-slot-save'), 'click', async () => {
        if (!slot || busy) return;
        slot.width = Math.max(8, Math.round($('ol-slot-width').valueAsNumber || 1920));
        slot.height = Math.max(8, Math.round($('ol-slot-height').valueAsNumber || 1080));
        busy = true; render();
        try {
            const result = await hooks.api('/api/obs-layout/source-slots', { method: 'POST', body: JSON.stringify(slot) });
            hooks.setState(result.state);
            dirty = false;
            hooks.notice(`Saved "${slot.name}" source framing settings.`);
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-delete'), 'click', async () => {
        if (!slot || busy || !window.confirm(`Remove Source Slot "${slot.name}"? The OBS nested scene and its sources remain unchanged.`)) return;
        busy = true;
        try {
            const result = await hooks.api(`/api/obs-layout/source-slots/${encodeURIComponent(slot.id)}`, { method: 'DELETE' });
            hooks.setState(result.state);
            hooks.notice(`Removed Source Slot "${slot.name}". OBS sources were not deleted.`);
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    });
    void refreshBorders().catch(error => hooks.notice(`Source Slot border: ${error.message}`));
    return { render, refresh };
}
