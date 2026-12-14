const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const THEME_PRESETS = {
    modern: { background: '#0f172ad9', accentColor: '#818cf8', titleColor: '#f8fafc', subtitleColor: '#cbd5e1', badgeBackground: '#6366f1', badgeTextColor: '#ffffff', borderColor: '#ffffff24', borderWidth: 1, radius: 12 },
    esports: { background: '#090d16eb', accentColor: '#38bdf8', titleColor: '#f8fafc', subtitleColor: '#94a3b8', badgeBackground: '#38bdf8', badgeTextColor: '#090d16', borderColor: '#38bdf844', borderWidth: 1, radius: 6 },
    sports: { background: '#0d1a33f2', accentColor: '#f59e0b', titleColor: '#ffffff', subtitleColor: '#dbeafe', badgeBackground: '#f59e0b', badgeTextColor: '#091122', borderColor: '#f59e0b55', borderWidth: 1, radius: 6 },
    arcade: { background: '#120824f2', accentColor: '#e879f9', titleColor: '#fef08a', subtitleColor: '#e9d5ff', badgeBackground: '#e879f9', badgeTextColor: '#120824', borderColor: '#22d3ee99', borderWidth: 2, radius: 4 },
    minimal: { background: '#00000000', accentColor: '#38bdf8', titleColor: '#ffffff', subtitleColor: '#e2e8f0', badgeBackground: '#ffffff24', badgeTextColor: '#ffffff', borderColor: '#00000000', borderWidth: 0, radius: 0 },
    cozy: { background: '#1c1124e6', accentColor: '#fb7185', titleColor: '#fff1f2', subtitleColor: '#fecdd3', badgeBackground: '#f43f5e', badgeTextColor: '#ffffff', borderColor: '#fb718555', borderWidth: 1, radius: 16 }
};

const THEME_SWATCHES = [
    ['modern', 'Modern', '#0f172a', '#818cf8', '#334155'],
    ['esports', 'Esports', '#090d16', '#38bdf8', '#1e3a5f'],
    ['sports', 'Sports', '#0d1a33', '#f59e0b', '#78350f'],
    ['arcade', 'Arcade', '#120824', '#e879f9', '#22d3ee'],
    ['minimal', 'Minimal', 'transparent', '#38bdf8', '#ffffff44'],
    ['cozy', 'Cozy', '#1c1124', '#fb7185', '#fb718566']
];

const LAYOUT_OPTIONS = [
    ['auto', 'Auto-Responsive (Adapts to box size)'],
    ['image-only', 'Image Only (Full-bleed art / logos)'],
    ['horizontal', 'Horizontal (Image Left)'],
    ['horizontal-reverse', 'Horizontal (Image Right)'],
    ['vertical', 'Vertical Poster (Image Top)'],
    ['vertical-reverse', 'Vertical Poster (Image Bottom)'],
    ['overlay', 'Overlay (Full-bleed + Scrim)'],
    ['compact', 'Compact Lower-Third Strip'],
    ['multi', 'Multi-Card Strip (2–4 cards)']
];

const TRANSITION_OPTIONS = [
    ['fade', 'Fade'],
    ['slide', 'Slide Left'],
    ['slide-right', 'Slide Right'],
    ['slide-up', 'Slide Up'],
    ['slide-down', 'Slide Down'],
    ['zoom', 'Zoom In'],
    ['zoom-out', 'Zoom Out'],
    ['flip', '3D Flip'],
    ['blur', 'Blur Dissolve'],
    ['none', 'Instant (No animation)']
];

const ORDER_OPTIONS = [
    ['sequential', 'Sequential (1 → 2 → 3)'],
    ['random', 'Random (No back-to-back repeats)'],
    ['weighted', 'Weighted Random (By slide weight)']
];

const SCOPE_OPTIONS = [
    ['all', 'All enabled entries'],
    ['active', 'Active / selected entry'],
    ['slots', 'Live slot entries'],
    ['group', 'In-group entries'],
    ['group-slots', 'In-group live slots']
];

const GRIP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.6"/><circle cx="15" cy="5" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="19" r="1.6"/></svg>';
const PLUS_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const TRASH_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
const IMAGE_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
const VAR_PICKER_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/></svg>';

