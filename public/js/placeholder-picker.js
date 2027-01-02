// Shared {{placeholder}} chooser used by the overlay editor and the chat bot page.
// PlaceholderPicker.open({ getStatus, getContext, onPick(token), extraGroups?, extraValues? })
(function (root) {
    const variableKey = variable => root.OverlayShared.variableKey(variable);
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const matches = (query, text) => query.split(/\s+/).every(term => text.toLowerCase().includes(term));
    let dialog = null, options = null;
    const directState = { open: false, setId: '', mode: 'position', selector: '1', field: '' };
    const donorRangeState = new Map();

    function getDonorRangeState(key, meta) {
        let st = donorRangeState.get(key);
        if (!st) {
            st = {
                days: 'default',
                customDays: String(meta?.donorDefaultDays > 0 ? meta.donorDefaultDays : 3),
                listFmt: ''
            };
            donorRangeState.set(key, st);
        }
        return st;
    }

    function buildDonorRangeFormat(st, field) {
        const parts = [];
        if (st.days === 'custom') {
            const n = Math.max(0, Math.min(3650, Math.floor(Number(st.customDays) || 0)));
            parts.push(`days:${n}`);
        } else if (st.days !== 'default') {
            parts.push(`days:${st.days}`);
        }
        if ((field === 'names' || field === 'text') && st.listFmt) {
            parts.push(st.listFmt);
        }
        return parts.join('|');
    }
    const colorModState = {
        preset: '',
        light: 0,
        alpha: 100,
        hue: 0,
        sat: 0,
        mixColor: '#ffffff',
        mixPct: 0,
        contrast: false,
        tuneOpen: false
    };

    function resetColorModState() {
        colorModState.preset = '';
        colorModState.light = 0;
        colorModState.alpha = 100;
        colorModState.hue = 0;
        colorModState.sat = 0;
        colorModState.mixColor = '#ffffff';
        colorModState.mixPct = 0;
        colorModState.contrast = false;
    }

    function applyColorModPreset(chain) {
        resetColorModState();
        colorModState.preset = String(chain || '').trim();
        for (const seg of colorModState.preset.split('|').map(s => s.trim()).filter(Boolean)) {
            const [name, a1, a2] = seg.split(':').map(s => s.trim());
            const key = name.toLowerCase();
            if (key === 'lighten' || key === 'tint') colorModState.light = Math.max(-80, Math.min(80, Math.round(Number(a1) || 25)));
            else if (key === 'darken' || key === 'shade') colorModState.light = -Math.max(0, Math.min(80, Math.round(Number(a1) || 30)));
            else if (key === 'alpha' || key === 'opacity') colorModState.alpha = Math.max(5, Math.min(100, Math.round(Number(a1) || 50)));
            else if (key === 'hue') colorModState.hue = Math.max(-180, Math.min(180, Math.round(Number(a1) || 180)));
            else if (key === 'saturate') colorModState.sat = Math.max(-80, Math.min(80, Math.round(Number(a1) || 20)));
            else if (key === 'desaturate' || key === 'mute') colorModState.sat = -Math.max(0, Math.min(80, Math.round(Number(a1) || 25)));
            else if (key === 'mix' && a1) {
                if (/^#[0-9a-f]{6}$/i.test(a1)) colorModState.mixColor = a1;
                colorModState.mixPct = Math.max(0, Math.min(90, Math.round(Number(a2) || 30)));
            } else if (key === 'contrast' || key === 'autocontrast') {
                colorModState.contrast = true;
            }
        }
    }

    function buildColorModChain() {
        const parts = [];
        if (colorModState.light > 0) parts.push(`lighten:${colorModState.light}`);
        else if (colorModState.light < 0) parts.push(`darken:${Math.abs(colorModState.light)}`);
        if (colorModState.sat > 0) parts.push(`saturate:${colorModState.sat}`);
        else if (colorModState.sat < 0) parts.push(`desaturate:${Math.abs(colorModState.sat)}`);
        if (colorModState.hue !== 0) parts.push(`hue:${colorModState.hue}`);
        if (colorModState.mixPct > 0 && /^#[0-9a-f]{6}$/i.test(colorModState.mixColor)) {
            parts.push(`mix:${colorModState.mixColor}:${colorModState.mixPct}`);
        }
        if (colorModState.contrast) parts.push('contrast');
        if (colorModState.alpha < 100) parts.push(`alpha:${colorModState.alpha}`);
        return parts.join('|');
    }

    function renderColorModBar() {
        const host = dialog?.querySelector('#sp-color-mod');
        if (!host) return;
        const shared = root.OverlayShared;
        const presets = Array.isArray(shared?.COLOR_MODIFIER_PRESETS) ? shared.COLOR_MODIFIER_PRESETS : [];
        const chain = buildColorModChain();
        const chipsHtml = presets.map(p => {
            const active = p.chain === chain;
            return `<button type="button" class="sp-cmod-chip${active ? ' active' : ''}" data-sp-cmod-preset="${esc(p.chain)}" aria-pressed="${active}">${esc(p.label)}</button>`;
        }).join('');
        host.innerHTML = `<div class="sp-cmod-head">
                <span class="sp-cmod-label">Color modifier</span>
                <code class="sp-cmod-chain">${chain ? esc(`|${chain}`) : 'Exact color (no modifier)'}</code>
                ${chain ? '<button type="button" class="sp-cmod-reset" data-sp-cmod-reset="1">Reset</button>' : ''}
            </div>
            <div class="sp-cmod-chips">${chipsHtml}</div>
            <details class="sp-cmod-tune"${colorModState.tuneOpen ? ' open' : ''}>
                <summary>Fine tune &amp; blend</summary>
                <div class="sp-cmod-grid">
                    <label><span>Lighten / Darken <strong>${colorModState.light > 0 ? `+${colorModState.light}%` : `${colorModState.light}%`}</strong></span><input type="range" min="-80" max="80" step="5" value="${colorModState.light}" data-sp-cmod-range="light"></label>
                    <label><span>Opacity <strong>${colorModState.alpha}%</strong></span><input type="range" min="5" max="100" step="5" value="${colorModState.alpha}" data-sp-cmod-range="alpha"></label>
                    <label><span>Hue shift <strong>${colorModState.hue > 0 ? `+${colorModState.hue}°` : `${colorModState.hue}°`}</strong></span><input type="range" min="-180" max="180" step="10" value="${colorModState.hue}" data-sp-cmod-range="hue"></label>
                    <label><span>Saturation <strong>${colorModState.sat > 0 ? `+${colorModState.sat}%` : `${colorModState.sat}%`}</strong></span><input type="range" min="-80" max="80" step="5" value="${colorModState.sat}" data-sp-cmod-range="sat"></label>
                    <label class="sp-cmod-mix"><span>Mix / Blend color <strong>${colorModState.mixPct}%</strong></span><span class="sp-cmod-mix-row"><input type="color" value="${esc(colorModState.mixColor)}" data-sp-cmod-mix-color="1" aria-label="Blend color"><input type="range" min="0" max="90" step="5" value="${colorModState.mixPct}" data-sp-cmod-range="mixPct"></span></label>
                    <label class="sp-cmod-chk"><input type="checkbox" data-sp-cmod-contrast="1"${colorModState.contrast ? ' checked' : ''}> Auto-contrast text color</label>
                </div>
            </details>`;
    }

    function formatColorPreviewHtml(previewColor, chain, fallbackLabel = 'Empty') {
        const shared = root.OverlayShared;
        const hasColor = looksLikeCssColor(previewColor);
        if (!hasColor) return `<span>${esc(previewColor || fallbackLabel)}</span>`;
        if (!chain || !shared?.applyColorModifiers) {
            return `<span class="sp-color-dot"><i style="background-color:${esc(previewColor)}"></i></span><span>${esc(previewColor)}</span>`;
        }
        const modified = shared.applyColorModifiers(previewColor, chain) || previewColor;
        return `<span class="sp-color-dot" title="Original: ${esc(previewColor)}"><i style="background-color:${esc(previewColor)}"></i></span><svg class="sp-color-arrow" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9.5 4.5L13 8l-3.5 3.5"/></svg><span class="sp-color-dot is-after" title="Modified: ${esc(modified)}"><i style="background-color:${esc(modified)}"></i></span><span>${esc(modified)}</span>`;
    }

    function injectStyles() {
        if (document.getElementById('sp-picker-style')) return;
        const link = document.createElement('link');
        link.id = 'sp-picker-style';
        link.rel = 'stylesheet';
        link.href = '/css/placeholder-picker.css';
        document.head.append(link);
    }

    function build() {
        injectStyles();
        dialog = document.createElement('dialog');
        dialog.id = 'sp-picker';
        dialog.innerHTML = `<h3 id="sp-title">Insert placeholder</h3>
            <p id="sp-subtitle" class="hint" style="margin:0 0 .5rem">Live values update as data changes. Click one to insert it at your cursor.</p>
            <input id="sp-search" type="search" aria-label="Search placeholders" placeholder="Search timers, clock, events, goals…">
            <div id="sp-color-mod" class="sp-color-mod"></div>
            <div class="sp-fmt"><span>Format <span class="hint">(optional; dates, timer clocks and lists)</span></span>
                <input id="sp-format" list="sp-format-presets" placeholder="e.g. dddd, MMM D · h:mm A" spellcheck="false"><datalist id="sp-format-presets"></datalist>
                <span class="hint">YYYY year · MMMM/MMM/MM month · dddd/ddd weekday · D/Do/DD day · h/hh/H/HH hour · mm minutes · ss seconds · A am/pm · [text] literal</span>
                <span class="hint"><strong>Lists</strong> (like the game plan) have format buttons under them. Type any separator in their box to join items your way, e.g. <code> / </code> or <code> • </code>.</span></div>
            <div id="sp-list"></div>
            <div class="sp-actions"><button type="button" id="sp-close">Close</button></div>`;
        document.body.append(dialog);
        const $ = id => dialog.querySelector(`#${id}`);
        $('sp-search').addEventListener('input', render);
        $('sp-format').addEventListener('input', render);
        $('sp-close').addEventListener('click', () => dialog.close());
        $('sp-color-mod').addEventListener('click', event => {
            const resetBtn = event.target.closest('[data-sp-cmod-reset]');
            if (resetBtn) {
                resetColorModState();
                render();
                return;
            }
            const presetBtn = event.target.closest('[data-sp-cmod-preset]');
            if (presetBtn) {
                applyColorModPreset(presetBtn.dataset.spCmodPreset);
                render();
            }
        });
        $('sp-color-mod').addEventListener('input', event => {
            const range = event.target.closest('[data-sp-cmod-range]');
            if (range) {
                colorModState[range.dataset.spCmodRange] = Number(range.value) || 0;
                const strong = range.closest('label')?.querySelector('strong');
                if (strong) {
                    const key = range.dataset.spCmodRange;
                    const v = colorModState[key];
                    strong.textContent = key === 'hue' ? (v > 0 ? `+${v}°` : `${v}°`) : key === 'light' || key === 'sat' ? (v > 0 ? `+${v}%` : `${v}%`) : `${v}%`;
                }
                const chainEl = dialog.querySelector('.sp-cmod-chain');
                const chain = buildColorModChain();
                if (chainEl) chainEl.textContent = chain ? `|${chain}` : 'Exact color (no modifier)';
                renderColorListOnly();
                return;
            }
            const mixColor = event.target.closest('[data-sp-cmod-mix-color]');
            if (mixColor) {
                colorModState.mixColor = mixColor.value;
                if (colorModState.mixPct === 0) {
                    colorModState.mixPct = 30;
                    const mixRange = dialog.querySelector('[data-sp-cmod-range="mixPct"]');
                    if (mixRange) {
                        mixRange.value = '30';
                        const strong = mixRange.closest('label')?.querySelector('strong');
                        if (strong) strong.textContent = '30%';
                    }
                }
                const chainEl = dialog.querySelector('.sp-cmod-chain');
                const chain = buildColorModChain();
                if (chainEl) chainEl.textContent = chain ? `|${chain}` : 'Exact color (no modifier)';
                renderColorListOnly();
            }
        });
        $('sp-color-mod').addEventListener('change', event => {
            const range = event.target.closest('[data-sp-cmod-range]');
            if (range) {
                render();
                return;
            }
            const chk = event.target.closest('[data-sp-cmod-contrast]');
            if (chk) {
                colorModState.contrast = chk.checked;
                render();
            }
        });
        $('sp-color-mod').addEventListener('toggle', event => {
            const det = event.target.closest('.sp-cmod-tune');
            if (det) colorModState.tuneOpen = det.open;
        }, true);
        $('sp-list').addEventListener('change', event => {
            const donorFmt = event.target.closest('[data-sp-donor-fmt]');
            if (donorFmt) {
                const key = donorFmt.dataset.spDonorFmt;
                const st = getDonorRangeState(key);
                st.listFmt = donorFmt.value;
                render();
                return;
            }
            const ctrl = event.target.closest('[data-sp-direct-ctrl]');
            if (!ctrl) return;
            directState[ctrl.dataset.spDirectCtrl] = ctrl.value;
            directState.open = true;
            render();
        });
        $('sp-list').addEventListener('input', event => {
            const donorCustom = event.target.closest('[data-sp-donor-custom]');
            if (!donorCustom) return;
            const key = donorCustom.dataset.spDonorCustom;
            const st = getDonorRangeState(key);
            st.days = 'custom';
            st.customDays = donorCustom.value;
            render();
        });
        $('sp-list').addEventListener('toggle', event => {
            const det = event.target.closest('.sp-direct-items');
            if (det) directState.open = det.open;
        }, true);
        $('sp-list').addEventListener('click', event => {
            const donorPreset = event.target.closest('[data-sp-donor-days]');
            if (donorPreset) {
                const key = donorPreset.dataset.spDonorKey;
                const st = getDonorRangeState(key);
                st.days = donorPreset.dataset.spDonorDays;
                if (st.days !== 'default' && st.days !== 'custom') st.customDays = st.days;
                render();
                return;
            }
            const numberButton = event.target.closest('[data-number-key]');
            if (numberButton) {
                const details = numberButton.closest('details');
                const read = name => details.querySelector(`[name="${name}"]`).value;
                const token = `${numberButton.dataset.numberKey}|number:${read('digits')}:${read('separator')}:${encodeURIComponent(read('prefix'))}:${encodeURIComponent(read('suffix'))}`;
                options.onPick(token, { raw: false });
                dialog.close();
                return;
            }
            const sepKey = event.target.closest('[data-sep-key]');
            const tokenBtn = event.target.closest('[data-token]');
            let token = tokenBtn?.dataset.token;
            const raw = tokenBtn?.dataset.rawToken === '1';
            if (sepKey) {
                const rawSep = sepKey.parentElement.querySelector('.sep-input').value;
                if (!rawSep) { options.onWarn?.('Type a separator first.'); return; }
                token = `${sepKey.dataset.sepKey}|sep:${rawSep.replace(/^ /, '\\s').replace(/ $/, '\\s').replace(/\n/g, '\\n')}`;
            }
            if (!token) return;
            options.onPick(token, { raw });
            dialog.close();
        });
    }

    function looksLikeCssColor(value) {
        const s = String(value || '').trim();
        return /^#[0-9a-f]{3,8}$/i.test(s) || /^rgba?\([^)]+\)$/i.test(s) || /^hsla?\([^)]+\)$/i.test(s);
    }

    function renderDirectSetItemPicker(status, filterMode) {
        const shared = root.OverlayShared;
        if (status?.modules?.variableSets === false) return '';
        const sets = Array.isArray(status?.variableSets) ? status.variableSets : [];
        if (!sets.length || !shared?.listSetItemChoices || !shared?.resolveSetItemToken) return '';

        const fieldMatchesMode = field => {
            if (filterMode === 'color') return field.type === 'color';
            if (filterMode === 'image') return field.type === 'image';
            if (filterMode === 'number') return ['number', 'counter'].includes(field.type);
            return true;
        };

        const eligibleSets = sets.filter(set => {
            if (filterMode === 'color' || filterMode === 'image') {
                return (set.fields || []).some(fieldMatchesMode);
            }
            return true;
        });
        if (!eligibleSets.length) return '';

        const activeSet = eligibleSets.find(s => s.id === directState.setId) || eligibleSets[0];
        directState.setId = activeSet.id;

        const choices = shared.listSetItemChoices(activeSet);
        const mode = ['position', 'all', 'pinned'].includes(directState.mode) ? directState.mode : 'position';
        directState.mode = mode;

        const roster = activeSet.roster || [];
        const selectorList = mode === 'position'
            ? choices.positional.map(c => ({ value: c.selector, label: c.label }))
            : mode === 'all'
                ? roster.map((e, i) => ({ value: `all.${i + 1}`, label: `#${i + 1} — ${e.label || e.id}${e.enabled === false ? ' (off)' : ''}` }))
                : choices.pinned.map(c => ({ value: c.selector, label: `${c.label}${c.enabled ? '' : ' (off)'}` }));

        let selector = directState.selector;
        if (!selectorList.some(item => item.value === selector)) {
            selector = selectorList[0]?.value || (mode === 'all' ? 'all.1' : '1');
            directState.selector = selector;
        }

        const fields = (activeSet.fields || []).filter(fieldMatchesMode);
        const fieldOpts = [];
        if (!filterMode) fieldOpts.push({ value: '__label__', label: 'Entry Label' });
        for (const f of fields) fieldOpts.push({ value: f.key, label: `${f.label || f.key} (${f.type})` });
        if (!filterMode) fieldOpts.push({ value: 'enabled', label: 'Enabled (true / false)' });
        if (!filterMode || filterMode === 'number') {
            fieldOpts.push({ value: '__count__', label: 'Set Enabled Count (.count)' });
            fieldOpts.push({ value: '__total__', label: 'Set Total Count (.total)' });
        }
        if (!fieldOpts.length) return '';

        let fieldKey = directState.field;
        if (!fieldOpts.some(o => o.value === fieldKey)) {
            fieldKey = fieldOpts[0].value;
            directState.field = fieldKey;
        }

        const tokenKey = fieldKey === '__count__'
            ? `var.${activeSet.id}.count`
            : fieldKey === '__total__'
                ? `var.${activeSet.id}.total`
                : fieldKey === '__label__'
                    ? `var.${activeSet.id}.${selector}`
                    : `var.${activeSet.id}.${selector}.${fieldKey}`;

        const resolved = shared.resolveSetItemToken(tokenKey, status);
        const previewVal = resolved.matched ? String(resolved.value ?? '') : '';
        const modChain = filterMode === 'color' ? buildColorModChain() : '';
        const fullTokenKey = modChain ? `${tokenKey}|${modChain}` : tokenKey;
        const previewHtml = filterMode === 'color'
            ? formatColorPreviewHtml(previewVal, modChain, 'Empty')
            : `<span>${esc(previewVal || 'Empty')}</span>`;

        return `<details class="sp-direct-items"${directState.open ? ' open' : ''}>
            <summary>Direct Variable Set Item <span class="hint">(pick any item by .1, .2, or pinned slug)</span></summary>
            <div class="sp-direct-grid">
                <label>Set
                    <select data-sp-direct-ctrl="setId">${eligibleSets.map(s => `<option value="${esc(s.id)}"${s.id === activeSet.id ? ' selected' : ''}>${esc(s.name || s.id)}</option>`).join('')}</select>
                </label>
                <label>Address by
                    <select data-sp-direct-ctrl="mode">
                        <option value="position"${mode === 'position' ? ' selected' : ''}>Position — enabled (.1, .2)</option>
                        <option value="all"${mode === 'all' ? ' selected' : ''}>Position — all (.all.1)</option>
                        <option value="pinned"${mode === 'pinned' ? ' selected' : ''}>Pinned entry (slug)</option>
                    </select>
                </label>
                <label>Item
                    <select data-sp-direct-ctrl="selector"${selectorList.length ? '' : ' disabled'}>${selectorList.length ? selectorList.map(o => `<option value="${esc(o.value)}"${o.value === selector ? ' selected' : ''}>${esc(o.label)}</option>`).join('') : '<option value="1">No items yet</option>'}</select>
                </label>
                <label>Field
                    <select data-sp-direct-ctrl="field">${fieldOpts.map(o => `<option value="${esc(o.value)}"${o.value === fieldKey ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
                </label>
            </div>
            <button type="button" class="sp-direct-insert" data-token="${esc(fullTokenKey)}">
                <span>Insert direct set item</span>
                <code>{{${esc(fullTokenKey)}}}</code>
                <span class="preview">${previewHtml}</span>
            </button>
        </details>`;
    }

    function buildColorGroups(status, table) {
        const groups = [];
        const memberColors = Array.isArray(options.memberColorFields) ? options.memberColorFields : [];
        if (memberColors.length) {
            groups.push({
                label: 'Member Fields (Per-Member Color)',
                items: memberColors.map(mf => ({
                    key: `@${mf.key}`,
                    label: mf.label || mf.key,
                    preview: mf.sample || '',
                    raw: true
                }))
            });
        }
        const customColorVars = (status?.customVars || []).filter(v => v && !v.hidden && !v.setId && v.type === 'color' && v.name);
        if (customColorVars.length) {
            groups.push({
                label: 'Global Color Variables',
                items: customColorVars.map(v => ({
                    key: `var.${variableKey(v)}`,
                    label: v.group ? `${v.group} / ${v.name}` : v.label || v.name,
                    preview: v.value || table[`var.${variableKey(v)}`] || ''
                }))
            });
        }
        const textColorVars = (status?.customVars || []).filter(v => v && !v.hidden && !v.setId && v.type !== 'color' && v.name && looksLikeCssColor(v.value || table[`var.${variableKey(v)}`]));
        if (textColorVars.length) {
            groups.push({
                label: 'Other Variables (Color Values)',
                items: textColorVars.map(v => ({
                    key: `var.${variableKey(v)}`,
                    label: v.group ? `${v.group} / ${v.name}` : v.label || v.name,
                    preview: v.value || table[`var.${variableKey(v)}`] || ''
                }))
            });
        }
        const setItems = root.OverlayShared.variableGroups(status).flatMap(group =>
            group.items.filter(([, , meta]) => meta?.type === 'color' && !meta.list)
                .map(([key, label, meta]) => ({ key, label, preview: meta.preview, state: meta.state })));
        if (setItems.length) {
            groups.push({ label: 'Variable Set Colors', items: setItems });
        }
        return groups;
    }

    function renderColorListOnly() {
        const shared = root.OverlayShared;
        const status = options.getStatus() || {};
        const table = shared.variableTable(status, options.getContext?.() || {});
        const query = dialog.querySelector('#sp-search').value.trim().toLowerCase();
        const modChain = buildColorModChain();
        const directHtml = renderDirectSetItemPicker(status, 'color');
        const groups = buildColorGroups(status, table);
        const html = groups.map(group => {
            const items = group.items.filter(item => !query || matches(query, `${group.label} ${item.key} ${item.label} ${item.preview || ''}`));
            if (!items.length) return '';
            return `<h4>${esc(group.label)}</h4>` + items.map(item => {
                const previewColor = item.preview || '';
                const fullKey = modChain ? `${item.key}|${modChain}` : item.key;
                const codeText = item.raw ? fullKey : `{{${fullKey}}}`;
                const previewHtml = formatColorPreviewHtml(previewColor, modChain, item.state || (item.raw ? 'Per member' : 'Empty'));
                return `<button type="button" data-token="${esc(fullKey)}"${item.raw ? ' data-raw-token="1"' : ''}><span>${esc(item.label)}</span><code>${esc(codeText)}</code><span class="preview">${previewHtml}</span></button>`;
            }).join('');
        }).join('');
        dialog.querySelector('#sp-list').innerHTML = (directHtml + html) || '<p class="hint">No color variables or member color fields defined yet. Create a Color variable in Variables &amp; Placeholders.</p>';
    }

    function render() {
        const shared = root.OverlayShared;
        const status = options.getStatus() || {};
        const table = shared.variableTable(status, options.getContext?.() || {});
        const query = dialog.querySelector('#sp-search').value.trim().toLowerCase();
        const colorMode = options.filter === 'color';
        const imageMode = options.filter === 'image';
        if (options.filter === 'number') {
            const vars = (status.customVars || []).filter(v => !v.hidden && !v.setId && ['number', 'counter'].includes(v.type));
            const bindable = new Set((status.customVars || []).filter(v => !v.hidden && ['number', 'counter'].includes(v.type)).map(v => `var.${variableKey(v)}`));
            const groups = [{ label: 'Custom Numbers', items: vars.map(v => [`var.${variableKey(v)}`, v.group ? `${v.group} / ${v.name}` : v.name, { preview: v.value, search: v.group }]) },
                ...shared.variableGroups(status).map(group => ({ ...group, items: group.items.filter(([key, , meta]) => bindable.has(key) && ['number', 'counter'].includes(meta?.type) && !meta.list) }))];
            const directHtml = renderDirectSetItemPicker(status, 'number');
            const listHtml = groups.map(group => {
                const items = group.items.filter(([key, label, meta]) => !query || matches(query, `${group.label} ${key} ${label} ${meta.preview ?? ''} ${meta.search || ''}`));
                return items.length ? `<h4>${esc(group.label)}</h4>` + items.map(([key, label, meta]) =>
                    `<button type="button" data-token="${esc(key)}"><span>${esc(label)}</span><code>{{${esc(key)}}}</code><span class="preview">${esc(meta.preview === '' ? meta.state || 'Empty' : meta.preview)}</span></button>`
                ).join('') : '';
            }).join('');
            dialog.querySelector('#sp-list').innerHTML = (directHtml + listHtml)
                || '<p class="hint">No Number variables match. Create one in <a href="/tools/placeholders.html#variables" target="_blank" rel="noopener">Variables</a>.</p>';
            return;
        }

        if (colorMode) {
            renderColorModBar();
            renderColorListOnly();
            return;
        }

        const format = imageMode ? '' : dialog.querySelector('#sp-format').value.trim();
        dialog.querySelector('#sp-format-presets').innerHTML = [...shared.FORMAT_PRESETS, ...shared.LIST_FORMAT_PRESETS].map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
        let groups = shared.variableGroups(status);
        if (options.isChatbot) {
            table['user'] = 'Alice';
            table['target'] = 'Bob';
            table['args'] = 'tea coffee';
            table['arg.1'] = 'tea';
            table['arg.2'] = 'coffee';
            table['viewers'] = '42';
            table['random 1 6'] = '4';
            table['choice Option A|Option B'] = 'Option A';
            groups = [
                {
                    label: 'Chat Bot Arguments & Helpers',
                    items: [
                        ['user', 'Chatter name who typed command'],
                        ['target', 'Target user from args (@Bob -> Bob)'],
                        ['args', 'All arguments after command'],
                        ['arg.1', 'First argument word (e.g. tea)'],
                        ['arg.2', 'Second argument word (e.g. coffee)'],
                        ['viewers', 'Viewer count of incoming raid in shoutouts'],
                        ['random 1 6', 'Random integer / dice roll (min max)'],
                        ['choice Option A|Option B', 'Pick one random choice (pipe-separated)']
                    ]
                },
                ...groups
            ];
        }
        if (options.extraGroups?.length) {
            Object.assign(table, options.extraValues || {});
            groups = [...options.extraGroups, ...groups];
        }
        if (imageMode) groups = groups.map(group => ({ ...group, items: group.items.filter(([, , meta]) => meta?.type === 'image' && !meta.list) }));
        const html = groups.map(group => {
            const items = group.items.filter(([key, label, meta]) => !query || matches(query, `${group.label} ${key} ${label} ${meta?.search || ''} ${meta?.preview ?? table[key] ?? ''}`));
            if (!items.length) return '';
            return `<h4>${esc(group.label)}</h4>` + items.map(([key, label, meta]) => {
                const listed = !imageMode && (meta?.list || shared.isListKey(key, table));
                if (!imageMode && meta?.donorRange) {
                    const st = getDonorRangeState(key, meta);
                    const rangeFmt = buildDonorRangeFormat(st, meta.donorField);
                    const effFmt = rangeFmt || (format && (listed ? shared.isListFormat(format) : false) ? format : '');
                    const token = effFmt ? `${key}|${effFmt}` : key;
                    const resolvedVal = effFmt ? shared.applyFormat(key, table[key], effFmt, Date.now(), table) : table[key];
                    const previewStr = resolvedVal === undefined || resolvedVal === null || resolvedVal === '' ? 'No donors in range' : String(resolvedVal);
                    const countFmt = st.days === 'custom'
                        ? `days:${Math.max(0, Math.min(3650, Math.floor(Number(st.customDays) || 0)))}`
                        : (st.days !== 'default' ? `days:${st.days}` : '');
                    const countKey = key.replace(/\.(names|text|count)$/, '.count');
                    const rangeCount = countFmt ? shared.applyFormat(countKey, table[countKey], countFmt, Date.now(), table) : table[countKey];
                    const defDays = Number(meta.donorDefaultDays) || 0;
                    const rangePresets = [
                        ['default', defDays > 0 ? `Default (${defDays}d)` : 'Default (All)'],
                        ['1', 'Today (1d)'],
                        ['3', '3 days'],
                        ['7', '7 days'],
                        ['14', '14 days'],
                        ['30', '30 days'],
                        ['0', 'All time']
                    ];
                    const rangeLabel = st.days === 'default'
                        ? (defDays > 0 ? `Default (${defDays} calendar days)` : 'Default (All time)')
                        : st.days === '0' || (st.days === 'custom' && Number(st.customDays) === 0)
                            ? 'All time'
                            : `${st.days === 'custom' ? Math.max(0, Math.floor(Number(st.customDays) || 0)) : st.days} calendar day${Number(st.days === 'custom' ? st.customDays : st.days) === 1 ? '' : 's'}`;
                    const donorChooser = `<div class="sp-donor-range" data-sp-donor-box="${esc(key)}">
                        <div class="sp-donor-range-row">
                            <span class="sp-donor-range-label">Day range</span>
                            <div class="sp-donor-range-chips">${rangePresets.map(([val, lbl]) => `<button type="button" class="chip${st.days === val ? ' is-active' : ''}" data-sp-donor-key="${esc(key)}" data-sp-donor-days="${esc(val)}" aria-pressed="${st.days === val}">${esc(lbl)}</button>`).join('')}</div>
                            <label class="sp-donor-custom"><span>Days</span><input type="number" min="0" max="3650" step="1" value="${esc(st.customDays)}" data-sp-donor-custom="${esc(key)}" aria-label="Custom calendar days (0 = all time)"></label>
                        </div>
                        <div class="sp-donor-range-foot">
                            ${(meta.donorField === 'names' || meta.donorField === 'text') ? `<label class="sp-donor-fmt"><span>Format</span><select data-sp-donor-fmt="${esc(key)}">
                                <option value=""${st.listFmt === '' ? ' selected' : ''}>${meta.donorField === 'text' ? 'Default (one per line)' : 'Default (comma)'}</option>
                                <option value="lines"${st.listFmt === 'lines' ? ' selected' : ''}>One per line</option>
                                <option value="bullets"${st.listFmt === 'bullets' ? ' selected' : ''}>Bullets</option>
                                <option value="numbered"${st.listFmt === 'numbered' ? ' selected' : ''}>Numbered</option>
                                <option value="sep:\\s•\\s"${st.listFmt === 'sep:\\s•\\s' ? ' selected' : ''}>Separated by •</option>
                            </select></label>` : ''}
                            <span class="sp-donor-meta">${esc(rangeLabel)} · ${esc(meta.donorTimezone || 'UTC')} · ${esc(rangeCount ?? 0)} unique</span>
                            <button type="button" class="chip sp-donor-insert" data-token="${esc(token)}">Insert</button>
                        </div>
                    </div>`;
                    return `<button type="button" data-token="${esc(token)}"><span>${esc(label)}</span><code>{{${esc(token)}}}</code><span class="preview">${esc(previewStr)}</span></button>${donorChooser}`;
                }
                const dated = format && (listed ? shared.isListFormat(format) : (shared.isDateKey(key) || ['date', 'datetime'].includes(meta?.type)) && !shared.isListFormat(format));
                const value = dated ? shared.applyFormat(key, table[key], format, Date.now(), table) : table[key];
                const preview = value === undefined || value === null || value === '' ? meta?.state || 'Empty' : String(value);
                const token = dated ? `${key}|${format}` : key;
                const numeric = !listed && ((status.customVars || []).find(v => `var.${variableKey(v)}` === key && ['number', 'counter'].includes(v.type)) || (['number', 'counter'].includes(meta?.type) ? meta : null));
                const numberOptions = numeric ? `<details class="sp-number-format"><summary>Number formatting</summary><div class="sp-number-fields">
                    <label>Decimal places<select name="digits">${Array.from({ length: 13 }, (_, i) => `<option value="${i}"${i === (numeric.precision ?? 0) ? ' selected' : ''}>${i}</option>`).join('')}</select></label>
                    <label>Separators<select name="separator"><option value="comma">1,234.56</option><option value="period">1.234,56</option><option value="space">1 234.56</option><option value="none">1234.56</option></select></label>
                    <label>Prefix<input name="prefix" maxlength="60" placeholder="e.g. $"></label><label>Suffix<input name="suffix" maxlength="60" placeholder="e.g.  points"></label>
                    <button type="button" data-number-key="${esc(key)}">Insert formatted number</button></div></details>` : '';
                const chips = listed ? `<div class="chips">${[['', 'Comma'], ['lines', 'Lines'], ['bullets', 'Bullets'], ['numbered', 'Numbered'], ['3', 'First 3']].map(([f, name]) => `<button type="button" class="chip" data-token="${esc(f ? `${key}|${f}` : key)}">${name}</button>`).join('')}<span class="sep"><input type="text" class="sep-input" placeholder="custom separator, e.g. / " spellcheck="false" aria-label="Custom separator"><button type="button" class="chip" data-sep-key="${esc(key)}">Insert</button></span></div>` : '';
                return `<button type="button" data-token="${esc(token)}"><span>${esc(label)}</span><code>{{${esc(token)}}}</code><span class="preview">${esc(preview)}</span></button>${chips}${numberOptions}`;
            }).join('');
        }).join('');
        const directHtml = renderDirectSetItemPicker(status, imageMode ? 'image' : '');
        dialog.querySelector('#sp-list').innerHTML = (directHtml + html) || (imageMode ? '<p class="hint">No image placeholders match. Create an Image variable or an Image field in a variable set.</p>' : '<p class="hint">No placeholders match.</p>');
    }

    // Late data must not discard formatting the user is already entering.
    function refresh() {
        const list = dialog.querySelector('#sp-list');
        const inputs = box => [...box.querySelectorAll('input, select')];
        const formats = new Map([...list.querySelectorAll('.sp-number-format[open]')].map(box => [box.querySelector('[data-number-key]').dataset.numberKey, inputs(box).map(field => field.value)]));
        const separators = new Map([...list.querySelectorAll('.sep')].map(box => [box.querySelector('[data-sep-key]').dataset.sepKey, box.querySelector('.sep-input').value]));
        const active = list.contains(document.activeElement) ? document.activeElement : null;
        const activeBox = active?.closest('.sp-number-format, .sep');
        const activeKey = activeBox?.querySelector('[data-number-key], [data-sep-key]');
        const activeIndex = activeBox ? inputs(activeBox).indexOf(active) : -1;
        const scroll = list.scrollTop;
        render();
        for (const button of list.querySelectorAll('[data-number-key], [data-sep-key]')) {
            const box = button.closest('.sp-number-format, .sep');
            const key = button.dataset.numberKey ?? button.dataset.sepKey;
            const numeric = button.dataset.numberKey !== undefined;
            if (numeric && formats.has(key)) {
                box.open = true;
                inputs(box).forEach((field, index) => { field.value = formats.get(key)[index]; });
            } else if (!numeric && separators.has(key)) box.querySelector('.sep-input').value = separators.get(key);
            if (activeIndex >= 0 && numeric === (activeKey.dataset.numberKey !== undefined) && key === (activeKey.dataset.numberKey ?? activeKey.dataset.sepKey)) inputs(box)[activeIndex]?.focus();
        }
        list.scrollTop = scroll;
    }

    function open(opts) {
        options = opts || {};
        if (!dialog) build();
        const isColor = options.filter === 'color';
        const isImage = options.filter === 'image';
        if (isColor) {
            resetColorModState();
            colorModState.tuneOpen = false;
        }
        dialog.classList.toggle('is-color-mode', isColor || isImage || options.filter === 'number');
        dialog.classList.toggle('is-color-filter', isColor);
        dialog.querySelector('#sp-title').textContent = options.title || (isImage ? 'Insert image placeholder' : isColor ? 'Bind color variable' : 'Insert placeholder');
        dialog.querySelector('#sp-subtitle').textContent = options.subtitle || (isImage ? 'Choose artwork, an Image variable, or an Image field from a variable set.' : isColor ? 'Click a color variable or member color field to bind it dynamically.' : 'Live values update as data changes. Click one to insert it at your cursor.');
        dialog.querySelector('#sp-search').placeholder = isImage ? 'Search image variables, artwork or image fields...' : options.filter === 'number' ? 'Search Number variables or groups...' : isColor ? 'Search color variables or member fields…' : 'Search timers, clock, events, goals…';
        dialog.querySelector('#sp-search').value = '';
        render();
        dialog.showModal();
        dialog.querySelector('#sp-search').focus();
        const requestOptions = options;
        const status = options.getStatus() || {};
        if (status.modules?.variableSets !== false && !Array.isArray(status.variableSets)) {
            fetch('/api/variables', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
                if (!data || requestOptions !== options || !dialog.open) return;
                const current = options.getStatus();
                if (!current || current.modules?.variableSets === false) return;
                if (typeof data.variableSetsEnabled === 'boolean') current.modules = { ...current.modules, variableSets: data.variableSetsEnabled };
                current.variableSets = data.variableSetsEnabled === false ? [] : Array.isArray(data.sets) ? data.sets : [];
                refresh();
            }).catch(() => {});
        }
        if (!isColor && !isImage && options.filter !== 'number' && !status.communityLists) {
            fetch('/api/community/lists', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
                if (!data?.lists || requestOptions !== options || !dialog.open) return;
                const current = options.getStatus();
                if (!current) return;
                current.communityLists = { ...(current.communityLists || {}), ...data.lists };
                refresh();
            }).catch(() => {});
        }
    }

    // Inserts {{token}} at the cursor of a text field and fires an input event so listeners pick it up.
    function insertInto(field, token) {
        field.setRangeText(`{{${token}}}`, field.selectionStart, field.selectionEnd, 'end');
        const cursor = field.selectionStart;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        queueMicrotask(() => {
            if (!field.isConnected) return;
            field.focus();
            field.setSelectionRange(cursor, cursor);
        });
    }

    root.PlaceholderPicker = { open, insertInto };
})(window);
