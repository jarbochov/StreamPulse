import { esc } from '../shared/client-core.js';

const fields = ['cue-choice', 'layer-name', 'layer-placement', 'layer-background', 'layer-bed'];

export function creditPresentationClock(status, now = Date.now()) {
    const elapsed = status.playing && Number.isFinite(status.serverTimeMs)
        ? Math.max(0, now - status.serverTimeMs) / 1000 * (Number(status.speedRate) || 1) : 0;
    const localDelta = Math.max(0, elapsed - Math.max(0, (Number(status.entranceSec) || 0) - (Number(status.cueElapsedSec) || 0)));
    const time = Math.max(0, Number(status.timeSec) || 0) + localDelta;
    if (status.waitingForMedia) return `Waiting for video · ${Math.floor(time)}s`;
    if (status.manualHold) return `Manual hold · ${Math.floor(time)}s`;
    return status.remainingSec != null ? `${Math.max(0, Number(status.remainingSec) - localDelta).toFixed(1)}s remaining` : 'Holding';
}

export function captureCreditPresentationUi(root, state) {
    for (const field of fields) {
        const node = root.querySelector(`[data-cs-${field}]`);
        if (node) state[field] = node.type === 'checkbox' ? node.checked : node.value;
    }
    for (const [field, selector] of [['moreOpen', '[data-cs-more]'], ['layersOpen', '[data-cs-layers]']]) {
        const node = root.querySelector(selector);
        if (node) state[field] = node.open;
    }
    state.openLayers = [...root.querySelectorAll('[data-cs-layer-options][open]')].map(node => node.dataset.csLayerOptions);
    const active = document.activeElement;
    if (!active || !root.contains(active)) return null;
    const attributes = ['data-cs-cue-choice', 'data-cs-layer-name', 'data-cs-layer-placement', 'data-cs-layer-background', 'data-cs-layer-bed', 'data-cs-cue', 'data-cs-layer-action', 'data-cs-layer-id'];
    const identity = attributes.filter(attr => active.hasAttribute(attr)).map(attr => [attr, active.getAttribute(attr)]);
    if (!identity.length) return null;
    return { identity, start: active.selectionStart, end: active.selectionEnd };
}

export function restoreCreditPresentationUi(root, state, focus) {
    for (const field of fields) {
        const node = root.querySelector(`[data-cs-${field}]`);
        if (!node || state[field] == null) continue;
        if (node.type === 'checkbox') node.checked = state[field];
        else if (node.tagName !== 'SELECT' || [...node.options].some(option => option.value === state[field])) node.value = state[field];
    }
    root.querySelector('[data-cs-more]').open = Boolean(state.moreOpen);
    root.querySelector('[data-cs-layers]').open = Boolean(state.layersOpen);
    root.querySelectorAll('[data-cs-layer-options]').forEach(node => { node.open = (state.openLayers || []).includes(node.dataset.csLayerOptions); });
    if (!focus) return;
    const node = [...root.querySelectorAll('button, input, select')].find(item => focus.identity.every(([attr, value]) => item.getAttribute(attr) === value));
    if (!node || node.disabled) return;
    node.focus({ preventScroll: true });
    if (typeof focus.start === 'number' && typeof node.setSelectionRange === 'function') node.setSelectionRange(focus.start, focus.end);
}

