'use strict';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const SYSTEM_FONTS = [
    ['sans-serif', 'System Sans-Serif'],
    ['Arial, sans-serif', 'Arial'],
    ['Georgia, serif', 'Georgia'],
    ['Impact, sans-serif', 'Impact'],
    ['monospace', 'Monospace']
];

export function buildFontOptionsHtml(currentFont) {
    const shared = window.OverlayShared || {};
    const uploadedRaw = typeof shared.assetFonts === 'function' ? shared.assetFonts() : (Array.isArray(shared.assetFonts) ? shared.assetFonts : []);
    const uploaded = uploadedRaw.map(f => {
        const fam = typeof f === 'string' ? f : (f?.family || f?.name || '');
        return fam ? [`'${fam}', sans-serif`, fam] : null;
    }).filter(Boolean);
    const google = (Array.isArray(shared.GOOGLE_FONTS) ? shared.GOOGLE_FONTS : [])
        .map(name => [`'${name}', sans-serif`, name]);
    const known = new Set([...uploaded, ...google, ...SYSTEM_FONTS].map(([v]) => v));
    const custom = currentFont && !known.has(currentFont) ? [[currentFont, currentFont]] : [];
    return `
        ${custom.length ? `<optgroup label="Current / Bound">${custom.map(([v, l]) => `<option value="${esc(v)}" selected>${esc(l)}</option>`).join('')}</optgroup>` : ''}
        ${uploaded.length ? `<optgroup label="Uploaded Custom Fonts">${uploaded.map(([v, l]) => `<option value="${esc(v)}"${currentFont === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Google Fonts">${google.map(([v, l]) => `<option value="${esc(v)}"${currentFont === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
        <optgroup label="System Fonts">${SYSTEM_FONTS.map(([v, l]) => `<option value="${esc(v)}"${currentFont === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
    `;
}

export function buildBorderStyleOptionsHtml(selected) {
    const groups = window.OverlayShared?.BORDER_STYLE_GROUPS;
    if (Array.isArray(groups) && groups.length) {
        return groups.map(g => `<optgroup label="${esc(g.label)}">${(g.options || []).map(o => `<option value="${esc(o.id)}"${selected === o.id ? ' selected' : ''}>${esc(o.label || o.id)}</option>`).join('')}</optgroup>`).join('');
    }
    return ['solid', 'dashed', 'dotted', 'double', 'neon-tube', 'chamfer'].map(v => `<option value="${v}"${selected === v ? ' selected' : ''}>${v}</option>`).join('');
}

export function buildBorderAnimOptionsHtml(selected) {
    const groups = window.OverlayShared?.BORDER_ANIMATION_GROUPS;
    if (Array.isArray(groups) && groups.length) {
        return `<option value="none"${(!selected || selected === 'none') ? ' selected' : ''}>None</option>`
            + groups.map(g => `<optgroup label="${esc(g.label)}">${(g.options || []).map(o => `<option value="${esc(o.id)}"${selected === o.id ? ' selected' : ''}>${esc(o.label || o.id)}</option>`).join('')}</optgroup>`).join('');
    }
    return ['none', 'rotating', 'dual-beam', 'pulsing', 'rainbow'].map(v => `<option value="${v}"${selected === v ? ' selected' : ''}>${v}</option>`).join('');
}

export function colorFieldHtml(label, key, value, { allowVar = true, allowTransparent = false, attr = 'data-bc-st' } = {}) {
    const clean = String(value || '#000000').trim();
    const hex6 = /^#[a-f0-9]{6}/i.test(clean) ? clean.slice(0, 7) : '#38bdf8';
    return `
        <label class="field-label">
            <span>${esc(label)}</span>
            <div class="color-row">
                <input type="color" data-bc-color-pick="${esc(key)}" data-bc-target-attr="${esc(attr)}" value="${esc(hex6)}">
                <input type="text" class="input" ${attr}="${esc(key)}" value="${esc(clean)}" placeholder="#RRGGBBAA or transparent">
                ${allowTransparent ? `<button type="button" class="btn btn-secondary btn-sm" data-bc-clear-color="${esc(key)}" title="Set transparent (no fill)">None</button>` : ''}
                ${allowVar ? `<button type="button" class="btn btn-secondary btn-sm" data-bc-var-color="${esc(key)}" data-bc-target-attr="${esc(attr)}" title="Bind to a Color Variable">Var</button>` : ''}
            </div>
        </label>`;
}

export function renderCommonAppearanceHtml(st = {}, presets = {}, { allowVarColor = true, allowVarFont = true } = {}) {
    const presetEntries = Object.entries(presets || {});
    const animType = typeof st.borderAnimation === 'string' ? st.borderAnimation : (st.borderAnimation?.type || 'none');
    const glowOn = typeof st.borderGlow === 'boolean' ? st.borderGlow : Boolean(st.borderGlow?.enabled);
    const isGrad = st.bgMode === 'gradient';
    const isTrans = st.bgMode === 'transparent';
    return `
        ${presetEntries.length ? `
            <div class="inspector-section">
                <div class="micro-head">Broadcast Presets</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${presetEntries.map(([id, p]) => `<button type="button" class="btn btn-secondary btn-sm" data-bc-preset="${esc(id)}">${esc(p.label || id)}</button>`).join('')}
                </div>
            </div>
        ` : ''}
        <div class="inspector-section">
            <div class="micro-head">Typography</div>
            <div class="dl-theme-form-grid">
                <label class="field-label" style="grid-column:1 / -1;">
                    <span>Font Family</span>
                    <div style="display:flex;gap:6px;">
                        <select class="input" data-bc-st="fontFamily" style="flex:1;">${buildFontOptionsHtml(st.fontFamily)}</select>
                        ${allowVarFont ? '<button type="button" class="btn btn-secondary btn-sm" data-bc-var-font="1" title="Bind to a Font Variable">Var</button>' : ''}
                    </div>
                </label>
                <label class="field-label">
                    <span>Font Weight</span>
                    <select class="input" data-bc-st="fontWeight">
                        ${['400', '500', '600', '700', '800', '900'].map(w => `<option value="${w}"${String(st.fontWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                    </select>
                </label>
                <label class="field-label">
                    <span>Text Shadow</span>
                    <select class="input" data-bc-st="textShadow">
                        ${[['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp (Broadcast)'], ['strong', 'Strong Outline']].map(([v, l]) => `<option value="${v}"${(st.textShadow || 'none') === v ? ' selected' : ''}>${l}</option>`).join('')}
                    </select>
                </label>
                <label class="field-label">
                    <span>Padding (px)</span>
                    <input type="number" class="input" data-bc-st-num="padding" min="0" max="48" value="${Number(st.padding) || 0}">
                </label>
            </div>
        </div>
        <div class="inspector-section">
            <div class="micro-head">Background &amp; Colors</div>
            <div class="dl-theme-form-grid">
                <label class="field-label">
                    <span>Background Mode</span>
                    <select class="input" data-bc-st="bgMode">
                        <option value="transparent"${isTrans ? ' selected' : ''}>Transparent (No Background)</option>
                        <option value="solid"${!isGrad && !isTrans ? ' selected' : ''}>Solid Color</option>
                        <option value="gradient"${isGrad ? ' selected' : ''}>Gradient</option>
                    </select>
                </label>
                ${!isTrans ? `
                    <label class="field-label">
                        <span>Backdrop Blur (px)</span>
                        <input type="number" class="input" data-bc-st-num="blur" min="0" max="32" value="${Number(st.blur) || 0}">
                    </label>
                    ${colorFieldHtml(isGrad ? 'Gradient Start' : 'Background', 'background', st.background, { allowVar: allowVarColor, allowTransparent: true })}
                ` : ''}
                ${isGrad ? colorFieldHtml('Gradient End', 'bgGradientTo', st.bgGradientTo, { allowVar: allowVarColor, allowTransparent: true }) : ''}
                ${colorFieldHtml('Surface / Item Fill', 'surface', st.surface, { allowVar: allowVarColor, allowTransparent: true })}
                ${isGrad ? `
                    <label class="field-label">
                        <span>Gradient Type</span>
                        <select class="input" data-bc-st="bgGradientType">
                            <option value="linear"${st.bgGradientType === 'linear' ? ' selected' : ''}>Linear</option>
                            <option value="radial"${st.bgGradientType === 'radial' ? ' selected' : ''}>Radial</option>
                            <option value="conic"${st.bgGradientType === 'conic' ? ' selected' : ''}>Conic</option>
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Gradient Angle (${Number(st.bgGradientAngle) || 0}°)</span>
                        <input type="range" data-bc-st-num="bgGradientAngle" min="0" max="360" step="5" value="${Number(st.bgGradientAngle) || 135}">
                    </label>
                    <label class="check-row" style="align-self:end;padding-bottom:6px;">
                        <input type="checkbox" data-bc-st-bool="bgGradientAnimate" ${st.bgGradientAnimate ? 'checked' : ''}>
                        <span>Animate Gradient</span>
                    </label>
                ` : ''}
                ${colorFieldHtml('Primary Text', 'color', st.color, { allowVar: allowVarColor })}
                ${colorFieldHtml('Muted Text', 'mutedColor', st.mutedColor, { allowVar: allowVarColor })}
                ${colorFieldHtml('Primary Accent', 'accent', st.accent, { allowVar: allowVarColor })}
                ${colorFieldHtml('Secondary Accent', 'accentSecondary', st.accentSecondary, { allowVar: allowVarColor })}
            </div>
        </div>
        <div class="inspector-section">
            <div class="micro-head">Border, Animation &amp; Shadow</div>
            <div class="dl-theme-form-grid">
                <label class="field-label">
                    <span>Border Width (px, 0 = none)</span>
                    <input type="number" class="input" data-bc-st-num="borderWidth" min="0" max="12" value="${Number(st.borderWidth) || 0}">
                </label>
                <label class="field-label">
                    <span>Corner Radius (px)</span>
                    <input type="number" class="input" data-bc-st-num="radius" min="0" max="48" value="${Number(st.radius) || 0}">
                </label>
                <label class="field-label">
                    <span>Border Style</span>
                    <select class="input" data-bc-st="borderStyle">${buildBorderStyleOptionsHtml(st.borderStyle)}</select>
                </label>
                <label class="field-label">
                    <span>Border Animation</span>
                    <select class="input" data-bc-st-anim="1">${buildBorderAnimOptionsHtml(animType)}</select>
                </label>
                ${colorFieldHtml('Border Color', 'borderColor', st.borderColor, { allowVar: allowVarColor, allowTransparent: true })}
                <label class="field-label">
                    <span>Card Shadow</span>
                    <select class="input" data-bc-st="shadow">
                        ${[['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['glow', 'Accent Glow']].map(([v, l]) => `<option value="${v}"${st.shadow === v ? ' selected' : ''}>${l}</option>`).join('')}
                    </select>
                </label>
                <label class="check-row" style="grid-column:1 / -1;">
                    <input type="checkbox" data-bc-st-glow="1" ${glowOn ? 'checked' : ''}>
                    <span>Enable Border Glow (uses Primary Accent)</span>
                </label>
            </div>
        </div>
    `;
}

export function bindCommonAppearance(host, { getStyle, applyPreset, rerender, onChange, pickColor, pickFont }) {
    if (!host || host._bcCommonBound) return;
    host._bcCommonBound = true;
    host.addEventListener('click', e => {
        const presetBtn = e.target.closest('[data-bc-preset]');
        if (presetBtn && applyPreset) {
            applyPreset(presetBtn.dataset.bcPreset);
            rerender();
            onChange();
            return;
        }
        const clearColorBtn = e.target.closest('[data-bc-clear-color]');
        if (clearColorBtn) {
            const st = getStyle();
            if (!st) return;
            st[clearColorBtn.dataset.bcClearColor] = 'transparent';
            rerender();
            onChange();
            return;
        }
        const varColorBtn = e.target.closest('[data-bc-var-color]');
        if (varColorBtn && pickColor) {
            const key = varColorBtn.dataset.bcVarColor;
            pickColor({
                onSelect: token => {
                    const st = getStyle();
                    if (!st) return;
                    st[key] = token;
                    rerender();
                    onChange();
                }
            });
            return;
        }
        const varFontBtn = e.target.closest('[data-bc-var-font]');
        if (varFontBtn && pickFont) {
            pickFont({
                onSelect: token => {
                    const st = getStyle();
                    if (!st) return;
                    st.fontFamily = token;
                    rerender();
                    onChange();
                }
            });
        }
    });
    const handleInput = e => {
        const st = getStyle();
        if (!st) return;
        const pick = e.target.closest('[data-bc-color-pick]');
        if (pick) {
            const key = pick.dataset.bcColorPick;
            const prev = String(st[key] || '');
            const alpha = /^#[a-f0-9]{8}$/i.test(prev) ? prev.slice(7) : '';
            st[key] = `${pick.value}${alpha}`;
            const txt = host.querySelector(`[data-bc-st="${key}"]`);
            if (txt) txt.value = st[key];
            onChange();
            return;
        }
        const stEl = e.target.closest('[data-bc-st]');
        if (stEl) {
            const key = stEl.dataset.bcSt;
            st[key] = stEl.value;
            if (key === 'fontFamily') window.OverlayShared?.loadGoogleFont?.(stEl.value);
            if (key === 'bgMode') rerender();
            onChange();
            return;
        }
        const numEl = e.target.closest('[data-bc-st-num]');
        if (numEl) {
            st[numEl.dataset.bcStNum] = Number(numEl.value) || 0;
            onChange();
            return;
        }
        const boolEl = e.target.closest('[data-bc-st-bool]');
        if (boolEl) {
            st[boolEl.dataset.bcStBool] = Boolean(boolEl.checked);
            onChange();
            return;
        }
        const glowEl = e.target.closest('[data-bc-st-glow]');
        if (glowEl) {
            st.borderGlow = { ...(st.borderGlow || {}), enabled: Boolean(glowEl.checked), color: st.accent || '#38bdf8', blur: 16, neon: st.borderStyle === 'neon-tube' };
            onChange();
            return;
        }
        const animEl = e.target.closest('[data-bc-st-anim]');
        if (animEl) {
            st.borderAnimation = { ...(st.borderAnimation || {}), type: animEl.value, speed: 4, size: 35, color2: st.accent || '#38bdf8', color3: st.accentSecondary || '#818cf8' };
            onChange();
        }
    };
    host.addEventListener('input', handleInput);
    host.addEventListener('change', handleInput);
}
