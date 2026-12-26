import { mountCreditNumberControls } from './credit-suite-variable-controls.js';
import { selectCompositeElement, compositeSelection, removeCompositeLayers } from './credit-suite-composite.js';
import { mountCreditTextControls } from './credit-suite-text-effects-editor.js';
import { alignmentOffset, distributionOffsets } from '../editor-geometry.js';
import { mountPresentationItemControls } from './credit-suite-presentation-studio.js';
import { openStudioDialog } from '../studio-dialog.js';

const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';
const EYE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A11 11 0 0 1 12 6c6.5 0 10 6 10 6a13 13 0 0 1-3 3.5M6.3 6.3A13 13 0 0 0 2 12s3.5 6 10 6c1.3 0 2.5-.2 3.5-.6M10 10a3 3 0 0 0 4 4"/></svg>';
const LOCK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
const UNLOCK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7-2.6"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6"/></svg>';
const escapeHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function compositeLayersHtml(block, state, esc) {
    const config = block.composite;
    selectedCompositeElement(block, state);
    if (state.store.compositePresetsOpen === undefined) {
        try { state.store.compositePresetsOpen = localStorage.getItem('sp_cs_presets_open') === '1'; } catch { state.store.compositePresetsOpen = false; }
    }
    const selection = compositeSelection(block, state);
    const selectedIds = new Set(selection.map(item => item.id));
    const groups = new Map(), emittedGroups = new Set();
    for (const element of config.elements) if (element.groupId) {
        if (!groups.has(element.groupId)) groups.set(element.groupId, []);
        groups.get(element.groupId).push(element);
    }
    return `<div class="cs-section-head">Layers <span>${config.elements.length} / 64</span></div>
        <div class="cs-composite-add"><select aria-label="New composite element type" data-composite-type>
            <option value="text">Text</option><option value="number">Number / Currency</option><option value="image">Logo / Image</option><option value="icon">Icon</option><option value="shape">Shape / Panel</option>
        </select><button type="button" class="cs-btn cs-btn-sm" data-composite-add${config.elements.length >= 64 ? ' disabled' : ''}>Add Element</button></div>
        <div class="cs-composite-layers">${config.elements.map(element => {
            const group = groups.get(element.groupId);
            let heading = '';
            if (group && !emittedGroups.has(element.groupId)) {
                emittedGroups.add(element.groupId);
                heading = `<div class="cs-composite-group" data-group-row="${esc(element.groupId)}">
                    <button type="button" class="cs-composite-group-select" data-composite-select-group="${esc(element.groupId)}" aria-pressed="${group.every(item => selectedIds.has(item.id))}" title="Select all layers in this group">${esc(element.groupName || 'Group')} <small>${group.length} layers</small></button>
                    <button type="button" class="cs-btn cs-btn-sm" data-composite-rename-group="${esc(element.groupId)}">Rename</button>
                </div>`;
            }
            return `${heading}<div class="cs-composite-row${element.groupId ? ' grouped' : ''}${selectedIds.has(element.id) ? ' active' : ''}" data-element-row="${esc(element.id)}">
            <input type="checkbox" data-composite-multiselect="${esc(element.id)}" aria-label="Select ${esc(element.name)}" title="Select for editing"${selection.some(item => item.id === element.id) ? ' checked' : ''}>
            <span class="cs-grip" title="Drag layer">${GRIP}</span>
            <button type="button" class="cs-composite-select" data-composite-select="${esc(element.id)}" aria-pressed="${selectedIds.has(element.id)}">${esc(element.name)} <small>${esc(element.type)}${element.groupId ? ` / ${esc(element.groupName || 'Group')}` : ''}</small></button>
            <button type="button" class="cs-composite-visibility" data-composite-lock="${esc(element.id)}" aria-label="${element.locked ? 'Unlock' : 'Lock'} ${esc(element.name)}" aria-pressed="${Boolean(element.locked)}" title="${element.locked ? 'Unlock layer' : 'Lock layer position'}">${element.locked ? LOCK : UNLOCK}</button>
            <button type="button" class="cs-composite-visibility" data-composite-enabled="${esc(element.id)}" aria-label="Visibility for ${esc(element.name)}" aria-pressed="${Boolean(element.enabled)}" title="${element.variableBindings?.enabled ? 'Unlink Show Element in the element settings to edit visibility' : element.enabled ? 'Hide layer' : 'Show layer'}"${element.variableBindings?.enabled ? ' disabled' : ''}>${element.enabled ? EYE : EYE_OFF}</button>
            <button type="button" class="cs-composite-visibility cs-composite-remove" data-composite-remove="${esc(element.id)}" aria-label="Remove ${esc(element.name)}" title="Remove layer">${TRASH}</button>
        </div>`;
        }).join('')}</div>
        <div class="cs-composite-group-actions">
            <button type="button" class="cs-btn cs-btn-sm" data-composite-group${selection.length < 2 ? ' disabled' : ''}>Group Selected</button>
            <button type="button" class="cs-btn cs-btn-sm" data-composite-ungroup${selection.some(item => item.groupId) ? '' : ' disabled'}>Ungroup</button>
        </div>
        <details class="cs-acc" data-preset-details${state.store.compositePresetsOpen ? ' open' : ''}><summary>Reusable Layer Presets</summary><div class="cs-acc-body">
            <button type="button" class="cs-btn cs-btn-sm" data-preset-save${selection.length ? '' : ' disabled'}>Save Selected as Preset</button>
            <label class="cs-field">Saved Preset<select data-preset-select><option value="">Choose a preset</option>${(state.store.compositePresets || []).map(preset => `<option value="${esc(preset.id)}"${state.store.compositePresetId === preset.id ? ' selected' : ''}>${esc(preset.name)}</option>`).join('')}</select></label>
            <div class="cs-composite-group-actions"><button type="button" class="cs-btn cs-btn-sm" data-preset-insert>Insert Layers</button><button type="button" class="cs-btn cs-btn-sm danger" data-preset-delete>Delete Preset</button></div>
            <p class="cs-audio-help">Presets are shared between projects. Insert adds copies without replacing existing layers.</p>
            <p class="cs-preset-error" data-preset-error role="alert" hidden></p>
        </div></details>
        <p class="cs-audio-help">Select a layer to edit it, or select its group to move members together. Lock protects position; the eye controls visibility. Drag grips to reorder; last layer is on top.</p>`;
}

