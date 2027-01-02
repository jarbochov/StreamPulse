import { esc, toast } from '../editor/editor-state.js';

const clone = value => JSON.parse(JSON.stringify(value));

const ACTION_TYPE_OPTIONS = [
    ['companion', 'Bitfocus Companion Button'],
    ['obs-layout', 'OBS Layout Studio Recall'],
    ['overlay-variant', 'Overlay Layout Variant'],
    ['overlay-page', 'Overlay Page Switch'],
    ['timer', 'Timer Control'],
    ['alert', 'Fire Alert / SFX'],
    ['variable', 'Set / Change Variable'],
    ['http', 'Custom HTTP / Webhook']
];

const WHEN_OPTIONS = [
    ['enter-forward', 'On Enter Forward (default)'],
    ['enter-always', 'Always (Forward & Back)'],
    ['return-back', 'On Step Back / Return'],
    ['exit', 'On Exit']
];

async function fetchJsonSafe(url) {
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        return await res.json();
    } catch { return null; }
}

export function createPresentationActionsUI({ getSlideCue, getSlide, onChanged }) {
    const engine = window.StreamPulseCreditSuiteEngine;
    let dialogEl = null;
    let activeScope = 'slide'; // 'slide' or 'step:N'
    let catalogs = { obsLayouts: [], overlays: [], timers: [], alerts: [], variables: [], loaded: false };

    async function loadCatalogs() {
        const [obsData, overlaysData, timersData, alertsData, varsData] = await Promise.all([
            fetchJsonSafe('/api/obs-layout'),
            fetchJsonSafe('/api/custom-overlays'),
            fetchJsonSafe('/api/timers'),
            fetchJsonSafe('/api/alerts'),
            fetchJsonSafe('/api/variables')
        ]);
        catalogs = {
            obsLayouts: Array.isArray(obsData?.layouts) ? obsData.layouts : [],
            overlays: Array.isArray(overlaysData?.overlays) ? overlaysData.overlays : (Array.isArray(overlaysData) ? overlaysData : []),
            timers: Array.isArray(timersData?.timers) ? timersData.timers : (Array.isArray(timersData) ? timersData : []),
            alerts: Array.isArray(alertsData?.rules) ? alertsData.rules : [],
            variables: Array.isArray(varsData?.variables) ? varsData.variables : [],
            loaded: true
        };
    }

    function ensureDialog() {
        if (dialogEl) return dialogEl;
        dialogEl = document.createElement('dialog');
        dialogEl.id = 'ps-actions-dialog';
        dialogEl.className = 'ps-actions-dialog';
        document.body.appendChild(dialogEl);
        dialogEl.addEventListener('click', e => {
            if (e.target === dialogEl) dialogEl.close();
        });
        return dialogEl;
    }

    function getTargetArray(cue, scope) {
        if (scope === 'slide') {
            if (!Array.isArray(cue.actions)) cue.actions = [];
            return cue.actions;
        }
        const idx = Number(scope.split(':')[1]);
        if (!Array.isArray(cue.steps)) cue.steps = [];
        let step = cue.steps.find(s => s.index === idx);
        if (!step) {
            step = engine.normalizeCueStep({ index: idx, name: `Step ${idx}` }, idx);
            cue.steps.push(step);
            cue.steps.sort((a, b) => a.index - b.index);
        }
        if (!Array.isArray(step.actions)) step.actions = [];
        return step.actions;
    }

    function renderConfigFields(action, index) {
        const c = action.config || {};
        switch (action.type) {
            case 'companion': {
                const loc = c.location || `${c.page ?? 1}/${c.row ?? 0}/${c.column ?? 0}`;
                return `
                    <div class="ps-act-grid">
                        <label>Button Location (page/row/col)
                            <input type="text" data-act-cfg="${index}:location" value="${esc(loc)}" placeholder="1/0/0">
                        </label>
                        <label>Press Action
                            <select data-act-cfg="${index}:pressType">
                                <option value="press"${(c.pressType || 'press') === 'press' ? ' selected' : ''}>Press (Down + Up)</option>
                                <option value="down"${c.pressType === 'down' ? ' selected' : ''}>Key Down</option>
                                <option value="up"${c.pressType === 'up' ? ' selected' : ''}>Key Up</option>
                            </select>
                        </label>
                        <label>Companion URL Override (optional)
                            <input type="text" data-act-cfg="${index}:baseUrl" value="${esc(c.baseUrl || '')}" placeholder="Uses Alert Studio Companion URL">
                        </label>
                    </div>
                `;
            }
            case 'obs-layout': {
                const opts = catalogs.obsLayouts;
                return `
                    <div class="ps-act-grid">
                        <label>Saved OBS Layout
                            ${opts.length ? `<select data-act-cfg="${index}:layoutId">
                                <option value="">Choose an OBS Layout…</option>
                                ${opts.map(l => `<option value="${esc(l.id)}"${c.layoutId === l.id ? ' selected' : ''}>${esc(l.name || l.id)} (${esc(l.sceneName || 'Scene')})</option>`).join('')}
                            </select>` : `<input type="text" data-act-cfg="${index}:layoutId" value="${esc(c.layoutId || '')}" placeholder="Layout ID">`}
                        </label>
                        <label>Morph Duration Override (ms, optional)
                            <input type="number" data-act-cfg="${index}:durationMs" min="0" max="10000" step="50" value="${c.durationMs ?? ''}" placeholder="Layout default">
                        </label>
                    </div>
                `;
            }
            case 'overlay-variant': {
                const ov = catalogs.overlays.find(o => o.id === c.overlayId);
                const variants = ov?.variants?.items || [];
                return `
                    <div class="ps-act-grid">
                        <label>Custom Overlay
                            <select data-act-cfg="${index}:overlayId" data-rerender="1">
                                <option value="">Choose an overlay…</option>
                                ${catalogs.overlays.map(o => `<option value="${esc(o.id)}"${c.overlayId === o.id ? ' selected' : ''}>${esc(o.name || o.id)}</option>`).join('')}
                            </select>
                        </label>
                        <label>Layout Variant
                            ${variants.length ? `<select data-act-cfg="${index}:variantId">
                                <option value="">Choose variant…</option>
                                ${variants.map(v => `<option value="${esc(v.id)}"${c.variantId === v.id ? ' selected' : ''}>${esc(v.name || v.id)}</option>`).join('')}
                                <option value="toggle"${c.variantId === 'toggle' ? ' selected' : ''}>Toggle Next Variant</option>
                            </select>` : `<input type="text" data-act-cfg="${index}:variantId" value="${esc(c.variantId || '')}" placeholder="e.g. compact or toggle">`}
                        </label>
                        <label>Transition (ms, optional)
                            <input type="number" data-act-cfg="${index}:transitionMs" min="0" max="5000" step="20" value="${c.transitionMs ?? ''}" placeholder="Overlay default">
                        </label>
                    </div>
                `;
            }
            case 'overlay-page': {
                const ov = catalogs.overlays.find(o => o.id === c.overlayId);
                const pages = ov?.pages?.items || [];
                return `
                    <div class="ps-act-grid">
                        <label>Custom Overlay
                            <select data-act-cfg="${index}:overlayId" data-rerender="1">
                                <option value="">Choose an overlay…</option>
                                ${catalogs.overlays.map(o => `<option value="${esc(o.id)}"${c.overlayId === o.id ? ' selected' : ''}>${esc(o.name || o.id)}</option>`).join('')}
                            </select>
                        </label>
                        <label>Action
                            <select data-act-cfg="${index}:action" data-rerender="1">
                                <option value="goto"${(c.action || 'goto') === 'goto' ? ' selected' : ''}>Go to Page</option>
                                <option value="next"${c.action === 'next' ? ' selected' : ''}>Next Page</option>
                                <option value="prev"${c.action === 'prev' ? ' selected' : ''}>Previous Page</option>
                            </select>
                        </label>
                        ${(c.action || 'goto') === 'goto' ? `<label>Target Page
                            ${pages.length ? `<select data-act-cfg="${index}:pageId">
                                <option value="">Choose page…</option>
                                ${pages.map(p => `<option value="${esc(p.id)}"${c.pageId === p.id ? ' selected' : ''}>${esc(p.name || p.id)}</option>`).join('')}
                            </select>` : `<input type="text" data-act-cfg="${index}:pageId" value="${esc(c.pageId || '')}" placeholder="Page ID">`}
                        </label>` : ''}
                    </div>
                `;
            }
            case 'timer':
                return `
                    <div class="ps-act-grid">
                        <label>Timer
                            ${catalogs.timers.length ? `<select data-act-cfg="${index}:timerId">
                                <option value="">Choose timer…</option>
                                ${catalogs.timers.map(t => `<option value="${esc(t.id)}"${c.timerId === t.id ? ' selected' : ''}>${esc(t.name || t.id)}</option>`).join('')}
                            </select>` : `<input type="text" data-act-cfg="${index}:timerId" value="${esc(c.timerId || '')}" placeholder="Timer ID">`}
                        </label>
                        <label>Control
                            <select data-act-cfg="${index}:action">
                                ${['start', 'pause', 'resume', 'toggle', 'reset', 'add', 'subtract'].map(a => `<option value="${a}"${(c.action || 'start') === a ? ' selected' : ''}>${a[0].toUpperCase()}${a.slice(1)}</option>`).join('')}
                            </select>
                        </label>
                        <label>Seconds (for add/subtract)
                            <input type="number" data-act-cfg="${index}:seconds" min="0" max="86400" value="${Number(c.seconds) || 0}">
                        </label>
                    </div>
                `;
            case 'alert':
                return `
                    <div class="ps-act-grid">
                        <label>Alert Rule
                            ${catalogs.alerts.length ? `<select data-act-cfg="${index}:ruleId">
                                <option value="">Choose alert rule…</option>
                                ${catalogs.alerts.map(r => `<option value="${esc(r.id)}"${c.ruleId === r.id ? ' selected' : ''}>${esc(r.name || r.id)}</option>`).join('')}
                            </select>` : `<input type="text" data-act-cfg="${index}:ruleId" value="${esc(c.ruleId || '')}" placeholder="Alert Rule ID">`}
                        </label>
                    </div>
                `;
            case 'variable':
                return `
                    <div class="ps-act-grid">
                        <label>Variable
                            ${catalogs.variables.length ? `<select data-act-cfg="${index}:key">
                                <option value="">Choose variable…</option>
                                ${catalogs.variables.map(v => `<option value="${esc(v.key || v.id)}"${c.key === (v.key || v.id) ? ' selected' : ''}>${esc(v.label || v.key || v.id)}</option>`).join('')}
                            </select>` : `<input type="text" data-act-cfg="${index}:key" value="${esc(c.key || '')}" placeholder="Variable key">`}
                        </label>
                        <label>Operation
                            <select data-act-cfg="${index}:mode">
                                <option value="set"${(c.mode || 'set') === 'set' ? ' selected' : ''}>Set Value</option>
                                <option value="add"${c.mode === 'add' ? ' selected' : ''}>Add Delta</option>
                                <option value="toggle"${c.mode === 'toggle' ? ' selected' : ''}>Toggle Boolean</option>
                                <option value="next"${c.mode === 'next' ? ' selected' : ''}>Next Select Option</option>
                                <option value="prev"${c.mode === 'prev' ? ' selected' : ''}>Previous Select Option</option>
                            </select>
                        </label>
                        <label>Value / Delta
                            <input type="text" data-act-cfg="${index}:value" value="${esc(c.value ?? '')}" placeholder="Value">
                        </label>
                    </div>
                `;
            case 'http':
                return `
                    <div class="ps-act-grid">
                        <label>Method
                            <select data-act-cfg="${index}:method">
                                <option value="POST"${(c.method || 'POST') === 'POST' ? ' selected' : ''}>POST</option>
                                <option value="GET"${c.method === 'GET' ? ' selected' : ''}>GET</option>
                                <option value="PUT"${c.method === 'PUT' ? ' selected' : ''}>PUT</option>
                            </select>
                        </label>
                        <label style="grid-column:span 2;">Endpoint URL
                            <input type="url" data-act-cfg="${index}:url" value="${esc(c.url || '')}" placeholder="http://127.0.0.1:8000/api/...">
                        </label>
                        <label style="grid-column:1 / -1;">JSON Body (optional, POST/PUT)
                            <textarea data-act-cfg="${index}:body" rows="2" placeholder='{"scene":"Main"}'>${esc(c.body || '')}</textarea>
                        </label>
                    </div>
                `;
            default:
                return '';
        }
    }

    function renderDialog() {
        const dialog = ensureDialog();
        const cue = getSlideCue();
        const slide = getSlide();
        if (!cue || !slide) return;
        const steps = (cue.steps || []).slice().sort((a, b) => a.index - b.index);
        const list = getTargetArray(cue, activeScope);

        dialog.innerHTML = `
            <div class="ps-act-modal-head">
                <div>
                    <h3>Show Control &amp; Cue Actions</h3>
                    <span class="hint">Slide: ${esc(slide.title || slide.id)} · Actions only fire in Live Mode when Armed (never during Edit preview).</span>
                </div>
                <button type="button" id="ps-act-close" class="ps-rail-btn">Done</button>
            </div>
            <div class="ps-act-scope-tabs" role="tablist">
                <button type="button" class="ps-act-scope-tab${activeScope === 'slide' ? ' active' : ''}" data-act-scope="slide">
                    Slide Actions <small>(${(cue.actions || []).length})</small>
                </button>
                ${steps.map(s => `
                    <button type="button" class="ps-act-scope-tab${activeScope === `step:${s.index}` ? ' active' : ''}" data-act-scope="step:${s.index}">
                        ${esc(s.name || `Step ${s.index}`)} <small>(${(s.actions || []).length})</small>
                    </button>
                `).join('')}
            </div>
            <div class="ps-act-list">
                ${list.length ? list.map((act, idx) => `
                    <div class="ps-act-card${act.enabled === false ? ' is-disabled' : ''}" data-act-idx="${idx}">
                        <div class="ps-act-card-head">
                            <label class="ps-act-enable">
                                <input type="checkbox" data-act-field="${idx}:enabled"${act.enabled !== false ? ' checked' : ''}>
                                <span>On</span>
                            </label>
                            <select class="ps-act-type" data-act-field="${idx}:type">
                                ${ACTION_TYPE_OPTIONS.map(([id, label]) => `<option value="${id}"${act.type === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                            </select>
                            <select class="ps-act-when" data-act-field="${idx}:when" title="Direction &amp; lifecycle trigger">
                                ${WHEN_OPTIONS.map(([id, label]) => `<option value="${id}"${(act.when || 'enter-forward') === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                            </select>
                            <label class="ps-act-delay" title="Delay after cue trigger (ms)">
                                <span>Delay</span>
                                <input type="number" data-act-field="${idx}:delayMs" min="0" max="60000" step="50" value="${Number(act.delayMs) || 0}">
                                <span>ms</span>
                            </label>
                            <button type="button" class="ps-rail-btn ps-act-test" data-act-test="${idx}" title="Test this action immediately">Test</button>
                            <button type="button" class="ps-rail-btn ps-act-del" data-act-del="${idx}" title="Remove action" aria-label="Remove action">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
                            </button>
                        </div>
                        <div class="ps-act-card-body">
                            <label class="ps-act-label-row">Label (optional — shown in Live Mode Next Cue Actions)
                                <input type="text" data-act-field="${idx}:name" maxlength="80" value="${esc(act.name || '')}" placeholder="e.g. Switch to Wide Camera">
                            </label>
                            ${renderConfigFields(act, idx)}
                            <div class="ps-act-test-result" id="ps-act-res-${idx}" hidden></div>
                        </div>
                    </div>
                `).join('') : `
                    <div class="ps-act-empty">
                        <p>No actions configured for ${activeScope === 'slide' ? 'this slide' : activeScope.replace(':', ' ')} yet.</p>
                        <p class="hint">Trigger Bitfocus Companion buttons, OBS Layouts, Overlay Variants, Timers, Alerts, Variables, or Webhooks — with separate Forward, Return/Back, and Exit rules.</p>
                    </div>
                `}
            </div>
            <div class="ps-act-modal-foot">
                <button type="button" id="ps-act-add-companion" class="primary">+ Companion Button</button>
                <button type="button" id="ps-act-add-obs">+ OBS Layout</button>
                <button type="button" id="ps-act-add-variant">+ Overlay Variant</button>
                <button type="button" id="ps-act-add-http">+ HTTP / Other</button>
            </div>
        `;

        dialog.querySelector('#ps-act-close')?.addEventListener('click', () => dialog.close());
        dialog.querySelectorAll('[data-act-scope]').forEach(btn => {
            btn.addEventListener('click', () => { activeScope = btn.dataset.actScope; renderDialog(); });
        });

        const addAction = type => {
            const next = engine.normalizeCueAction({
                id: `act-${Date.now().toString(36)}-${list.length + 1}`,
                type,
                when: 'enter-forward',
                enabled: true,
                delayMs: 0,
                config: type === 'companion' ? { location: '1/0/0', page: 1, row: 0, column: 0, pressType: 'press' } : {}
            }, list.length);
            list.push(next);
            onChanged();
            renderDialog();
        };
        dialog.querySelector('#ps-act-add-companion')?.addEventListener('click', () => addAction('companion'));
        dialog.querySelector('#ps-act-add-obs')?.addEventListener('click', () => addAction('obs-layout'));
        dialog.querySelector('#ps-act-add-variant')?.addEventListener('click', () => addAction('overlay-variant'));
        dialog.querySelector('#ps-act-add-http')?.addEventListener('click', () => addAction('http'));

        dialog.querySelectorAll('[data-act-field]').forEach(el => {
            const [idxStr, field] = el.dataset.actField.split(':');
            const idx = Number(idxStr);
            const ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
            el.addEventListener(ev, () => {
                const act = list[idx];
                if (!act) return;
                if (field === 'enabled') act.enabled = el.checked;
                else if (field === 'delayMs') act.delayMs = Math.max(0, Math.min(60000, Math.round(Number(el.value) || 0)));
                else if (field === 'type') {
                    list[idx] = engine.normalizeCueAction({ ...act, type: el.value, config: {} }, idx);
                    onChanged();
                    renderDialog();
                    return;
                } else {
                    act[field] = el.value;
                }
                onChanged();
                if (field === 'enabled') el.closest('.ps-act-card')?.classList.toggle('is-disabled', !act.enabled);
            });
        });

        dialog.querySelectorAll('[data-act-cfg]').forEach(el => {
            const [idxStr, field] = el.dataset.actCfg.split(':');
            const idx = Number(idxStr);
            const ev = el.tagName === 'SELECT' ? 'change' : 'input';
            el.addEventListener(ev, () => {
                const act = list[idx];
                if (!act) return;
                act.config = act.config || {};
                if (field === 'durationMs' || field === 'transitionMs') {
                    act.config[field] = el.value === '' ? null : Math.max(0, Math.round(Number(el.value) || 0));
                } else if (field === 'seconds') {
                    act.config[field] = Math.max(0, Number(el.value) || 0);
                } else {
                    act.config[field] = el.value;
                }
                onChanged();
                if (el.dataset.rerender === '1') renderDialog();
            });
        });

        dialog.querySelectorAll('[data-act-del]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.dataset.actDel);
                list.splice(idx, 1);
                onChanged();
                renderDialog();
            });
        });

        dialog.querySelectorAll('[data-act-test]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const idx = Number(btn.dataset.actTest);
                const act = list[idx];
                if (!act) return;
                const resEl = dialog.querySelector(`#ps-act-res-${idx}`);
                btn.disabled = true;
                btn.textContent = 'Testing…';
                try {
                    const response = await fetch('/api/credit-suite/cues/actions/test', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: clone(act) })
                    });
                    const data = await response.json().catch(() => ({}));
                    if (resEl) {
                        resEl.hidden = false;
                        resEl.className = `ps-act-test-result ${data.ok ? 'is-ok' : 'is-err'}`;
                        resEl.textContent = data.ok
                            ? `Success: ${data.result?.label || act.type} executed.`
                            : `Failed: ${data.result?.error || data.error || `HTTP ${response.status}`}`;
                    }
                    if (data.ok) toast('Cue action tested successfully', 'success');
                } catch (err) {
                    if (resEl) {
                        resEl.hidden = false;
                        resEl.className = 'ps-act-test-result is-err';
                        resEl.textContent = `Error: ${err.message}`;
                    }
                } finally {
                    btn.disabled = false;
                    btn.textContent = 'Test';
                }
            });
        });
    }

    async function open(scope = 'slide') {
        activeScope = scope;
        const dialog = ensureDialog();
        if (!catalogs.loaded) await loadCatalogs();
        renderDialog();
        if (!dialog.open) dialog.showModal();
    }

    return {
        open,
        countForCue(cue) {
            if (!cue) return 0;
            const slideCount = (cue.actions || []).filter(a => a.enabled !== false).length;
            const stepCount = (cue.steps || []).reduce((sum, s) => sum + (s.actions || []).filter(a => a.enabled !== false).length, 0);
            return slideCount + stepCount;
        },
        destroy() {
            dialogEl?.remove();
            dialogEl = null;
        }
    };
}