const isVarToken = value => /^(?:\{\{[a-z0-9_.:-]{1,80}\}\}|@[a-z0-9_-]{1,60})$/i.test(String(value || '').trim());
const colorHex = (value, fallback) => (/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value || '') ? value.slice(0, 7) : fallback.slice(0, 7));

function colorField(id, label, field, value, fallback) {
    const raw = value || fallback;
    const bound = isVarToken(raw);
    return `
        <div class="control-field">
            <label for="${id}">${label}</label>
            <div class="color-var-row">
                ${bound
        ? `<span class="color-var-chip" title="${esc(raw)}"><code>${esc(raw)}</code><button type="button" class="color-var-clear" data-carousel-unbind="${field}" title="Switch back to fixed color">&times;</button></span>`
        : `<div class="color-field"><input id="${id}" type="color" value="${esc(colorHex(raw, fallback))}" data-carousel-color="${field}"><input class="input" type="text" value="${esc(raw)}" data-carousel-field="${field}" aria-label="${label} hex"></div>`
}
                <button type="button" class="btn btn-sm color-var-btn" data-carousel-pick-color="${field}" title="Bind to a variable or player color">${VAR_PICKER_SVG}</button>
            </div>
        </div>
    `;
}

export function defaultCarousel() {
    return {
        sourceMode: 'custom',
        slides: [
            { title: 'Join the Community', subtitle: 'Chat, squad up, and vote on upcoming stream games', badge: 'DISCORD', image: '', weight: 1 },
            { title: 'Weekly Stream Schedule', subtitle: 'Live Tuesdays, Thursdays & Saturdays at 7 PM EST', badge: 'SCHEDULE', image: '', weight: 1 },
            { title: 'Support the Broadcast', subtitle: 'Use code STREAM for 15% off partner gear', badge: 'PARTNER', image: '', weight: 1 }
        ],
        rowScope: 'all',
        titleField: '$label',
        subtitleField: '',
        badgeField: '',
        imageField: 'image',
        weightField: '',
        layout: 'auto',
        visibleCards: 3,
        transition: 'fade',
        orderMode: 'sequential',
        autoPlay: true,
        intervalSeconds: 8,
        imageFit: 'cover',
        imageSize: 38,
        imageRadius: 8,
        textAlign: 'left',
        verticalAlign: 'center',
        showTitle: true,
        showSubtitle: true,
        showDots: true,
        showProgress: true,
        showBadge: true,
        showImage: true,
        theme: 'modern',
        ...THEME_PRESETS.modern,
        padding: 16,
        fontSize: 18,
        fontFamily: 'sans-serif'
    };
}

