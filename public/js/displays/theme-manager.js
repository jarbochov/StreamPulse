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
    fontWeight: '400',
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
    borderColor: '#38bdf880',
    borderWidth: 2,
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

function buildBorderStyleOptionsHtml(selected) {
    const groups = window.OverlayShared?.BORDER_STYLE_GROUPS;
    if (Array.isArray(groups) && groups.length) {
        return groups.map(g => `<optgroup label="${esc(g.label)}">${(g.options || []).map(o => `<option value="${esc(o.id)}"${selected === o.id ? ' selected' : ''}>${esc(o.label || o.id)}</option>`).join('')}</optgroup>`).join('');
    }
    const raw = window.OverlayShared?.BORDER_STYLES || ['solid', 'dashed', 'dotted', 'double', 'neon-tube', 'chamfer'];
    return raw.map(item => {
        const val = typeof item === 'string' ? item : item.id;
        const lbl = typeof item === 'string' ? item : (item.label || item.name || item.id);
        return `<option value="${esc(val)}"${selected === val ? ' selected' : ''}>${esc(lbl)}</option>`;
    }).join('');
}

function buildBorderAnimOptionsHtml(selected) {
    const groups = window.OverlayShared?.BORDER_ANIMATION_GROUPS;
    if (Array.isArray(groups) && groups.length) {
        const noneOpt = `<option value="none"${(!selected || selected === 'none') ? ' selected' : ''}>None</option>`;
        return noneOpt + groups.map(g => `<optgroup label="${esc(g.label)}">${(g.options || []).map(o => `<option value="${esc(o.id)}"${selected === o.id ? ' selected' : ''}>${esc(o.label || o.id)}</option>`).join('')}</optgroup>`).join('');
    }
    const raw = window.OverlayShared?.BORDER_ANIM_TYPES || ['none', 'rotating', 'dual-beam', 'pulsing', 'rainbow'];
    return raw.map(item => {
        const val = typeof item === 'string' ? item : item.id;
        const lbl = typeof item === 'string' ? item : (item.label || item.name || item.id);
        return `<option value="${esc(val)}"${selected === val ? ' selected' : ''}>${esc(lbl)}</option>`;
    }).join('');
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
    return `
        <div class="dl-theme-preview" data-theme-preview="1">
            <div class="dl-theme-preview-head">
                <span data-tp-title></span>
                <span class="dl-theme-preview-pill" data-tp-pill style="color:#090d16;">LIVE</span>
            </div>
            <div class="dl-theme-preview-card" data-tp-card>
                <span style="font-weight:600;">Primary Value</span>
                <span data-tp-meta style="font-size:.75rem;"></span>
            </div>
            <div class="dl-theme-preview-bar" data-tp-bar-track>
                <div data-tp-bar-fill style="width:68%;height:100%;border-radius:999px;"></div>
            </div>
        </div>
    `;
}

