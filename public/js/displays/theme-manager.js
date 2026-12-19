'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const SYSTEM_FONTS = [
    ['sans-serif', 'System Sans-Serif'],
    ['Arial, sans-serif', 'Arial'],
    ['Georgia, serif', 'Georgia'],
    ['Impact, sans-serif', 'Impact'],
    ['monospace', 'Monospace']
];

const DEFAULT_THEME = {
    id: '',
    name: 'Broadcast Theme',
    description: '',
    fontFamily: "'Inter', sans-serif",
    fontWeight: '700',
    bgMode: 'solid',
    background: '#0f172ae6',
    bgGradientTo: '#1e1b4be6',
    bgGradientType: 'linear',
    bgGradientAngle: 135,
    bgGradientAnimate: false,
    surface: '#182338cc',
    color: '#f8fafc',
    mutedColor: '#94a3b8',
    accent: '#38bdf8',
    accentSecondary: '#818cf8',
    borderColor: '#ffffff24',
    borderWidth: 1,
    borderStyle: 'solid',
    borderGlow: false,
    borderAnimation: 'none',
    radius: 12,
    shadow: 'soft',
    blur: 10
};

function getStandardFontGroups(currentFont) {
    const shared = window.OverlayShared || {};
    const uploadedRaw = typeof shared.assetFonts === 'function' ? shared.assetFonts() : (Array.isArray(shared.assetFonts) ? shared.assetFonts : []);
    const uploaded = uploadedRaw.map(f => {
        const fam = typeof f === 'string' ? f : (f?.family || f?.name || '');
        return fam ? [`'${fam}', sans-serif`, fam] : null;
    }).filter(Boolean);
    const google = (Array.isArray(shared.GOOGLE_FONTS) ? shared.GOOGLE_FONTS : [])
        .map(name => [`'${name}', sans-serif`, name]);
    const allKnown = new Set([...uploaded, ...google, ...SYSTEM_FONTS].map(([v]) => v));
    const custom = currentFont && !allKnown.has(currentFont) ? [[currentFont, currentFont]] : [];
    return { custom, uploaded, google, system: SYSTEM_FONTS };
}

function getBorderStyles() {
    const raw = window.OverlayShared?.BORDER_STYLES;
    if (Array.isArray(raw) && raw.length) {
        return raw.map(item => (typeof item === 'string' ? [item, item] : [item.id, item.label || item.name || item.id]));
    }
    return [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['double', 'Double'], ['neon-tube', 'Neon Tube'], ['chamfer', 'Chamfer']];
}

function getBorderAnims() {
    const raw = window.OverlayShared?.BORDER_ANIM_TYPES;
    if (Array.isArray(raw) && raw.length) {
        return raw.map(item => (typeof item === 'string' ? [item, item] : [item.id, item.label || item.name || item.id]));
    }
    return [['none', 'None'], ['pulse', 'Pulse'], ['rainbow', 'Rainbow'], ['shimmer', 'Shimmer'], ['neon-flicker', 'Neon Flicker']];
}

function colorRow(label, field, value, { allowVar = true } = {}) {
    const clean = String(value || '#000000').trim();
    const hex6 = /^#[a-f0-9]{6}/i.test(clean) ? clean.slice(0, 7) : '#38bdf8';
    return `
        <label class="field-label">
            <span>${esc(label)}</span>
            <div class="color-row">
                <input type="color" data-theme-color-pick="${esc(field)}" value="${esc(hex6)}">
                <input type="text" class="input" data-theme-field="${esc(field)}" value="${esc(clean)}" placeholder="#RRGGBBAA">
                ${allowVar ? `<button type="button" class="btn btn-secondary btn-sm" data-theme-pick-color="${esc(field)}" title="Bind to a Color Variable">Var</button>` : ''}
            </div>
        </label>
    `;
}

