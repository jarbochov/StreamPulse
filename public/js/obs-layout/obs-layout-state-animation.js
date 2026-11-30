const $ = id => document.getElementById(id);
const keys = ['durationMs', 'transitionType', 'easing', 'pathType', 'pathCurve', 'waypoints'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export function createStateAnimationEditor(hooks) {
    let fromStateId = '', listSignature = '', optionsSignature = '';
    const listeners = new AbortController();
    const listen = (id, type, fn) => $(id).addEventListener(type, fn, { signal: listeners.signal });
    const rules = () => hooks.getState()?.transitions || [];
    const motion = () => rules().find(rule => rule.fromStateId === fromStateId) || hooks.getState();
    const source = id => hooks.getPeers().find(state => state.id === id);

    function render() {
        const state = hooks.getState(), current = motion();
        if (!state || !current) return;
        if (fromStateId && !rules().some(rule => rule.fromStateId === fromStateId)) fromStateId = '';
        for (const key of keys.filter(key => key !== 'waypoints')) {
            const input = $('ol-state-' + key);
            if (document.activeElement !== input) input.value = String(current[key]);
        }
        const move = current.transitionType === 'move', fade = current.transitionType === 'fade';
        for (const key of ['durationMs', 'easing', 'pathType', 'pathCurve']) {
            const show = key === 'durationMs' ? current.transitionType !== 'cut'
                : key === 'easing' ? move : key === 'pathType' ? move && state.applyMask.transform
                    : move && state.applyMask.transform && ['arc-up', 'arc-down', 's-curve'].includes(current.pathType);
            const input = $('ol-state-' + key);
            input.closest('label').hidden = !show;
            input.disabled = !show;
        }
        $('ol-state-animation-title').textContent = fromStateId ? `${source(fromStateId)?.name || 'Unavailable state'} → ${state.name}` : `Entering ${state.name}`;
        $('ol-state-animation-description').textContent = fromStateId ? 'Only this journey overrides the default entrance.' : 'Default animation from any starting pose, unless a specific transition matches.';
        $('ol-state-path-edit').hidden = !move || !state.applyMask.transform;
        $('ol-state-waypoints-wrap').hidden = !move || !state.applyMask.transform || current.pathType !== 'custom';
        $('ol-state-waypoints').querySelectorAll('input').forEach(input => { input.disabled = $('ol-state-waypoints-wrap').hidden; });
        $('ol-state-fade-note').hidden = !fade;
        $('ol-state-fade-warning').hidden = !fade || hooks.getCapabilities().itemFade?.available === true;
        $('ol-state-fade-reason').textContent = hooks.getCapabilities().itemFade?.reason || 'The OBS helper has not acknowledged item-local Fade support.';
        $('ol-state-route-count').textContent = String(rules().length);
        $('ol-state-animation-default').classList.toggle('active', !fromStateId);
        $('ol-state-animation-default').setAttribute('aria-pressed', String(!fromStateId));
        const list = $('ol-state-route-list');
        const markup = rules().map(rule => `<div class="ol-state-route-row"><button type="button" class="ol-state-route${fromStateId === rule.fromStateId ? ' active' : ''}" data-route-select="${esc(rule.fromStateId)}" aria-pressed="${fromStateId === rule.fromStateId}">From ${esc(source(rule.fromStateId)?.name || 'Unavailable state')}</button><button type="button" class="ol-icon-btn" data-route-remove="${esc(rule.fromStateId)}" aria-label="Remove transition from ${esc(source(rule.fromStateId)?.name || 'unavailable state')}" title="Use default entrance instead"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button></div>`).join('');
        if (listSignature !== markup) { list.innerHTML = markup; listSignature = markup; }
        const available = hooks.getPeers().filter(peer => peer.id !== state.id && !rules().some(rule => rule.fromStateId === peer.id));
        const select = $('ol-state-route-from'), previous = select.value;
        const options = available.map(peer => `<option value="${esc(peer.id)}">${esc(peer.name)}</option>`).join('') || '<option value="">No other states available</option>';
        if (optionsSignature !== options) {
            select.innerHTML = options;
            optionsSignature = options;
            if (available.some(peer => peer.id === previous)) select.value = previous;
        }
        select.disabled = !available.length;
        $('ol-state-route-add').disabled = !available.length;
        select.parentElement.hidden = !available.length;
        $('ol-state-routes').hidden = !rules().length && !hooks.getPeers().some(peer => peer.id !== state.id);
    }

    function choose(id) {
        fromStateId = rules().some(rule => rule.fromStateId === id) ? id : '';
        hooks.selectOrigin(fromStateId);
        render();
        hooks.changed();
    }
    listen('ol-state-animation-default', 'click', () => choose(''));
    listen('ol-state-route-add', 'click', () => {
        const state = hooks.getState(), id = $('ol-state-route-from').value;
        if (!state || !source(id) || id === state.id || rules().some(rule => rule.fromStateId === id)) return;
        state.transitions ||= [];
        state.transitions.push({ fromStateId: id, ...JSON.parse(JSON.stringify(Object.fromEntries(keys.map(key => [key, state[key]])))) });
        choose(id);
    });
    listen('ol-state-route-list', 'click', event => {
        const select = event.target.closest('[data-route-select]'), remove = event.target.closest('[data-route-remove]');
        if (select) choose(select.dataset.routeSelect);
        if (remove) {
            const state = hooks.getState(), id = remove.dataset.routeRemove;
            state.transitions = rules().filter(rule => rule.fromStateId !== id);
            choose(fromStateId === id ? '' : fromStateId);
            $('ol-state-animation-default').focus();
        }
    });
    return {
        render,
        get motion() { return motion(); },
        get fromStateId() { return fromStateId; },
        reset() { fromStateId = ''; },
        input(input) {
            const key = input.id.slice(9);
            if (!keys.includes(key) || key === 'waypoints' || !motion()) return false;
            motion()[key] = input.type === 'number' ? (Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0) : input.value;
            return true;
        },
        dispose() { listeners.abort(); }
    };
}
