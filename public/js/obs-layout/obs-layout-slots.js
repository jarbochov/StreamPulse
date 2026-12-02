const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export function createSourceSlotsStudio(hooks) {
    let slot = null, isWrappedFrame = false, borderTargetName = '', busy = false, borderState = null;
    const listen = (element, event, handler) => element?.addEventListener(event, handler);
    const selected = () => hooks.getContext().item;
    const state = () => hooks.getState();

    function resolvePlacement(sceneItem) {
        if (!sceneItem) return { slot: null, wrapped: false, borderTarget: '' };
        const allSlots = state().sourceSlots || [];
        if (sceneItem.slotId) {
            const direct = allSlots.find(s => s.id === sceneItem.slotId);
            if (direct) return { slot: direct, wrapped: false, borderTarget: direct.slotScene };
        }
        if (sceneItem.wrappedSlotId) {
            const wrapped = allSlots.find(s => s.id === sceneItem.wrappedSlotId);
            if (wrapped) return { slot: wrapped, wrapped: true, borderTarget: sceneItem.sourceName };
        }
        const byScene = allSlots.find(s => s.slotScene === sceneItem.sourceName);
        if (byScene) return { slot: byScene, wrapped: false, borderTarget: byScene.slotScene };
        return { slot: null, wrapped: false, borderTarget: '' };
    }

    function render() {
        const contextBox = $('ol-slot-context');
        if (!contextBox) return;
        const item = selected();
        const placement = resolvePlacement(item);
        slot = placement.slot;
        isWrappedFrame = placement.wrapped;
        borderTargetName = placement.borderTarget;

        const isNestedScene = Boolean(!slot && item && item.inputKind === 'scene');
        contextBox.hidden = !slot && !isNestedScene;
        if ($('ol-slot-convert-bar')) $('ol-slot-convert-bar').hidden = !isNestedScene;
        if ($('ol-slot-editor')) $('ol-slot-editor').hidden = !slot;
        if ($('ol-slot-create')) $('ol-slot-create').disabled = busy || !isNestedScene;
        if (!slot) return;

        if ($('ol-slot-type-pill')) $('ol-slot-type-pill').textContent = isWrappedFrame ? 'Frame' : 'Slot';
        if ($('ol-slot-title')) $('ol-slot-title').textContent = slot.name || slot.slotScene;

        const selectEl = $('ol-slot-selected');
        if (selectEl) {
            selectEl.innerHTML = '<option value="">Hidden (content &amp; frame off)</option>'
                + `<option value="" data-empty-mode="standby">Standby${slot.standbySource ? ` (${esc(slot.standbySource)})` : ' (keep border)'}</option>`
                + (slot.sources || []).map(source => `<option value="${esc(source.sourceName)}">${esc(source.sourceName)}</option>`).join('');
            selectEl.value = slot.selectedSource;
            if (!slot.selectedSource && slot.emptyMode === 'standby' && selectEl.options[1]) {
                selectEl.options[1].selected = true;
            }
            selectEl.disabled = busy;
        }

        const sceneName = hooks.getContext().sceneName || '';
        if ($('ol-slot-border-link')) {
            $('ol-slot-border-link').href = `/tools/obs-borders.html?source=${encodeURIComponent(borderTargetName)}&scene=${encodeURIComponent(sceneName)}`;
        }
        if ($('ol-slot-wrap-border')) {
            $('ol-slot-wrap-border').hidden = isWrappedFrame;
            $('ol-slot-wrap-border').disabled = busy;
        }
        if (borderState) {
            const profileId = borderState.assignments?.[borderTargetName]?.defaultProfileId || 'none';
            const profileObj = (borderState.profiles || []).find(p => p.id === profileId);
            const profileLabel = profileId === 'none' ? 'None' : (profileObj?.name || profileId);
            if ($('ol-slot-border-summary')) {
                $('ol-slot-border-summary').textContent = `${isWrappedFrame ? 'Frame border' : 'Border'}: ${profileLabel}`;
            }
            if ($('ol-slot-border-profile')) {
                $('ol-slot-border-profile').innerHTML = '<option value="none">No Border</option>'
                    + (borderState.profiles || []).map(p => `<option value="${esc(p.id)}">${esc(p.name || p.id)}</option>`).join('');
                $('ol-slot-border-profile').value = profileId;
            }
        } else if ($('ol-slot-border-summary')) {
            $('ol-slot-border-summary').textContent = isWrappedFrame ? 'Frame border' : 'Border';
        }
        if ($('ol-slot-border-apply')) $('ol-slot-border-apply').disabled = busy || !borderState;
    }

    async function refreshBorders() {
        const response = await fetch('/api/obs-borders', { cache: 'no-store' });
        if (!response.ok) throw new Error('Could not load Border Studio profiles');
        borderState = await response.json();
        render();
    }

    async function create() {
        const item = selected();
        if (!item || item.inputKind !== 'scene' || busy) return;
        busy = true; render();
        try {
            const data = await hooks.api(`/api/obs-layout/source-slots/discover?scene=${encodeURIComponent(hooks.getContext().sceneName)}&sceneItemId=${item.sceneItemId}&slotScene=${encodeURIComponent(item.sourceName)}`);
            const discovered = data.sources || [];
            const visible = discovered.find(source => source.visible)?.sourceName;
            const draft = {
                name: `${item.sourceName} Slot`,
                slotScene: item.sourceName,
                width: hooks.getCanvasSize().width || 1920,
                height: hooks.getCanvasSize().height || 1080,
                selectedSource: visible || discovered[0]?.sourceName || '',
                sources: discovered.map(source => ({ sourceName: source.sourceName, fit: 'fill', zoom: 1, panX: 0, panY: 0 }))
            };
            const result = await hooks.api('/api/obs-layout/source-slots', { method: 'POST', body: JSON.stringify(draft) });
            hooks.setState(result.state);
            hooks.notice(`Created global slot "${draft.name}". Place "${draft.slotScene}" in any scene to share it.`);
            await hooks.refreshScene();
            render();
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    }

    listen($('ol-slot-create'), 'click', create);
    listen($('ol-slot-open-manager'), 'click', () => hooks.openSlotsManager?.());
    listen($('ol-slot-wrap-border'), 'click', async () => {
        if (!slot || busy || isWrappedFrame) return;
        const sceneName = hooks.getContext().sceneName;
        if (!sceneName) return;
        const profileId = $('ol-slot-border-profile')?.value || 'none';
        busy = true; render();
        try {
            const res = await hooks.api('/api/obs-layout/source-slots/place', {
                method: 'POST',
                body: JSON.stringify({
                    slotId: slot.id,
                    sceneName,
                    mode: 'bordered',
                    borderProfileId: profileId
                })
            });
            await refreshBorders();
            await hooks.refreshScene();
            hooks.notice(`Placed reusable border frame "${res.placement.placedSourceName}" in "${sceneName}".`);
        } catch (error) { hooks.notice(`Reusable border frame: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-border-apply'), 'click', async () => {
        if (!slot || !borderTargetName || busy) return;
        busy = true; render();
        try {
            const profileId = $('ol-slot-border-profile').value;
            const assigned = await fetch('/api/obs-borders/assign', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sourceName: borderTargetName, sceneName: '', profileId })
            });
            const assignment = await assigned.json();
            if (!assigned.ok) throw new Error(assignment.error || 'Could not assign slot border');
            const applied = await fetch('/api/obs-borders/obs-apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targets: [borderTargetName],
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
                ? `Removed the border from "${borderTargetName}".`
                : `Applied "${borderState.profiles.find(profile => profile.id === profileId)?.name || profileId}" to "${borderTargetName}".`);
        } catch (error) { hooks.notice(`Source Slot border: ${error.message}`); }
        finally { busy = false; render(); }
    });
    listen($('ol-slot-selected'), 'change', async event => {
        if (!slot || busy) return;
        const sourceName = event.target.value;
        const emptyMode = event.target.selectedOptions?.[0]?.dataset.emptyMode || 'hidden';
        busy = true; render();
        try {
            const result = await hooks.api('/api/obs-layout/source-slots/select', { method: 'POST', body: JSON.stringify({ id: slot.id, sourceName, emptyMode }) });
            hooks.setState(result.state || { ...hooks.getState(), sourceSlots: hooks.getState().sourceSlots.map(candidate => candidate.id === slot.id ? result.sourceSlot : candidate) });
            const swapped = (result.updatedSlots || []).length > 1 ? ` · swapped ${result.updatedSlots.length} slots` : '';
            const audioSynced = (result.audioChanges || []).filter(c => c.ok).length ? ' · synced audio' : '';
            hooks.refreshBackdrop?.();
            hooks.notice(`Switched "${slot.name}" to ${result.sourceSlot.selectedSource || (result.sourceSlot.emptyMode === 'standby' ? 'Standby' : 'Hidden')}${swapped}${audioSynced}.`);
        } catch (error) { hooks.notice(`Source Slot: ${error.message}`); }
        finally { busy = false; render(); }
    });

    void refreshBorders().catch(() => { /* Border Studio may be disabled; contextual switcher still works. */ });
    return { render, refresh: refreshBorders };
}