export function creditPresentationControls(project, status, readOnly, layers = [], selectedId = '') {
    const slides = (project.blocks || []).filter(block => block.enabled && block.type !== 'spacer');
    const live = status.mode === 'presentation' && status.projectId === project.id && Boolean(status.cueId);
    const otherLive = status.mode === 'presentation' && status.cueId && !live;
    const selected = slides.find(block => block.id === selectedId) || slides.find(block => live && block.id === status.cueId) || slides[0];
    const name = block => block?.title || block?.id || 'Untitled slide';
    const stateLabel = live ? 'On Air' : otherLive ? 'Other Presentation On Air' : status.mode === 'credits' ? 'Credits Output' : 'Output Clear';
    const liveName = live ? status.cueName || status.cueId : otherLive ? `${status.projectName || 'Other presentation'}: ${status.cueName || status.cueId}` : status.mode === 'credits' ? status.projectName || 'Credits' : 'No slide on air';
    const completed = Math.max(0, Number(status.buildCount || 0) - Number(status.remainingBuilds || 0));
    const button = (action, label, disabled = false, extra = '') => `<button type="button" class="op-btn sm${extra}" data-cs-cue="${action}"${readOnly || disabled ? ' disabled' : ''}>${label}</button>`;
    return `<div class="op-presentation" data-cs-project-id="${esc(project.id)}">
        <div class="op-presentation-status">
            <div class="op-panel-row"><span class="op-pill${live ? ' is-live' : otherLive ? ' is-warn' : ''}">${stateLabel}</span><span class="op-presentation-project">${esc(project.name)}</span></div>
            <div class="op-presentation-line"><span>On Air</span><strong>${esc(liveName)}</strong></div>
            ${live ? `<div class="op-presentation-meta"><span data-cs-clock>${esc(creditPresentationClock(status))}</span> · ${esc(status.phase || '')} · Reveals ${completed}/${Number(status.buildCount || 0)}${status.pendingCueId ? ` · Pending: ${esc(name(slides.find(block => block.id === status.pendingCueId) || { id: status.pendingCueId }))}` : ''}</div>
            <div class="op-presentation-line"><span>Next</span><strong>${esc(status.nextCueName || status.nextCueId || 'End of deck')}</strong></div>` : ''}
        </div>
        <label class="op-presentation-label">Selected Slide
            <select data-cs-cue-choice${readOnly || !slides.length ? ' disabled' : ''}>${slides.length ? slides.map(block => `<option value="${esc(block.id)}"${block.id === selected?.id ? ' selected' : ''}>${esc(name(block))}</option>`).join('') : '<option value="">No enabled slides</option>'}</select>
        </label>
        <p class="op-presentation-help">Selection is local; Take puts it on air.</p>
        <div class="op-presentation-actions">
            ${button('take', 'Take Selected to Air', !selected, ' primary')}
            ${button('builds/next', 'Next Reveal', !live || !status.remainingBuilds)}
            ${button('next', 'Next Slide', !live || !status.nextCueId)}
        </div>
        <div class="op-btn-row">
            ${button('builds/previous', 'Previous Reveal', !live || !completed)}
            ${button('previous', 'Previous Slide', !live || Number(status.cueIndex) <= 0)}
        </div>
        <details class="op-presentation-details" data-cs-more><summary>More Live Controls</summary>
            <div class="op-btn-row">
                ${button(status.playing && live ? 'pause' : 'resume', status.playing && live ? 'Pause' : 'Resume', !live)}
                ${button('restart', 'Restart Cue', !live)}
                ${button('update', 'Update Live Cue', !live)}
                ${button('clear', 'Clear Main Cue', !live)}
                ${button('clear-all', 'Clear Output (All Layers)', !live, ' is-danger')}
                <a class="op-btn sm" href="/tools/credit-suite.html#live-operation" target="_blank" rel="noopener">Open Studio</a>
            </div>
        </details>
        <details class="op-presentation-details" data-cs-layers><summary>Independent Graphics (${layers.length})</summary>
            <p class="op-presentation-help">Take the selected slide to a named layer. Above stays visible over the main cue; below can be covered and revealed.</p>
            <div class="op-presentation-layer-form">
                <input data-cs-layer-name maxlength="64" placeholder="Layer name" aria-label="Layer name"${readOnly ? ' disabled' : ''}>
                <select data-cs-layer-placement aria-label="Layer position"${readOnly ? ' disabled' : ''}><option value="above">Above Main Cue</option><option value="below">Below Main Cue</option></select>
                <select data-cs-layer-background aria-label="Layer background"${readOnly ? ' disabled' : ''}><option value="transparent">Transparent</option><option value="project">Project Background</option></select>
                <label><input type="checkbox" data-cs-layer-bed${readOnly ? ' disabled' : ''}> Include project music bed on new layer</label>
                <button type="button" class="op-btn sm" data-cs-layer-action="take"${readOnly || !selected ? ' disabled' : ''}>Take to Layer</button>
            </div>
            ${layers.map(layer => `<details class="op-presentation-layer" data-cs-layer-options="${esc(layer.id)}"><summary><strong>${esc(layer.id)}</strong> · ${esc(layer.transport.cueName)} · ${esc(layer.placement)}${layer.transport.projectName ? ` · ${esc(layer.transport.projectName)}` : ''}</summary>
                <div class="op-btn-row">
                <button type="button" class="op-btn sm" data-cs-layer-action="placement" data-cs-layer-id="${esc(layer.id)}" data-cs-layer-position="${layer.placement === 'above' ? 'below' : 'above'}"${readOnly ? ' disabled' : ''}>Move ${layer.placement === 'above' ? 'Below' : 'Above'}</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="next" data-cs-layer-id="${esc(layer.id)}"${readOnly ? ' disabled' : ''}>Next Slide</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="previous" data-cs-layer-id="${esc(layer.id)}"${readOnly ? ' disabled' : ''}>Previous Slide</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="build-next" data-cs-layer-id="${esc(layer.id)}"${readOnly || !layer.transport.remainingBuilds ? ' disabled' : ''}>Next Reveal</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="build-previous" data-cs-layer-id="${esc(layer.id)}"${readOnly || !layer.transport.buildIndex ? ' disabled' : ''}>Previous Reveal</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="${layer.transport.playing ? 'pause' : 'resume'}" data-cs-layer-id="${esc(layer.id)}"${readOnly ? ' disabled' : ''}>${layer.transport.playing ? 'Pause' : 'Resume'}</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="restart" data-cs-layer-id="${esc(layer.id)}"${readOnly ? ' disabled' : ''}>Restart</button>
                <button type="button" class="op-btn sm" data-cs-layer-action="update" data-cs-layer-id="${esc(layer.id)}"${readOnly ? ' disabled' : ''}>Update</button>
                <button type="button" class="op-btn sm is-danger" data-cs-layer-action="clear" data-cs-layer-id="${esc(layer.id)}"${readOnly ? ' disabled' : ''}>Clear Layer</button></div></details>`).join('')}
            ${layers.length ? `<button type="button" class="op-btn sm is-danger" data-cs-layer-action="clear-all"${readOnly ? ' disabled' : ''}>Clear All Layers</button>` : ''}
        </details>
    </div>`;
}
