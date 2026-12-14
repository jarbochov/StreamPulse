'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function defaultChecklist() {
    if (window.OverlayShared?.defaultDisplayChecklist) {
        return window.OverlayShared.defaultDisplayChecklist();
    }
    return {
        sourceMode: 'custom',
        items: [
            'Warm up match',
            'Reach rank milestone',
            'Community custom games',
            'Raid a fellow streamer'
        ],
        variables: [],
        labelField: '$label',
        doneField: '',
        rowScope: 'all',
        title: 'OBJECTIVES',
        showHeader: true,
        showProgressBar: true,
        showCounter: true,
        strikeDone: true,
        highlightActive: true,
        hideCompleted: false,
        checkStyle: 'check',
        animate: true,
        theme: 'modern',
        background: '#0f172ad9',
        itemBackground: '#1e293b99',
        doneBackground: '#22c55e1f',
        activeBackground: '#38bdf826',
        accentColor: '#38bdf8',
        doneColor: '#22c55e',
        textColor: '#f8fafc',
        doneTextColor: '#94a3b8',
        borderColor: '#ffffff24',
        borderWidth: 1,
        radius: 12,
        padding: 14,
        itemGap: 8,
        fontSize: 14,
        fontFamily: 'sans-serif'
    };
}

const THEME_SWATCHES = [
    ['modern', 'Modern Glass', '#0f172a', '#38bdf8', '#ffffff33'],
    ['esports', 'Esports Broadcast', '#090d16', '#38bdf8', '#38bdf866'],
    ['sports', 'Broadcast Sports', '#0d1a33', '#f59e0b', '#f59e0b66'],
    ['arcade', 'Retro Arcade', '#120824', '#e879f9', '#22d3ee99'],
    ['minimal', 'Minimal HUD', 'transparent', '#f8fafc', '#ffffff66'],
    ['cozy', 'Cozy Quest', '#1c1124', '#fb7185', '#fb718566']
];

const CHECK_STYLE_OPTIONS = [
    ['check', 'Checkmark'],
    ['box', 'Checkbox'],
    ['circle', 'Circle Badge'],
    ['dot', 'Status Dot']
];

const COLOR_FIELDS = [
    ['background', 'Card background'],
    ['itemBackground', 'Item background'],
    ['doneBackground', 'Completed item fill'],
    ['activeBackground', 'Active item fill'],
    ['accentColor', 'Accent color'],
    ['doneColor', 'Completed color'],
    ['textColor', 'Text color'],
    ['doneTextColor', 'Completed text'],
    ['borderColor', 'Border color']
];

const NUMERIC_FIELDS = [
    ['fontSize', 'Font size (px)', 9, 42, 1],
    ['itemGap', 'Item gap (px)', 0, 24, 1],
    ['padding', 'Card padding (px)', 0, 40, 1],
    ['borderWidth', 'Border width (px)', 0, 6, 0.5],
    ['radius', 'Corner radius (px)', 0, 32, 1]
];