export function mountCompositeLayers(root, state, block) {
    const mutate = (fn, structure = false) => state.mutateProject(project => {
        const card = project.blocks.find(item => item.id === block.id);
        if (!card) return;
        fn(card.composite);
        card.composite = window.StreamPulseCreditSuiteEngine.normalizeBlock(card).composite;
    }, { reason: structure ? 'project-structure' : 'project' });
    const select = (id, toggle = false) => selectCompositeElement(state, block.id, id, { toggle, individual: true });
    root.querySelectorAll('[data-composite-select]').forEach(button => button.addEventListener('click', event =>
        select(button.dataset.compositeSelect, event.shiftKey || event.metaKey || event.ctrlKey)));
    root.querySelectorAll('[data-composite-multiselect]').forEach(input => input.addEventListener('change', () => select(input.dataset.compositeMultiselect, true)));
    root.querySelectorAll('[data-composite-select-group]').forEach(button => button.addEventListener('click', () => {
        const element = block.composite.elements.find(item => item.groupId === button.dataset.compositeSelectGroup);
        if (element) selectCompositeElement(state, block.id, element.id);
    }));
    root.querySelectorAll('[data-composite-rename-group]').forEach(button => button.addEventListener('click', async () => {
        const groupId = button.dataset.compositeRenameGroup, projectId = state.store.project?.id;
        const group = block.composite.elements.find(item => item.groupId === groupId);
        if (!group) return;
        const values = await openStudioDialog({ title: 'Rename Group', accept: 'Rename',
            content: `<label class="cs-field">Group Name<input name="name" required maxlength="80" value="${escapeHtml(group.groupName || 'Group')}"></label>` });
        if (!values?.name?.trim() || state.store.project?.id !== projectId
            || state.store.selection?.kind !== 'block' || state.store.selection.id !== block.id || !root.isConnected) return;
        mutate(config => config.elements.filter(item => item.groupId === groupId).forEach(item => { item.groupName = values.name.trim(); }), true);
    }));
    root.querySelectorAll('[data-composite-enabled]').forEach(button => button.addEventListener('click', () => mutate(config => {
        const element = config.elements.find(item => item.id === button.dataset.compositeEnabled);
        if (element) element.enabled = !element.enabled;
    }, true)));
    root.querySelectorAll('[data-composite-lock]').forEach(button => button.addEventListener('click', () => mutate(config => {
        const element = config.elements.find(item => item.id === button.dataset.compositeLock);
        if (element) element.locked = !element.locked;
    }, true)));
    root.querySelectorAll('[data-composite-remove]').forEach(button => button.addEventListener('click', () =>
        removeCompositeLayers(state, block.id, [button.dataset.compositeRemove])));
    root.querySelector('[data-composite-group]')?.addEventListener('click', async () => {
        const projectId = state.store.project?.id;
        const ids = compositeSelection(block, state).map(item => item.id);
        if (ids.length < 2) return;
        const values = await openStudioDialog({ title: 'Group Layers', accept: 'Create Group',
            content: '<label class="cs-field">Group Name<input name="name" required maxlength="80" value="Group"></label>' });
        if (!values?.name?.trim() || state.store.project?.id !== projectId || !root.isConnected) return;
        const groupId = `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        mutate(config => config.elements.filter(item => ids.includes(item.id)).forEach(item => {
            item.groupId = groupId; item.groupName = values.name.trim();
        }), true);
    });
    root.querySelector('[data-composite-ungroup]')?.addEventListener('click', () => {
        const groups = new Set(compositeSelection(block, state).map(item => item.groupId).filter(Boolean));
        mutate(config => config.elements.filter(item => groups.has(item.groupId)).forEach(item => {
            delete item.groupId; delete item.groupName;
        }), true);
    });
    const showPresetError = message => {
        const error = root.querySelector('[data-preset-error]');
        if (error) { error.textContent = message; error.hidden = false; }
    };
    root.querySelector('[data-preset-details]')?.addEventListener('toggle', event => {
        if (!event.currentTarget.isConnected) return;
        state.store.compositePresetsOpen = event.currentTarget.open;
        try { localStorage.setItem('sp_cs_presets_open', event.currentTarget.open ? '1' : '0'); } catch {}
    });
    root.querySelector('[data-preset-select]')?.addEventListener('change', event => {
        state.store.compositePresetId = event.currentTarget.value;
    });
    const requestPresets = async (url, options) => {
        const response = await fetch(url, options);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to update layer presets.');
        if (data.revision >= (state.store.compositePresetRevision || 0)) {
            state.store.compositePresets = data.presets;
            state.store.compositePresetRevision = data.revision;
        }
        if (data.preset) state.store.compositePresetId = data.preset.id;
        state.emit('outliner-ui');
    };
    root.querySelector('[data-preset-save]')?.addEventListener('click', async () => {
        const projectId = state.store.project?.id;
        const elements = JSON.parse(JSON.stringify(compositeSelection(block, state)));
        const values = await openStudioDialog({ title: 'Save Layer Preset', accept: 'Save Preset',
            content: '<label class="cs-field">Preset Name<input name="name" required maxlength="80" value="New Layer Preset"></label>' });
        if (!values?.name?.trim() || state.store.project?.id !== projectId || !root.isConnected) return;
        try {
            await requestPresets('/api/credit-suite/layer-presets', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: values.name.trim(), composite: { ...block.composite, elements } })
            });
        } catch (error) { showPresetError(error.message); }
    });
    root.querySelector('[data-preset-insert]')?.addEventListener('click', () => {
        const preset = (state.store.compositePresets || []).find(item => item.id === root.querySelector('[data-preset-select]')?.value);
        if (!preset) { showPresetError('Choose a preset first.'); return; }
        if (block.composite.elements.length + preset.composite.elements.length > 64) {
            showPresetError('This card cannot exceed 64 layers.'); return;
        }
        const groups = new Map(), ratio = block.composite.canvasWidth / preset.composite.canvasWidth;
        const elements = JSON.parse(JSON.stringify(preset.composite.elements)).map(item => {
            item.id = `element-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            if (item.groupId) {
                if (!groups.has(item.groupId)) groups.set(item.groupId, `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
                item.groupId = groups.get(item.groupId);
            }
            for (const key of ['fontSize', 'padding', 'radius', 'borderWidth']) item[key] *= ratio;
            return item;
        });
        state.store.compositeElementOwner = `${state.store.project.id}:${block.id}`;
        state.store.compositeKeyboardTarget = true;
        state.store.compositeElementId = elements[0].id;
        state.store.compositeElementIds = elements.map(item => item.id);
        mutate(config => { config.elements.push(...elements); }, true);
    });
    root.querySelector('[data-preset-delete]')?.addEventListener('click', async () => {
        const preset = (state.store.compositePresets || []).find(item => item.id === root.querySelector('[data-preset-select]')?.value);
        if (!preset) { showPresetError('Choose a preset first.'); return; }
        const values = await openStudioDialog({ title: 'Delete Layer Preset?', accept: 'Delete Preset',
            content: `<p>Delete <strong>${escapeHtml(preset.name)}</strong> from the shared library? Existing cards will not change.</p>` });
        if (!values || !root.isConnected) return;
        try { await requestPresets(`/api/credit-suite/layer-presets/${encodeURIComponent(preset.id)}`, { method: 'DELETE' }); }
        catch (error) { showPresetError(error.message); }
    });
    root.querySelector('[data-composite-add]')?.addEventListener('click', () => {
        const type = root.querySelector('[data-composite-type]').value;
        const newId = `element-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        state.store.compositeElementOwner = `${state.store.project.id}:${block.id}`;
        state.store.compositeKeyboardTarget = true;
        state.store.compositeElementId = newId;
        state.store.compositeElementIds = [newId];
        state.store.compositeTab = 'content';
        mutate(config => {
            if (config.elements.length >= 64) return;
            config.elements.push({ id: newId, type, name: type === 'image' ? 'Logo / Image' : type,
                text: type === 'number' ? '1250' : type === 'text' ? 'Your text' : '',
                x: 10, y: 10, width: type === 'image' || type === 'icon' ? 25 : 80, height: 25,
                ...(type === 'shape' ? { bgMode: 'solid' } : {}) });
        }, true);
    });
    const list = root.querySelector('.cs-composite-layers');
    const sortable = window.Sortable && list ? new window.Sortable(list, {
        handle: '.cs-grip', draggable: '.cs-composite-row', animation: 120,
        onEnd: event => mutate(config => {
            const [element] = config.elements.splice(event.oldDraggableIndex, 1);
            config.elements.splice(event.newDraggableIndex, 0, element);
        }, true)
    }) : null;
    return () => sortable?.destroy();
}

export function selectedCompositeElement(block, state) {
    const sameOwner = state.store.compositeElementOwner === `${state.store.project.id}:${block.id}`;
    let id = sameOwner ? state.store.compositeElementId : '';
    if (!id) {
        try { id = localStorage.getItem(`sp_cs_element_${state.store.project.id}_${block.id}`); } catch {}
    }
    const element = block.composite.elements.find(e => e.id === id) || block.composite.elements[0];
    state.store.compositeElementOwner = `${state.store.project.id}:${block.id}`;
    state.store.compositeElementId = element?.id || '';
    const ids = (sameOwner ? state.store.compositeElementIds || [] : []).filter(key => block.composite.elements.some(e => e.id === key));
    state.store.compositeElementIds = ids.includes(element?.id) ? ids : element?.groupId
        ? block.composite.elements.filter(item => item.groupId === element.groupId).map(item => item.id)
        : element ? [element.id] : [];
    return element;
}

export function compositeInspectorHtml(block, { state, esc, fontOptionsHtml, getBorderStyles, getBorderAnims, toColorHex6 }) {
    const config = block.composite, selected = selectedCompositeElement(block, state);
    const selection = compositeSelection(block, state), multiple = selection.length > 1;
    if (!state.store.compositeTab) {
        try {
            state.store.compositeTab = localStorage.getItem('sp_cs_composite_tab');
            state.store.compositeAlignTo = localStorage.getItem('sp_cs_composite_align_to') || 'selection';
        } catch {}
    }
    const tabs = [['content', 'Content', 'font'], ['layout', 'Layout', 'ruler-combined'], ['style', 'Style', 'paintbrush']];
    if (state.store.project.mode === 'presentation' && state.store.studioView === 'timing') tabs.push(['motion', 'Motion', 'wand-magic-sparkles']);
    const tab = tabs.some(([id]) => id === state.store.compositeTab) ? state.store.compositeTab : 'content';
    const mixed = key => multiple && selection.some(item => item[key] !== selected[key]);
    const field = (key, label, type = 'number', min = '', max = '', step = '1') =>
        `<div class="cs-field"><label>${label}</label><input type="${type}" data-ce="${key}" value="${mixed(key) ? '' : esc(selected[key])}" placeholder="${mixed(key) ? 'Mixed' : ''}"${type === 'number' ? ` min="${min}" max="${max}" step="${step}"` : ''}></div>`;
    const select = (key, label, options) => `<div class="cs-field"><label>${label}</label><select data-ce="${key}">${mixed(key) ? '<option value="__mixed__" selected disabled>Mixed</option>' : ''}${options.map(option => {
        const [value, text] = Array.isArray(option) ? option : [option, option];
        return `<option value="${esc(value)}"${!mixed(key) && String(selected[key]) === String(value) ? ' selected' : ''}>${esc(text)}</option>`;
    }).join('')}</select></div>`;
    const color = (key, label) => `<div class="cs-field"><label>${label}</label><div class="cs-composite-color"><input type="color" aria-label="${label} picker" data-ce="${key}" value="${toColorHex6(selected[key])}"><input type="text" aria-label="${label} hex with opacity" data-ce="${key}" value="${mixed(key) ? '' : esc(selected[key])}" placeholder="${mixed(key) ? 'Mixed' : '#RRGGBBAA'}"></div></div>`;
    const check = (key, label) => `<label class="cs-check-row"><input type="checkbox" data-ce="${key}"${selected[key] ? ' checked' : ''}${mixed(key) ? ' data-composite-mixed' : ''}>${label}</label>`;
    return `<section class="cs-section" data-composite-editor data-element-id="${esc(selected?.id || '')}">
        <details class="cs-acc"><summary>Card Layout &amp; Canvas</summary><div class="cs-acc-body">
            <div class="cs-field"><label>Card Name (not broadcast)</label><input type="text" data-b="title" value="${esc(block.title)}"></div>
            <div class="cs-grid-2">
            <div class="cs-field"><label>Card Width (%)</label><input type="number" min="10" max="100" data-composite-canvas="cardWidth" value="${config.cardWidth}"></div>
            <div class="cs-field"><label>Horizontal Placement</label><select data-composite-canvas="cardAlignX">${['left', 'center', 'right'].map(value => `<option value="${value}"${config.cardAlignX === value ? ' selected' : ''}>${value}</option>`).join('')}</select></div>
            ${block.presentation === 'card' ? `<div class="cs-field"><label>Vertical Placement</label><select data-composite-canvas="cardAlignY">${['top', 'center', 'bottom'].map(value => `<option value="${value}"${config.cardAlignY === value ? ' selected' : ''}>${value}</option>`).join('')}</select></div>` : ''}
            <div class="cs-field"><label>Reference Width (px)</label><input type="number" min="200" max="3840" data-composite-canvas="canvasWidth" value="${config.canvasWidth}"></div>
            <div class="cs-field"><label>Reference Height (px)</label><input type="number" min="100" max="2160" data-composite-canvas="canvasHeight" value="${config.canvasHeight}"></div>
            </div><p class="cs-audio-help">Placement respects the available credits area and Auto-Reflow. Reduce Card Width to leave horizontal room. Reference dimensions set the design proportions, not the output resolution.</p>
        </div></details>
        ${selected ? `<div class="cs-composite-element-editor">
            <div class="cs-section-head">${multiple ? `${selection.length} Elements Selected` : esc(selected.name)}</div>
            <div class="cs-grid-2"><button type="button" class="cs-btn cs-btn-sm" data-composite-duplicate${config.elements.length + selection.length > 64 ? ' disabled' : ''}>Duplicate${multiple ? ' Selected' : ' Element'}</button><button type="button" class="cs-btn cs-btn-sm danger" data-composite-delete>Remove${multiple ? ' Selected' : ' Element'}</button></div>
            <div class="sub-nav-bar cs-composite-tabs"><div class="sub-nav-inner"><div class="sub-nav-group" role="tablist" aria-label="Selected composite element settings">${tabs.map(([value, label, icon]) => `<button type="button" class="sub-nav-btn${tab === value ? ' active' : ''}" role="tab" aria-selected="${tab === value}" tabindex="${tab === value ? 0 : -1}" data-composite-tab="${value}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i>${label}</button>`).join('')}</div></div></div>
            ${tab === 'motion' ? '<div data-presentation-item-motion></div>' : ''}
            ${multiple ? '<p class="cs-audio-help">Layout and common style edits apply to all selected elements. Mixed values are shown where settings differ.</p>' : ''}
            ${tab === 'content' && multiple ? '<p class="cs-audio-help">Select one element to edit its name, text, logo or icon. Use Layout to align/distribute the selection, or Style for shared appearance.</p>' : ''}
            ${tab === 'content' && !multiple ? `
            ${field('name', 'Element Name', 'text')}
            ${['text', 'number', 'shape'].includes(selected.type) ? `<div class="cs-field"><label>${selected.type === 'number' ? 'Number / Formatted Value' : 'Text'}</label><textarea data-ce="text">${esc(selected.text)}</textarea></div><p class="cs-audio-help">Use Var for live values. Number variables support $, decimal places, separators and suffixes in the shared picker.</p>` : ''}
            ${selected.type === 'image' ? `${field('mediaUrl', 'Image URL or Variable', 'text')}<button type="button" class="cs-btn cs-btn-sm" data-composite-asset${selected.variableBindings?.mediaUrl ? ' disabled title="Unlink Image URL variable to pick a static asset"' : ''}>Choose Uploaded Image / Logo</button>${select('fit', 'Image Fit', ['contain', 'cover', 'fill'])}` : ''}
            ${selected.type === 'icon' ? `${field('iconClass', 'Icon Class', 'text')}<button type="button" class="cs-btn cs-btn-sm" data-composite-icon${selected.variableBindings?.iconClass ? ' disabled title="Unlink Icon Class variable to pick a static icon"' : ''}>Choose Icon</button>` : ''}
            ` : ''}
            ${tab === 'layout' ? `
            <details class="cs-acc" open><summary>Position &amp; Size</summary><div class="cs-acc-body cs-grid-2">
                ${!multiple ? `
                ${field('x', 'Left (%)', 'number', 0, 99, '0.1')}${field('y', 'Top (%)', 'number', 0, 99, '0.1')}
                ${field('width', 'Width (%)', 'number', 1, 100, '0.1')}${field('height', 'Height (%)', 'number', 1, 100, '0.1')}
                ` : ''}
                ${field('opacity', 'Opacity (0–1)', 'number', 0, 1, '0.05')}
                ${check('enabled', 'Show Element')}
            </div></details>
            <section class="cs-section"><div class="cs-section-head">Align &amp; Distribute</div>
                ${multiple ? `<div class="cs-field"><label>Align Relative To</label><select data-composite-align-target><option value="selection"${state.store.compositeAlignTo !== 'canvas' ? ' selected' : ''}>Selection</option><option value="canvas"${state.store.compositeAlignTo === 'canvas' ? ' selected' : ''}>Card Canvas</option></select></div>` : '<p class="cs-audio-help">Align this element to the card canvas.</p>'}
                ${selection.some(item => item.locked || ['x', 'y', 'width', 'height'].some(key => item.variableBindings?.[key])) ? '<p class="cs-audio-help" role="status">Unlock layers and unlink variable-bound geometry before alignment, distribution or dragging.</p>' : `<div class="cs-grid-3">${['left', 'center', 'right', 'top', 'middle', 'bottom'].map(mode => `<button type="button" class="cs-btn cs-btn-sm" data-composite-align="${mode}">${mode[0].toUpperCase() + mode.slice(1)}</button>`).join('')}</div>${selection.length > 2 ? '<div class="cs-grid-2"><button type="button" class="cs-btn cs-btn-sm" data-composite-distribute="h">Distribute Horizontally</button><button type="button" class="cs-btn cs-btn-sm" data-composite-distribute="v">Distribute Vertically</button></div>' : ''}`}
            </section>` : ''}
            ${tab === 'style' ? `
            ${selection.every(item => item.type !== 'image') ? `<details class="cs-acc" open><summary>Element Typography</summary><div class="cs-acc-body">
                ${selection.every(item => item.type !== 'icon') ? `<div class="cs-field"><label>Font Family</label><select data-ce="fontFamily">${mixed('fontFamily') ? '<option value="__mixed__" selected disabled>Mixed</option>' : ''}${fontOptionsHtml(mixed('fontFamily') ? '__mixed__' : selected.fontFamily, true, 'Inherit Card / Global Theme')}</select></div>` : ''}
                <div class="cs-grid-2">${field('fontSize', 'Font Size (reference px)', 'number', 8, 400)}${selection.every(item => item.type !== 'icon') ? select('fontWeight', 'Font Weight', [100, 200, 300, 400, 500, 600, 700, 800, 900].map(n => [String(n), String(n)])) : ''}</div>
                ${color('color', 'Text / Icon Color')}
                ${selection.every(item => item.type !== 'icon') ? select('textFit', 'Long Text', [['shrink', 'Wrap & shrink to fit'], ['wrap', 'Wrap at chosen font size']]) : ''}
                <div class="cs-grid-2">${select('align', 'Text Alignment', ['left', 'center', 'right'])}${select('verticalAlign', 'Vertical Alignment', [['start', 'Top'], ['center', 'Center'], ['end', 'Bottom']])}
                ${field('lineHeight', 'Line Height', 'number', '0.7', 3, '0.05')}${field('letterSpacing', 'Tracking (em)', 'number', '-0.1', '0.5', '0.01')}</div>
                ${check('italic', 'Italic')}
            </div></details>` : ''}
            <details class="cs-acc"><summary>Element Background &amp; Border</summary><div class="cs-acc-body">
                ${select('bgMode', 'Background', ['transparent', 'solid', 'gradient'])}
                ${selection.some(item => item.bgMode !== 'transparent') ? color('bgColor', 'Background Color') : ''}
                ${selection.some(item => item.bgMode === 'gradient') ? color('bgColor2', 'Gradient End Color') + field('bgAngle', 'Gradient Angle', 'number', 0, 360) : ''}
                <div class="cs-grid-2">${field('padding', 'Padding (reference px)', 'number', 0, 100)}${field('radius', 'Corner Radius (reference px)', 'number', 0, 200)}
                ${select('borderStyle', 'Border Style', getBorderStyles())}${field('borderWidth', 'Border Width (px)', 'number', 0, 24)}</div>
                ${selection.some(item => item.borderWidth > 0) ? `${color('borderColor', 'Border Color')}${color('borderColor2', 'Border Accent Color')}${select('borderAnim', 'Border Animation', getBorderAnims())}${selection.some(item => item.borderAnim && item.borderAnim !== 'none') ? field('borderAnimSpeed', 'Border Animation Speed', 'number', '0.1', 30, '0.1') : ''}` : ''}
            </div></details>
            <div data-composite-numbers></div><div data-composite-text-effects></div>
            ` : ''}
        </div>` : '<p class="cs-audio-help">Add an element to begin. An empty card stays blank for its configured duration.</p>'}
    </section>`;
}

export function mountCompositeInspector(root, state, block) {
    const editor = root.querySelector('[data-composite-editor]');
    if (!editor) return () => {};
    const id = editor.dataset.elementId;
    const findBlock = project => project.blocks.find(b => b.id === block.id);
    const find = project => findBlock(project)?.composite.elements.find(e => e.id === id);
    const selection = compositeSelection(block, state);
    const ids = new Set(selection.map(item => item.id));
    const mutate = (fn, structure = false) => state.mutateProject(project => {
        const card = findBlock(project);
        if (card) {
            fn(card.composite, card);
            card.composite = window.StreamPulseCreditSuiteEngine.normalizeBlock(card).composite;
        }
    }, { reason: structure ? 'project-structure' : 'project' });
    const changeTab = value => {
        state.store.compositeTab = value;
        try { localStorage.setItem('sp_cs_composite_tab', value); } catch {}
        state.emit('project-structure');
        root.querySelector(`[data-composite-tab="${value}"]`)?.focus();
    };
    editor.querySelectorAll('[data-composite-tab]').forEach(button => {
        button.addEventListener('click', () => changeTab(button.dataset.compositeTab));
        button.addEventListener('keydown', event => {
            const tabs = [...editor.querySelectorAll('[data-composite-tab]')].map(button => button.dataset.compositeTab), index = tabs.indexOf(button.dataset.compositeTab);
            const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
            if (next < 0) return;
            event.preventDefault();
            changeTab(tabs[next]);
        });
    });
    editor.querySelectorAll('[data-composite-mixed]').forEach(input => { input.indeterminate = true; });
    const alignTarget = editor.querySelector('[data-composite-align-target]');
    alignTarget?.addEventListener('change', () => {
        state.store.compositeAlignTo = alignTarget.value;
        try { localStorage.setItem('sp_cs_composite_align_to', alignTarget.value); } catch {}
    });
    const arrange = (mode, axis) => mutate(config => {
        const items = config.elements.filter(item => ids.has(item.id));
        if (items.some(item => item.locked || ['x', 'y', 'width', 'height'].some(key => item.variableBindings?.[key]))) return;
        const boxes = items.map(item => ({ x: item.x, y: item.y, w: item.width, h: item.height }));
        const relative = items.length > 1 && state.store.compositeAlignTo !== 'canvas'
            ? { x: Math.min(...items.map(e => e.x)), y: Math.min(...items.map(e => e.y)),
                w: Math.max(...items.map(e => e.x + e.width)) - Math.min(...items.map(e => e.x)),
                h: Math.max(...items.map(e => e.y + e.height)) - Math.min(...items.map(e => e.y)) }
            : { x: 0, y: 0, w: 100, h: 100 };
        const offsets = axis ? distributionOffsets(boxes, axis) : boxes.map(box => alignmentOffset(box, relative, mode));
        items.forEach((item, index) => {
            item.x = Math.round((item.x + offsets[index].x) * 10) / 10;
            item.y = Math.round((item.y + offsets[index].y) * 10) / 10;
        });
    });
    editor.querySelectorAll('[data-composite-align]').forEach(button => button.addEventListener('click', () => arrange(button.dataset.compositeAlign)));
    editor.querySelectorAll('[data-composite-distribute]').forEach(button => button.addEventListener('click', () => arrange(null, button.dataset.compositeDistribute)));
    editor.querySelector('[data-composite-duplicate]')?.addEventListener('click', () => {
        const groups = new Map();
        const copies = selection.map(item => {
            const copy = JSON.parse(JSON.stringify(item));
            copy.id = `element-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            if (copy.groupId) {
                if (!groups.has(copy.groupId)) groups.set(copy.groupId, `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
                copy.groupId = groups.get(copy.groupId);
            }
            copy.name += ' copy';
            return copy;
        });
        state.store.compositeElementId = copies[0].id;
        state.store.compositeKeyboardTarget = true;
        state.store.compositeElementIds = copies.map(item => item.id);
        mutate(config => { if (config.elements.length + copies.length <= 64) config.elements.push(...copies); }, true);
    });
    editor.querySelector('[data-composite-delete]')?.addEventListener('click', () => mutate(config => {
        config.elements = config.elements.filter(e => !ids.has(e.id));
    }, true));
    editor.querySelectorAll('[data-ce], [data-composite-canvas]').forEach(input => {
        const change = () => {
            if (input.disabled) return;
            if (input.type === 'number' && (input.value === '' || !input.validity.valid)) return;
            const key = input.dataset.ce || input.dataset.compositeCanvas;
            const currentColor = input.type === 'color' ? find(state.store.project)[key] : '';
            const alpha = /^#[\da-f]{8}$/i.test(currentColor) ? currentColor.slice(7) : 'FF';
            const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value)
                : input.type === 'color' ? `${input.value}${alpha}` : input.value;
            const colorWrap = input.closest('.cs-composite-color');
            if (colorWrap) {
                if (input.type === 'color') {
                    const textInput = colorWrap.querySelector('input[type="text"]');
                    if (textInput && !textInput.disabled) textInput.value = value;
                } else if (input.type === 'text' && /^#[\da-f]{6}/i.test(String(value).trim())) {
                    const picker = colorWrap.querySelector('input[type="color"]');
                    if (picker && !picker.disabled) picker.value = String(value).trim().slice(0, 7);
                }
            }
            const isGeom = ['x', 'y', 'width', 'height'].includes(key);
            if (isGeom && !input.hasAttribute('data-composite-canvas') && selection.some(item => item.locked)) return;
            state.mutateProject(project => {
                const card = findBlock(project);
                if (!card) return;
                const owners = input.hasAttribute('data-composite-canvas') ? [card.composite]
                    : card.composite.elements.filter(item => ids.has(item.id));
                for (const owner of owners) if (owner && !owner.variableBindings?.[key]) owner[key] = value;
                if (isGeom) card.composite = window.StreamPulseCreditSuiteEngine.normalizeBlock(card).composite;
            }, { reason: ['bgMode', 'borderAnim'].includes(key) ? 'project-structure' : 'project',
                undoGroup: `composite-${block.id}-${id}-${key}` });
        };
        input.addEventListener(input.matches('select, [type="checkbox"]') ? 'change' : 'input', change);
        if (input.dataset.ce && ['x', 'y', 'width', 'height'].includes(input.dataset.ce) && selection.some(item => item.locked)) {
            input.disabled = true;
            input.title = 'Unlock selected layers before changing their position or size.';
        }
        if (selection.length > 1 && input.dataset.ce && selection.some(item => item.variableBindings?.[input.dataset.ce])) {
            input.disabled = true;
            input.title = 'Unlink this setting on selected elements before bulk editing.';
        }
        if (input.dataset.ce === 'borderWidth') input.addEventListener('change', () => state.emit('project-structure'));
    });
    editor.querySelector('[data-composite-asset]')?.addEventListener('click', () => window.ImagePicker?.open({
        kind: 'image', value: find(state.store.project).mediaUrl,
        onPick: value => state.mutateProject(project => { find(project).mediaUrl = value; }, { reason: 'project-structure' })
    }));
    editor.querySelector('[data-composite-icon]')?.addEventListener('click', () => window.IconPicker?.open({
        value: find(state.store.project).iconClass,
        onPick: value => state.mutateProject(project => { find(project).iconClass = value; }, { reason: 'project-structure' })
    }));
    const selected = find(state.store.project);
    if (selected && selection.length === 1 && selected.type !== 'image' && editor.querySelector('[data-composite-text-effects]')) mountCreditTextControls(editor.querySelector('[data-composite-text-effects]'), state, {
        find, title: 'Element Text Outline & Shadow', binding: { find, prefix: '' },
        parent: project => findBlock(project)?.style,
        legacy: { shadowY: 2, shadowBlur: 6, shadowColor: '#000000CC' }
    });
    if (selected && selection.length === 1 && ['text', 'number', 'shape'].includes(selected.type) && editor.querySelector('[data-composite-numbers]')) mountCreditNumberControls(editor.querySelector('[data-composite-numbers]'), state, {
        find, title: 'Element Number Animation & Formatting',
        inherit: project => findBlock(project)?.style.numberAnim || project.theme.numberAnim
    });
    mountPresentationItemControls(editor, state, block, find(state.store.project));
    return () => {};
}
