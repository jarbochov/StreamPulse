const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const PLAY_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>';

function buildFontOptionsHtml(currentFont) {
    const shared = window.OverlayShared || {};
    const uploaded = (typeof shared.assetFonts === 'function' ? shared.assetFonts() : [])
        .map(f => (typeof f === 'string' ? f : (f?.family || f?.name || '')))
        .filter(Boolean);
    const google = Array.isArray(shared.GOOGLE_FONTS) && shared.GOOGLE_FONTS.length
        ? shared.GOOGLE_FONTS
        : ['Inter', 'Montserrat', 'Oswald', 'Bebas Neue', 'Rajdhani', 'Orbitron', 'Poppins', 'Roboto', 'JetBrains Mono'];
    const system = [
        ['sans-serif', 'System Sans-Serif'],
        ['Arial, sans-serif', 'Arial'],
        ['Georgia, serif', 'Georgia'],
        ['Impact, sans-serif', 'Impact'],
        ['monospace', 'Monospace']
    ];
    const cleanCur = String(currentFont || 'Inter').trim();
    const seen = new Set();
    const opt = (val, label) => {
        seen.add(val);
        return `<option value="${esc(val)}"${cleanCur === val ? ' selected' : ''}>${esc(label)}</option>`;
    };
    let html = '';
    if (uploaded.length) {
        html += `<optgroup label="Uploaded Fonts">${uploaded.map(f => opt(f, f)).join('')}</optgroup>`;
    }
    html += `<optgroup label="Google Fonts">${google.map(f => opt(f, f)).join('')}</optgroup>`;
    html += `<optgroup label="System Fonts">${system.map(([v, l]) => opt(v, l)).join('')}</optgroup>`;
    if (cleanCur && !seen.has(cleanCur)) {
        html = `<optgroup label="Custom / Variable"><option value="${esc(cleanCur)}" selected>${esc(cleanCur)}</option></optgroup>${html}`;
    }
    return html;
}