export function createChecklistDesigner(designRoot, appearanceRoot, { getDraft, getSets, getVariables, onChange, pickColor, pickFont }) {
    function ensureChecklist() {
        const draft = getDraft();
        if (!draft) return null;
        draft.checklist = { ...defaultChecklist(), ...(draft.checklist || {}) };
        if (!Array.isArray(draft.checklist.items)) draft.checklist.items = defaultChecklist().items;
        if (!Array.isArray(draft.checklist.variables)) draft.checklist.variables = [];
        return draft.checklist;
    }

    const standaloneVars = () => (getVariables() || []).filter(v => !v.setId);

    function renderDesign() {
        const draft = getDraft();
        const cfg = ensureChecklist();
        if (!draft || !cfg || !designRoot) return;

        const sets = getSets() || [];
        const vars = standaloneVars();
        const boundNames = new Set(cfg.variables);
        const availableVars = vars.filter(v => !boundNames.has(v.name));
        const selectedSet = sets.find(s => s.id === draft.catalogId);
        const setFields = selectedSet?.fields || [];
        const labelFields = setFields.filter(f => ['text', 'select'].includes(f.type));
        const doneFields = setFields.filter(f => !['image', 'ref', 'ref_list'].includes(f.type));

        let sourceHtml = '';
        if (cfg.sourceMode === 'custom') {
            sourceHtml = `
                <div class="control-field">
                    <label for="checklist-items-text">Objectives (one per line · ${cfg.items.length} / 40 items)</label>
                    <textarea id="checklist-items-text" class="input" rows="6" data-checklist-items="1" placeholder="One stream objective per line…">${esc(cfg.items.join('\n'))}</textarea>
                </div>`;
        } else if (cfg.sourceMode === 'variables') {
            sourceHtml = `
                <div class="counter-var-picker">
                    <select id="checklist-var-select" class="select input" aria-label="Choose a variable">
                        <option value="">${availableVars.length ? 'Choose a variable…' : (vars.length ? 'All variables added' : 'No standalone variables yet')}</option>
                        ${availableVars.map(v => `<option value="${esc(v.name)}">${esc(v.name)} (${esc(v.value ?? '')} · ${esc(v.type || 'text')})</option>`).join('')}
                    </select>
                    <button type="button" class="btn btn-sm btn-primary" data-checklist-act="add-var"${!availableVars.length ? ' disabled' : ''}>Add variable</button>
                </div>
                ${!vars.length ? '<p class="catalog-help">No variables found yet. <a href="/placeholders.html">Create variables</a> in Placeholders &amp; Variables.</p>' : ''}
                <div class="counter-var-list">
                    ${cfg.variables.length ? cfg.variables.map((name, idx) => {
                        const live = vars.find(v => v.name === name);
                        const liveText = live ? `Live: ${String(live.value ?? '') || 'empty'}` : 'Variable not found';
                        return `<div class="counter-var-row" draggable="true" data-var-idx="${idx}">
                            <span class="counter-var-grip" title="Drag to reorder" style="cursor:grab;display:inline-flex;align-items:center;color:var(--text-muted);flex-shrink:0;"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg></span>
                            <div class="counter-var-info">
                                <strong>${esc(name)}</strong>
                                <small>${esc(liveText)}</small>
                            </div>
                            <div class="counter-var-actions">
                                <button type="button" class="btn btn-sm btn-danger" data-checklist-act="remove-var" data-var-idx="${idx}" aria-label="Remove ${esc(name)}">Remove</button>
                            </div>
                        </div>`;
                    }).join('') : '<div class="section-placeholder">Add one or more variables above. Truthy values (true, 1, on, &gt; 0) mark items complete automatically.</div>'}
                </div>`;
        } else {
            sourceHtml = `
                <div class="control-grid">
                    <div class="control-field">
                        <label for="checklist-set-select">Variable Set</label>
                        <select id="checklist-set-select" class="select input" data-checklist-set="catalogId">
                            <option value="">Choose a Variable Set</option>
                            ${sets.map(s => `<option value="${esc(s.id)}"${draft.catalogId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} · ${(s.roster || []).length} entries</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="checklist-label-field">Objective label field</label>
                        <select id="checklist-label-field" class="select input" data-checklist-field="labelField"${!selectedSet ? ' disabled' : ''}>
                            <option value="$label"${cfg.labelField === '$label' ? ' selected' : ''}>Entry label</option>
                            ${labelFields.map(f => `<option value="${esc(f.key)}"${cfg.labelField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="checklist-done-field">Completion field (optional)</label>
                        <select id="checklist-done-field" class="select input" data-checklist-field="doneField"${!selectedSet ? ' disabled' : ''}>
                            <option value=""${!cfg.doneField ? ' selected' : ''}>Manual toggle (click / API)</option>
                            ${doneFields.map(f => `<option value="${esc(f.key)}"${cfg.doneField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="checklist-row-scope">Default rows</label>
                        <select id="checklist-row-scope" class="select input" data-checklist-field="rowScope">
                            <option value="all"${cfg.rowScope === 'all' ? ' selected' : ''}>All enabled entries</option>
                            <option value="active"${cfg.rowScope === 'active' ? ' selected' : ''}>Active entry only</option>
                            <option value="slots"${cfg.rowScope === 'slots' ? ' selected' : ''}>Live slots</option>
                            <option value="group"${cfg.rowScope === 'group' ? ' selected' : ''}>In Group entries</option>
                            <option value="group-slots"${cfg.rowScope === 'group-slots' ? ' selected' : ''}>In Group live slots</option>
                        </select>
                    </div>
                </div>
                ${!sets.length ? '<p class="catalog-help">No Variable Sets found. <a href="/placeholders.html#sets">Create a Variable Set</a> first.</p>' : ''}`;
        }

        designRoot.innerHTML = `
            <div class="builder-card-heading">
                <div>
                    <h3>1. Objectives source</h3>
                    <p class="display-muted">Enter custom tasks, bind truthy variables, or pull objectives from a Variable Set.</p>
                </div>
                <div class="tabs-nav" role="group" aria-label="Checklist source">
                    <button type="button" class="tab-btn${cfg.sourceMode === 'custom' ? ' active' : ''}" data-checklist-source="custom" aria-pressed="${cfg.sourceMode === 'custom'}">Custom</button>
                    <button type="button" class="tab-btn${cfg.sourceMode === 'variables' ? ' active' : ''}" data-checklist-source="variables" aria-pressed="${cfg.sourceMode === 'variables'}">Variables</button>
                    <button type="button" class="tab-btn${cfg.sourceMode === 'set' ? ' active' : ''}" data-checklist-source="set" aria-pressed="${cfg.sourceMode === 'set'}">Variable Set</button>
                </div>
            </div>
            ${sourceHtml}
            <div class="builder-card-heading" style="margin-top:20px;">
                <div>
                    <h3>2. Header, indicator &amp; behavior</h3>
                    <p class="display-muted">Click items in Live Preview to test toggling objectives and progress tracking.</p>
                </div>
            </div>
            <div class="control-grid">
                <div class="control-field">
                    <label for="checklist-title">Card title</label>
                    <input id="checklist-title" class="input" type="text" maxlength="48" value="${esc(cfg.title)}" placeholder="OBJECTIVES" data-checklist-field="title">
                </div>
                <div class="control-field">
                    <label for="checklist-check-style">Check style</label>
                    <select id="checklist-check-style" class="select input" data-checklist-field="checkStyle">
                        ${CHECK_STYLE_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.checkStyle === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-show-header" type="checkbox" data-checklist-check="showHeader"${cfg.showHeader ? ' checked' : ''}><label for="checklist-show-header">Show header</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-show-bar" type="checkbox" data-checklist-check="showProgressBar"${cfg.showProgressBar ? ' checked' : ''}><label for="checklist-show-bar">Show progress bar</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-show-counter" type="checkbox" data-checklist-check="showCounter"${cfg.showCounter ? ' checked' : ''}><label for="checklist-show-counter">Show counter pill</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-strike-done" type="checkbox" data-checklist-check="strikeDone"${cfg.strikeDone ? ' checked' : ''}><label for="checklist-strike-done">Strikethrough completed</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-highlight-active" type="checkbox" data-checklist-check="highlightActive"${cfg.highlightActive ? ' checked' : ''}><label for="checklist-highlight-active">Highlight next objective</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-hide-done" type="checkbox" data-checklist-check="hideCompleted"${cfg.hideCompleted ? ' checked' : ''}><label for="checklist-hide-done">Hide completed items</label></div>
            </div>
        `;
    }

    function renderAppearance() {
        const cfg = ensureChecklist();
        if (!cfg || !appearanceRoot) return;
        appearanceRoot.innerHTML = `
            <div class="builder-card-heading">
                <div>
                    <h3>Broadcast theme</h3>
                    <p class="display-muted">Apply a cohesive broadcast palette, then fine-tune any color or variable binding.</p>
                </div>
            </div>
            <div class="counter-theme-grid" role="radiogroup" aria-label="Broadcast theme" style="margin-bottom:20px;">
                ${THEME_SWATCHES.map(([id, label, bg, accent, border]) => `
                    <button type="button" class="counter-theme-swatch${(cfg.theme || 'modern') === id ? ' active' : ''}" data-checklist-theme="${esc(id)}" aria-pressed="${(cfg.theme || 'modern') === id}">
                        <span class="counter-theme-bar" style="background:${esc(bg)};border-color:${esc(border)};">
                            <i style="background:${esc(accent)};border-radius:2px;"></i>
                            <i style="background:${esc(accent)};border-radius:2px;"></i>
                            <i class="is-empty" style="border-color:${esc(accent)};border-radius:2px;"></i>
                        </span>
                        <span>${esc(label)}</span>
                    </button>
                `).join('')}
            </div>
            <div class="builder-card-heading">
                <div>
                    <h3>Colors, typography &amp; spacing</h3>
                    <p class="display-muted">Colors support 8-digit #RRGGBBAA hex and variable bindings via <code>{}</code>.</p>
                </div>
            </div>
            <div class="control-grid appearance-grid" style="padding:0;">
                ${COLOR_FIELDS.map(([key, label]) => {
                    const val = cfg[key] || '';
                    const isVar = val.includes('{{') || val.startsWith('@');
                    const pickerVal = /^#[a-f\d]{6}/i.test(val) ? val.slice(0, 7) : '#38bdf8';
                    return `<div class="control-field">
                        <label for="checklist-color-${key}">${esc(label)}</label>
                        <span class="display-color-pair">
                            <input type="color" data-checklist-color="${key}" value="${esc(pickerVal)}"${isVar ? ' disabled style="opacity:.35;"' : ''} aria-label="${esc(label)} picker">
                            <input id="checklist-color-${key}" class="input" type="text" maxlength="90" value="${esc(val)}" data-checklist-field="${key}">
                            ${isVar ? `<button type="button" class="btn btn-sm counter-var-btn" data-checklist-unbind-color="${key}" title="Clear binding">&times;</button>` : ''}
                            <button type="button" class="btn btn-sm counter-var-btn${isVar ? ' active' : ''}" data-checklist-pick-color="${key}" title="Bind color variable">{}</button>
                        </span>
                    </div>`;
                }).join('')}
                ${NUMERIC_FIELDS.map(([key, label, min, max, step]) => `
                    <div class="control-field">
                        <label for="checklist-num-${key}">${esc(label)}</label>
                        <input id="checklist-num-${key}" class="input" type="number" min="${min}" max="${max}" step="${step}" value="${esc(cfg[key])}" data-checklist-field="${key}">
                    </div>
                `).join('')}
                <div class="control-field">
                    <label for="checklist-font">Font family</label>
                    <span class="display-color-pair">
                        <input id="checklist-font" class="input" type="text" maxlength="120" value="${esc(cfg.fontFamily)}" data-checklist-field="fontFamily">
                        <button type="button" class="btn btn-sm counter-var-btn${(cfg.fontFamily || '').includes('{{') ? ' active' : ''}" data-checklist-pick-font="1" title="Bind font variable">{}</button>
                    </span>
                </div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="checklist-animate" type="checkbox" data-checklist-check="animate"${cfg.animate !== false ? ' checked' : ''}><label for="checklist-animate">Animate check &amp; progress</label></div>
            </div>
        `;
    }

    function render() {
        renderDesign();
        renderAppearance();
    }

    function bind(root) {
        if (!root) return;
        root.addEventListener('click', event => {
            const cfg = ensureChecklist();
            if (!cfg) return;
            const src = event.target.closest('[data-checklist-source]');
            if (src) {
                cfg.sourceMode = src.dataset.checklistSource;
                renderDesign();
                onChange();
                return;
            }
            const thm = event.target.closest('[data-checklist-theme]');
            if (thm) {
                const id = thm.dataset.checklistTheme;
                const preset = window.OverlayShared?.CHECKLIST_THEME_PRESETS?.[id];
                cfg.theme = id;
                if (preset) {
                    const { label: _unused, ...visual } = preset;
                    Object.assign(cfg, visual);
                }
                renderAppearance();
                onChange();
                return;
            }
            const unbind = event.target.closest('[data-checklist-unbind-color]');
            if (unbind) {
                const key = unbind.dataset.checklistUnbindColor;
                cfg[key] = defaultChecklist()[key] || '';
                renderAppearance();
                onChange();
                return;
            }
            const pickC = event.target.closest('[data-checklist-pick-color]');
            if (pickC && typeof pickColor === 'function') {
                pickColor({
                    allowMember: cfg.sourceMode === 'set',
                    onSelect: token => {
                        cfg[pickC.dataset.checklistPickColor] = token;
                        renderAppearance();
                        onChange();
                    }
                });
                return;
            }
            if (event.target.closest('[data-checklist-pick-font]') && typeof pickFont === 'function') {
                pickFont({
                    onSelect: token => {
                        cfg.fontFamily = token;
                        renderAppearance();
                        onChange();
                    }
                });
                return;
            }
            const actBtn = event.target.closest('[data-checklist-act]');
            if (!actBtn) return;
            const act = actBtn.dataset.checklistAct;
            if (act === 'add-var') {
                const select = designRoot.querySelector('#checklist-var-select');
                const name = select?.value;
                if (!name || cfg.variables.includes(name) || cfg.variables.length >= 40) return;
                cfg.variables.push(name);
                renderDesign();
                onChange();
                return;
            }
            if (act === 'remove-var') {
                const idx = Number(actBtn.dataset.varIdx);
                if (!Number.isInteger(idx) || idx < 0 || idx >= cfg.variables.length) return;
                cfg.variables.splice(idx, 1);
                renderDesign();
                onChange();
            }
        });

        root.addEventListener('input', event => {
            const cfg = ensureChecklist();
            if (!cfg) return;
            const t = event.target;
            if (t.dataset.checklistItems) {
                cfg.items = t.value.split(/\r?\n/).map(s => s.trim().slice(0, 120)).filter(Boolean).slice(0, 40);
                onChange();
                return;
            }
            if (t.dataset.checklistColor) {
                cfg[t.dataset.checklistColor] = t.value;
                const txt = t.closest('.display-color-pair')?.querySelector('input[type="text"]');
                if (txt) txt.value = t.value;
                onChange();
                return;
            }
            if (t.dataset.checklistField) {
                const key = t.dataset.checklistField;
                if (t.type === 'number') {
                    if (t.value === '') return;
                    cfg[key] = Number(t.value);
                } else {
                    cfg[key] = t.value;
                    if (t.closest('.display-color-pair') && /^#[a-f\d]{6}/i.test(t.value)) {
                        const picker = t.closest('.display-color-pair').querySelector('input[type="color"]');
                        if (picker) picker.value = t.value.slice(0, 7);
                    }
                }
                onChange();
            }
        });

        root.addEventListener('change', event => {
            const draft = getDraft();
            const cfg = ensureChecklist();
            if (!draft || !cfg) return;
            const t = event.target;
            if (t.dataset.checklistSet === 'catalogId') {
                draft.catalogId = t.value;
                cfg.labelField = '$label';
                cfg.doneField = '';
                renderDesign();
                onChange();
                return;
            }
            if (t.dataset.checklistCheck) {
                cfg[t.dataset.checklistCheck] = t.checked;
                onChange();
            }
        });
    }

    bind(designRoot);
    bind(appearanceRoot);

    if (designRoot) {
        let dragVarIdx = -1;
        const clearDrag = () => {
            designRoot.querySelectorAll('.counter-var-row').forEach(r => {
                r.style.opacity = '';
                r.style.borderTop = '';
            });
        };
        designRoot.addEventListener('dragstart', event => {
            const row = event.target.closest('.counter-var-row[data-var-idx]');
            if (!row || event.target.closest('input, select, textarea, button')) {
                if (event.target.closest('input, select, textarea, button')) event.preventDefault();
                return;
            }
            dragVarIdx = Number(row.dataset.varIdx);
            row.style.opacity = '0.5';
            if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(dragVarIdx));
            }
        });
        designRoot.addEventListener('dragover', event => {
            if (dragVarIdx < 0) return;
            const row = event.target.closest('.counter-var-row[data-var-idx]');
            if (!row || Number(row.dataset.varIdx) === dragVarIdx) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            designRoot.querySelectorAll('.counter-var-row').forEach(r => { r.style.borderTop = ''; });
            row.style.borderTop = '2px solid var(--accent, #38bdf8)';
        });
        designRoot.addEventListener('dragleave', event => {
            const row = event.target.closest('.counter-var-row[data-var-idx]');
            if (row && !row.contains(event.relatedTarget)) row.style.borderTop = '';
        });
        designRoot.addEventListener('drop', event => {
            if (dragVarIdx < 0) return;
            const row = event.target.closest('.counter-var-row[data-var-idx]');
            const fromIdx = dragVarIdx;
            const toIdx = row ? Number(row.dataset.varIdx) : -1;
            clearDrag();
            dragVarIdx = -1;
            if (!row || fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
            event.preventDefault();
            const cfg = ensureChecklist();
            if (!cfg || fromIdx >= cfg.variables.length || toIdx >= cfg.variables.length) return;
            const [moved] = cfg.variables.splice(fromIdx, 1);
            cfg.variables.splice(toIdx, 0, moved);
            renderDesign();
            onChange();
        });
        designRoot.addEventListener('dragend', () => {
            clearDrag();
            dragVarIdx = -1;
        });
    }

    return { render };
}
