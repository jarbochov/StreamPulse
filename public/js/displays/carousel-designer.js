'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const MAX_SLIDES = 30;

const GRIP_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.6"/><circle cx="15" cy="5" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="19" r="1.6"/></svg>';
const PLUS_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const TRASH_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';

export function defaultCarousel() {
    return window.OverlayShared?.defaultDisplayCarousel
        ? window.OverlayShared.defaultDisplayCarousel()
        : {
            sourceMode: 'custom',
            slides: [
                { title: 'Join the Community', subtitle: 'Chat, squad up, and vote on upcoming stream games', badge: 'DISCORD', image: '' },
                { title: 'Weekly Stream Schedule', subtitle: 'Live Tuesdays, Thursdays & Saturdays at 7 PM EST', badge: 'SCHEDULE', image: '' },
                { title: 'Support the Broadcast', subtitle: 'Unlock custom subscriber badges and ad-free viewing', badge: 'PERKS', image: '' }
            ],
            rowScope: 'all',
            titleField: '$label',
            subtitleField: '',
            badgeField: '',
            imageField: 'image',
            layout: 'horizontal',
            transition: 'fade',
            autoPlay: true,
            intervalSeconds: 8,
            showDots: true,
            showProgress: true,
            showBadge: true,
            showImage: true,
            theme: 'modern',
            background: '#0f172ad9',
            accentColor: '#818cf8',
            titleColor: '#f8fafc',
            subtitleColor: '#cbd5e1',
            badgeBackground: '#6366f1',
            badgeTextColor: '#ffffff',
            borderColor: '#ffffff24',
            borderWidth: 1,
            radius: 12,
            padding: 16,
            fontSize: 18,
            fontFamily: 'sans-serif'
        };
}

const THEME_SWATCHES = [
    ['modern', 'Modern Glass', '#0f172a', '#818cf8', '#ffffff33'],
    ['esports', 'Esports Broadcast', '#090d16', '#38bdf8', '#38bdf866'],
    ['sports', 'Broadcast Sports', '#0d1a33', '#f59e0b', '#f59e0b66'],
    ['arcade', 'Retro Arcade', '#120824', '#e879f9', '#22d3ee99'],
    ['minimal', 'Minimal HUD', 'transparent', '#38bdf8', '#ffffff66'],
    ['cozy', 'Cozy Lounge', '#1c1124', '#fb7185', '#fb718566']
];

const COLOR_FIELDS = [
    ['background', 'Card background'],
    ['accentColor', 'Accent / progress'],
    ['titleColor', 'Title text'],
    ['subtitleColor', 'Subtitle text'],
    ['badgeBackground', 'Badge fill'],
    ['badgeTextColor', 'Badge text'],
    ['borderColor', 'Border color']
];

