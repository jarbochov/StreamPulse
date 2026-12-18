const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const FONTS = [
    ['Inter', 'Inter'],
    ['Montserrat', 'Montserrat'],
    ['Oswald', 'Oswald'],
    ['Bebas Neue', 'Bebas Neue'],
    ['Rajdhani', 'Rajdhani'],
    ['Orbitron', 'Orbitron'],
    ['Poppins', 'Poppins'],
    ['Roboto', 'Roboto'],
    ['JetBrains Mono', 'JetBrains Mono'],
    ['Impact', 'Impact'],
    ['Arial', 'Arial'],
    ['sans-serif', 'System Sans-Serif']
];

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
            bgGradientType: 'linear',
            bgGradientAngle: 135,
            bgGradientColors: ['#0f172ae6', '#1e293be6'],
            bgGradientPalette: '',
            bgBrightness: 100,
            bgContrast: 100,
            bgSaturation: 100,
            backdropBlur: 12,
            borderWidth: 2,
            borderRadius: 24,
            borderStyle: 'solid',
            borderColor: '#38bdf866',
            shadow: 'medium',
            padding: 28,
            fontFamily: 'Inter',
            fontWeight: '900',
            letterSpacing: 0.02,
            textShadow: true,
            textStrokeWidth: 0,
            textStrokeColor: '#000000cc'
        }
    };
}

function fmtSecLabel(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m > 0 ? `${m}:${String(r).padStart(2, '0')}` : `${r}s`;
}

function colorInput(attr, label, value, placeholder = '') {
    const hex6 = /^#[0-9a-f]{6}/i.test(value || '') ? value.slice(0, 7) : '#38bdf8';
    return `<label class="display-field"><span>${esc(label)}</span>
        <div style="display:flex;gap:6px;align-items:center;">
            <input type="color" value="${esc(hex6)}" data-cd-color-swatch="${esc(attr)}" style="width:32px;height:30px;padding:2px;border-radius:6px;border:1px solid var(--border);background:var(--bg-inset);cursor:pointer;">
            <input type="text" class="input" ${attr} value="${esc(value || '')}" placeholder="${esc(placeholder || '#RRGGBB')}" style="flex:1;min-width:0;">
        </div>
    </label>`;
}