function renderSwatchPreview(t) {
    const bg = t.bgMode === 'gradient'
        ? (t.bgGradientType === 'radial'
            ? `radial-gradient(circle, ${t.background}, ${t.bgGradientTo})`
            : t.bgGradientType === 'conic'
                ? `conic-gradient(from ${Number(t.bgGradientAngle) || 0}deg, ${t.background}, ${t.bgGradientTo}, ${t.background})`
                : `linear-gradient(${Number(t.bgGradientAngle) || 135}deg, ${t.background}, ${t.bgGradientTo})`)
        : t.background;
    const cssBorderStyle = ['solid', 'dashed', 'dotted', 'double', 'groove', 'ridge'].includes(t.borderStyle) ? t.borderStyle : 'solid';
    const glow = t.borderGlow ? `0 0 18px ${String(t.accent || '#38bdf8').slice(0, 7)}66` : '';
    const baseShadow = t.shadow === 'none' ? '' : t.shadow === 'crisp' ? '0 5px 0 rgba(0,0,0,0.45)' : '0 8px 20px rgba(0,0,0,0.35)';
    const boxShadow = [glow, baseShadow].filter(Boolean).join(', ') || 'none';
    return `
        <div class="dl-theme-preview" style="background:${esc(bg)};color:${esc(t.color)};border:${Number(t.borderWidth) || 0}px ${cssBorderStyle} ${esc(t.borderColor)};border-radius:${Number(t.radius) || 0}px;font-family:${esc(t.fontFamily)};box-shadow:${esc(boxShadow)};">
            <div class="dl-theme-preview-head">
                <span style="font-weight:${esc(t.fontWeight)};">${esc(t.name || 'Broadcast Display')}</span>
                <span class="dl-theme-preview-pill" style="background:${esc(t.accent)};color:#090d16;">LIVE</span>
            </div>
            <div class="dl-theme-preview-card" style="background:${esc(t.surface)};border-radius:${Math.max(4, (Number(t.radius) || 8) - 4)}px;border:1px solid ${esc(t.borderColor)};">
                <span style="font-weight:600;">Primary Value</span>
                <span style="color:${esc(t.mutedColor)};font-size:.75rem;">${esc(t.borderStyle)}${t.borderAnimation && t.borderAnimation !== 'none' ? ` · ${esc(t.borderAnimation)}` : ''}${t.bgMode === 'gradient' ? ' · Gradient' : ''}</span>
            </div>
            <div class="dl-theme-preview-bar" style="background:${esc(t.surface)};">
                <div style="width:68%;height:100%;background:linear-gradient(90deg, ${esc(t.accent)}, ${esc(t.accentSecondary)});border-radius:999px;"></div>
            </div>
        </div>
    `;
}