export function createCarouselDesigner(designRoot, appearanceRoot, { getDraft, getSets, onChange, pickColor, pickFont, pickAsset }) {
    let dragSlideIndex = null;

    function ensureCarousel() {
        const draft = getDraft();
        if (!draft || draft.kind !== 'carousel') return null;
        draft.carousel = { ...defaultCarousel(), ...(draft.carousel || {}) };
        if (!Array.isArray(draft.carousel.slides)) draft.carousel.slides = defaultCarousel().slides;
        return draft.carousel;
    }

    function renderDesign() {
        const draft = getDraft();
        const cfg = ensureCarousel();
        if (!cfg || !designRoot) return;
        const sets = getSets() || [];
        const selectedSet = sets.find(s => s.id === draft.catalogId) || sets[0];
        const fields = selectedSet?.fields || [];
        const textFields = fields.filter(f => !['image', 'checklist'].includes(f.type));
        const imageFields = fields.filter(f => f.type === 'image');
        const numFields = fields.filter(f => ['number', 'counter'].includes(f.type));
        const showWeights = cfg.orderMode === 'weighted';

        const slidesHtml = cfg.slides.length
            ? cfg.slides.map((slide, idx) => `
                <div class="carousel-slide-row" draggable="true" data-slide-index="${idx}" style="display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:8px;align-items:start;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);margin-bottom:8px;">
                    <span class="carousel-slide-grip" title="Drag to reorder" style="cursor:grab;display:inline-flex;align-items:center;justify-content:center;color:var(--text-muted);padding-top:6px;">${GRIP_SVG}</span>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;min-width:0;">
                        <div class="control-field"><label>Title</label><input class="input" type="text" maxlength="120" value="${esc(slide.title || '')}" placeholder="Slide headline" data-slide-field="title" data-slide-idx="${idx}"></div>
                        <div class="control-field"><label>Badge</label><input class="input" type="text" maxlength="40" value="${esc(slide.badge || '')}" placeholder="SPONSOR" data-slide-field="badge" data-slide-idx="${idx}"></div>
                        <div class="control-field" style="grid-column:1 / -1;"><label>Subtitle</label><input class="input" type="text" maxlength="220" value="${esc(slide.subtitle || '')}" placeholder="Supporting details or callout" data-slide-field="subtitle" data-slide-idx="${idx}"></div>
                        <div class="control-field" style="${showWeights ? '' : 'grid-column:1 / -1;'}">
                            <label>Image URL</label>
                            <div style="display:flex;gap:6px;align-items:center;">
                                <input class="input" style="flex:1;min-width:0;" type="text" maxlength="500" value="${esc(slide.image || '')}" placeholder="/assets/logo.png or https://..." data-slide-field="image" data-slide-idx="${idx}">
                                ${pickAsset ? `<button type="button" class="btn btn-sm" data-slide-pick-image="${idx}" title="Pick from Asset Library">${IMAGE_SVG}</button>` : ''}
                            </div>
                        </div>
                        ${showWeights ? `<div class="control-field"><label>Weight (1–100)</label><input class="input" type="number" min="1" max="100" value="${Number(slide.weight) || 1}" data-slide-field="weight" data-slide-idx="${idx}"></div>` : ''}
                    </div>
                    <button type="button" class="btn btn-sm" data-slide-remove="${idx}" title="Remove slide" aria-label="Remove slide" style="color:var(--danger,#f85149);">${TRASH_SVG}</button>
                </div>
            `).join('')
            : '<div class="display-muted" style="padding:10px 0;">No slides yet. Click “Add slide” to create your first card.</div>';

        const sourceHtml = cfg.sourceMode === 'set'
            ? `
                <div class="control-grid">
                    <div class="control-field">
                        <label for="carousel-set">Variable Set</label>
                        <select id="carousel-set" class="select input" data-carousel-set>
                            <option value="">Choose a Variable Set...</option>
                            ${sets.map(s => `<option value="${esc(s.id)}"${s.id === draft.catalogId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-scope">Entries to cycle</label>
                        <select id="carousel-scope" class="select input" data-carousel-field="rowScope">
                            ${SCOPE_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.rowScope === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-title-field">Title field</label>
                        <select id="carousel-title-field" class="select input" data-carousel-field="titleField">
                            <option value="$label"${cfg.titleField === '$label' ? ' selected' : ''}>Entry label</option>
                            ${textFields.map(f => `<option value="${esc(f.key)}"${cfg.titleField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-sub-field">Subtitle field (optional)</label>
                        <select id="carousel-sub-field" class="select input" data-carousel-field="subtitleField">
                            <option value="">None</option>
                            ${textFields.map(f => `<option value="${esc(f.key)}"${cfg.subtitleField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-badge-field">Badge field (optional)</label>
                        <select id="carousel-badge-field" class="select input" data-carousel-field="badgeField">
                            <option value="">None</option>
                            ${textFields.map(f => `<option value="${esc(f.key)}"${cfg.badgeField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label for="carousel-image-field">Image field (optional)</label>
                        <select id="carousel-image-field" class="select input" data-carousel-field="imageField">
                            <option value="">None</option>
                            ${imageFields.map(f => `<option value="${esc(f.key)}"${cfg.imageField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>
                    ${showWeights ? `
                    <div class="control-field">
                        <label for="carousel-weight-field">Weight field (optional numeric)</label>
                        <select id="carousel-weight-field" class="select input" data-carousel-field="weightField">
                            <option value="">Equal weight (1)</option>
                            ${numFields.map(f => `<option value="${esc(f.key)}"${cfg.weightField === f.key ? ' selected' : ''}>${esc(f.label || f.key)}</option>`).join('')}
                        </select>
                    </div>` : ''}
                </div>
            `
            : `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                    <span class="display-muted" style="font-size:12px;">Drag the handle to reorder slides (${cfg.slides.length}/30).</span>
                    <button type="button" class="btn btn-sm" data-slide-add ${cfg.slides.length >= 30 ? 'disabled' : ''}>${PLUS_SVG} Add slide</button>
                </div>
                <div class="carousel-slides-list" data-carousel-slides>${slidesHtml}</div>
            `;

        designRoot.innerHTML = `
            <div class="builder-card-heading"><div><h3>1. Carousel slides</h3><p class="display-muted">Create custom broadcast slides or auto-cycle through any Variable Set roster.</p></div></div>
            <div class="tabs-nav" role="tablist" aria-label="Carousel source mode" style="margin-bottom:14px;">
                <button type="button" class="tab-btn${cfg.sourceMode !== 'set' ? ' active' : ''}" data-carousel-source="custom" role="tab" aria-selected="${cfg.sourceMode !== 'set'}">Custom Slides</button>
                <button type="button" class="tab-btn${cfg.sourceMode === 'set' ? ' active' : ''}" data-carousel-source="set" role="tab" aria-selected="${cfg.sourceMode === 'set'}">Variable Set</button>
            </div>
            ${sourceHtml}
            <div class="builder-card-heading" style="margin-top:20px;"><div><h3>2. Arrangement, rotation &amp; playback</h3><p class="display-muted">Choose how cards arrange inside any OBS size, transition animation, and rotation order.</p></div></div>
            <div class="control-grid">
                <div class="control-field">
                    <label for="carousel-layout">Card arrangement</label>
                    <select id="carousel-layout" class="select input" data-carousel-field="layout">
                        ${LAYOUT_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.layout === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </div>
                ${cfg.layout === 'multi' ? `
                <div class="control-field">
                    <label for="carousel-visible-cards">Visible cards (2–4)</label>
                    <input id="carousel-visible-cards" class="input" type="number" min="2" max="4" value="${cfg.visibleCards}">
                </div>` : ''}
                <div class="control-field">
                    <label for="carousel-transition">Transition animation</label>
                    <select id="carousel-transition" class="select input" data-carousel-field="transition">
                        ${TRANSITION_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.transition === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-order-mode">Rotation method</label>
                    <select id="carousel-order-mode" class="select input" data-carousel-field="orderMode">
                        ${ORDER_OPTIONS.map(([id, label]) => `<option value="${esc(id)}"${cfg.orderMode === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-interval">Interval (seconds)</label>
                    <input id="carousel-interval" class="input" type="number" min="2" max="120" value="${cfg.intervalSeconds}" data-carousel-num="intervalSeconds">
                </div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-autoplay" type="checkbox" data-carousel-check="autoPlay"${cfg.autoPlay ? ' checked' : ''}><label for="carousel-autoplay">Auto-advance slides</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-title" type="checkbox" data-carousel-check="showTitle"${cfg.showTitle ? ' checked' : ''}><label for="carousel-show-title">Show title</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-sub" type="checkbox" data-carousel-check="showSubtitle"${cfg.showSubtitle ? ' checked' : ''}><label for="carousel-show-sub">Show subtitle</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-badge" type="checkbox" data-carousel-check="showBadge"${cfg.showBadge ? ' checked' : ''}><label for="carousel-show-badge">Show badge</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-img" type="checkbox" data-carousel-check="showImage"${cfg.showImage ? ' checked' : ''}><label for="carousel-show-img">Show image</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-dots" type="checkbox" data-carousel-check="showDots"${cfg.showDots ? ' checked' : ''}><label for="carousel-show-dots">Show dot indicators</label></div>
                <div class="control-field toggle-field" style="align-self:end;"><input id="carousel-show-prog" type="checkbox" data-carousel-check="showProgress"${cfg.showProgress ? ' checked' : ''}><label for="carousel-show-prog">Show progress bar</label></div>
            </div>
        `;
    }

    function renderAppearance() {
        const cfg = ensureCarousel();
        if (!cfg || !appearanceRoot) return;
        appearanceRoot.innerHTML = `
            <div class="builder-card-heading"><div><h3>Broadcast theme</h3><p class="display-muted">Apply a cohesive broadcast palette, then fine-tune any color or variable binding.</p></div></div>
            <div class="counter-theme-grid" role="radiogroup" aria-label="Broadcast theme" style="margin-bottom:20px;">
                ${THEME_SWATCHES.map(([id, label, bg, accent, border]) => `<button type="button" class="counter-theme-swatch${(cfg.theme || 'modern') === id ? ' active' : ''}" data-carousel-theme="${esc(id)}" aria-pressed="${(cfg.theme || 'modern') === id}"><span class="counter-theme-bar" style="background:${esc(bg)};border-color:${esc(border)};"><i style="background:${esc(accent)};border-radius:3px;"></i><i style="background:${esc(accent)};border-radius:3px;opacity:0.45;"></i><i style="background:${esc(accent)};border-radius:3px;opacity:0.25;"></i></span><span>${esc(label)}</span></button>`).join('')}
            </div>
            <div class="builder-card-heading"><div><h3>Image framing &amp; alignment</h3><p class="display-muted">Use Contain for transparent sponsor logos so nothing gets cropped.</p></div></div>
            <div class="control-grid" style="margin-bottom:18px;">
                <div class="control-field">
                    <label for="carousel-img-fit">Image fit</label>
                    <select id="carousel-img-fit" class="select input" data-carousel-field="imageFit">
                        <option value="cover"${cfg.imageFit === 'cover' ? ' selected' : ''}>Cover (Fill frame)</option>
                        <option value="contain"${cfg.imageFit === 'contain' ? ' selected' : ''}>Contain (Fit whole logo / art)</option>
                    </select>
                </div>
                <div class="control-field"><label for="carousel-img-size">Image area % (20–70)</label><input id="carousel-img-size" class="input" type="number" min="20" max="70" value="${cfg.imageSize}" data-carousel-num="imageSize"></div>
                <div class="control-field"><label for="carousel-img-radius">Image radius (px)</label><input id="carousel-img-radius" class="input" type="number" min="0" max="32" value="${cfg.imageRadius}" data-carousel-num="imageRadius"></div>
                <div class="control-field">
                    <label for="carousel-text-align">Text align</label>
                    <select id="carousel-text-align" class="select input" data-carousel-field="textAlign">
                        <option value="left"${cfg.textAlign === 'left' ? ' selected' : ''}>Left</option>
                        <option value="center"${cfg.textAlign === 'center' ? ' selected' : ''}>Center</option>
                        <option value="right"${cfg.textAlign === 'right' ? ' selected' : ''}>Right</option>
                    </select>
                </div>
                <div class="control-field">
                    <label for="carousel-valign">Vertical align</label>
                    <select id="carousel-valign" class="select input" data-carousel-field="verticalAlign">
                        <option value="top"${cfg.verticalAlign === 'top' ? ' selected' : ''}>Top</option>
                        <option value="center"${cfg.verticalAlign === 'center' ? ' selected' : ''}>Center</option>
                        <option value="bottom"${cfg.verticalAlign === 'bottom' ? ' selected' : ''}>Bottom</option>
                    </select>
                </div>
            </div>
            <div class="builder-card-heading"><div><h3>Colors, typography &amp; spacing</h3><p class="display-muted">Colors support #RRGGBBAA hex and variable bindings via <code>{}</code>.</p></div></div>
            <div class="control-grid">
                ${colorField('carousel-bg', 'Card background', 'background', cfg.background, '#0f172ad9')}
                ${colorField('carousel-accent', 'Accent / progress', 'accentColor', cfg.accentColor, '#818cf8')}
                ${colorField('carousel-title-col', 'Title color', 'titleColor', cfg.titleColor, '#f8fafc')}
                ${colorField('carousel-sub-col', 'Subtitle color', 'subtitleColor', cfg.subtitleColor, '#cbd5e1')}
                ${colorField('carousel-badge-bg', 'Badge background', 'badgeBackground', cfg.badgeBackground, '#6366f1')}
                ${colorField('carousel-badge-fg', 'Badge text', 'badgeTextColor', cfg.badgeTextColor, '#ffffff')}
                ${colorField('carousel-border', 'Border color', 'borderColor', cfg.borderColor, '#ffffff24')}
                <div class="control-field"><label for="carousel-font">Font family</label><div class="color-var-row"><input id="carousel-font" class="input" type="text" value="${esc(cfg.fontFamily)}" data-carousel-field="fontFamily" placeholder="sans-serif"><button type="button" class="btn btn-sm color-var-btn" data-carousel-pick-font title="Pick a Google Font, uploaded font, or variable">${VAR_PICKER_SVG}</button></div></div>
                <div class="control-field"><label for="carousel-font-size">Max title size (px)</label><input id="carousel-font-size" class="input" type="number" min="10" max="48" value="${cfg.fontSize}" data-carousel-num="fontSize"></div>
                <div class="control-field"><label for="carousel-padding">Card padding (px)</label><input id="carousel-padding" class="input" type="number" min="0" max="40" value="${cfg.padding}" data-carousel-num="padding"></div>
                <div class="control-field"><label for="carousel-radius">Card radius (px)</label><input id="carousel-radius" class="input" type="number" min="0" max="32" value="${cfg.radius}" data-carousel-num="radius"></div>
                <div class="control-field"><label for="carousel-border-width">Border width (px)</label><input id="carousel-border-width" class="input" type="number" min="0" max="6" step="0.5" value="${cfg.borderWidth}" data-carousel-num="borderWidth"></div>
            </div>
        `;
    }

    function render() {
        renderDesign();
        renderAppearance();
    }

    function handleClick(event) {
        const cfg = ensureCarousel();
        if (!cfg) return;
        const srcBtn = event.target.closest('[data-carousel-source]');
        if (srcBtn) {
            cfg.sourceMode = srcBtn.dataset.carouselSource;
            const draft = getDraft();
            if (cfg.sourceMode === 'set' && !draft.catalogId) draft.catalogId = (getSets() || [])[0]?.id || '';
            renderDesign();
            onChange();
            return;
        }
        const addBtn = event.target.closest('[data-slide-add]');
        if (addBtn) {
            if (cfg.slides.length >= 30) return;
            cfg.slides.push({ title: `Slide ${cfg.slides.length + 1}`, subtitle: '', badge: '', image: '', weight: 1 });
            renderDesign();
            onChange();
            return;
        }
        const pickImgBtn = event.target.closest('[data-slide-pick-image]');
        if (pickImgBtn && pickAsset) {
            const idx = Number(pickImgBtn.dataset.slidePickImage);
            if (!Number.isInteger(idx) || !cfg.slides[idx]) return;
            pickAsset(url => {
                if (!url) return;
                cfg.slides[idx].image = url;
                renderDesign();
                onChange();
            });
            return;
        }
        const remBtn = event.target.closest('[data-slide-remove]');
        if (remBtn) {
            const idx = Number(remBtn.dataset.slideRemove);
            if (Number.isInteger(idx) && idx >= 0 && idx < cfg.slides.length) {
                cfg.slides.splice(idx, 1);
                renderDesign();
                onChange();
            }
            return;
        }
        const themeBtn = event.target.closest('[data-carousel-theme]');
        if (themeBtn) {
            const id = themeBtn.dataset.carouselTheme;
            if (THEME_PRESETS[id]) {
                cfg.theme = id;
                Object.assign(cfg, THEME_PRESETS[id]);
                renderAppearance();
                onChange();
            }
            return;
        }
        const unbindBtn = event.target.closest('[data-carousel-unbind]');
        if (unbindBtn) {
            const field = unbindBtn.dataset.carouselUnbind;
            const preset = THEME_PRESETS[cfg.theme] || THEME_PRESETS.modern;
            cfg[field] = preset[field] || '#ffffff';
            renderAppearance();
            onChange();
            return;
        }
        const pickBtn = event.target.closest('[data-carousel-pick-color]');
        if (pickBtn && pickColor) {
            const field = pickBtn.dataset.carouselPickColor;
            pickColor({
                allowMember: cfg.sourceMode === 'set',
                onSelect: token => {
                    cfg[field] = token;
                    renderAppearance();
                    onChange();
                }
            });
            return;
        }
        if (event.target.closest('[data-carousel-pick-font]') && pickFont) {
            pickFont(font => {
                cfg.fontFamily = font;
                renderAppearance();
                onChange();
            });
        }
    }

    function handleInput(event) {
        const cfg = ensureCarousel();
        if (!cfg) return;
        const target = event.target;
        if (target.id === 'carousel-visible-cards') {
            const val = Number(target.value);
            if (Number.isFinite(val)) {
                cfg.visibleCards = Math.min(4, Math.max(2, Math.round(val)));
                onChange();
            }
            return;
        }
        if (target.dataset.slideField) {
            const idx = Number(target.dataset.slideIdx);
            const field = target.dataset.slideField;
            if (Number.isInteger(idx) && cfg.slides[idx]) {
                cfg.slides[idx][field] = field === 'weight' ? Math.min(100, Math.max(1, Math.round(Number(target.value) || 1))) : target.value;
                onChange();
            }
            return;
        }
        if (target.matches('[data-carousel-set]')) {
            getDraft().catalogId = target.value;
            renderDesign();
            onChange();
            return;
        }
        if (target.dataset.carouselCheck) {
            cfg[target.dataset.carouselCheck] = target.checked;
            onChange();
            return;
        }
        if (target.dataset.carouselColor) {
            const field = target.dataset.carouselColor;
            const cur = String(cfg[field] || '');
            const alpha = /^#[a-f0-9]{8}$/i.test(cur) ? cur.slice(7) : '';
            cfg[field] = `${target.value}${alpha}`;
            const textInput = target.parentElement?.querySelector(`[data-carousel-field="${field}"]`);
            if (textInput) textInput.value = cfg[field];
            onChange();
            return;
        }
        if (target.dataset.carouselNum) {
            const val = Number(target.value);
            if (Number.isFinite(val)) {
                cfg[target.dataset.carouselNum] = val;
                onChange();
            }
            return;
        }
        if (target.dataset.carouselField) {
            const field = target.dataset.carouselField;
            cfg[field] = target.value;
            if (field === 'layout' || field === 'orderMode') {
                renderDesign();
            }
            onChange();
        }
    }

    function clearDragVisuals() {
        if (!designRoot) return;
        designRoot.querySelectorAll('.carousel-slide-row').forEach(row => {
            row.style.opacity = '';
            row.style.borderTop = '';
        });
    }

    function bindDragAndDrop(root) {
        root.addEventListener('dragstart', event => {
            const row = event.target.closest('.carousel-slide-row');
            if (!row || event.target.closest('input, textarea, select, button')) {
                event.preventDefault();
                return;
            }
            dragSlideIndex = Number(row.dataset.slideIndex);
            row.style.opacity = '0.45';
            event.dataTransfer.effectAllowed = 'move';
            try { event.dataTransfer.setData('text/plain', String(dragSlideIndex)); } catch { /* ignore */ }
        });
        root.addEventListener('dragover', event => {
            if (dragSlideIndex === null) return;
            const row = event.target.closest('.carousel-slide-row');
            if (!row) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            root.querySelectorAll('.carousel-slide-row').forEach(r => { r.style.borderTop = ''; });
            if (Number(row.dataset.slideIndex) !== dragSlideIndex) {
                row.style.borderTop = '2px solid var(--accent)';
            }
        });
        root.addEventListener('dragleave', event => {
            const row = event.target.closest('.carousel-slide-row');
            if (row) row.style.borderTop = '';
        });
        root.addEventListener('drop', event => {
            if (dragSlideIndex === null) return;
            const row = event.target.closest('.carousel-slide-row');
            const cfg = ensureCarousel();
            clearDragVisuals();
            if (!row || !cfg) { dragSlideIndex = null; return; }
            event.preventDefault();
            const targetIndex = Number(row.dataset.slideIndex);
            const fromIndex = dragSlideIndex;
            dragSlideIndex = null;
            if (!Number.isInteger(fromIndex) || !Number.isInteger(targetIndex) || fromIndex === targetIndex) return;
            const [moved] = cfg.slides.splice(fromIndex, 1);
            if (!moved) return;
            cfg.slides.splice(targetIndex, 0, moved);
            renderDesign();
            onChange();
        });
        root.addEventListener('dragend', () => {
            dragSlideIndex = null;
            clearDragVisuals();
        });
    }

    if (designRoot) {
        designRoot.addEventListener('click', handleClick);
        designRoot.addEventListener('input', handleInput);
        designRoot.addEventListener('change', handleInput);
        bindDragAndDrop(designRoot);
    }
    if (appearanceRoot) {
        appearanceRoot.addEventListener('click', handleClick);
        appearanceRoot.addEventListener('input', handleInput);
        appearanceRoot.addEventListener('change', handleInput);
    }

    return { render, renderDesign, renderAppearance };
}