export function createCountdownDesigner(designHost, appearanceHost, { getDraft, getTimers, getPalettes, onChange }) {
    const openStages = new Set([0]);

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
        return draft.countdown;
    }

    function renderDesign() {
        if (!designHost) return;
        const cfg = ensureConfig();
        if (!cfg) return;
        const timers = Object.values(getTimers?.() || {}).filter(t => t && t.id);

        const stageCardsHtml = cfg.stages.map((st, idx) => {
            const isOpen = openStages.has(idx);
            return `<details class="cd-stage-card" data-cd-stage-idx="${idx}"${isOpen ? ' open' : ''} style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--bg-inset);margin-bottom:8px;">
                <summary style="display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;font-weight:600;font-size:13px;">
                    <span style="display:flex;align-items:center;gap:8px;">
                        <span style="width:10px;height:10px;border-radius:50%;background:${esc(st.accentColor || '#38bdf8')};display:inline-block;"></span>
                        <span>${esc(st.label || `Stage ${idx + 1}`)}</span>
                        <span class="display-muted" style="font-weight:500;font-size:11.5px;">${fmtSecLabel(st.fromSeconds)} &rarr; ${fmtSecLabel(st.toSeconds)} · ${st.startSize}% &rarr; ${st.endSize}%</span>
                    </span>
                    ${cfg.stages.length > 1 ? `<button type="button" class="btn btn-sm" data-cd-stage-remove="${idx}" aria-label="Remove stage ${idx + 1}">&times;</button>` : ''}
                </summary>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-top:10px;">
                    <label class="display-field"><span>Stage label</span><input class="input" data-cd-stage="${idx}" data-cd-key="label" value="${esc(st.label)}" maxlength="60"></label>
                    <label class="display-field"><span>From (sec)</span><input class="input" type="number" min="1" max="86400" data-cd-stage="${idx}" data-cd-key="fromSeconds" value="${st.fromSeconds}"></label>
                    <label class="display-field"><span>To (sec)</span><input class="input" type="number" min="0" max="86399" data-cd-stage="${idx}" data-cd-key="toSeconds" value="${st.toSeconds}"></label>
                    <label class="display-field"><span>Start size (%)</span><input class="input" type="number" min="8" max="120" data-cd-stage="${idx}" data-cd-key="startSize" value="${st.startSize}"></label>
                    <label class="display-field"><span>End size (%)</span><input class="input" type="number" min="8" max="140" data-cd-stage="${idx}" data-cd-key="endSize" value="${st.endSize}"></label>
                    <label class="display-field"><span>Motion</span>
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
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-top:8px;">
                    ${colorInput(`data-cd-stage="${idx}" data-cd-key="textColor"`, 'Digit color', st.textColor, '#ffffff')}
                    ${colorInput(`data-cd-stage="${idx}" data-cd-key="accentColor"`, 'Accent / Glow color', st.accentColor, '#38bdf8')}
                    ${colorInput(`data-cd-stage="${idx}" data-cd-key="borderColor"`, 'Border override', st.borderColor, 'Inherit')}
                    ${colorInput(`data-cd-stage="${idx}" data-cd-key="bgColor"`, 'Card BG override', st.bgColor, 'Inherit')}
                </div>
            </details>`;
        }).join('');

        designHost.innerHTML = `
            <div class="builder-card-heading">
                <div>
                    <h3>1. Timer &amp; Escalation Stages</h3>
                    <p class="display-muted">Bind to an existing StreamPulse timer and configure how the countdown grows, shifts color, and ticks down through each phase.</p>
                </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-bottom:14px;">
                <label class="display-field"><span>Bound StreamPulse Timer</span>
                    <select class="input" data-cd-prop="timerId">
                        <option value="">(Preview / Pass ?timer= in URL)</option>
                        ${timers.map(t => `<option value="${esc(t.id)}"${cfg.timerId === t.id ? ' selected' : ''}>${esc(t.name || t.id)} (${t.kind || 'countdown'})</option>`).join('')}
                    </select>
                </label>
                <label class="display-field"><span>Custom title (optional)</span>
                    <input class="input" data-cd-prop="title" value="${esc(cfg.title)}" placeholder="STARTING SOON" maxlength="80">
                </label>
                <label class="display-field"><span>Preview duration (sec)</span>
                    <input class="input" type="number" min="10" max="7200" data-cd-prop="previewDurationSec" value="${cfg.previewDurationSec}">
                </label>
            </div>
            <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:14px;">
                <label class="display-check"><input type="checkbox" data-cd-bool="showTimerTitle"${cfg.showTimerTitle ? ' checked' : ''}> Use timer name as title</label>
                <label class="display-check"><input type="checkbox" data-cd-bool="showProgressBar"${cfg.showProgressBar ? ' checked' : ''}> Show progress bar</label>
                <label class="display-check"><input type="checkbox" data-cd-bool="smoothColorBlend"${cfg.smoothColorBlend ? ' checked' : ''}> Smoothly blend stage colors</label>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                <span style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);">Escalation Stages (${cfg.stages.length})</span>
                <div style="display:flex;gap:6px;">
                    ${cfg.stages.length < 6 ? '<button type="button" class="btn btn-sm" data-cd-action="add-stage">+ Add Stage</button>' : ''}
                    <button type="button" class="btn btn-sm" data-cd-action="reset-stages">Reset 3-Stage Defaults</button>
                </div>
            </div>
            <div>${stageCardsHtml}</div>

            <div style="border-top:1px solid var(--border);padding-top:12px;margin-top:12px;">
                <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">2. Position, Digit Roll &amp; Formatting</span>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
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
                <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:10px;">
                    <label class="display-check"><input type="checkbox" data-cd-bool="autoTrimUnits"${cfg.autoTrimUnits ? ' checked' : ''}> Auto-trim leading zeros (single-number seconds under 1:00)</label>
                    <label class="display-check"><input type="checkbox" data-cd-bool="padLeadingUnit"${cfg.padLeadingUnit ? ' checked' : ''}> Pad leading unit (09 vs 9)</label>
                    ${cfg.anchor !== 'center' ? `<label class="display-check"><input type="checkbox" data-cd-bool="glideToCenter"${cfg.glideToCenter ? ' checked' : ''}> Glide from corner to center as it grows</label>` : ''}
                </div>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:12px;margin-top:12px;">
                <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">3. At 00:00 (Completion) &amp; Sound</span>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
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
        const palettes = Array.isArray(getPalettes?.()) ? getPalettes() : [];
        const gradColors = Array.isArray(st.bgGradientColors) && st.bgGradientColors.length >= 2
            ? st.bgGradientColors
            : ['#0f172ae6', '#1e293be6'];

        appearanceHost.innerHTML = `
            <div class="builder-card-heading">
                <div>
                    <h3>Appearance, Gradients &amp; Typography</h3>
                    <p class="display-muted">Customize the card container, gradient background, borders, shadows, and typography.</p>
                </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
                ${Object.entries(THEME_PRESETS).map(([id, preset]) => `
                    <button type="button" class="btn btn-sm" data-cd-theme="${esc(id)}" style="display:inline-flex;align-items:center;gap:6px;">
                        <span style="display:inline-flex;gap:2px;">
                            ${preset.swatches.map(sw => `<span style="width:9px;height:9px;border-radius:50%;background:${esc(sw)};border:1px solid rgba(255,255,255,0.25);"></span>`).join('')}
                        </span>
                        <span>${esc(preset.label)}</span>
                    </button>
                `).join('')}
            </div>

            <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Background &amp; Surface</span>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:12px;">
                <label class="display-field"><span>Background mode</span>
                    <select class="input" data-cd-style="bgMode">
                        <option value="glass"${st.bgMode === 'glass' ? ' selected' : ''}>Frosted Glass</option>
                        <option value="solid"${st.bgMode === 'solid' ? ' selected' : ''}>Solid Color</option>
                        <option value="gradient"${st.bgMode === 'gradient' ? ' selected' : ''}>Gradient</option>
                        <option value="transparent"${st.bgMode === 'transparent' ? ' selected' : ''}>Transparent (Text Only)</option>
                    </select>
                </label>
                ${st.bgMode === 'solid' || st.bgMode === 'glass' ? colorInput('data-cd-style="bgColor"', 'Background color', st.bgColor, '#0f172acc') : ''}
                ${st.bgMode === 'glass' ? `<label class="display-field"><span>Backdrop blur (${st.backdropBlur}px)</span><input class="input" type="range" min="0" max="40" data-cd-style="backdropBlur" value="${st.backdropBlur}"></label>` : ''}
                <label class="display-field"><span>Padding (${st.padding}px)</span><input class="input" type="range" min="0" max="96" data-cd-style="padding" value="${st.padding}"></label>
            </div>
            ${st.bgMode === 'gradient' ? `
                <div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--bg-inset);margin-bottom:12px;">
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:8px;">
                        <label class="display-field"><span>Gradient type</span>
                            <select class="input" data-cd-style="bgGradientType">
                                <option value="linear"${st.bgGradientType !== 'radial' ? ' selected' : ''}>Linear</option>
                                <option value="radial"${st.bgGradientType === 'radial' ? ' selected' : ''}>Radial</option>
                            </select>
                        </label>
                        ${st.bgGradientType !== 'radial' ? `<label class="display-field"><span>Angle (${st.bgGradientAngle}°)</span><input class="input" type="range" min="0" max="360" data-cd-style="bgGradientAngle" value="${st.bgGradientAngle}"></label>` : ''}
                        ${palettes.length ? `<label class="display-field"><span>Shared palette</span>
                            <select class="input" data-cd-palette-pick>
                                <option value="">Custom stops…</option>
                                ${palettes.map(p => `<option value="${esc(p.id)}"${st.bgGradientPalette === p.id ? ' selected' : ''}>${esc(p.name || p.id)}</option>`).join('')}
                            </select>
                        </label>` : ''}
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:8px;">
                        ${colorInput('data-cd-grad-stop="0"', 'Start color', gradColors[0], '#0f172ae6')}
                        ${colorInput('data-cd-grad-stop="1"', 'End color', gradColors[1], '#1e293be6')}
                        ${colorInput('data-cd-grad-stop="2"', '3rd color (optional)', gradColors[2] || '', 'None')}
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;">
                        <label class="display-field"><span>BG Brightness (${st.bgBrightness}%)</span><input class="input" type="range" min="20" max="200" data-cd-style="bgBrightness" value="${st.bgBrightness}"></label>
                        <label class="display-field"><span>BG Contrast (${st.bgContrast}%)</span><input class="input" type="range" min="20" max="200" data-cd-style="bgContrast" value="${st.bgContrast}"></label>
                        <label class="display-field"><span>BG Saturation (${st.bgSaturation}%)</span><input class="input" type="range" min="0" max="250" data-cd-style="bgSaturation" value="${st.bgSaturation}"></label>
                    </div>
                </div>
            ` : ''}

            <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Border &amp; Shadow</span>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px;">
                <label class="display-field"><span>Border width (${st.borderWidth}px)</span><input class="input" type="range" min="0" max="16" data-cd-style="borderWidth" value="${st.borderWidth}"></label>
                <label class="display-field"><span>Corner radius (${st.borderRadius}px)</span><input class="input" type="range" min="0" max="120" data-cd-style="borderRadius" value="${st.borderRadius}"></label>
                <label class="display-field"><span>Border style</span>
                    <select class="input" data-cd-style="borderStyle">
                        <option value="solid"${st.borderStyle === 'solid' ? ' selected' : ''}>Solid</option>
                        <option value="dashed"${st.borderStyle === 'dashed' ? ' selected' : ''}>Dashed</option>
                        <option value="dotted"${st.borderStyle === 'dotted' ? ' selected' : ''}>Dotted</option>
                        <option value="double"${st.borderStyle === 'double' ? ' selected' : ''}>Double</option>
                    </select>
                </label>
                ${colorInput('data-cd-style="borderColor"', 'Default border color', st.borderColor, '#38bdf866')}
                <label class="display-field"><span>Drop shadow</span>
                    <select class="input" data-cd-style="shadow">
                        <option value="none"${st.shadow === 'none' ? ' selected' : ''}>None</option>
                        <option value="subtle"${st.shadow === 'subtle' ? ' selected' : ''}>Subtle</option>
                        <option value="medium"${st.shadow === 'medium' ? ' selected' : ''}>Medium</option>
                        <option value="dramatic"${st.shadow === 'dramatic' ? ' selected' : ''}>Dramatic</option>
                        <option value="neon"${st.shadow === 'neon' ? ' selected' : ''}>Neon Glow</option>
                    </select>
                </label>
            </div>

            <span style="display:block;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Typography</span>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
                <label class="display-field"><span>Font family</span>
                    <select class="input" data-cd-style="fontFamily">
                        ${FONTS.map(([val, label]) => `<option value="${esc(val)}"${st.fontFamily === val ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </label>
                <label class="display-field"><span>Font weight</span>
                    <select class="input" data-cd-style="fontWeight">
                        ${['400', '500', '600', '700', '800', '900'].map(w => `<option value="${w}"${String(st.fontWeight) === w ? ' selected' : ''}>${w}</option>`).join('')}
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
            <div style="margin-top:10px;">
                <label class="display-check"><input type="checkbox" data-cd-style-bool="textShadow"${st.textShadow ? ' checked' : ''}> Drop shadow on digits</label>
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
        if (t.dataset.cdStage !== undefined && t.dataset.cdKey) {
            const idx = Number(t.dataset.cdStage);
            const st = cfg.stages[idx];
            if (!st) return;
            const k = t.dataset.cdKey;
            if (['fromSeconds', 'toSeconds', 'startSize', 'endSize', 'glowIntensity', 'vignetteOpacity'].includes(k)) {
                st[k] = Number(t.value) || 0;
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
            if (['bgGradientAngle', 'bgBrightness', 'bgContrast', 'bgSaturation', 'backdropBlur', 'borderWidth', 'borderRadius', 'padding', 'letterSpacing', 'textStrokeWidth'].includes(k)) {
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
            onChange();
            return;
        }
        if (t.dataset.cdGradStop !== undefined) {
            const idx = Number(t.dataset.cdGradStop);
            const cols = Array.isArray(cfg.style.bgGradientColors) ? [...cfg.style.bgGradientColors] : ['#0f172ae6', '#1e293be6'];
            const val = String(t.value || '').trim();
            if (idx === 2 && !val) cols.splice(2, 1);
            else cols[idx] = val;
            cfg.style.bgGradientColors = cols.filter(Boolean);
            cfg.style.bgGradientPalette = '';
            onChange();
            return;
        }
        if (t.dataset.cdPalettePick !== undefined) {
            const pid = t.value;
            const pal = (getPalettes?.() || []).find(p => p.id === pid);
            if (pal && Array.isArray(pal.colors) && pal.colors.length >= 2) {
                cfg.style.bgGradientPalette = pal.id;
                cfg.style.bgGradientColors = pal.colors.slice(0, 4);
                renderAppearance();
                onChange();
            }
        }
    }

    function handleClick(e) {
        const cfg = ensureConfig();
        if (!cfg) return;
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
            openStages.add(nextIdx);
            renderDesign();
            onChange();
            return;
        }
        if (act === 'reset-stages') {
            cfg.stages = defaultCountdownStages();
            openStages.clear();
            openStages.add(0);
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
        }
    }

    for (const host of [designHost, appearanceHost]) {
        if (!host) continue;
        host.addEventListener('input', handleInput);
        host.addEventListener('change', handleInput);
        host.addEventListener('click', handleClick);
        host.addEventListener('toggle', e => {
            const card = e.target.closest?.('[data-cd-stage-idx]');
            if (!card) return;
            const idx = Number(card.dataset.cdStageIdx);
            if (card.open) openStages.add(idx);
            else openStages.delete(idx);
        }, true);
    }

    return {
        render() {
            renderDesign();
            renderAppearance();
        }
    };
}
