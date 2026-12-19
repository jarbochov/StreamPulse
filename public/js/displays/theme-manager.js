'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const THEME_FONTS = [
    ["'Inter', sans-serif", 'Inter'],
    ["'Montserrat', sans-serif", 'Montserrat'],
    ["'Oswald', sans-serif", 'Oswald'],
    ["'Poppins', sans-serif", 'Poppins'],
    ["'Roboto', sans-serif", 'Roboto'],
    ["'Bebas Neue', sans-serif", 'Bebas Neue'],
    ["'Rajdhani', sans-serif", 'Rajdhani'],
    ["'Orbitron', sans-serif", 'Orbitron'],
    ["'JetBrains Mono', monospace", 'JetBrains Mono'],
    ['sans-serif', 'System Sans-Serif'],
    ['Georgia, serif', 'Georgia'],
    ['monospace', 'Monospace']
];

const DEFAULT_THEME = {
    id: '',
    name: 'Broadcast Theme',
    description: '',
    fontFamily: "'Inter', sans-serif",
    fontWeight: '700',
    background: '#0f172ae6',
    surface: '#182338cc',
    color: '#f8fafc',
    mutedColor: '#94a3b8',
    accent: '#38bdf8',
    accentSecondary: '#818cf8',
    borderColor: '#ffffff24',
    borderWidth: 1,
    radius: 12,
    shadow: 'soft',
    blur: 10
};

function colorRow(label, field, value) {
    const clean = String(value || '#000000').trim();
    const hex6 = /^#[a-f0-9]{6}/i.test(clean) ? clean.slice(0, 7) : '#38bdf8';
    return `
        <label class="field-label">
            <span>${esc(label)}</span>
            <div class="color-row">
                <input type="color" data-theme-color-pick="${esc(field)}" value="${esc(hex6)}">
                <input type="text" class="input" data-theme-field="${esc(field)}" value="${esc(clean)}" placeholder="#RRGGBBAA">
            </div>
        </label>
    `;
}

