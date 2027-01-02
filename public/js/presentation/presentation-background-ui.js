import { esc, toast } from '../editor/editor-state.js';
import { slideBgCss } from './presentation-filmstrip.js';

const clone = value => JSON.parse(JSON.stringify(value));

const SOLID_SWATCHES = ['#07080c', '#0f172a', '#111827', '#1e1b4b', '#052e16', '#1c0a0a', '#f8fafc'];
const PATTERN_MOTIONS = [
    ['drift', 'Drift'], ['fall', 'Fall'], ['sway', 'Sway'], ['pulse', 'Pulse'],
    ['orbit', 'Orbit'], ['sweep', 'Sweep'], ['aurora', 'Aurora'], ['pan', 'Pan'], ['none', 'Static (None)']
];

function toHex6(color, fallback = '#0b1024') {
    const s = String(color || '').trim();
    if (/^#[0-9a-fA-F]{6,8}$/.test(s)) return s.slice(0, 7);
    if (/^#[0-9a-fA-F]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
    return fallback;
}

function getPatternOptions() {
    const cat = window.StreamPulsePatternCatalog;
    const ids = Array.isArray(cat?.PATTERNS) && cat.PATTERNS.length
        ? cat.PATTERNS
        : ['starfield', 'grid', 'hexagons', 'waves', 'rings', 'sparkles', 'dots', 'confetti', 'circuit', 'honeycomb'];
    const caps = cat?.PATTERN_CAPABILITIES || {};
    return ids.map(id => [id, caps[id]?.label || id.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())]);
}

function getQuickPalettes() {
    const lib = window.StreamPulsePalettes?.getAll?.();
    if (Array.isArray(lib) && lib.length) return lib.slice(0, 8);
    return [
        { id: 'midnight', name: 'Midnight', colors: ['#0b1024', '#1d3557', '#457b9d'], angle: 145 },
        { id: 'sunset', name: 'Sunset', colors: ['#1f1135', '#7c2d64', '#f97316'], angle: 135 },
        { id: 'emerald', name: 'Emerald', colors: ['#052e16', '#065f46', '#10b981'], angle: 145 },
        { id: 'royal', name: 'Royal', colors: ['#0f172a', '#312e81', '#6366f1'], angle: 135 },
        { id: 'crimson', name: 'Crimson', colors: ['#1c0a0a', '#7f1d1d', '#dc2626'], angle: 145 },
        { id: 'slate', name: 'Slate', colors: ['#09090b', '#1e293b', '#334155'], angle: 180 }
    ];
}

export function describeBackground(bg, isDeck = false) {
    const mode = isDeck ? (bg?.type || 'solid') : (bg?.mode || 'inherit');
    switch (mode) {
        case 'inherit': return 'Deck Default';
        case 'transparent': return 'Transparent (Alpha)';
        case 'solid': return `Solid · ${toHex6(bg?.color1, '#07080c')}`;
        case 'gradient': return Array.isArray(bg?.paletteColors) && bg.paletteColors.length >= 3
            ? `Palette (${bg.paletteColors.length} stops)`
            : `Gradient · ${bg?.angle ?? 180}°`;
        case 'pattern': return `Pattern · ${bg?.patternPreset || 'starfield'}`;
        case 'image': return bg?.mediaUrl ? `Image · ${bg.mediaUrl.split('/').pop().slice(0, 24)}` : 'Image (none selected)';
        case 'video': return bg?.mediaUrl ? `Video · ${bg.mediaUrl.split('/').pop().slice(0, 24)}` : 'Video (none selected)';
        default: return mode;
    }
}

function deckBgToSlideShape(deckBg = {}) {
    const mode = ['transparent', 'solid', 'gradient', 'pattern', 'image', 'video'].includes(deckBg.type) ? deckBg.type : 'solid';
    return {
        mode,
        color1: deckBg.color1 || '#07080CFF',
        color2: deckBg.color2 || '#11141FFF',
        angle: deckBg.angle ?? 180,
        paletteColors: Array.isArray(deckBg.paletteColors) ? [...deckBg.paletteColors] : [],
        patternPreset: deckBg.patternPreset || 'starfield',
        patternScale: deckBg.patternScale ?? 100,
        patternMotion: deckBg.patternMotion || 'drift',
        patternSpeed: deckBg.patternSpeed ?? 0.5,
        patternOpacity: deckBg.patternOpacity ?? 0.65,
        patternColor: deckBg.patternColor || '#38BDF8FF',
        patternColor2: deckBg.patternColor2 || '#818CF8FF',
        patternPalette: deckBg.patternPalette || 'dual',
        patternCustomColors: Array.isArray(deckBg.patternCustomColors) ? [...deckBg.patternCustomColors] : [],
        mediaUrl: deckBg.mediaUrl || '',
        mediaFit: deckBg.mediaFit || 'cover',
        mediaOpacity: deckBg.mediaOpacity ?? 1,
        mediaBlur: deckBg.mediaBlur ?? 0,
        mediaAutoplay: deckBg.mediaAutoplay !== false,
        mediaLoop: deckBg.mediaLoop !== false,
        mediaMuted: deckBg.mediaMuted !== false,
        mediaVolume: deckBg.mediaVolume ?? 80
    };
}

function slideShapeToDeckBg(prevDeckBg = {}, bg = {}) {
    return {
        ...prevDeckBg,
        type: ['transparent', 'solid', 'gradient', 'pattern', 'image', 'video'].includes(bg.mode) ? bg.mode : 'solid',
        color1: bg.color1 || '#07080CFF',
        color2: bg.color2 || '#11141FFF',
        angle: bg.angle ?? 180,
        paletteColors: Array.isArray(bg.paletteColors) ? [...bg.paletteColors] : [],
        patternPreset: bg.patternPreset || 'starfield',
        patternScale: bg.patternScale ?? 100,
        patternMotion: bg.patternMotion || 'drift',
        patternSpeed: bg.patternSpeed ?? 0.5,
        patternOpacity: bg.patternOpacity ?? 0.65,
        patternColor: bg.patternColor || '#38BDF8FF',
        patternColor2: bg.patternColor2 || '#818CF8FF',
        patternPalette: bg.patternPalette || 'dual',
        patternCustomColors: Array.isArray(bg.patternCustomColors) ? [...bg.patternCustomColors] : [],
        mediaUrl: bg.mediaUrl || '',
        mediaFit: bg.mediaFit || 'cover',
        mediaOpacity: bg.mediaOpacity ?? 1,
        mediaBlur: bg.mediaBlur ?? 0,
        mediaAutoplay: bg.mediaAutoplay !== false,
        mediaLoop: bg.mediaLoop !== false,
        mediaMuted: bg.mediaMuted !== false,
        mediaVolume: bg.mediaVolume ?? 80
    };
}

function buildEditorBodyHtml(bg, { allowInherit = true, projectBg = null } = {}) {
    const mode = bg.mode || (allowInherit ? 'inherit' : 'solid');
    const previewCss = slideBgCss(projectBg, allowInherit ? bg : { ...bg, mode });
    const patOpts = getPatternOptions();
    const palettes = getQuickPalettes();
    const activeStops = Array.isArray(bg.paletteColors) && bg.paletteColors.length >= 2 ? bg.paletteColors : null;

    return `
        <div class="ps-bg-preview-card">
            <div class="ps-bg-preview-swatch" style="background:${previewCss};">
                ${mode === 'video' && bg.mediaUrl ? `<video src="${esc(bg.mediaUrl)}" muted autoplay loop playsinline></video>` : ''}
            </div>
            <div class="ps-bg-preview-meta">
                <strong>${esc(describeBackground(bg, false))}</strong>
                ${mode === 'inherit' && projectBg ? `<span class="hint">Deck default: ${esc(describeBackground(projectBg, true))}</span>` : ''}
            </div>
        </div>
        <label>Background Mode
            <select data-bg-field="mode">
                ${allowInherit ? `<option value="inherit"${mode === 'inherit' ? ' selected' : ''}>Inherit Deck Default</option>` : ''}
                <option value="transparent"${mode === 'transparent' ? ' selected' : ''}>Transparent (Alpha)</option>
                <option value="solid"${mode === 'solid' ? ' selected' : ''}>Solid Color</option>
                <option value="gradient"${mode === 'gradient' ? ' selected' : ''}>Gradient / Shared Palette</option>
                <option value="pattern"${mode === 'pattern' ? ' selected' : ''}>Procedural Pattern</option>
                <option value="image"${mode === 'image' ? ' selected' : ''}>Background Image</option>
                <option value="video"${mode === 'video' ? ' selected' : ''}>Background Video</option>
            </select>
        </label>
        ${mode === 'inherit' ? `
            <button type="button" class="ps-cue-actions-btn" data-bg-open-deck-default>
                <span>Edit Deck Default Background…</span>
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>
            </button>
        ` : ''}
        ${mode === 'solid' ? `
            <div class="ps-bg-color-line">
                <input type="color" data-bg-field="color1" value="${esc(toHex6(bg.color1, '#07080c'))}">
                <input type="text" data-bg-field="color1Text" value="${esc(bg.color1 || '#07080CFF')}" maxlength="24" placeholder="#07080CFF">
            </div>
            <div class="ps-bg-swatches">
                ${SOLID_SWATCHES.map(hex => `<button type="button" class="ps-bg-swatch-btn" data-bg-solid="${hex}" title="${hex}" style="background:${hex};"></button>`).join('')}
            </div>
        ` : ''}
        ${mode === 'gradient' ? `
            <div class="ps-bg-row2">
                <label>Start Color<input type="color" data-bg-field="color1" value="${esc(toHex6(bg.color1, '#0b1024'))}"></label>
                <label>End Color<input type="color" data-bg-field="color2" value="${esc(toHex6(bg.color2, '#1b2b52'))}"></label>
            </div>
            <label><span>Angle (<span data-bg-angle-label>${bg.angle ?? 180}</span>°)</span>
                <input type="range" data-bg-field="angle" min="0" max="360" step="5" value="${bg.angle ?? 180}">
            </label>
            <div class="ps-bg-pal-head">
                <span class="hint">Shared Color Palettes</span>
                <button type="button" class="ps-rail-btn" data-bg-open-palettes>Palette Library…</button>
            </div>
            <div class="ps-bg-palette-chips">
                ${palettes.map(p => `<button type="button" class="ps-bg-pal-chip" data-bg-pal="${esc(p.colors.join(','))}" data-bg-pal-angle="${p.angle ?? 135}" title="${esc(p.name)}" style="background:linear-gradient(135deg,${p.colors.join(',')});"></button>`).join('')}
            </div>
            ${activeStops ? `
                <div class="ps-bg-stops-bar">
                    <span class="hint">Active stops (${activeStops.length})</span>
                    <button type="button" class="ps-rail-btn" data-bg-clear-stops>2-Color</button>
                </div>
            ` : ''}
        ` : ''}
        ${mode === 'pattern' ? `
            <label>Pattern Preset
                <select data-bg-field="patternPreset">
                    ${patOpts.map(([id, label]) => `<option value="${esc(id)}"${(bg.patternPreset || 'starfield') === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                </select>
            </label>
            <div class="ps-bg-row2">
                <label>Base<input type="color" data-bg-field="color1" value="${esc(toHex6(bg.color1, '#07080c'))}"></label>
                <label>Accent<input type="color" data-bg-field="patternColor" value="${esc(toHex6(bg.patternColor, '#38bdf8'))}"></label>
            </div>
            <div class="ps-bg-row2">
                <label>Secondary<input type="color" data-bg-field="patternColor2" value="${esc(toHex6(bg.patternColor2, '#818cf8'))}"></label>
                <label>Motion
                    <select data-bg-field="patternMotion">
                        ${PATTERN_MOTIONS.map(([id, label]) => `<option value="${id}"${(bg.patternMotion || 'drift') === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </label>
            </div>
            <div class="ps-bg-row2">
                <label>Scale (${Math.round(bg.patternScale ?? 100)}%)<input type="range" data-bg-field="patternScale" min="20" max="300" step="5" value="${bg.patternScale ?? 100}"></label>
                <label>Opacity (${Math.round((bg.patternOpacity ?? 0.65) * 100)}%)<input type="range" data-bg-field="patternOpacity" min="0.05" max="1" step="0.05" value="${bg.patternOpacity ?? 0.65}"></label>
            </div>
            <div class="ps-bg-pal-head">
                <span class="hint">Pattern Speed (${Number(bg.patternSpeed ?? 0.5).toFixed(1)}x)</span>
                <button type="button" class="ps-rail-btn" data-bg-open-palettes>Palette Library…</button>
            </div>
            <input type="range" data-bg-field="patternSpeed" min="0" max="4" step="0.1" value="${bg.patternSpeed ?? 0.5}">
        ` : ''}
        ${mode === 'image' || mode === 'video' ? `
            <div class="ps-bg-media-actions">
                <button type="button" class="primary ps-bg-pick-btn" data-bg-pick-asset="${mode}">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                    <span>Choose ${mode === 'video' ? 'Video' : 'Image'} from Asset Library…</span>
                </button>
                ${bg.mediaUrl ? `<button type="button" class="ps-rail-btn" data-bg-clear-media title="Clear media URL">Clear</button>` : ''}
            </div>
            <label>Or Direct Media URL
                <input type="text" data-bg-field="mediaUrl" value="${esc(bg.mediaUrl || '')}" placeholder="/custom-overlay-assets/...">
            </label>
            <div class="ps-bg-row2">
                <label>Fit
                    <select data-bg-field="mediaFit">
                        <option value="cover"${(bg.mediaFit || 'cover') === 'cover' ? ' selected' : ''}>Cover (Fill)</option>
                        <option value="contain"${bg.mediaFit === 'contain' ? ' selected' : ''}>Contain (Fit)</option>
                        <option value="contain-blur"${bg.mediaFit === 'contain-blur' ? ' selected' : ''}>Contain + Blur Fill</option>
                    </select>
                </label>
                <label>Blur (${Math.round(bg.mediaBlur ?? 0)}px)
                    <input type="range" data-bg-field="mediaBlur" min="0" max="40" step="1" value="${bg.mediaBlur ?? 0}">
                </label>
            </div>
            <label>Media Opacity (${Math.round((bg.mediaOpacity ?? 1) * 100)}%)
                <input type="range" data-bg-field="mediaOpacity" min="0" max="1" step="0.05" value="${bg.mediaOpacity ?? 1}">
            </label>
            ${mode === 'video' ? `
                <div class="ps-bg-checks">
                    <label><input type="checkbox" data-bg-field="mediaAutoplay"${bg.mediaAutoplay !== false ? ' checked' : ''}> Autoplay</label>
                    <label><input type="checkbox" data-bg-field="mediaLoop"${bg.mediaLoop !== false ? ' checked' : ''}> Loop</label>
                    <label><input type="checkbox" data-bg-field="mediaMuted"${bg.mediaMuted !== false ? ' checked' : ''}> Muted</label>
                </div>
            ` : ''}
        ` : ''}
    `;
}

function bindEditorEvents(container, getBg, setBg, { openAssetPicker, onOpenDeckDefault, onRerender }) {
    container.querySelector('[data-bg-open-deck-default]')?.addEventListener('click', () => onOpenDeckDefault?.());

    container.querySelector('[data-bg-pick-asset]')?.addEventListener('click', () => {
        const btn = container.querySelector('[data-bg-pick-asset]');
        const kind = btn?.dataset.bgPickAsset === 'video' ? 'video' : 'image';
        const cur = getBg();
        openAssetPicker({
            kind,
            currentUrl: cur.mediaUrl || '',
            title: kind === 'video' ? 'Choose Background Video' : 'Choose Background Image'
        }, url => {
            if (!url) return;
            setBg({ ...getBg(), mode: kind, mediaUrl: url });
            onRerender();
            toast(`Applied background ${kind}`, 'success');
        });
    });

    container.querySelector('[data-bg-clear-media]')?.addEventListener('click', () => {
        setBg({ ...getBg(), mediaUrl: '' });
        onRerender();
    });

    container.querySelector('[data-bg-clear-stops]')?.addEventListener('click', () => {
        const cur = getBg();
        setBg({ ...cur, paletteColors: [] });
        onRerender();
    });

    container.querySelector('[data-bg-open-palettes]')?.addEventListener('click', () => {
        const lib = window.StreamPulsePalettes;
        if (!lib?.openManagerModal) {
            toast('Palette library unavailable', 'info');
            return;
        }
        const cur = getBg();
        const isPat = cur.mode === 'pattern';
        const seedColors = isPat
            ? (cur.patternCustomColors?.length >= 2 ? cur.patternCustomColors : [toHex6(cur.patternColor, '#38bdf8'), toHex6(cur.patternColor2, '#818cf8')])
            : (cur.paletteColors?.length >= 2 ? cur.paletteColors : [toHex6(cur.color1, '#0b1024'), toHex6(cur.color2, '#1b2b52')]);
        lib.openManagerModal({
            colors: seedColors,
            angle: cur.angle ?? 135,
            onApply: applied => {
                if (!applied?.colors?.length) return;
                const latest = getBg();
                if (latest.mode === 'pattern') {
                    setBg({
                        ...latest,
                        patternPalette: 'custom',
                        patternCustomColors: applied.colors,
                        patternColor: applied.colors[0],
                        patternColor2: applied.colors[applied.colors.length - 1]
                    });
                } else {
                    setBg({
                        ...latest,
                        mode: 'gradient',
                        color1: applied.colors[0],
                        color2: applied.colors[applied.colors.length - 1],
                        paletteColors: applied.colors,
                        angle: applied.angle ?? latest.angle ?? 135
                    });
                }
                onRerender();
                toast(`Applied palette "${applied.name || 'Custom'}"`, 'success');
            }
        });
    });

    container.querySelectorAll('[data-bg-solid]').forEach(btn => {
        btn.addEventListener('click', () => {
            setBg({ ...getBg(), mode: 'solid', color1: `${btn.dataset.bgSolid}FF` });
            onRerender();
        });
    });

    container.querySelectorAll('[data-bg-pal]').forEach(btn => {
        btn.addEventListener('click', () => {
            const cols = btn.dataset.bgPal.split(',').filter(Boolean);
            const angle = Number(btn.dataset.bgPalAngle) || 135;
            setBg({
                ...getBg(),
                mode: 'gradient',
                color1: cols[0] || '#0b1024',
                color2: cols[cols.length - 1] || '#1b2b52',
                paletteColors: cols,
                angle
            });
            onRerender();
        });
    });

    container.querySelectorAll('[data-bg-field]').forEach(input => {
        const field = input.dataset.bgField;
        const ev = (input.tagName === 'SELECT' || input.type === 'checkbox') ? 'change' : 'input';
        input.addEventListener(ev, () => {
            const cur = { ...getBg() };
            if (field === 'mode') {
                cur.mode = input.value;
                setBg(cur);
                onRerender();
                return;
            }
            if (field === 'color1Text') {
                cur.color1 = input.value.trim();
            } else if (input.type === 'checkbox') {
                cur[field] = input.checked;
            } else if (['angle', 'mediaOpacity', 'mediaBlur', 'patternScale', 'patternOpacity', 'patternSpeed'].includes(field)) {
                cur[field] = Number(input.value);
                if (field === 'angle') {
                    const lbl = container.querySelector('[data-bg-angle-label]');
                    if (lbl) lbl.textContent = String(cur.angle);
                }
            } else {
                cur[field] = input.value;
                if (field === 'color1' || field === 'color2') cur.paletteColors = [];
                if (field === 'patternColor' || field === 'patternColor2') {
                    cur.patternPalette = 'dual';
                    cur.patternCustomColors = [];
                }
            }
            setBg(cur);
            const swatch = container.querySelector('.ps-bg-preview-swatch');
            if (swatch && field !== 'mediaUrl') {
                // Keep live swatch synced without tearing down range drag focus
                const nextCss = slideBgCss(null, cur);
                if (cur.mode !== 'inherit') swatch.style.background = nextCss;
            }
            if (field === 'mediaUrl') onRerender();
        });
    });
}

export function createPresentationBackgroundUI({
    getProject,
    getSlideCue,
    openAssetPicker,
    onSlideBackgroundChange,
    onSaveDeckBackground
}) {
    const engine = window.StreamPulseCreditSuiteEngine;
    let deckDialog = null;

    function mountSlideBackgroundTab(container) {
        const project = getProject();
        const cue = getSlideCue();
        if (!container || !project || !cue) return;
        const getBg = () => cue.background || { mode: 'inherit' };
        const setBg = next => {
            cue.background = engine.normalizeSlideBackground(next);
            onSlideBackgroundChange();
        };
        const render = () => {
            container.innerHTML = buildEditorBodyHtml(getBg(), {
                allowInherit: true,
                projectBg: project.background
            });
            bindEditorEvents(container, getBg, setBg, {
                openAssetPicker,
                onOpenDeckDefault: () => openDeckBackgroundDialog(),
                onRerender: render
            });
        };
        render();
    }

    function openDeckBackgroundDialog() {
        const project = getProject();
        if (!project) return;
        if (!deckDialog) {
            deckDialog = document.createElement('dialog');
            deckDialog.id = 'ps-deck-bg-dialog';
            deckDialog.className = 'ps-actions-dialog';
            document.body.appendChild(deckDialog);
            deckDialog.addEventListener('click', e => { if (e.target === deckDialog) deckDialog.close(); });
        }
        let draft = deckBgToSlideShape(project.background);
        const render = () => {
            deckDialog.innerHTML = `
                <div class="ps-act-modal-head">
                    <div>
                        <h3>Deck Default Background</h3>
                        <span class="hint">Applies to every slide set to "Inherit Deck Default" in ${esc(project.name || 'this deck')}.</span>
                    </div>
                    <button type="button" id="ps-deck-bg-close" class="ps-rail-btn">Cancel</button>
                </div>
                <div class="ps-deck-bg-body" id="ps-deck-bg-body"></div>
                <div class="ps-act-modal-foot" style="justify-content:flex-end;">
                    <button type="button" id="ps-deck-bg-cancel">Cancel</button>
                    <button type="button" id="ps-deck-bg-save" class="primary">Save Deck Background</button>
                </div>
            `;
            const body = deckDialog.querySelector('#ps-deck-bg-body');
            body.innerHTML = buildEditorBodyHtml(draft, { allowInherit: false, projectBg: null });
            bindEditorEvents(body, () => draft, next => { draft = engine.normalizeSlideBackground({ ...next, mode: next.mode || 'solid' }); }, {
                openAssetPicker,
                onOpenDeckDefault: null,
                onRerender: render
            });
            deckDialog.querySelector('#ps-deck-bg-close')?.addEventListener('click', () => deckDialog.close());
            deckDialog.querySelector('#ps-deck-bg-cancel')?.addEventListener('click', () => deckDialog.close());
            deckDialog.querySelector('#ps-deck-bg-save')?.addEventListener('click', async () => {
                const nextDeckBg = slideShapeToDeckBg(clone(project.background || {}), draft);
                deckDialog.close();
                await onSaveDeckBackground(nextDeckBg);
            });
        };
        render();
        if (!deckDialog.open) deckDialog.showModal();
    }

    return {
        mountSlideBackgroundTab,
        openDeckBackgroundDialog,
        destroy() {
            deckDialog?.remove();
            deckDialog = null;
        }
    };
}