export function createCarouselDesigner(designRoot, appearanceRoot, { getDraft, getSets, onChange, pickColor, pickFont }) {
    let draggedIndex = -1;

    function ensureCarousel() {
        const draft = getDraft();
        if (!draft) return null;
        draft.carousel = { ...defaultCarousel(), ...(draft.carousel || {}) };
        if (!Array.isArray(draft.carousel.slides)) {
            draft.carousel.slides = defaultCarousel().slides;
        }
        return draft.carousel;
    }

    function renderSlideRows(slides) {
        if (!slides.length) {
            return '<p class="catalog-help">No slides yet. Click Add Slide to create your first showcase card.</p>';
        }
        return `<div class="carousel-slide-list" data-carousel-slide-list="1" style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
            ${slides.map((slide, idx) => `
                <div class="carousel-slide-row" data-carousel-slide-row="${idx}" draggable="true" style="display:grid;grid-template-columns:24px 1fr auto;gap:10px;align-items:start;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);">
                    <span class="carousel-drag-handle" title="Drag to reorder slide" aria-label="Drag to reorder slide ${idx + 1}" style="display:inline-flex;align-items:center;justify-content:center;padding-top:6px;color:var(--text-muted);cursor:grab;">${GRIP_SVG}</span>
                    <div class="control-grid" style="gap:8px;margin:0;">
                        <div class="control-field"><label for="cr-slide-title-${idx}">Title #${idx + 1}</label><input id="cr-slide-title-${idx}" class="input" type="text" maxlength="120" value="${esc(slide.title)}" placeholder="Slide headline" data-carousel-slide-idx="${idx}" data-carousel-slide-prop="title"></div>
                        <div class="control-field"><label for="cr-slide-badge-${idx}">Badge</label><input id="cr-slide-badge-${idx}" class="input" type="text" maxlength="40" value="${esc(slide.badge)}" placeholder="PROMO / SPONSOR" data-carousel-slide-idx="${idx}" data-carousel-slide-prop="badge"></div>
                        <div class="control-field" style="grid-column:1 / -1;"><label for="cr-slide-sub-${idx}">Subtitle</label><input id="cr-slide-sub-${idx}" class="input" type="text" maxlength="240" value="${esc(slide.subtitle)}" placeholder="Supporting description or call to action" data-carousel-slide-idx="${idx}" data-carousel-slide-prop="subtitle"></div>
                        <div class="control-field" style="grid-column:1 / -1;"><label for="cr-slide-img-${idx}">Image URL (optional)</label><input id="cr-slide-img-${idx}" class="input" type="text" maxlength="500" value="${esc(slide.image)}" placeholder="https://... or /uploads/..." data-carousel-slide-idx="${idx}" data-carousel-slide-prop="image"></div>
                    </div>
                    <button type="button" class="btn btn-sm" data-carousel-remove-slide="${idx}" title="Remove slide" aria-label="Remove slide ${idx + 1}"${slides.length <= 1 ? ' disabled' : ''} style="margin-top:20px;display:inline-flex;align-items:center;justify-content:center;">${TRASH_SVG}</button>
                </div>
            `).join('')}
        </div>`;
    }

    function renderDesign() {
        const draft = getDraft();
        const cfg = ensureCarousel();
        if (!draft || !cfg || !designRoot) return;
        const sets = getSets() || [];
        const selectedSet = sets.find(s => s.id === draft.catalogId);
        const setFields = selectedSet?.fields || [];

        const sourceHtml = cfg.sourceMode === 'set'
            ? `<div class="control-grid">
                <div class="control-field"><label for="carousel-set-select">Variable Set</label>
                    <select id="carousel-set-select" class="select input" data-carousel-set="catalogId">
                        <option value="">Choose a Variable Set</option>
                        ${sets.map(s => `<option value="${esc(s.id)}"${draft.catalogId === s.id ? ' selected' : ''}>${esc(s.name || s.id)} &middot; ${(s.roster || []).length} entries</option>`).join('')}
                    </select>
                </div>
                <div class="control-field"><label for="carousel-row-scope">Entries scope</label>
                    <select id="carousel-row-scope" class="select input" data-carousel-field="rowScope">
                        <option value="all"${cfg.rowScope === 'all' ? ' selected' : ''}>All enabled entries</option>
                        <option value="group"${cfg.rowScope === 'group' ? ' selected' : ''}>In Group entries</option>
                        <option value="slots"${cfg.rowScope === 'slots' ? ' selected' : ''}>Live slots</option>
                        <option value="group-slots"${cfg.rowScope === 'group-slots' ? ' selected' : ''}>In Group live slots</option>
                        <option value="active"${cfg.rowScope === 'active' ? ' selected' : ''}>Active entry only</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-title-field">Title field</label>
                    <select id="carousel-title-field" class="select input" data-carousel-field="titleField"${!selectedSet ? ' disabled' : ''}>
                        <option value="$label"${cfg.titleField === '$label' ? ' selected' : ''}>Entry label</option>
                        ${setFields.filter(f => ['text', 'select', 'tags', 'template'].includes(f.type)).map(f => `<option value="${esc(f.key)}"${cfg.titleField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field"><label for="carousel-subtitle-field">Subtitle field (optional)</label>
                    <select id="carousel-subtitle-field" class="select input" data-carousel-field="subtitleField"${!selectedSet ? ' disabled' : ''}>
                        <option value="">None</option>
                        ${setFields.filter(f => !['image', 'checklist', 'ref', 'ref_list'].includes(f.type)).map(f => `<option value="${esc(f.key)}"${cfg.subtitleField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field"><label for="carousel-badge-field">Badge field (optional)</label>
                    <select id="carousel-badge-field" class="select input" data-carousel-field="badgeField"${!selectedSet ? ' disabled' : ''}>
                        <option value="">None</option>
                        ${setFields.filter(f => !['image', 'checklist', 'ref', 'ref_list'].includes(f.type)).map(f => `<option value="${esc(f.key)}"${cfg.badgeField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field"><label for="carousel-image-field">Image field</label>
                    <select id="carousel-image-field" class="select input" data-carousel-field="imageField"${!selectedSet ? ' disabled' : ''}>
                        <option value=""${cfg.imageField === '' ? ' selected' : ''}>Auto-detect image field</option>
                        ${setFields.filter(f => f.type === 'image').map(f => `<option value="${esc(f.key)}"${cfg.imageField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                    </select>
                </div>
            </div>`
            : `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px;">
                <span class="display-muted">${cfg.slides.length} / ${MAX_SLIDES} slides &middot; Drag grip handle to reorder</span>
                <button type="button" class="btn btn-sm" data-carousel-add-slide="1"${cfg.slides.length >= MAX_SLIDES ? ' disabled' : ''} style="display:inline-flex;align-items:center;gap:6px;">${PLUS_SVG} Add Slide</button>
            </div>
            ${renderSlideRows(cfg.slides)}`;

        designRoot.innerHTML = `
            <div class="builder-card-heading">
                <div><h3>1. Carousel slides source</h3><p class="display-muted">Rotate custom promo cards or showcase entries from a Variable Set (Sponsors, Schedule, Crew).</p></div>
                <div class="tabs-nav" role="group" aria-label="Carousel source">
                    <button type="button" class="tab-btn${cfg.sourceMode === 'custom' ? ' active' : ''}" data-carousel-source="custom">Custom Slides</button>
                    <button type="button" class="tab-btn${cfg.sourceMode === 'set' ? ' active' : ''}" data-carousel-source="set">Variable Set</button>
                </div>
            </div>
            ${sourceHtml}
            <div class="builder-card-heading" style="margin-top:20px;">
                <div><h3>2. Layout &amp; playback</h3><p class="display-muted">Pauses automatically when hidden in OBS; advance or jump slides via Companion.</p></div>
            </div>
            <div class="control-grid">
                <div class="control-field"><label for="carousel-layout">Card layout</label>
                    <select id="carousel-layout" class="select input" data-carousel-field="layout">
                        <option value="horizontal"${cfg.layout === 'horizontal' ? ' selected' : ''}>Horizontal split</option>
                        <option value="vertical"${cfg.layout === 'vertical' ? ' selected' : ''}>Vertical card</option>
                        <option value="overlay"${cfg.layout === 'overlay' ? ' selected' : ''}>Full-bleed overlay</option>
                        <option value="compact"${cfg.layout === 'compact' ? ' selected' : ''}>Compact lower-third</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-transition">Transition</label>
                    <select id="carousel-transition" class="select input" data-carousel-field="transition">
                        <option value="fade"${cfg.transition === 'fade' ? ' selected' : ''}>Fade</option>
                        <option value="slide"${cfg.transition === 'slide' ? ' selected' : ''}>Slide</option>
                        <option value="zoom"${cfg.transition === 'zoom' ? ' selected' : ''}>Zoom</option>
                        <option value="none"${cfg.transition === 'none' ? ' selected' : ''}>None</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-interval">Interval (seconds)</label><input id="carousel-interval" class="input" type="number" min="2" max="120" value="${esc(cfg.intervalSeconds)}" data-carousel-field="intervalSeconds"></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-autoplay" type="checkbox" data-carousel-check="autoPlay"${cfg.autoPlay ? ' checked' : ''}><label for="carousel-autoplay">Auto-play slides</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-dots" type="checkbox" data-carousel-check="showDots"${cfg.showDots ? ' checked' : ''}><label for="carousel-dots">Show dot indicators</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-progress" type="checkbox" data-carousel-check="showProgress"${cfg.showProgress ? ' checked' : ''}><label for="carousel-progress">Show progress bar</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-badge" type="checkbox" data-carousel-check="showBadge"${cfg.showBadge ? ' checked' : ''}><label for="carousel-show-badge">Show badge</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-image" type="checkbox" data-carousel-check="showImage"${cfg.showImage ? ' checked' : ''}><label for="carousel-show-image">Show image</label></div>
            </div>
        `;
    }

    function renderAppearance() {
        const cfg = ensureCarousel();
        if (!cfg || !appearanceRoot) return;
        appearanceRoot.innerHTML = `
            <div class="builder-card-heading"><div><h3>Showcase theme</h3><p class="display-muted">Apply a broadcast card preset, then fine-tune colors or bind variables.</p></div></div>
            <div class="counter-theme-grid" role="radiogroup" aria-label="Showcase theme" style="margin-bottom:20px;">
                ${THEME_SWATCHES.map(([id, label, bg, accent, border]) => `<button type="button" class="counter-theme-swatch${(cfg.theme || 'modern') === id ? ' active' : ''}" data-carousel-theme="${esc(id)}" aria-pressed="${(cfg.theme || 'modern') === id}"><span class="counter-theme-bar" style="background:${esc(bg)};border-color:${esc(border)};justify-content:flex-start;padding:0 5px;"><i style="width:24%;height:12px;border-radius:3px;background:${esc(accent)};"></i><i style="width:52%;height:5px;border-radius:3px;background:#ffffff66;"></i></span><span>${esc(label)}</span></button>`).join('')}
            </div>
            <div class="builder-card-heading"><div><h3>Colors, typography &amp; dimensions</h3><p class="display-muted">Colors support #RRGGBBAA hex and variable bindings via <code>{}</code>.</p></div></div>
            <div class="control-grid appearance-grid" style="padding:0;">
                ${COLOR_FIELDS.map(([key, label]) => {
                    const val = cfg[key] || '';
                    const isVar = val.includes('{{') || val.startsWith('@');
                    const pickerVal = /^#[a-f\d]{6}/i.test(val) ? val.slice(0, 7) : '#818cf8';
                    return `<div class="control-field"><label for="carousel-color-${key}">${esc(label)}</label>
                        <span class="display-color-pair">
                            <input type="color" data-carousel-color="${key}" value="${esc(pickerVal)}"${isVar ? ' disabled style="opacity:.35;"' : ''}>
                            <input id="carousel-color-${key}" class="input" type="text" maxlength="90" value="${esc(val)}" data-carousel-field="${key}">
                            ${isVar ? `<button type="button" class="btn btn-sm counter-var-btn" data-carousel-unbind-color="${key}" title="Clear binding">&times;</button>` : ''}
                            <button type="button" class="btn btn-sm counter-var-btn${isVar ? ' active' : ''}" data-carousel-pick-color="${key}" title="Bind color variable">{}</button>
                        </span>
                    </div>`;
                }).join('')}
                <div class="control-field"><label for="carousel-fs">Title size (px)</label><input id="carousel-fs" class="input" type="number" min="10" max="48" value="${esc(cfg.fontSize)}" data-carousel-field="fontSize"></div>
                <div class="control-field"><label for="carousel-pad">Card padding (px)</label><input id="carousel-pad" class="input" type="number" min="0" max="40" value="${esc(cfg.padding)}" data-carousel-field="padding"></div>
                <div class="control-field"><label for="carousel-bw">Border width (px)</label><input id="carousel-bw" class="input" type="number" min="0" max="6" step="0.5" value="${esc(cfg.borderWidth)}" data-carousel-field="borderWidth"></div>
                <div class="control-field"><label for="carousel-rad">Corner radius (px)</label><input id="carousel-rad" class="input" type="number" min="0" max="32" value="${esc(cfg.radius)}" data-carousel-field="radius"></div>
                <div class="control-field"><label for="carousel-font">Font family</label>
                    <span class="display-color-pair">
                        <input id="carousel-font" class="input" type="text" maxlength="120" value="${esc(cfg.fontFamily)}" data-carousel-field="fontFamily">
                        <button type="button" class="btn btn-sm counter-var-btn${(cfg.fontFamily || '').includes('{{') ? ' active' : ''}" data-carousel-pick-font="1" title="Bind font variable">{}</button>
                    </span>
                </div>
            </div>
        `;
    }

    function render() { renderDesign(); renderAppearance(); }

    function bind(root) {
        if (!root) return;
        root.addEventListener('click', event => {
            const cfg = ensureCarousel();
            if (!cfg) return;
            const src = event.target.closest('[data-carousel-source]');
            if (src) {
                cfg.sourceMode = src.dataset.carouselSource === 'set' ? 'set' : 'custom';
                renderDesign();
                onChange();
                return;
            }
            if (event.target.closest('[data-carousel-add-slide]')) {
                if (cfg.slides.length < MAX_SLIDES) {
                    cfg.slides.push({ title: `Slide ${cfg.slides.length + 1}`, subtitle: '', badge: '', image: '' });
                    renderDesign();
                    onChange();
                }
                return;
            }
            const removeBtn = event.target.closest('[data-carousel-remove-slide]');
            if (removeBtn) {
                const idx = Number(removeBtn.dataset.carouselRemoveSlide);
                if (Number.isInteger(idx) && cfg.slides.length > 1 && idx >= 0 && idx < cfg.slides.length) {
                    cfg.slides.splice(idx, 1);
                    renderDesign();
                    onChange();
                }
                return;
            }
            const thm = event.target.closest('[data-carousel-theme]');
            if (thm) {
                const id = thm.dataset.carouselTheme;
                const p = window.OverlayShared?.CAROUSEL_THEME_PRESETS?.[id];
                cfg.theme = id;
                if (p) {
                    const { label: _u, ...visual } = p;
                    Object.assign(cfg, visual);
                }
                renderAppearance();
                onChange();
                return;
            }
            const unbind = event.target.closest('[data-carousel-unbind-color]');
            if (unbind) {
                cfg[unbind.dataset.carouselUnbindColor] = defaultCarousel()[unbind.dataset.carouselUnbindColor] || '';
                renderAppearance();
                onChange();
                return;
            }
            const pickC = event.target.closest('[data-carousel-pick-color]');
            if (pickC && typeof pickColor === 'function') {
                pickColor({
                    allowMember: cfg.sourceMode === 'set',
                    onSelect: token => {
                        cfg[pickC.dataset.carouselPickColor] = token;
                        renderAppearance();
                        onChange();
                    }
                });
                return;
            }
            if (event.target.closest('[data-carousel-pick-font]') && typeof pickFont === 'function') {
                pickFont({
                    onSelect: token => {
                        cfg.fontFamily = token;
                        renderAppearance();
                        onChange();
                    }
                });
            }
        });

        root.addEventListener('input', event => {
            const cfg = ensureCarousel();
            if (!cfg) return;
            const t = event.target;
            if (t.dataset.carouselSlideProp !== undefined) {
                const idx = Number(t.dataset.carouselSlideIdx);
                const prop = t.dataset.carouselSlideProp;
                if (Number.isInteger(idx) && cfg.slides[idx]) {
                    cfg.slides[idx][prop] = t.value;
                    onChange();
                }
                return;
            }
            if (t.dataset.carouselColor) {
                cfg[t.dataset.carouselColor] = t.value;
                const txt = t.closest('.display-color-pair')?.querySelector('input[type="text"]');
                if (txt) txt.value = t.value;
                onChange();
                return;
            }
            if (t.dataset.carouselField) {
                if (t.type === 'number') {
                    if (t.value === '') return;
                    cfg[t.dataset.carouselField] = Number(t.value);
                } else {
                    cfg[t.dataset.carouselField] = t.value;
                }
                onChange();
            }
        });

        root.addEventListener('change', event => {
            const draft = getDraft();
            const cfg = ensureCarousel();
            if (!draft || !cfg) return;
            const t = event.target;
            if (t.dataset.carouselSet === 'catalogId') {
                draft.catalogId = t.value;
                cfg.titleField = '$label';
                cfg.subtitleField = '';
                cfg.badgeField = '';
                cfg.imageField = '';
                renderDesign();
                onChange();
                return;
            }
            if (t.dataset.carouselCheck) {
                cfg[t.dataset.carouselCheck] = t.checked;
                onChange();
            }
        });

        // Native HTML5 drag-and-drop slide reordering
        root.addEventListener('dragstart', event => {
            const row = event.target.closest('[data-carousel-slide-row]');
            if (!row) return;
            // Allow text selection inside inputs without hijacking drag
            if (event.target.matches('input, textarea, select')) {
                event.preventDefault();
                return;
            }
            draggedIndex = Number(row.dataset.carouselSlideRow);
            row.style.opacity = '0.5';
            if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(draggedIndex));
            }
        });

        root.addEventListener('dragover', event => {
            const row = event.target.closest('[data-carousel-slide-row]');
            if (!row || draggedIndex < 0) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            row.style.outline = '2px dashed var(--accent)';
        });

        root.addEventListener('dragleave', event => {
            const row = event.target.closest('[data-carousel-slide-row]');
            if (row) row.style.outline = '';
        });

        root.addEventListener('drop', event => {
            const row = event.target.closest('[data-carousel-slide-row]');
            if (!row || draggedIndex < 0) return;
            event.preventDefault();
            row.style.outline = '';
            const targetIndex = Number(row.dataset.carouselSlideRow);
            const cfg = ensureCarousel();
            if (!cfg || !Number.isInteger(targetIndex) || targetIndex === draggedIndex) return;
            const [moved] = cfg.slides.splice(draggedIndex, 1);
            if (!moved) return;
            cfg.slides.splice(targetIndex, 0, moved);
            draggedIndex = -1;
            renderDesign();
            onChange();
        });

        root.addEventListener('dragend', event => {
            draggedIndex = -1;
            const row = event.target.closest('[data-carousel-slide-row]');
            if (row) {
                row.style.opacity = '';
                row.style.outline = '';
            }
        });
    }

    bind(designRoot);
    bind(appearanceRoot);
    return { render, renderDesign, renderAppearance };
}