function renderSwatchPreview(t) {
    return `
        <div class="dl-theme-preview" style="background:${esc(t.background)};color:${esc(t.color)};border:${Number(t.borderWidth) || 0}px solid ${esc(t.borderColor)};border-radius:${Number(t.radius) || 0}px;font-family:${esc(t.fontFamily)};">
            <div class="dl-theme-preview-head">
                <span style="font-weight:${esc(t.fontWeight)};">Broadcast Display</span>
                <span class="dl-theme-preview-pill" style="background:${esc(t.accent)};color:#090d16;">LIVE</span>
            </div>
            <div class="dl-theme-preview-card" style="background:${esc(t.surface)};border-radius:${Math.max(4, (Number(t.radius) || 8) - 4)}px;border:1px solid ${esc(t.borderColor)};">
                <span style="font-weight:600;">Primary Value</span>
                <span style="color:${esc(t.mutedColor)};font-size:.75rem;">Secondary detail text</span>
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
    onThemesChanged
}) {
    let modalEl = null;
    let activeThemeDraft = null;

    function close() {
        if (modalEl) {
            modalEl.remove();
            modalEl = null;
        }
        activeThemeDraft = null;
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
                            <span style="background:${esc(t.surface)};"></span>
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
            : '<div class="muted" style="font-size:.82rem;padding:.5rem;">No shared themes yet. Create one to share colors, fonts, and card styling across all Display Library items.</div>';

        const d = activeThemeDraft;
        const isExisting = Boolean(d && themes.some(t => t.id === d.id));
        const isDef = Boolean(d && d.id && d.id === defaultId);

        const editorHtml = d ? `
            <div class="dl-theme-editor">
                ${renderSwatchPreview(d)}
                <div class="dl-theme-form-grid">
                    <label class="field-label">
                        <span>Theme Name</span>
                        <input type="text" class="input" data-theme-field="name" value="${esc(d.name)}" maxlength="80" placeholder="e.g. Main Brand">
                    </label>
                    <label class="field-label">
                        <span>Font Family</span>
                        <select class="input" data-theme-field="fontFamily">
                            ${THEME_FONTS.map(([val, lbl]) => `<option value="${esc(val)}"${d.fontFamily === val ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Font Weight</span>
                        <select class="input" data-theme-field="fontWeight">
                            ${['400', '500', '600', '700', '800', '900'].map(w => `<option value="${w}"${String(d.fontWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Card Shadow</span>
                        <select class="input" data-theme-field="shadow">
                            ${[['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['glow', 'Accent Glow']].map(([val, lbl]) => `<option value="${val}"${d.shadow === val ? ' selected' : ''}>${lbl}</option>`).join('')}
                        </select>
                    </label>
                    ${colorRow('Background', 'background', d.background)}
                    ${colorRow('Surface / Item Fill', 'surface', d.surface)}
                    ${colorRow('Primary Text', 'color', d.color)}
                    ${colorRow('Muted Text', 'mutedColor', d.mutedColor)}
                    ${colorRow('Primary Accent', 'accent', d.accent)}
                    ${colorRow('Secondary Accent', 'accentSecondary', d.accentSecondary)}
                    ${colorRow('Border Color', 'borderColor', d.borderColor)}
                    <label class="field-label">
                        <span>Border Width (px)</span>
                        <input type="number" class="input" data-theme-field="borderWidth" min="0" max="12" value="${Number(d.borderWidth) || 0}">
                    </label>
                    <label class="field-label">
                        <span>Corner Radius (px)</span>
                        <input type="number" class="input" data-theme-field="radius" min="0" max="48" value="${Number(d.radius) || 0}">
                    </label>
                    <label class="field-label">
                        <span>Backdrop Blur (px)</span>
                        <input type="number" class="input" data-theme-field="blur" min="0" max="32" value="${Number(d.blur) || 0}">
                    </label>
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
        const themes = getThemes() || [];
        const initial = (selectThemeId && themes.find(t => t.id === selectThemeId))
            || themes[0]
            || { ...DEFAULT_THEME };
        activeThemeDraft = JSON.parse(JSON.stringify(initial));

        modalEl = document.createElement('div');
        modalEl.className = 'dl-theme-backdrop';
        modalEl.innerHTML = `
            <div class="dl-theme-modal" role="dialog" aria-label="Shared Display Themes">
                <div class="dl-theme-modal-head">
                    <div>
                        <strong>Shared Display Themes</strong>
                        <span class="muted" style="display:block;font-size:.76rem;">Linked displays update live whenever you save changes to a theme.</span>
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
            const row = e.target.closest('[data-theme-select]');
            if (row) {
                const found = (getThemes() || []).find(t => t.id === row.dataset.themeSelect);
                if (found) {
                    activeThemeDraft = JSON.parse(JSON.stringify(found));
                    renderModal();
                }
                return;
            }
            const actBtn = e.target.closest('[data-theme-act]');
            if (!actBtn) return;
            const act = actBtn.dataset.themeAct;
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
                    activeThemeDraft = JSON.parse(JSON.stringify(res.theme));
                    await onThemesChanged(res);
                    renderModal();
                } finally {
                    actBtn.disabled = false;
                }
                return;
            }
            if (act === 'set-default' && activeThemeDraft?.id) {
                const nextDefault = getDefaultThemeId() === activeThemeDraft.id ? '' : activeThemeDraft.id;
                const res = await request('/api/variable-displays/themes/default', {
                    method: 'POST',
                    body: JSON.stringify({ themeId: nextDefault })
                });
                await onThemesChanged(res);
                renderModal();
                return;
            }
            if (act === 'delete' && activeThemeDraft?.id) {
                const ok = await styledConfirm(
                    'Delete Shared Theme',
                    `Delete "${activeThemeDraft.name}"? Linked displays will detach and keep their own settings.`,
                    { danger: true, confirmText: 'Delete Theme' }
                );
                if (!ok) return;
                const res = await request(`/api/variable-displays/themes/${encodeURIComponent(activeThemeDraft.id)}`, { method: 'DELETE' });
                await onThemesChanged(res);
                const remaining = getThemes() || [];
                activeThemeDraft = remaining[0] ? JSON.parse(JSON.stringify(remaining[0])) : null;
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
            if (!fieldEl) return;
            const field = fieldEl.dataset.themeField;
            activeThemeDraft[field] = ['borderWidth', 'radius', 'blur'].includes(field)
                ? Number(fieldEl.value)
                : fieldEl.value;
            const previewEl = modalEl.querySelector('.dl-theme-preview');
            if (previewEl) previewEl.outerHTML = renderSwatchPreview(activeThemeDraft);
        });

        document.body.appendChild(modalEl);
        renderModal();
    }

    return { open, close };
}