export function createThemeManager({
    getThemes,
    getDefaultThemeId,
    getDisplays,
    request,
    styledConfirm,
    pickColor = null,
    pickFont = null,
    onThemesChanged
}) {
    let modalEl = null;
    let activeThemeDraft = null;
    let modalError = '';

    function close() {
        if (modalEl) {
            modalEl.remove();
            modalEl = null;
        }
        activeThemeDraft = null;
        modalError = '';
    }

    function renderModal() {
        if (!modalEl) return;
        const themes = getThemes() || [];
        const defaultId = getDefaultThemeId() || '';
        const displays = getDisplays() || [];
        const countLinked = id => displays.filter(d => d.themeId === id).length;

        const listHtml = themes.length
            ? themes.map(t => {
                const isDef = t.id === defaultId;
                const linked = countLinked(t.id);
                const isSelected = activeThemeDraft?.id === t.id;
                return `
                    <div class="dl-theme-row${isSelected ? ' is-active' : ''}" data-theme-select="${esc(t.id)}">
                        <div class="dl-theme-swatches">
                            <span style="background:${esc(t.background)};"></span>
                            <span style="background:${esc(t.bgMode === 'gradient' ? t.bgGradientTo : t.surface)};"></span>
                            <span style="background:${esc(t.accent)};"></span>
                            <span style="background:${esc(t.accentSecondary)};"></span>
                        </div>
                        <div class="dl-theme-row-meta">
                            <strong>${esc(t.name)}</strong>
                            <span>${linked} linked${isDef ? ' · Default' : ''}</span>
                        </div>
                    </div>
                `;
            }).join('')
            : '<div class="muted" style="font-size:.82rem;padding:.5rem;">No shared themes yet. Create one to share colors, fonts, borders, and gradients across all Display Library items.</div>';

        const d = activeThemeDraft;
        const isExisting = Boolean(d && d.id && themes.some(t => t.id === d.id));
        const isDef = Boolean(d && d.id && d.id === defaultId);
        const fontGroups = d ? getStandardFontGroups(d.fontFamily) : null;
        const borderStyles = getBorderStyles();
        const borderAnims = getBorderAnims();

        const fontSelectHtml = d ? `
            <div style="display:flex;gap:6px;">
                <select class="input" data-theme-field="fontFamily" style="flex:1;">
                    ${fontGroups.custom.length ? `<optgroup label="Current / Bound">${fontGroups.custom.map(([v, l]) => `<option value="${esc(v)}" selected>${esc(l)}</option>`).join('')}</optgroup>` : ''}
                    ${fontGroups.uploaded.length ? `<optgroup label="Uploaded Custom Fonts">${fontGroups.uploaded.map(([v, l]) => `<option value="${esc(v)}"${d.fontFamily === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>` : ''}
                    <optgroup label="Google Fonts">${fontGroups.google.map(([v, l]) => `<option value="${esc(v)}"${d.fontFamily === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
                    <optgroup label="System Fonts">${fontGroups.system.map(([v, l]) => `<option value="${esc(v)}"${d.fontFamily === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
                </select>
                ${pickFont ? '<button type="button" class="btn btn-secondary btn-sm" data-theme-pick-font="1" title="Bind to a Font Variable">Var</button>' : ''}
            </div>
        ` : '';

        const editorHtml = d ? `
            <div class="dl-theme-editor">
                ${modalError ? `<div class="dl-theme-error">${esc(modalError)}</div>` : ''}
                ${renderSwatchPreview(d)}
                <div class="inspector-section">
                    <div class="micro-head">Identity &amp; Typography</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label">
                            <span>Theme Name</span>
                            <input type="text" class="input" data-theme-field="name" value="${esc(d.name)}" maxlength="80" placeholder="e.g. Main Brand">
                        </label>
                        <label class="field-label">
                            <span>Font Weight</span>
                            <select class="input" data-theme-field="fontWeight">
                                ${['400', '500', '600', '700', '800', '900'].map(w => `<option value="${w}"${String(d.fontWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field-label" style="grid-column:1 / -1;">
                            <span>Font Family</span>
                            ${fontSelectHtml}
                        </label>
                    </div>
                </div>

                <div class="inspector-section">
                    <div class="micro-head">Background &amp; Surfaces</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label">
                            <span>Background Mode</span>
                            <select class="input" data-theme-field="bgMode">
                                <option value="solid"${d.bgMode !== 'gradient' ? ' selected' : ''}>Solid Color</option>
                                <option value="gradient"${d.bgMode === 'gradient' ? ' selected' : ''}>Gradient</option>
                            </select>
                        </label>
                        <label class="field-label">
                            <span>Backdrop Blur (px)</span>
                            <input type="number" class="input" data-theme-field="blur" min="0" max="32" value="${Number(d.blur) || 0}">
                        </label>
                        ${colorRow(d.bgMode === 'gradient' ? 'Gradient Start' : 'Background', 'background', d.background, { allowVar: Boolean(pickColor) })}
                        ${d.bgMode === 'gradient' ? colorRow('Gradient End', 'bgGradientTo', d.bgGradientTo, { allowVar: Boolean(pickColor) }) : colorRow('Surface / Item Fill', 'surface', d.surface, { allowVar: Boolean(pickColor) })}
                        ${d.bgMode === 'gradient' ? `
                            ${colorRow('Surface / Item Fill', 'surface', d.surface, { allowVar: Boolean(pickColor) })}
                            <label class="field-label">
                                <span>Gradient Type</span>
                                <select class="input" data-theme-field="bgGradientType">
                                    <option value="linear"${d.bgGradientType === 'linear' ? ' selected' : ''}>Linear</option>
                                    <option value="radial"${d.bgGradientType === 'radial' ? ' selected' : ''}>Radial</option>
                                    <option value="conic"${d.bgGradientType === 'conic' ? ' selected' : ''}>Conic</option>
                                </select>
                            </label>
                            <label class="field-label">
                                <span>Gradient Angle (${Number(d.bgGradientAngle) || 0}°)</span>
                                <input type="range" data-theme-field="bgGradientAngle" min="0" max="360" step="5" value="${Number(d.bgGradientAngle) || 135}">
                            </label>
                            <label class="check-row" style="align-self:end;padding-bottom:6px;">
                                <input type="checkbox" data-theme-bool="bgGradientAnimate" ${d.bgGradientAnimate ? 'checked' : ''}>
                                <span>Animate Gradient</span>
                            </label>
                        ` : ''}
                    </div>
                </div>

                <div class="inspector-section">
                    <div class="micro-head">Text &amp; Accent Palette</div>
                    <div class="dl-theme-form-grid">
                        ${colorRow('Primary Text', 'color', d.color, { allowVar: Boolean(pickColor) })}
                        ${colorRow('Muted / Secondary Text', 'mutedColor', d.mutedColor, { allowVar: Boolean(pickColor) })}
                        ${colorRow('Primary Accent', 'accent', d.accent, { allowVar: Boolean(pickColor) })}
                        ${colorRow('Secondary Accent', 'accentSecondary', d.accentSecondary, { allowVar: Boolean(pickColor) })}
                    </div>
                </div>

                <div class="inspector-section">
                    <div class="micro-head">Border, Animation &amp; Shadow</div>
                    <div class="dl-theme-form-grid">
                        <label class="field-label">
                            <span>Border Style</span>
                            <select class="input" data-theme-field="borderStyle">
                                ${borderStyles.map(([val, lbl]) => `<option value="${esc(val)}"${d.borderStyle === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field-label">
                            <span>Border Animation</span>
                            <select class="input" data-theme-field="borderAnimation">
                                ${borderAnims.map(([val, lbl]) => `<option value="${esc(val)}"${d.borderAnimation === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                            </select>
                        </label>
                        ${colorRow('Border Color', 'borderColor', d.borderColor, { allowVar: Boolean(pickColor) })}
                        <label class="field-label">
                            <span>Border Width (px)</span>
                            <input type="number" class="input" data-theme-field="borderWidth" min="0" max="12" value="${Number(d.borderWidth) || 0}">
                        </label>
                        <label class="field-label">
                            <span>Corner Radius (px)</span>
                            <input type="number" class="input" data-theme-field="radius" min="0" max="48" value="${Number(d.radius) || 0}">
                        </label>
                        <label class="field-label">
                            <span>Card Shadow</span>
                            <select class="input" data-theme-field="shadow">
                                ${[['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['glow', 'Accent Glow']].map(([val, lbl]) => `<option value="${val}"${d.shadow === val ? ' selected' : ''}>${lbl}</option>`).join('')}
                            </select>
                        </label>
                        <label class="check-row" style="grid-column:1 / -1;">
                            <input type="checkbox" data-theme-bool="borderGlow" ${d.borderGlow ? 'checked' : ''}>
                            <span>Enable Border Glow (uses Primary Accent)</span>
                        </label>
                    </div>
                </div>

                <div class="dl-theme-editor-foot">
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        ${isExisting ? `<button type="button" class="btn btn-secondary btn-sm" data-theme-act="set-default">${isDef ? 'Clear Default' : 'Set as Default for New Displays'}</button>` : ''}
                        ${isExisting ? '<button type="button" class="btn btn-secondary btn-sm" data-theme-act="duplicate">Duplicate</button>' : ''}
                        ${isExisting ? '<button type="button" class="btn btn-danger btn-sm" data-theme-act="delete">Delete</button>' : ''}
                    </div>
                    <button type="button" class="btn btn-primary btn-sm" data-theme-act="save">Save Theme</button>
                </div>
            </div>
        ` : '<div class="muted" style="padding:1rem;font-size:.85rem;">Select a theme on the left or click <strong>+ New Theme</strong> to create one.</div>';

        modalEl.querySelector('.dl-theme-modal-body').innerHTML = `
            <div class="dl-theme-modal-grid">
                <div class="dl-theme-sidebar">
                    <button type="button" class="btn btn-primary btn-sm" data-theme-act="new" style="width:100%;">+ New Theme</button>
                    <div class="dl-theme-list">${listHtml}</div>
                </div>
                <div class="dl-theme-main">${editorHtml}</div>
            </div>
        `;
    }

    function open(selectThemeId = '') {
        close();
        window.OverlayShared?.loadAssetFonts?.();
        const themes = getThemes() || [];
        const initial = (selectThemeId && themes.find(t => t.id === selectThemeId))
            || themes[0]
            || { ...DEFAULT_THEME };
        activeThemeDraft = { ...DEFAULT_THEME, ...JSON.parse(JSON.stringify(initial)) };
        modalError = '';

        modalEl = document.createElement('div');
        modalEl.className = 'dl-theme-backdrop';
        modalEl.innerHTML = `
            <div class="dl-theme-modal" role="dialog" aria-label="Shared Display Themes">
                <div class="dl-theme-modal-head">
                    <div>
                        <strong>Shared Display Themes</strong>
                        <span class="muted" style="display:block;font-size:.76rem;">Linked displays update live across all 11 Display Library types whenever you save a theme.</span>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" data-theme-close>Close</button>
                </div>
                <div class="dl-theme-modal-body"></div>
            </div>
        `;

        modalEl.addEventListener('click', async e => {
            if (e.target === modalEl || e.target.closest('[data-theme-close]')) {
                close();
                return;
            }
            const pickColorBtn = e.target.closest('[data-theme-pick-color]');
            if (pickColorBtn && pickColor && activeThemeDraft) {
                const field = pickColorBtn.dataset.themePickColor;
                pickColor({
                    onSelect: token => {
                        activeThemeDraft[field] = token;
                        renderModal();
                    }
                });
                return;
            }
            const pickFontBtn = e.target.closest('[data-theme-pick-font]');
            if (pickFontBtn && pickFont && activeThemeDraft) {
                pickFont({
                    onSelect: token => {
                        activeThemeDraft.fontFamily = token;
                        renderModal();
                    }
                });
                return;
            }
            const row = e.target.closest('[data-theme-select]');
            if (row) {
                const found = (getThemes() || []).find(t => t.id === row.dataset.themeSelect);
                if (found) {
                    activeThemeDraft = { ...DEFAULT_THEME, ...JSON.parse(JSON.stringify(found)) };
                    modalError = '';
                    renderModal();
                }
                return;
            }
            const actBtn = e.target.closest('[data-theme-act]');
            if (!actBtn) return;
            const act = actBtn.dataset.themeAct;
            modalError = '';
            if (act === 'new') {
                activeThemeDraft = { ...DEFAULT_THEME, name: `Theme ${(getThemes() || []).length + 1}` };
                renderModal();
                return;
            }
            if (act === 'duplicate' && activeThemeDraft) {
                activeThemeDraft = { ...JSON.parse(JSON.stringify(activeThemeDraft)), id: '', name: `${activeThemeDraft.name} Copy`.slice(0, 80) };
                renderModal();
                return;
            }
            if (act === 'save' && activeThemeDraft) {
                actBtn.disabled = true;
                try {
                    const res = await request('/api/variable-displays/themes', {
                        method: 'POST',
                        body: JSON.stringify(activeThemeDraft)
                    });
                    activeThemeDraft = { ...DEFAULT_THEME, ...JSON.parse(JSON.stringify(res.theme)) };
                    await onThemesChanged(res);
                    renderModal();
                } catch (err) {
                    modalError = err?.message || 'Could not save theme.';
                    renderModal();
                } finally {
                    actBtn.disabled = false;
                }
                return;
            }
            if (act === 'set-default' && activeThemeDraft?.id) {
                try {
                    const nextDefault = getDefaultThemeId() === activeThemeDraft.id ? '' : activeThemeDraft.id;
                    const res = await request('/api/variable-displays/themes/default', {
                        method: 'POST',
                        body: JSON.stringify({ themeId: nextDefault })
                    });
                    await onThemesChanged(res);
                    renderModal();
                } catch (err) {
                    modalError = err?.message || 'Could not update default theme.';
                    renderModal();
                }
                return;
            }
            if (act === 'delete' && activeThemeDraft?.id) {
                const ok = await styledConfirm(
                    'Delete Shared Theme',
                    `Delete "${activeThemeDraft.name}"? Linked displays will detach and keep their own settings.`,
                    { danger: true, confirmText: 'Delete Theme' }
                );
                if (!ok) return;
                try {
                    const res = await request(`/api/variable-displays/themes/${encodeURIComponent(activeThemeDraft.id)}`, { method: 'DELETE' });
                    await onThemesChanged(res);
                    const remaining = getThemes() || [];
                    activeThemeDraft = remaining[0] ? { ...DEFAULT_THEME, ...JSON.parse(JSON.stringify(remaining[0])) } : null;
                    renderModal();
                } catch (err) {
                    modalError = err?.message || 'Could not delete theme.';
                    renderModal();
                }
            }
        });

        modalEl.addEventListener('change', e => {
            if (!activeThemeDraft) return;
            const boolEl = e.target.closest('[data-theme-bool]');
            if (boolEl) {
                activeThemeDraft[boolEl.dataset.themeBool] = Boolean(boolEl.checked);
                renderModal();
                return;
            }
            const fieldEl = e.target.closest('[data-theme-field]');
            if (fieldEl && fieldEl.dataset.themeField === 'bgMode') {
                activeThemeDraft.bgMode = fieldEl.value;
                renderModal();
            }
        });

        modalEl.addEventListener('input', e => {
            if (!activeThemeDraft) return;
            const pick = e.target.closest('[data-theme-color-pick]');
            if (pick) {
                const field = pick.dataset.themeColorPick;
                const prev = String(activeThemeDraft[field] || '');
                const alpha = /^#[a-f0-9]{8}$/i.test(prev) ? prev.slice(7) : '';
                activeThemeDraft[field] = `${pick.value}${alpha}`;
                const textInput = modalEl.querySelector(`[data-theme-field="${field}"]`);
                if (textInput) textInput.value = activeThemeDraft[field];
                const previewEl = modalEl.querySelector('.dl-theme-preview');
                if (previewEl) previewEl.outerHTML = renderSwatchPreview(activeThemeDraft);
                return;
            }
            const fieldEl = e.target.closest('[data-theme-field]');
            if (!fieldEl || fieldEl.dataset.themeField === 'bgMode') return;
            const field = fieldEl.dataset.themeField;
            activeThemeDraft[field] = ['borderWidth', 'radius', 'blur', 'bgGradientAngle'].includes(field)
                ? Number(fieldEl.value)
                : fieldEl.value;
            if (field === 'fontFamily') window.OverlayShared?.loadGoogleFont?.(fieldEl.value);
            const previewEl = modalEl.querySelector('.dl-theme-preview');
            if (previewEl) previewEl.outerHTML = renderSwatchPreview(activeThemeDraft);
        });

        document.body.appendChild(modalEl);
        renderModal();
    }

    return { open, close };
}