function syncThemePreview(previewEl, t) {
    if (!previewEl || !t) return;
    const shared = window.OverlayShared || {};
    if (t.bgMode === 'transparent' || t.background === 'transparent') {
        previewEl.style.background = 'transparent';
        previewEl.style.backgroundSize = '';
        previewEl.style.animation = '';
    } else if (t.bgMode === 'gradient') {
        const gSpec = {
            enabled: true,
            type: t.bgGradientType || 'linear',
            angle: Number(t.bgGradientAngle ?? 135),
            from: t.background,
            to: t.bgGradientTo,
            animate: Boolean(t.bgGradientAnimate),
            speed: 6
        };
        if (typeof shared.gradientStyle === 'function') {
            const gs = shared.gradientStyle(gSpec);
            previewEl.style.background = gs.background || t.background;
            previewEl.style.backgroundSize = gs.backgroundSize || '';
            previewEl.style.animation = gs.animation || '';
        } else {
            previewEl.style.background = `linear-gradient(${gSpec.angle}deg, ${t.background}, ${t.bgGradientTo})`;
            previewEl.style.backgroundSize = '';
            previewEl.style.animation = '';
        }
    } else {
        previewEl.style.background = t.background;
        previewEl.style.backgroundSize = '';
        previewEl.style.animation = '';
    }
    previewEl.style.color = t.color;
    previewEl.style.fontFamily = t.fontFamily;
    previewEl.style.borderRadius = `${Number(t.radius) || 0}px`;
    const blur = Math.max(0, Math.min(32, Number(t.blur) || 0));
    previewEl.style.backdropFilter = blur ? `blur(${blur}px)` : '';
    previewEl.style.webkitBackdropFilter = blur ? `blur(${blur}px)` : '';

    const titleEl = previewEl.querySelector('[data-tp-title]');
    if (titleEl) {
        titleEl.textContent = t.name || 'Broadcast Display';
        titleEl.style.fontWeight = String(t.fontWeight || '700');
    }
    const pillEl = previewEl.querySelector('[data-tp-pill]');
    if (pillEl) pillEl.style.background = t.accent;
    const cardEl = previewEl.querySelector('[data-tp-card]');
    if (cardEl) {
        cardEl.style.background = t.surface;
        cardEl.style.borderRadius = `${Math.max(4, (Number(t.radius) || 8) - 4)}px`;
        cardEl.style.border = `1px solid ${t.borderColor}`;
    }
    const metaEl = previewEl.querySelector('[data-tp-meta]');
    if (metaEl) {
        metaEl.style.color = t.mutedColor;
        metaEl.textContent = `${t.borderStyle}${t.borderAnimation && t.borderAnimation !== 'none' ? ` · ${t.borderAnimation}` : ''}${t.bgMode === 'gradient' ? ' · Gradient' : ''}`;
    }
    const trackEl = previewEl.querySelector('[data-tp-bar-track]');
    if (trackEl) trackEl.style.background = t.surface;
    const fillEl = previewEl.querySelector('[data-tp-bar-fill]');
    if (fillEl) fillEl.style.background = `linear-gradient(90deg, ${t.accent}, ${t.accentSecondary})`;

    const bw = Math.max(0, Number(t.borderWidth) || 0);
    const radius = Math.max(0, Number(t.radius) || 0);
    const applyFx = () => {
        if (!previewEl.isConnected) return;
        const w = Math.max(120, previewEl.offsetWidth || 440);
        const h = Math.max(64, previewEl.offsetHeight || 130);
        if (typeof shared.applyBorderEffects === 'function') {
            shared.applyBorderEffects(previewEl, {
                borderWidth: bw,
                borderStyle: t.borderStyle || 'solid',
                borderColor: t.borderColor || '#38bdf8',
                borderRadius: radius,
                borderGlow: {
                    enabled: Boolean(t.borderGlow),
                    color: t.accent || '#38bdf8',
                    blur: 16,
                    neon: t.borderStyle === 'neon-tube',
                    inner: false
                },
                borderAnimation: {
                    type: t.borderAnimation || 'none',
                    speed: 4,
                    size: 35,
                    color2: t.accent || '#38bdf8',
                    color3: t.accentSecondary || '#818cf8',
                    mode: 'spotlight',
                    direction: 'cw'
                }
            }, { type: 'box', width: w, height: h });
        } else {
            previewEl.style.border = bw > 0 ? `${bw}px ${t.borderStyle || 'solid'} ${t.borderColor}` : 'none';
        }
        const baseShadow = t.shadow === 'none'
            ? ''
            : t.shadow === 'crisp'
                ? '0 5px 0 rgba(0,0,0,0.45)'
                : t.shadow === 'glow'
                    ? `0 0 22px ${String(t.accent || '#38bdf8').slice(0, 7)}66`
                    : '0 8px 20px rgba(0,0,0,0.35)';
        if (baseShadow) {
            const cur = previewEl.style.boxShadow;
            previewEl.style.boxShadow = cur && cur !== 'none' ? `${cur}, ${baseShadow}` : baseShadow;
        }
    };
    if (previewEl.offsetWidth > 0) {
        applyFx();
    } else {
        requestAnimationFrame(applyFx);
    }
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
    let activeThemeBaseline = null;
    let activeThemeIsNew = false;
    let draftSwitchPromptOpen = false;
    let modalError = '';

    function cloneTheme(theme) {
        return JSON.parse(JSON.stringify(theme));
    }

    function setActiveThemeDraft(theme, isNew = false) {
        activeThemeDraft = theme ? { ...DEFAULT_THEME, ...cloneTheme(theme) } : null;
        activeThemeIsNew = Boolean(isNew);
        activeThemeBaseline = activeThemeDraft && !activeThemeIsNew ? cloneTheme(activeThemeDraft) : null;
    }

    function isActiveThemeDirty() {
        return Boolean(activeThemeDraft && (
            activeThemeIsNew
            || JSON.stringify(activeThemeDraft) !== JSON.stringify(activeThemeBaseline)
        ));
    }

    async function confirmDraftSwitch(nextName) {
        if (!isActiveThemeDirty()) return true;
        if (draftSwitchPromptOpen) return false;
        const draftAtPrompt = activeThemeDraft;
        const snapshotAtPrompt = JSON.stringify(draftAtPrompt);
        draftSwitchPromptOpen = true;
        let discard = false;
        try {
            discard = Boolean(await styledConfirm(
                'Discard Unsaved Theme Changes?',
                `Discard unsaved changes to "${draftAtPrompt.name || 'this theme'}" and ${nextName}?`,
                { danger: true, confirmText: 'Discard Changes' }
            ));
        } finally {
            draftSwitchPromptOpen = false;
        }
        return discard
            && activeThemeDraft === draftAtPrompt
            && JSON.stringify(activeThemeDraft) === snapshotAtPrompt;
    }

    function close() {
        if (modalEl) {
            const preview = modalEl.querySelector('[data-theme-preview]');
            if (preview) window.OverlayShared?.cleanupNode?.(preview);
            modalEl.remove();
            modalEl = null;
        }
        activeThemeDraft = null;
        activeThemeBaseline = null;
        activeThemeIsNew = false;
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
                                <option value="transparent"${d.bgMode === 'transparent' ? ' selected' : ''}>Transparent (No Background)</option>
                                <option value="solid"${d.bgMode !== 'gradient' && d.bgMode !== 'transparent' ? ' selected' : ''}>Solid Color</option>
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
                                <span>Gradient Angle (<span data-theme-gradient-angle-readout>${Number(d.bgGradientAngle ?? 135)}°</span>)</span>
                                <input type="range" data-theme-field="bgGradientAngle" min="0" max="360" step="5" value="${Number(d.bgGradientAngle ?? 135)}">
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
                                ${buildBorderStyleOptionsHtml(d.borderStyle)}
                            </select>
                        </label>
                        <label class="field-label">
                            <span>Border Animation</span>
                            <select class="input" data-theme-field="borderAnimation">
                                ${buildBorderAnimOptionsHtml(d.borderAnimation)}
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

        const oldPreview = modalEl.querySelector('[data-theme-preview]');
        if (oldPreview) window.OverlayShared?.cleanupNode?.(oldPreview);
        modalEl.querySelector('.dl-theme-modal-body').innerHTML = `
            <div class="dl-theme-modal-grid">
                <div class="dl-theme-sidebar">
                    <button type="button" class="btn btn-primary btn-sm" data-theme-act="new" style="width:100%;">+ New Theme</button>
                    <div class="dl-theme-list">${listHtml}</div>
                </div>
                <div class="dl-theme-main">${editorHtml}</div>
            </div>
        `;
        if (d) {
            const previewEl = modalEl.querySelector('[data-theme-preview]');
            syncThemePreview(previewEl, d);
        }
    }

    function open(selectThemeId = '') {
        close();
        window.OverlayShared?.loadAssetFonts?.();
        const themes = getThemes() || [];
        const initial = (selectThemeId && themes.find(t => t.id === selectThemeId))
            || themes[0]
            || { ...DEFAULT_THEME };
        setActiveThemeDraft(initial);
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
                if (found && found.id !== activeThemeDraft?.id && await confirmDraftSwitch(`switch to "${found.name}"`)) {
                    setActiveThemeDraft(found);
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
                if (!await confirmDraftSwitch('start a new theme')) return;
                setActiveThemeDraft({ ...DEFAULT_THEME, name: `Theme ${(getThemes() || []).length + 1}` }, true);
                renderModal();
                return;
            }
            if (act === 'duplicate' && activeThemeDraft) {
                if (!await confirmDraftSwitch('create a duplicate')) return;
                setActiveThemeDraft({ ...cloneTheme(activeThemeDraft), id: '', name: `${activeThemeDraft.name} Copy`.slice(0, 80) }, true);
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
                    setActiveThemeDraft(res.theme);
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
                    setActiveThemeDraft(remaining[0] || null);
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
                const previewEl = modalEl.querySelector('[data-theme-preview]');
                if (previewEl) syncThemePreview(previewEl, activeThemeDraft);
                return;
            }
            const fieldEl = e.target.closest('[data-theme-field]');
            if (!fieldEl) return;
            const field = fieldEl.dataset.themeField;
            if (field === 'bgMode') {
                activeThemeDraft.bgMode = fieldEl.value;
                renderModal();
                return;
            }
            activeThemeDraft[field] = ['borderWidth', 'radius', 'blur', 'bgGradientAngle'].includes(field)
                ? Number(fieldEl.value)
                : fieldEl.value;
            if (field === 'bgGradientAngle') {
                const readout = modalEl.querySelector('[data-theme-gradient-angle-readout]');
                if (readout) readout.textContent = `${activeThemeDraft.bgGradientAngle}°`;
            }
            if (field === 'fontFamily') window.OverlayShared?.loadGoogleFont?.(fieldEl.value);
            const previewEl = modalEl.querySelector('[data-theme-preview]');
            if (previewEl) syncThemePreview(previewEl, activeThemeDraft);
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
                const previewEl = modalEl.querySelector('[data-theme-preview]');
                if (previewEl) syncThemePreview(previewEl, activeThemeDraft);
                return;
            }
            const fieldEl = e.target.closest('[data-theme-field]');
            if (!fieldEl || fieldEl.dataset.themeField === 'bgMode') return;
            const field = fieldEl.dataset.themeField;
            activeThemeDraft[field] = ['borderWidth', 'radius', 'blur', 'bgGradientAngle'].includes(field)
                ? Number(fieldEl.value)
                : fieldEl.value;
            if (field === 'bgGradientAngle') {
                const readout = modalEl.querySelector('[data-theme-gradient-angle-readout]');
                if (readout) readout.textContent = `${activeThemeDraft.bgGradientAngle}°`;
            }
            if (field === 'fontFamily') window.OverlayShared?.loadGoogleFont?.(fieldEl.value);
            const previewEl = modalEl.querySelector('[data-theme-preview]');
            if (previewEl) syncThemePreview(previewEl, activeThemeDraft);
        });

        document.body.appendChild(modalEl);
        renderModal();
    }

    return { open, close };
}