function buildBorderStyleOptionsHtml(currentStyle) {
    const groups = window.OverlayShared?.BORDER_STYLE_GROUPS || [
        { label: 'Standard', options: [{ id: 'solid', label: 'Solid' }, { id: 'dashed', label: 'Dashed' }, { id: 'dotted', label: 'Dotted' }, { id: 'double', label: 'Double' }] }
    ];
    const cur = currentStyle || 'solid';
    return groups.map(g =>
        `<optgroup label="${esc(g.label)}">${(g.options || []).map(o => `<option value="${esc(o.id)}"${cur === o.id ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>`
    ).join('');
}

function buildBorderAnimOptionsHtml(currentAnim) {
    const groups = window.OverlayShared?.BORDER_ANIMATION_GROUPS || [
        { label: 'Beams & Energy', options: [{ id: 'rotating', label: 'Rotating beam (spotlight)' }, { id: 'dual-beam', label: 'Twin chasing beams' }, { id: 'laser-scan', label: 'Laser scanner sweep' }, { id: 'plasma', label: 'Electric plasma arc' }] },
        { label: 'Glow & Pulse', options: [{ id: 'radial', label: 'Radial rotating' }, { id: 'pulsing', label: 'Pulsing glow' }, { id: 'neon-flicker', label: 'Neon flicker' }, { id: 'heartbeat', label: 'Heartbeat' }] },
        { label: 'Color & Perimeter', options: [{ id: 'gradient', label: 'Gradient sweep' }, { id: 'rainbow', label: 'Rainbow cycle' }, { id: 'marching', label: 'Marching ants' }] }
    ];
    const cur = currentAnim || 'none';
    return `<option value="none"${cur === 'none' ? ' selected' : ''}>None (static)</option>`
        + groups.map(g =>
            `<optgroup label="${esc(g.label)}">${(g.options || []).map(o => `<option value="${esc(o.id)}"${cur === o.id ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>`
        ).join('');
}

const THEME_PRESETS = {
    hype: {
        label: 'Hype Glass',
        swatches: ['#0f172a', '#38bdf8', '#ef4444'],
        style: { bgMode: 'glass', bgColor: '#0f172acc', backdropBlur: 12, borderWidth: 2, borderRadius: 24, borderStyle: 'solid', borderColor: '#38bdf866', shadow: 'medium', padding: 28, fontFamily: 'Inter', fontWeight: '900', textShadow: true, textStrokeWidth: 0 }
    },
    floating: {
        label: 'Floating Text',
        swatches: ['transparent', '#ffffff', '#f59e0b'],
        style: { bgMode: 'transparent', bgColor: '#00000000', backdropBlur: 0, borderWidth: 0, borderRadius: 0, borderStyle: 'solid', borderColor: '#00000000', shadow: 'none', padding: 0, fontFamily: 'Bebas Neue', fontWeight: '900', textShadow: true, textStrokeWidth: 2, textStrokeColor: '#000000cc' }
    },
    neon: {
        label: 'Neon Arcade',
        swatches: ['#120824', '#e879f9', '#22d3ee'],
        style: { bgMode: 'gradient', bgGradientType: 'linear', bgGradientAngle: 135, bgGradientColors: ['#120824eb', '#240b3beb'], backdropBlur: 8, borderWidth: 3, borderRadius: 14, borderStyle: 'solid', borderColor: '#22d3eeaa', shadow: 'neon', padding: 28, fontFamily: 'Orbitron', fontWeight: '900', textShadow: true, textStrokeWidth: 0 }
    },
    esports: {
        label: 'Esports HUD',
        swatches: ['#090d16', '#38bdf8', '#1e3a5f'],
        style: { bgMode: 'gradient', bgGradientType: 'linear', bgGradientAngle: 160, bgGradientColors: ['#090d16f2', '#111c33f2'], backdropBlur: 6, borderWidth: 2, borderRadius: 8, borderStyle: 'solid', borderColor: '#38bdf866', shadow: 'dramatic', padding: 26, fontFamily: 'Rajdhani', fontWeight: '800', textShadow: true, textStrokeWidth: 0 }
    },
    minimal: {
        label: 'Minimal Card',
        swatches: ['#111827', '#f8fafc', '#374151'],
        style: { bgMode: 'solid', bgColor: '#111827e6', backdropBlur: 0, borderWidth: 1, borderRadius: 16, borderStyle: 'solid', borderColor: '#ffffff24', shadow: 'subtle', padding: 24, fontFamily: 'Montserrat', fontWeight: '800', textShadow: false, textStrokeWidth: 0 }
    }
};

export function defaultCountdownStages() {
    return [
        {
            id: 'stage_1',
            label: 'Early Countdown',
            fromSeconds: 600,
            toSeconds: 60,
            startSize: 22,
            endSize: 36,
            textColor: '#f8fafc',
            accentColor: '#38bdf8',
            borderColor: '#38bdf866',
            bgColor: '',
            glowIntensity: 25,
            vignetteOpacity: 0,
            motion: 'none',
            tickSound: 'none'
        },
        {
            id: 'stage_2',
            label: 'Final Minute',
            fromSeconds: 60,
            toSeconds: 10,
            startSize: 36,
            endSize: 64,
            textColor: '#fef3c7',
            accentColor: '#f59e0b',
            borderColor: '#f59e0b99',
            bgColor: '',
            glowIntensity: 55,
            vignetteOpacity: 20,
            motion: 'pulse',
            tickSound: 'soft-tick'
        },
        {
            id: 'stage_3',
            label: 'Final 10 Seconds',
            fromSeconds: 10,
            toSeconds: 0,
            startSize: 64,
            endSize: 96,
            textColor: '#ffffff',
            accentColor: '#ef4444',
            borderColor: '#ef4444cc',
            bgColor: '',
            glowIntensity: 90,
            vignetteOpacity: 55,
            motion: 'heartbeat',
            tickSound: 'beep'
        }
    ];
}

export function defaultCountdown() {
    return {
        timerId: '',
        title: '',
        showTimerTitle: false,
        anchor: 'center',
        glideToCenter: false,
        digitAnimation: 'slide-down',
        digitAnimMs: 340,
        autoTrimUnits: true,
        padLeadingUnit: false,
        showTenthsUnder: 0,
        showProgressBar: false,
        zeroBehavior: 'text',
        zeroText: 'LIVE NOW!',
        zeroSubtext: '',
        zeroAnimation: 'pop',
        zeroAutoHideSec: 0,
        zeroSound: 'none',
        soundVolume: 65,
        smoothColorBlend: true,
        scaleEasing: 'ease-in-out',
        previewDurationSec: 600,
        stages: defaultCountdownStages(),
        style: {
            bgMode: 'glass',
            bgColor: '#0f172acc',
            bgImageUrl: '',
            bgImageFit: 'cover',
            bgImageOpacity: 100,
            bgGradientType: 'linear',
            bgGradientAngle: 135,
            bgGradientPosition: 'center',
            bgGradientColors: ['#0f172ae6', '#1e293be6'],
            bgGradientPalette: '',
            bgGradientAnimate: false,
            bgGradientSpeed: 8,
            bgBrightness: 100,
            bgContrast: 100,
            bgSaturation: 100,
            backdropBlur: 12,
            borderWidth: 2,
            borderRadius: 24,
            borderStyle: 'solid',
            borderColor: '#38bdf866',
            borderGlow: { enabled: false, color: '#38bdf8', blur: 16, neon: false, inner: false },
            borderAnimation: { type: 'none', speed: 4, size: 35, color2: '#ffffff', color3: '', mode: 'spotlight', direction: 'cw' },
            shadow: 'medium',
            padding: 28,
            fontFamily: 'Inter',
            fontWeight: '900',
            fontStyle: 'normal',
            letterSpacing: 0.02,
            textShadow: true,
            textShadowColor: '#00000099',
            textShadowBlur: 18,
            textStrokeWidth: 0,
            textStrokeColor: '#000000cc'
        }
    };
}

function formatTimeInput(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
}

function parseTimeInput(raw, fallback) {
    const clean = String(raw ?? '').trim();
    if (!clean) return fallback;
    if (/^\d+$/.test(clean)) return Math.max(0, Math.min(86400, Number(clean)));
    const parts = clean.split(':').map(p => Number(p.trim()));
    if (parts.some(n => !Number.isFinite(n) || n < 0)) return fallback;
    if (parts.length === 2) return Math.max(0, Math.min(86400, Math.round(parts[0] * 60 + parts[1])));
    if (parts.length === 3) return Math.max(0, Math.min(86400, Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2])));
    return fallback;
}

function colorInput(attr, label, value, placeholder = '') {
    const hex6 = /^#[0-9a-f]{6}/i.test(value || '') ? value.slice(0, 7) : '#38bdf8';
    return `<label class="display-field"><span>${esc(label)}</span>
        <div class="cd-color-row">
            <input type="color" class="cd-color-swatch" value="${esc(hex6)}" data-cd-color-swatch="${esc(attr)}">
            <input type="text" class="input" ${attr} value="${esc(value || '')}" placeholder="${esc(placeholder || '#RRGGBB')}" style="flex:1;min-width:0;">
        </div>
    </label>`;
}

export function createCountdownDesigner(designHost, appearanceHost, { getDraft, getTimers, getPalettes, onChange, onPreviewTime, pickAsset, pickFont }) {
    const openStageExtras = new Set();
    let chainStages = true;

    function ensureConfig() {
        const draft = getDraft();
        if (!draft) return null;
        if (!draft.countdown || typeof draft.countdown !== 'object') {
            draft.countdown = defaultCountdown();
        }
        if (!Array.isArray(draft.countdown.stages) || !draft.countdown.stages.length) {
            draft.countdown.stages = defaultCountdownStages();
        }
        if (!draft.countdown.style || typeof draft.countdown.style !== 'object') {
            draft.countdown.style = defaultCountdown().style;
        }
        draft.countdown.style.borderGlow ||= { enabled: false, color: '#38bdf8', blur: 16, neon: false, inner: false };
        draft.countdown.style.borderAnimation ||= { type: 'none', speed: 4, size: 35, color2: '#ffffff', color3: '', mode: 'spotlight', direction: 'cw' };
        return draft.countdown;
    }

    function renderDesign() {
        if (!designHost) return;
        const cfg = ensureConfig();
        if (!cfg) return;
        const timers = Object.values(getTimers?.() || {}).filter(t => t && t.id);

        const timelineHtml = `<div class="cd-timeline" role="group" aria-label="Escalation stage timeline">
            ${cfg.stages.map((st, idx) => `
                <button type="button" class="cd-timeline-seg" data-cd-preview-stage="${idx}" title="Jump live preview to ${esc(st.label || `Stage ${idx + 1}`)}">
                    <span class="cd-timeline-seg-top">
                        <span class="cd-stage-dot" style="background:${esc(st.accentColor || '#38bdf8')};color:${esc(st.accentColor || '#38bdf8')};"></span>
                        <span>${esc(st.label || `Stage ${idx + 1}`)}</span>
                    </span>
                    <span class="cd-timeline-seg-meta">${formatTimeInput(st.fromSeconds)} &rarr; ${formatTimeInput(st.toSeconds)} · ${st.startSize}% &rarr; ${st.endSize}%</span>
                </button>
            `).join('')}
        </div>`;

        const stageCardsHtml = cfg.stages.map((st, idx) => {
            const isExtraOpen = openStageExtras.has(idx);
            const soundLabel = st.tickSound && st.tickSound !== 'none' ? st.tickSound : 'Silent';
            return `<div class="cd-stage-card" data-cd-stage-card="${idx}">
                <div class="cd-stage-head">
                    <div class="cd-stage-title-wrap">
                        <span class="cd-stage-dot" style="background:${esc(st.accentColor || '#38bdf8')};color:${esc(st.accentColor || '#38bdf8')};"></span>
                        <input class="input cd-stage-label-input" data-cd-stage="${idx}" data-cd-key="label" value="${esc(st.label)}" maxlength="60" aria-label="Stage ${idx + 1} label">
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;">
                        <button type="button" class="btn btn-sm" data-cd-preview-stage="${idx}" title="Preview this stage in the live canvas">${PLAY_ICON}<span>Preview</span></button>
                        ${cfg.stages.length > 1 ? `<button type="button" class="btn btn-sm" data-cd-stage-remove="${idx}" aria-label="Remove stage ${idx + 1}">&times;</button>` : ''}
                    </div>
                </div>
                <div class="cd-stage-primary">
                    <div>
                        <div class="cd-stage-box-title">Time Range (MM:SS)</div>
                        <div class="cd-range-pair">
                            <label class="display-field"><span>From</span><input class="input" data-cd-stage="${idx}" data-cd-time="fromSeconds" value="${esc(formatTimeInput(st.fromSeconds))}" placeholder="10:00" aria-label="Stage ${idx + 1} start time"></label>
                            <span class="cd-range-arrow" aria-hidden="true">&rarr;</span>
                            <label class="display-field"><span>To</span><input class="input" data-cd-stage="${idx}" data-cd-time="toSeconds" value="${esc(formatTimeInput(st.toSeconds))}" placeholder="1:00" aria-label="Stage ${idx + 1} end time"></label>
                        </div>
                    </div>
                    <div>
                        <div class="cd-stage-box-title">Screen Size Growth (%)</div>
                        <div class="cd-size-row">
                            <div class="cd-size-control">
                                <div class="cd-size-control-head"><span>Start</span><strong data-cd-size-out="${idx}:startSize">${st.startSize}%</strong></div>
                                <input class="input" type="range" min="8" max="120" data-cd-stage="${idx}" data-cd-key="startSize" value="${st.startSize}" aria-label="Stage ${idx + 1} start size">
                            </div>
                            <span class="cd-range-arrow" aria-hidden="true" style="padding:0;">&rarr;</span>
                            <div class="cd-size-control">
                                <div class="cd-size-control-head"><span>End</span><strong data-cd-size-out="${idx}:endSize">${st.endSize}%</strong></div>
                                <input class="input" type="range" min="8" max="140" data-cd-stage="${idx}" data-cd-key="endSize" value="${st.endSize}" aria-label="Stage ${idx + 1} end size">
                            </div>
                        </div>
                    </div>
                </div>
                <details class="cd-stage-more" data-cd-stage-extra="${idx}"${isExtraOpen ? ' open' : ''}>
                    <summary>Colors, Motion &amp; Tick Sound (${esc(st.motion === 'none' ? 'Static' : st.motion)} · ${esc(soundLabel)} · Glow ${st.glowIntensity}%)</summary>
                    <div class="cd-stage-more-body">
                        <div class="cd-grid">
                            <label class="display-field"><span>Stage motion</span>
                                <select class="input" data-cd-stage="${idx}" data-cd-key="motion">
                                    <option value="none"${st.motion === 'none' ? ' selected' : ''}>None</option>
                                    <option value="pulse"${st.motion === 'pulse' ? ' selected' : ''}>Gentle Pulse</option>
                                    <option value="heartbeat"${st.motion === 'heartbeat' ? ' selected' : ''}>Heartbeat</option>
                                    <option value="shake"${st.motion === 'shake' ? ' selected' : ''}>Hype Shake</option>
                                </select>
                            </label>
                            <label class="display-field"><span>Tick sound</span>
                                <select class="input" data-cd-stage="${idx}" data-cd-key="tickSound">
                                    <option value="none"${st.tickSound === 'none' ? ' selected' : ''}>Off (Silent)</option>
                                    <option value="soft-tick"${st.tickSound === 'soft-tick' ? ' selected' : ''}>Soft Tick</option>
                                    <option value="clock-tick"${st.tickSound === 'clock-tick' ? ' selected' : ''}>Clock Tick</option>
                                    <option value="woodblock"${st.tickSound === 'woodblock' ? ' selected' : ''}>Woodblock</option>
                                    <option value="beep"${st.tickSound === 'beep' ? ' selected' : ''}>Countdown Beep</option>
                                    <option value="deep-pulse"${st.tickSound === 'deep-pulse' ? ' selected' : ''}>Deep Pulse</option>
                                </select>
                            </label>
                            <label class="display-field"><span>Glow (${st.glowIntensity}%)</span><input class="input" type="range" min="0" max="100" data-cd-stage="${idx}" data-cd-key="glowIntensity" value="${st.glowIntensity}"></label>
                            <label class="display-field"><span>Screen vignette (${st.vignetteOpacity}%)</span><input class="input" type="range" min="0" max="95" data-cd-stage="${idx}" data-cd-key="vignetteOpacity" value="${st.vignetteOpacity}"></label>
                        </div>
                        <div class="cd-grid">
                            ${colorInput(`data-cd-stage="${idx}" data-cd-key="textColor"`, 'Digit color', st.textColor, '#ffffff')}
                            ${colorInput(`data-cd-stage="${idx}" data-cd-key="accentColor"`, 'Accent / Glow color', st.accentColor, '#38bdf8')}
                            ${colorInput(`data-cd-stage="${idx}" data-cd-key="borderColor"`, 'Border override', st.borderColor, 'Inherit')}
                            ${colorInput(`data-cd-stage="${idx}" data-cd-key="bgColor"`, 'Card BG override', st.bgColor, 'Inherit')}
                        </div>
                    </div>
                </details>
            </div>`;
        }).join('');

        designHost.innerHTML = `
            <div class="builder-card-heading">
                <div>
                    <h3>1. Timer &amp; Escalation Stages</h3>
                    <p class="display-muted">Set the time range (<code>MM:SS</code>) and screen size growth for each stage. Click any stage in the timeline bar to jump the preview.</p>
                </div>
            </div>
            <div class="cd-grid" style="margin-bottom:12px;">
                <label class="display-field"><span>Bound StreamPulse Timer</span>
                    <select class="input" data-cd-prop="timerId">
                        <option value="">(Preview / Pass ?timer= in URL)</option>
                        ${timers.map(t => `<option value="${esc(t.id)}"${cfg.timerId === t.id ? ' selected' : ''}>${esc(t.name || t.id)} (${t.kind || 'countdown'})</option>`).join('')}
                    </select>
                </label>
                <label class="display-field"><span>Custom title (optional)</span>
                    <input class="input" data-cd-prop="title" value="${esc(cfg.title)}" placeholder="STARTING SOON" maxlength="80">
                </label>
                <label class="display-field"><span>Preview total (MM:SS)</span>
                    <input class="input" data-cd-prop-time="previewDurationSec" value="${esc(formatTimeInput(cfg.previewDurationSec))}" placeholder="10:00">
                </label>
            </div>
            <div class="cd-checks" style="margin-top:0;margin-bottom:14px;">
                <label class="display-check"><input type="checkbox" data-cd-bool="showTimerTitle"${cfg.showTimerTitle ? ' checked' : ''}> Use timer name as title</label>
                <label class="display-check"><input type="checkbox" data-cd-bool="showProgressBar"${cfg.showProgressBar ? ' checked' : ''}> Show progress bar</label>
                <label class="display-check"><input type="checkbox" data-cd-bool="smoothColorBlend"${cfg.smoothColorBlend ? ' checked' : ''}> Smoothly blend colors between stages</label>
            </div>

                <div class="cd-micro-head">
                <span>Escalation Stages (${cfg.stages.length})</span>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <label class="display-check" style="text-transform:none;letter-spacing:0;font-weight:500;font-size:11.5px;color:var(--text-muted);"><input type="checkbox" data-cd-chain-toggle${chainStages ? ' checked' : ''}> Link adjacent stages</label>
                    ${cfg.stages.length < 6 ? '<button type="button" class="btn btn-sm" data-cd-action="add-stage">+ Add Stage</button>' : ''}
                    <button type="button" class="btn btn-sm" data-cd-action="reset-stages">Reset 3-Stage Defaults</button>
                </div>
            </div>
            ${timelineHtml}
            <div class="cd-stage-list">${stageCardsHtml}</div>

            <div class="cd-section">
                <div class="cd-micro-head"><span>2. Position, Digit Roll &amp; Formatting</span></div>
                <div class="cd-grid">
                    <label class="display-field"><span>Anchor position</span>
                        <select class="input" data-cd-prop="anchor">
                            <option value="center"${cfg.anchor === 'center' ? ' selected' : ''}>Center</option>
                            <option value="top-left"${cfg.anchor === 'top-left' ? ' selected' : ''}>Top Left</option>
                            <option value="top-center"${cfg.anchor === 'top-center' ? ' selected' : ''}>Top Center</option>
                            <option value="top-right"${cfg.anchor === 'top-right' ? ' selected' : ''}>Top Right</option>
                            <option value="bottom-left"${cfg.anchor === 'bottom-left' ? ' selected' : ''}>Bottom Left</option>
                            <option value="bottom-center"${cfg.anchor === 'bottom-center' ? ' selected' : ''}>Bottom Center</option>
                            <option value="bottom-right"${cfg.anchor === 'bottom-right' ? ' selected' : ''}>Bottom Right</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Growth curve</span>
                        <select class="input" data-cd-prop="scaleEasing">
                            <option value="ease-in-out"${cfg.scaleEasing === 'ease-in-out' ? ' selected' : ''}>Smooth (Ease In-Out)</option>
                            <option value="ease-in"${cfg.scaleEasing === 'ease-in' ? ' selected' : ''}>Accelerating (Ease In)</option>
                            <option value="ease-out"${cfg.scaleEasing === 'ease-out' ? ' selected' : ''}>Decelerating (Ease Out)</option>
                            <option value="linear"${cfg.scaleEasing === 'linear' ? ' selected' : ''}>Linear</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Digit animation</span>
                        <select class="input" data-cd-prop="digitAnimation">
                            <option value="slide-down"${cfg.digitAnimation === 'slide-down' ? ' selected' : ''}>Slide Down (Odometer)</option>
                            <option value="slide-up"${cfg.digitAnimation === 'slide-up' ? ' selected' : ''}>Slide Up</option>
                            <option value="flip"${cfg.digitAnimation === 'flip' ? ' selected' : ''}>3D Flip Clock</option>
                            <option value="pop"${cfg.digitAnimation === 'pop' ? ' selected' : ''}>Pop / Punch</option>
                            <option value="fade"${cfg.digitAnimation === 'fade' ? ' selected' : ''}>Fade</option>
                            <option value="none"${cfg.digitAnimation === 'none' ? ' selected' : ''}>Instant (None)</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Digit speed (ms)</span>
                        <input class="input" type="number" min="100" max="900" step="20" data-cd-prop="digitAnimMs" value="${cfg.digitAnimMs}">
                    </label>
                    <label class="display-field"><span>Show tenths (.0)</span>
                        <select class="input" data-cd-prop="showTenthsUnder">
                            <option value="0"${Number(cfg.showTenthsUnder) === 0 ? ' selected' : ''}>Never</option>
                            <option value="10"${Number(cfg.showTenthsUnder) === 10 ? ' selected' : ''}>Final 10 seconds</option>
                            <option value="30"${Number(cfg.showTenthsUnder) === 30 ? ' selected' : ''}>Final 30 seconds</option>
                            <option value="60"${Number(cfg.showTenthsUnder) === 60 ? ' selected' : ''}>Final 60 seconds</option>
                        </select>
                    </label>
                </div>
                <div class="cd-checks">
                    <label class="display-check"><input type="checkbox" data-cd-bool="autoTrimUnits"${cfg.autoTrimUnits ? ' checked' : ''}> Auto-trim leading zeros (single-number seconds under 1:00)</label>
                    <label class="display-check"><input type="checkbox" data-cd-bool="padLeadingUnit"${cfg.padLeadingUnit ? ' checked' : ''}> Pad leading unit (09 vs 9)</label>
                    ${cfg.anchor !== 'center' ? `<label class="display-check"><input type="checkbox" data-cd-bool="glideToCenter"${cfg.glideToCenter ? ' checked' : ''}> Glide from corner to center as it grows</label>` : ''}
                </div>
            </div>

            <div class="cd-section">
                <div class="cd-micro-head"><span>3. At 00:00 (Completion) &amp; Audio</span></div>
                <div class="cd-grid">
                    <label class="display-field"><span>At 00:00</span>
                        <select class="input" data-cd-prop="zeroBehavior">
                            <option value="text"${cfg.zeroBehavior === 'text' ? ' selected' : ''}>Show custom text</option>
                            <option value="hold"${cfg.zeroBehavior === 'hold' ? ' selected' : ''}>Hold 0</option>
                            <option value="fade-out"${cfg.zeroBehavior === 'fade-out' ? ' selected' : ''}>Fade out &amp; hide</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Completion text</span>
                        <input class="input" data-cd-prop="zeroText" value="${esc(cfg.zeroText)}" placeholder="LIVE NOW!" maxlength="80">
                    </label>
                    <label class="display-field"><span>Subtext (optional)</span>
                        <input class="input" data-cd-prop="zeroSubtext" value="${esc(cfg.zeroSubtext)}" placeholder="Welcome to the stream!" maxlength="120">
                    </label>
                    <label class="display-field"><span>Completion animation</span>
                        <select class="input" data-cd-prop="zeroAnimation">
                            <option value="pop"${cfg.zeroAnimation === 'pop' ? ' selected' : ''}>Pop In</option>
                            <option value="pulse"${cfg.zeroAnimation === 'pulse' ? ' selected' : ''}>Pulse</option>
                            <option value="flash"${cfg.zeroAnimation === 'flash' ? ' selected' : ''}>Flash</option>
                            <option value="none"${cfg.zeroAnimation === 'none' ? ' selected' : ''}>None</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Auto-hide after (sec, 0 = stay)</span>
                        <input class="input" type="number" min="0" max="120" data-cd-prop="zeroAutoHideSec" value="${cfg.zeroAutoHideSec}">
                    </label>
                    <label class="display-field"><span>Zero sound</span>
                        <select class="input" data-cd-prop="zeroSound">
                            <option value="none"${cfg.zeroSound === 'none' ? ' selected' : ''}>Off</option>
                            <option value="chime"${cfg.zeroSound === 'chime' ? ' selected' : ''}>Chime</option>
                            <option value="bell"${cfg.zeroSound === 'bell' ? ' selected' : ''}>Bell</option>
                            <option value="fanfare"${cfg.zeroSound === 'fanfare' ? ' selected' : ''}>Fanfare</option>
                            <option value="pulse"${cfg.zeroSound === 'pulse' ? ' selected' : ''}>Synth Rise</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Master volume (${cfg.soundVolume}%)</span>
                        <input class="input" type="range" min="0" max="100" data-cd-prop="soundVolume" value="${cfg.soundVolume}">
                    </label>
                </div>
            </div>
        `;
    }

    function renderAppearance() {
        if (!appearanceHost) return;
        const cfg = ensureConfig();
        if (!cfg) return;
        const st = cfg.style;
        const glow = st.borderGlow || {};
        const anim = st.borderAnimation || {};
        const palettes = Array.isArray(window.StreamPulsePalettes?.getPalettes?.())
            ? window.StreamPulsePalettes.getPalettes()
            : (Array.isArray(getPalettes?.()) ? getPalettes() : []);
        const gradColors = Array.isArray(st.bgGradientColors) && st.bgGradientColors.length >= 2
            ? st.bgGradientColors
            : ['#0f172ae6', '#1e293be6'];

        appearanceHost.innerHTML = `
            <div class="builder-card-heading">
                <div>
                    <h3>Appearance, Borders, Gradients &amp; Typography</h3>
                    <p class="display-muted">Full StreamPulse styling: Shared Color Palettes, Linear/Radial gradients, Background Images, 31 Border Styles, 17 Border Animations, Border Glow, and 60+ Google + Uploaded Fonts.</p>
                </div>
            </div>
            <div class="cd-theme-strip">
                ${Object.entries(THEME_PRESETS).map(([id, preset]) => `
                    <button type="button" class="btn btn-sm cd-theme-btn" data-cd-theme="${esc(id)}">
                        <span class="cd-theme-dots">
                            ${preset.swatches.map(sw => `<i style="background:${esc(sw)};"></i>`).join('')}
                        </span>
                        <span>${esc(preset.label)}</span>
                    </button>
                `).join('')}
            </div>

            <div class="cd-micro-head"><span>Background &amp; Surface</span></div>
            <div class="cd-grid" style="margin-bottom:12px;">
                <label class="display-field"><span>Background mode</span>
                    <select class="input" data-cd-style="bgMode">
                        <option value="glass"${st.bgMode === 'glass' ? ' selected' : ''}>Frosted Glass</option>
                        <option value="solid"${st.bgMode === 'solid' ? ' selected' : ''}>Solid Color</option>
                        <option value="gradient"${st.bgMode === 'gradient' ? ' selected' : ''}>Gradient &amp; Palettes</option>
                        <option value="image"${st.bgMode === 'image' ? ' selected' : ''}>Background Image</option>
                        <option value="transparent"${st.bgMode === 'transparent' ? ' selected' : ''}>Transparent (Text Only)</option>
                    </select>
                </label>
                ${st.bgMode === 'solid' || st.bgMode === 'glass' ? colorInput('data-cd-style="bgColor"', 'Background color (#RRGGBBAA)', st.bgColor, '#0f172acc') : ''}
                ${st.bgMode === 'glass' ? `<label class="display-field"><span>Backdrop blur (${st.backdropBlur}px)</span><input class="input" type="range" min="0" max="40" data-cd-style="backdropBlur" value="${st.backdropBlur}"></label>` : ''}
                <label class="display-field"><span>Card padding (${st.padding}px)</span><input class="input" type="range" min="0" max="96" data-cd-style="padding" value="${st.padding}"></label>
            </div>
            ${st.bgMode === 'image' ? `
                <div class="cd-grad-panel">
                    <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;">
                        <label class="display-field" style="flex:1;min-width:200px;"><span>Background image URL</span>
                            <input class="input" data-cd-style="bgImageUrl" value="${esc(st.bgImageUrl || '')}" placeholder="/assets/bg.png or https://...">
                        </label>
                        ${typeof pickAsset === 'function' ? '<button type="button" class="btn btn-sm" data-cd-pick-bg-asset="1">Choose Asset…</button>' : ''}
                    </div>
                    <div class="cd-grid">
                        <label class="display-field"><span>Image fit</span>
                            <select class="input" data-cd-style="bgImageFit">
                                <option value="cover"${st.bgImageFit !== 'contain' ? ' selected' : ''}>Cover (Fill)</option>
                                <option value="contain"${st.bgImageFit === 'contain' ? ' selected' : ''}>Contain (Fit)</option>
                            </select>
                        </label>
                        <label class="display-field"><span>Image opacity (${st.bgImageOpacity ?? 100}%)</span><input class="input" type="range" min="0" max="100" data-cd-style="bgImageOpacity" value="${st.bgImageOpacity ?? 100}"></label>
                        <label class="display-field"><span>Brightness (${st.bgBrightness}%)</span><input class="input" type="range" min="20" max="200" data-cd-style="bgBrightness" value="${st.bgBrightness}"></label>
                        <label class="display-field"><span>Contrast (${st.bgContrast}%)</span><input class="input" type="range" min="20" max="200" data-cd-style="bgContrast" value="${st.bgContrast}"></label>
                        <label class="display-field"><span>Saturation (${st.bgSaturation}%)</span><input class="input" type="range" min="0" max="250" data-cd-style="bgSaturation" value="${st.bgSaturation}"></label>
                    </div>
                </div>
            ` : ''}
            ${st.bgMode === 'gradient' ? `
                <div class="cd-grad-panel">
                    <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;">
                        <label class="display-field" style="flex:1;min-width:170px;"><span>Shared Color Palette</span>
                            <select class="input" data-cd-palette-pick>
                                <option value="">Custom stops…</option>
                                ${palettes.map(p => `<option value="${esc(p.id)}"${st.bgGradientPalette === p.id ? ' selected' : ''}>${esc(p.name || p.id)}</option>`).join('')}
                            </select>
                        </label>
                        <button type="button" class="btn btn-sm" data-cd-palette-lib="1">Library…</button>
                        <button type="button" class="btn btn-sm" data-cd-palette-save="1">Save Palette</button>
                    </div>
                    <div class="cd-grid">
                        <label class="display-field"><span>Gradient type</span>
                            <select class="input" data-cd-style="bgGradientType">
                                <option value="linear"${st.bgGradientType !== 'radial' ? ' selected' : ''}>Linear</option>
                                <option value="radial"${st.bgGradientType === 'radial' ? ' selected' : ''}>Radial</option>
                            </select>
                        </label>
                        ${st.bgGradientType !== 'radial'
                            ? `<label class="display-field"><span>Angle (${st.bgGradientAngle}°)</span><input class="input" type="range" min="0" max="360" data-cd-style="bgGradientAngle" value="${st.bgGradientAngle}"></label>`
                            : `<label class="display-field"><span>Radial center</span>
                                <select class="input" data-cd-style="bgGradientPosition">
                                    ${['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'].map(pos => `<option value="${pos}"${(st.bgGradientPosition || 'center') === pos ? ' selected' : ''}>${pos}</option>`).join('')}
                                </select>
                            </label>`}
                        <label class="display-field"><span>Flow speed (${st.bgGradientSpeed ?? 8}s)</span><input class="input" type="range" min="1" max="60" data-cd-style="bgGradientSpeed" value="${st.bgGradientSpeed ?? 8}"></label>
                    </div>
                    <div class="cd-checks" style="margin-top:0;">
                        <label class="display-check"><input type="checkbox" data-cd-style-bool="bgGradientAnimate"${st.bgGradientAnimate ? ' checked' : ''}> Animate gradient flow</label>
                    </div>
                    <div class="cd-grid">
                        ${gradColors.map((col, idx) => `
                            <div style="display:flex;gap:4px;align-items:flex-end;">
                                <div style="flex:1;min-width:0;">${colorInput(`data-cd-grad-stop="${idx}"`, `Stop ${idx + 1}`, col, '#0f172ae6')}</div>
                                ${gradColors.length > 2 ? `<button type="button" class="btn btn-sm" data-cd-grad-remove="${idx}" aria-label="Remove stop ${idx + 1}" style="margin-bottom:2px;">&times;</button>` : ''}
                            </div>
                        `).join('')}
                        ${gradColors.length < 6 ? '<div style="display:flex;align-items:flex-end;"><button type="button" class="btn btn-sm" data-cd-grad-add="1">+ Add Color Stop</button></div>' : ''}
                    </div>
                    <div class="cd-grid">
                        <label class="display-field"><span>BG Brightness (${st.bgBrightness}%)</span><input class="input" type="range" min="20" max="200" data-cd-style="bgBrightness" value="${st.bgBrightness}"></label>
                        <label class="display-field"><span>BG Contrast (${st.bgContrast}%)</span><input class="input" type="range" min="20" max="200" data-cd-style="bgContrast" value="${st.bgContrast}"></label>
                        <label class="display-field"><span>BG Saturation (${st.bgSaturation}%)</span><input class="input" type="range" min="0" max="250" data-cd-style="bgSaturation" value="${st.bgSaturation}"></label>
                    </div>
                </div>
            ` : ''}

            <div class="cd-section">
                <div class="cd-micro-head"><span>Border, Glow &amp; Border Animation (31 Styles · 17 Animations)</span></div>
                <div class="cd-grid" style="margin-bottom:10px;">
                    <label class="display-field"><span>Border width (${st.borderWidth}px)</span><input class="input" type="range" min="0" max="24" data-cd-style="borderWidth" value="${st.borderWidth}"></label>
                    <label class="display-field"><span>Corner radius (${st.borderRadius}px)</span><input class="input" type="range" min="0" max="120" data-cd-style="borderRadius" value="${st.borderRadius}"></label>
                    <label class="display-field"><span>Border style</span>
                        <select class="input" data-cd-style="borderStyle">${buildBorderStyleOptionsHtml(st.borderStyle)}</select>
                    </label>
                    ${colorInput('data-cd-style="borderColor"', 'Default border color', st.borderColor, '#38bdf866')}
                    <label class="display-field"><span>Card drop shadow</span>
                        <select class="input" data-cd-style="shadow">
                            <option value="none"${st.shadow === 'none' ? ' selected' : ''}>None</option>
                            <option value="subtle"${st.shadow === 'subtle' ? ' selected' : ''}>Subtle</option>
                            <option value="medium"${st.shadow === 'medium' ? ' selected' : ''}>Medium</option>
                            <option value="dramatic"${st.shadow === 'dramatic' ? ' selected' : ''}>Dramatic</option>
                            <option value="neon"${st.shadow === 'neon' ? ' selected' : ''}>Neon Glow</option>
                        </select>
                    </label>
                </div>
                <div class="cd-grad-panel">
                    <div class="cd-checks" style="margin-top:0;">
                        <label class="display-check"><input type="checkbox" data-cd-glow-bool="enabled"${glow.enabled ? ' checked' : ''}> Border glow</label>
                        ${glow.enabled ? `
                            <label class="display-check"><input type="checkbox" data-cd-glow-bool="neon"${glow.neon ? ' checked' : ''}> Neon core mode</label>
                            <label class="display-check"><input type="checkbox" data-cd-glow-bool="inner"${glow.inner ? ' checked' : ''}> Inner glow</label>
                        ` : ''}
                    </div>
                    ${glow.enabled ? `
                        <div class="cd-grid">
                            ${colorInput('data-cd-glow="color"', 'Glow color', glow.color || '#38bdf8', '#38bdf8')}
                            <label class="display-field"><span>Glow blur (${glow.blur ?? 16}px)</span><input class="input" type="range" min="0" max="100" data-cd-glow="blur" value="${glow.blur ?? 16}"></label>
                        </div>
                    ` : ''}
                    <div class="cd-grid">
                        <label class="display-field"><span>Border animation</span>
                            <select class="input" data-cd-banim="type">${buildBorderAnimOptionsHtml(anim.type)}</select>
                        </label>
                        ${anim.type && anim.type !== 'none' ? `
                            <label class="display-field"><span>Speed (${anim.speed ?? 4}s)</span><input class="input" type="number" min="0.5" max="60" step="0.5" data-cd-banim="speed" value="${anim.speed ?? 4}"></label>
                            <label class="display-field"><span>Size / Spread (${anim.size ?? 35}%)</span><input class="input" type="range" min="5" max="100" data-cd-banim="size" value="${anim.size ?? 35}"></label>
                            ${colorInput('data-cd-banim="color2"', 'Accent / Beam color', anim.color2 || '#ffffff', '#ffffff')}
                        ` : ''}
                        ${anim.type === 'radial' ? `
                            <label class="display-field"><span>Radial mode</span>
                                <select class="input" data-cd-banim="mode">
                                    ${[['spotlight', 'Spotlight'], ['two-tone', 'Two-tone'], ['fade-white', 'Fade to white'], ['fade-black', 'Fade to black'], ['rainbow', 'Rainbow']].map(([v, l]) => `<option value="${v}"${(anim.mode || 'spotlight') === v ? ' selected' : ''}>${l}</option>`).join('')}
                                </select>
                            </label>
                            <label class="display-field"><span>Direction</span>
                                <select class="input" data-cd-banim="direction">
                                    <option value="cw"${(anim.direction || 'cw') === 'cw' ? ' selected' : ''}>Clockwise</option>
                                    <option value="ccw"${anim.direction === 'ccw' ? ' selected' : ''}>Counter-clockwise</option>
                                    <option value="alternate"${anim.direction === 'alternate' ? ' selected' : ''}>Alternate</option>
                                </select>
                            </label>
                        ` : ''}
                    </div>
                </div>
            </div>

            <div class="cd-section">
                <div class="cd-micro-head"><span>Typography (Google &amp; Uploaded Fonts)</span></div>
                <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px;">
                    <label class="display-field" style="flex:1;min-width:200px;"><span>Font family</span>
                        <select class="input" data-cd-style="fontFamily">${buildFontOptionsHtml(st.fontFamily)}</select>
                    </label>
                    ${typeof pickFont === 'function' ? '<button type="button" class="btn btn-sm" data-cd-pick-font="1">Variable / Token…</button>' : ''}
                </div>
                <div class="cd-grid">
                    <label class="display-field"><span>Font weight</span>
                        <select class="input" data-cd-style="fontWeight">
                            ${['400', '500', '600', '700', '800', '900'].map(w => `<option value="${w}"${String(st.fontWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
                        </select>
                    </label>
                    <label class="display-field"><span>Font style</span>
                        <select class="input" data-cd-style="fontStyle">
                            <option value="normal"${st.fontStyle !== 'italic' ? ' selected' : ''}>Normal</option>
                            <option value="italic"${st.fontStyle === 'italic' ? ' selected' : ''}>Italic</option>
                        </select>
                    </label>
                    <label class="display-field"><span>Letter spacing (${st.letterSpacing}em)</span>
                        <input class="input" type="range" min="-0.05" max="0.2" step="0.01" data-cd-style="letterSpacing" value="${st.letterSpacing}">
                    </label>
                    <label class="display-field"><span>Text outline (${st.textStrokeWidth}px)</span>
                        <input class="input" type="range" min="0" max="8" step="0.5" data-cd-style="textStrokeWidth" value="${st.textStrokeWidth}">
                    </label>
                    ${st.textStrokeWidth > 0 ? colorInput('data-cd-style="textStrokeColor"', 'Outline color', st.textStrokeColor, '#000000cc') : ''}
                </div>
                <div class="cd-checks">
                    <label class="display-check"><input type="checkbox" data-cd-style-bool="textShadow"${st.textShadow ? ' checked' : ''}> Drop shadow on digits</label>
                </div>
                ${st.textShadow ? `
                    <div class="cd-grid" style="margin-top:8px;">
                        ${colorInput('data-cd-style="textShadowColor"', 'Shadow color (#RRGGBBAA)', st.textShadowColor || '#00000099', '#00000099')}
                        <label class="display-field"><span>Shadow blur (${st.textShadowBlur ?? 18}px)</span><input class="input" type="range" min="0" max="60" data-cd-style="textShadowBlur" value="${st.textShadowBlur ?? 18}"></label>
                    </div>
                ` : ''}
            </div>
        `;
    }

    function handleInput(e) {
        const cfg = ensureConfig();
        if (!cfg) return;
        const t = e.target;
        if (t.dataset.cdColorSwatch) {
            const sibling = t.parentElement?.querySelector('input[type="text"]');
            if (sibling) {
                sibling.value = t.value;
                sibling.dispatchEvent(new Event('input', { bubbles: true }));
            }
            return;
        }
        if (t.dataset.cdChainToggle !== undefined) {
            chainStages = Boolean(t.checked);
            return;
        }
        if (t.dataset.cdStage !== undefined && t.dataset.cdTime) {
            if (e.type !== 'change') return;
            const idx = Number(t.dataset.cdStage);
            const st = cfg.stages[idx];
            if (!st) return;
            const k = t.dataset.cdTime;
            st[k] = parseTimeInput(t.value, st[k]);
            t.value = formatTimeInput(st[k]);
            if (chainStages) {
                if (k === 'toSeconds' && cfg.stages[idx + 1]) {
                    cfg.stages[idx + 1].fromSeconds = Math.max(1, st.toSeconds);
                } else if (k === 'fromSeconds' && cfg.stages[idx - 1]) {
                    cfg.stages[idx - 1].toSeconds = Math.max(0, st.fromSeconds);
                }
            }
            if (k === 'fromSeconds' && idx === 0 && st.fromSeconds > (cfg.previewDurationSec || 0)) {
                cfg.previewDurationSec = st.fromSeconds;
            }
            renderDesign();
            onChange();
            return;
        }
        if (t.dataset.cdPropTime) {
            if (e.type !== 'change') return;
            const k = t.dataset.cdPropTime;
            cfg[k] = Math.max(10, parseTimeInput(t.value, cfg[k] || 600));
            t.value = formatTimeInput(cfg[k]);
            onChange();
            return;
        }
        if (t.dataset.cdStage !== undefined && t.dataset.cdKey) {
            const idx = Number(t.dataset.cdStage);
            const st = cfg.stages[idx];
            if (!st) return;
            const k = t.dataset.cdKey;
            if (['startSize', 'endSize', 'glowIntensity', 'vignetteOpacity'].includes(k)) {
                st[k] = Number(t.value) || 0;
                const updateStageVisual = (sIdx, fieldKey) => {
                    const targetSt = cfg.stages[sIdx];
                    if (!targetSt) return;
                    const readout = designHost.querySelector(`[data-cd-size-out="${sIdx}:${fieldKey}"]`);
                    if (readout) readout.textContent = `${targetSt[fieldKey]}%`;
                    const slider = designHost.querySelector(`input[data-cd-stage="${sIdx}"][data-cd-key="${fieldKey}"]`);
                    if (slider && slider !== t) slider.value = String(targetSt[fieldKey]);
                    const segMeta = designHost.querySelectorAll('.cd-timeline-seg-meta')[sIdx];
                    if (segMeta) segMeta.textContent = `${formatTimeInput(targetSt.fromSeconds)} → ${formatTimeInput(targetSt.toSeconds)} · ${targetSt.startSize}% → ${targetSt.endSize}%`;
                };
                updateStageVisual(idx, k);
                if (chainStages && k === 'endSize' && cfg.stages[idx + 1]) {
                    cfg.stages[idx + 1].startSize = st.endSize;
                    updateStageVisual(idx + 1, 'startSize');
                } else if (chainStages && k === 'startSize' && cfg.stages[idx - 1]) {
                    cfg.stages[idx - 1].endSize = st.startSize;
                    updateStageVisual(idx - 1, 'endSize');
                }
            } else {
                st[k] = t.value;
            }
            onChange();
            return;
        }
        if (t.dataset.cdProp) {
            const k = t.dataset.cdProp;
            if (['digitAnimMs', 'showTenthsUnder', 'zeroAutoHideSec', 'soundVolume', 'previewDurationSec'].includes(k)) {
                cfg[k] = Number(t.value) || 0;
            } else {
                cfg[k] = t.value;
            }
            if (k === 'anchor') renderDesign();
            onChange();
            return;
        }
        if (t.dataset.cdBool) {
            cfg[t.dataset.cdBool] = Boolean(t.checked);
            onChange();
            return;
        }
        if (t.dataset.cdStyle) {
            const k = t.dataset.cdStyle;
            if (['bgGradientAngle', 'bgGradientSpeed', 'bgImageOpacity', 'bgBrightness', 'bgContrast', 'bgSaturation', 'backdropBlur', 'borderWidth', 'borderRadius', 'padding', 'letterSpacing', 'textStrokeWidth', 'textShadowBlur'].includes(k)) {
                cfg.style[k] = Number(t.value) || 0;
            } else {
                cfg.style[k] = t.value;
            }
            if (['bgMode', 'bgGradientType', 'textStrokeWidth'].includes(k)) renderAppearance();
            onChange();
            return;
        }
        if (t.dataset.cdStyleBool) {
            cfg.style[t.dataset.cdStyleBool] = Boolean(t.checked);
            if (t.dataset.cdStyleBool === 'textShadow') renderAppearance();
            onChange();
            return;
        }
        if (t.dataset.cdGlowBool) {
            cfg.style.borderGlow[t.dataset.cdGlowBool] = Boolean(t.checked);
            renderAppearance();
            onChange();
            return;
        }
        if (t.dataset.cdGlow) {
            const k = t.dataset.cdGlow;
            cfg.style.borderGlow[k] = k === 'blur' ? (Number(t.value) || 0) : t.value;
            onChange();
            return;
        }
        if (t.dataset.cdBanim) {
            const k = t.dataset.cdBanim;
            cfg.style.borderAnimation[k] = ['speed', 'size'].includes(k) ? (Number(t.value) || 0) : t.value;
            if (k === 'type') renderAppearance();
            onChange();
            return;
        }
        if (t.dataset.cdGradStop !== undefined) {
            const idx = Number(t.dataset.cdGradStop);
            const cols = Array.isArray(cfg.style.bgGradientColors) ? [...cfg.style.bgGradientColors] : ['#0f172ae6', '#1e293be6'];
            const val = String(t.value || '').trim();
            if (val) cols[idx] = val;
            cfg.style.bgGradientColors = cols.filter(Boolean);
            cfg.style.bgGradientPalette = '';
            onChange();
            return;
        }
        if (t.dataset.cdPalettePick !== undefined) {
            const pid = t.value;
            const palettes = Array.isArray(window.StreamPulsePalettes?.getPalettes?.())
                ? window.StreamPulsePalettes.getPalettes()
                : (getPalettes?.() || []);
            const pal = palettes.find(p => p.id === pid);
            if (pal && Array.isArray(pal.colors) && pal.colors.length >= 2) {
                cfg.style.bgGradientPalette = pal.id;
                cfg.style.bgGradientColors = pal.colors.slice(0, 6);
                renderAppearance();
                onChange();
            }
        }
    }

    function handleClick(e) {
        const cfg = ensureConfig();
        if (!cfg) return;
        const previewBtn = e.target.closest('[data-cd-preview-stage]');
        if (previewBtn) {
            const idx = Number(previewBtn.dataset.cdPreviewStage);
            const st = cfg.stages[idx];
            if (st && typeof onPreviewTime === 'function') {
                const midSec = Math.max(0, (Number(st.fromSeconds) + Number(st.toSeconds)) / 2);
                onPreviewTime(midSec * 1000);
            }
            return;
        }
        const rm = e.target.closest('[data-cd-stage-remove]');
        if (rm) {
            e.preventDefault();
            const idx = Number(rm.dataset.cdStageRemove);
            if (cfg.stages.length > 1) {
                cfg.stages.splice(idx, 1);
                renderDesign();
                onChange();
            }
            return;
        }
        const act = e.target.closest('[data-cd-action]')?.dataset.cdAction;
        if (act === 'add-stage' && cfg.stages.length < 6) {
            const last = cfg.stages[cfg.stages.length - 1];
            const nextIdx = cfg.stages.length;
            cfg.stages.push({
                id: `stage_${nextIdx + 1}`,
                label: `Stage ${nextIdx + 1}`,
                fromSeconds: Math.max(5, last ? last.toSeconds : 30),
                toSeconds: 0,
                startSize: last ? last.endSize : 50,
                endSize: Math.min(120, (last ? last.endSize : 50) + 25),
                textColor: '#ffffff',
                accentColor: '#ec4899',
                borderColor: '',
                bgColor: '',
                glowIntensity: 75,
                vignetteOpacity: 35,
                motion: 'pulse',
                tickSound: 'none'
            });
            renderDesign();
            onChange();
            return;
        }
        if (act === 'reset-stages') {
            cfg.stages = defaultCountdownStages();
            openStageExtras.clear();
            renderDesign();
            onChange();
            return;
        }
        const themeBtn = e.target.closest('[data-cd-theme]');
        if (themeBtn) {
            const preset = THEME_PRESETS[themeBtn.dataset.cdTheme];
            if (preset) {
                cfg.style = { ...cfg.style, ...preset.style };
                renderAppearance();
                onChange();
            }
            return;
        }
        if (e.target.closest('[data-cd-grad-add]')) {
            const cols = Array.isArray(cfg.style.bgGradientColors) ? [...cfg.style.bgGradientColors] : ['#0f172ae6', '#1e293be6'];
            if (cols.length < 6) {
                cols.push('#a855f7e6');
                cfg.style.bgGradientColors = cols;
                cfg.style.bgGradientPalette = '';
                renderAppearance();
                onChange();
            }
            return;
        }
        const gradRm = e.target.closest('[data-cd-grad-remove]');
        if (gradRm) {
            const idx = Number(gradRm.dataset.cdGradRemove);
            const cols = Array.isArray(cfg.style.bgGradientColors) ? [...cfg.style.bgGradientColors] : [];
            if (cols.length > 2 && idx >= 0 && idx < cols.length) {
                cols.splice(idx, 1);
                cfg.style.bgGradientColors = cols;
                cfg.style.bgGradientPalette = '';
                renderAppearance();
                onChange();
            }
            return;
        }
        if (e.target.closest('[data-cd-palette-lib]') && window.StreamPulsePalettes?.openManagerModal) {
            window.StreamPulsePalettes.openManagerModal({
                currentColors: cfg.style.bgGradientColors,
                currentPaletteId: cfg.style.bgGradientPalette || '',
                onSelect: picked => {
                    if (picked && Array.isArray(picked.colors) && picked.colors.length >= 2) {
                        cfg.style.bgGradientColors = picked.colors.slice(0, 6);
                        cfg.style.bgGradientPalette = picked.paletteId || '';
                        renderAppearance();
                        onChange();
                    }
                }
            });
            return;
        }
        if (e.target.closest('[data-cd-palette-save]') && window.StreamPulsePalettes?.createPalette) {
            const cols = Array.isArray(cfg.style.bgGradientColors) ? cfg.style.bgGradientColors : [];
            if (cols.length < 2) return;
            const doSave = async () => {
                const name = window.StreamPulse?.prompt
                    ? await window.StreamPulse.prompt('Save Color Palette', 'Save color palette to Shared Library as:', 'Countdown Palette')
                    : 'Countdown Palette';
                if (!name) return;
                const created = await window.StreamPulsePalettes.createPalette({ name, colors: cols });
                if (created?.id) cfg.style.bgGradientPalette = created.id;
                renderAppearance();
                onChange();
            };
            void doSave();
            return;
        }
        if (e.target.closest('[data-cd-pick-bg-asset]') && typeof pickAsset === 'function') {
            pickAsset({
                kind: 'image',
                onSelect: url => {
                    if (!url) return;
                    cfg.style.bgImageUrl = url;
                    renderAppearance();
                    onChange();
                }
            });
            return;
        }
        if (e.target.closest('[data-cd-pick-font]') && typeof pickFont === 'function') {
            pickFont({
                onSelect: font => {
                    if (!font) return;
                    cfg.style.fontFamily = font;
                    renderAppearance();
                    onChange();
                }
            });
        }
    }

    for (const host of [designHost, appearanceHost]) {
        if (!host) continue;
        host.addEventListener('input', handleInput);
        host.addEventListener('change', handleInput);
        host.addEventListener('click', handleClick);
        host.addEventListener('toggle', e => {
            const card = e.target.closest?.('[data-cd-stage-extra]');
            if (!card) return;
            const idx = Number(card.dataset.cdStageExtra);
            if (card.open) openStageExtras.add(idx);
            else openStageExtras.delete(idx);
        }, true);
    }

    return {
        render() {
            renderDesign();
            renderAppearance();
        }
    };
}
