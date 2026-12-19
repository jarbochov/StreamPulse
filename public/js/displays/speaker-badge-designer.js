'use strict';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const LAYOUTS = [
    ['horizontal', 'Horizontal Lower-Third'],
    ['cspan-banner', 'Broadcast Banner (C-SPAN)'],
    ['compact-pill', 'Compact Pill'],
    ['vertical-card', 'Vertical Card'],
    ['avatar-only', 'Avatar Only']
];

const SHAPES = [
    ['circle', 'Circle'],
    ['squircle', 'Squircle'],
    ['square', 'Rounded Square']
];

const FONTS = [
    ["'Inter', sans-serif", 'Inter'],
    ["'Montserrat', sans-serif", 'Montserrat'],
    ["'Oswald', sans-serif", 'Oswald'],
    ["'Poppins', sans-serif", 'Poppins'],
    ["'Roboto', sans-serif", 'Roboto'],
    ["'Bebas Neue', sans-serif", 'Bebas Neue'],
    ["'Rajdhani', sans-serif", 'Rajdhani'],
    ["'Orbitron', sans-serif", 'Orbitron'],
    ["'JetBrains Mono', monospace", 'JetBrains Mono'],
    ['sans-serif', 'System Sans-Serif']
];

export function defaultSpeakerBadge() {
    if (window.OverlayShared?.defaultSpeakerBadge) {
        return window.OverlayShared.defaultSpeakerBadge();
    }
    return {
        layout: 'horizontal',
        profile: { name: 'Host', handle: '@channel', pronouns: '', location: '', statusTag: 'LIVE', avatar: '', avatarShape: 'circle', avatarScale: 1, iconScale: 1 },
        audio: { inputName: 'Mic/Aux', thresholdDb: -36, holdMs: 280 },
        visibility: { showAvatar: true, showHandle: true, showPronouns: false, showLocation: false, showStatus: false, showEq: true },
        effects: { highlightOnSpeak: true, popOnSpeak: true, pulseRing: true, dimWhenIdle: false, idleOpacity: 0.7, activeColor: '#6366f1', glowSpread: 16, barColor: '#6366f1', statusColor: '#22c55e' },
        style: { background: '#0f172ae6', color: '#f8fafc', borderColor: '#ffffff24', borderWidth: 1, borderRadius: 14, blur: 10, shadow: '0 8px 24px rgba(0,0,0,0.35)', fontFamily: "'Inter', sans-serif", subtitleFontFamily: '', pillFontFamily: '', fontSize: 18, autoSize: false, fontWeight: '400', lineHeight: 1.2, letterSpacing: 0, paddingX: 16, paddingY: 10, align: 'left', valign: 'center' }
    };
}

function getByPath(obj, path) {
    return path.split('.').reduce((cur, key) => (cur ? cur[key] : undefined), obj);
}

function setByPath(obj, path, value) {
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
}

function colorField(label, path, value) {
    const clean = String(value || '#000000').trim();
    const hex6 = /^#[a-f0-9]{6}/i.test(clean) ? clean.slice(0, 7) : '#6366f1';
    return `
        <label class="field-label">
            <span>${esc(label)}</span>
            <div class="color-row">
                <input type="color" data-sb-color="${esc(path)}" value="${esc(hex6)}">
                <input type="text" class="input" data-sb-field="${esc(path)}" value="${esc(clean)}">
            </div>
        </label>
    `;
}

export function createSpeakerBadgeDesigner(designHost, appearanceHost, {
    getDraft,
    getAudioInputs = () => [],
    getSimulateSpeaking = () => false,
    setSimulateSpeaking = () => {},
    pickAsset = null,
    onChange = () => {}
}) {
    const ensureSb = () => {
        const draft = getDraft();
        if (!draft) return null;
        if (!draft.speakerBadge || typeof draft.speakerBadge !== 'object') {
            draft.speakerBadge = defaultSpeakerBadge();
        }
        return draft.speakerBadge;
    };

    function renderDesign() {
        if (!designHost) return;
        const sb = ensureSb();
        if (!sb) return;
        const audioInputs = getAudioInputs() || [];
        const currentInput = sb.audio?.inputName || 'Mic/Aux';
        const inputChoices = [...new Set([currentInput, ...audioInputs].filter(Boolean))];
        const sim = Boolean(getSimulateSpeaking());

        designHost.innerHTML = `
            <div class="inspector-section">
                <div class="micro-head">Layout &amp; Speaker Profile</div>
                <div class="form-grid-2">
                    <label class="field-label">
                        <span>Badge Layout</span>
                        <select class="input" data-sb-field="layout">
                            ${LAYOUTS.map(([val, lbl]) => `<option value="${val}"${sb.layout === val ? ' selected' : ''}>${lbl}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Speaker Name</span>
                        <input type="text" class="input" data-sb-field="profile.name" value="${esc(sb.profile?.name || '')}" maxlength="80" placeholder="Host">
                    </label>
                    <label class="field-label">
                        <span>Handle / Role</span>
                        <input type="text" class="input" data-sb-field="profile.handle" value="${esc(sb.profile?.handle || '')}" maxlength="80" placeholder="@channel">
                    </label>
                    <label class="field-label">
                        <span>Pronouns</span>
                        <input type="text" class="input" data-sb-field="profile.pronouns" value="${esc(sb.profile?.pronouns || '')}" maxlength="40" placeholder="they/them">
                    </label>
                    <label class="field-label">
                        <span>Location / Subtitle</span>
                        <input type="text" class="input" data-sb-field="profile.location" value="${esc(sb.profile?.location || '')}" maxlength="80" placeholder="Studio A">
                    </label>
                    <label class="field-label">
                        <span>Status Tag</span>
                        <input type="text" class="input" data-sb-field="profile.statusTag" value="${esc(sb.profile?.statusTag || '')}" maxlength="40" placeholder="LIVE">
                    </label>
                </div>
                <label class="field-label" style="margin-top:8px;">
                    <span>Avatar URL / Library Asset</span>
                    <div style="display:flex;gap:6px;">
                        <input type="text" class="input" data-sb-field="profile.avatar" value="${esc(sb.profile?.avatar || '')}" placeholder="https://... or /assets/..." style="flex:1;">
                        ${pickAsset ? '<button type="button" class="btn btn-secondary btn-sm" data-sb-pick-avatar="1">Library</button>' : ''}
                    </div>
                </label>
            </div>

            <div class="inspector-section">
                <div class="micro-head">Visible Details</div>
                <div class="toggle-grid">
                    ${[
                        ['visibility.showAvatar', 'Avatar'],
                        ['visibility.showHandle', 'Handle / Role'],
                        ['visibility.showPronouns', 'Pronouns'],
                        ['visibility.showLocation', 'Location'],
                        ['visibility.showStatus', 'Status Tag'],
                        ['visibility.showEq', 'Audio EQ Bars']
                    ].map(([path, lbl]) => `
                        <label class="check-row">
                            <input type="checkbox" data-sb-bool="${path}" ${getByPath(sb, path) ? 'checked' : ''}>
                            <span>${lbl}</span>
                        </label>
                    `).join('')}
                </div>
            </div>

            <div class="inspector-section">
                <div class="micro-head">OBS Audio Trigger</div>
                <div class="form-grid-2">
                    <label class="field-label">
                        <span>OBS Audio Input</span>
                        <select class="input" data-sb-field="audio.inputName">
                            ${inputChoices.map(name => `<option value="${esc(name)}"${name === currentInput ? ' selected' : ''}>${esc(name)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Custom Input Name</span>
                        <input type="text" class="input" data-sb-field="audio.inputName" value="${esc(currentInput)}" placeholder="Mic/Aux">
                    </label>
                    <label class="field-label">
                        <span>Gate Threshold (${Number(sb.audio?.thresholdDb ?? -36)} dB)</span>
                        <input type="range" data-sb-num="audio.thresholdDb" min="-70" max="0" step="1" value="${Number(sb.audio?.thresholdDb ?? -36)}">
                    </label>
                    <label class="field-label">
                        <span>Release Hold (${Number(sb.audio?.holdMs ?? 280)} ms)</span>
                        <input type="range" data-sb-num="audio.holdMs" min="50" max="1500" step="20" value="${Number(sb.audio?.holdMs ?? 280)}">
                    </label>
                </div>
                <div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <span class="muted" style="font-size:.76rem;">Works automatically on standalone Display URLs and inside Custom Overlays via OBS audio meters.</span>
                    <button type="button" class="btn btn-sm ${sim ? 'btn-primary' : 'btn-secondary'}" data-sb-sim="1">${sim ? 'Stop Speaking Test' : 'Test Speaking State'}</button>
                </div>
            </div>
        `;
    }

    function renderAppearance() {
        if (!appearanceHost) return;
        const sb = ensureSb();
        if (!sb) return;
        const st = sb.style || {};
        const fx = sb.effects || {};

        appearanceHost.innerHTML = `
            <div class="inspector-section">
                <div class="micro-head">Surface &amp; Border</div>
                <div class="form-grid-2">
                    ${colorField('Background', 'style.background', st.background)}
                    ${colorField('Text Color', 'style.color', st.color)}
                    ${colorField('Border Color', 'style.borderColor', st.borderColor)}
                    <label class="field-label">
                        <span>Border Width (px)</span>
                        <input type="number" class="input" data-sb-num="style.borderWidth" min="0" max="12" value="${Number(st.borderWidth ?? 1)}">
                    </label>
                    <label class="field-label">
                        <span>Corner Radius (px)</span>
                        <input type="number" class="input" data-sb-num="style.borderRadius" min="0" max="64" value="${Number(st.borderRadius ?? 14)}">
                    </label>
                    <label class="field-label">
                        <span>Backdrop Blur (px)</span>
                        <input type="number" class="input" data-sb-num="style.blur" min="0" max="32" value="${Number(st.blur ?? 10)}">
                    </label>
                </div>
            </div>

            <div class="inspector-section">
                <div class="micro-head">Speaking Effects &amp; Avatar</div>
                <div class="toggle-grid" style="margin-bottom:8px;">
                    ${[
                        ['effects.highlightOnSpeak', 'Border Glow on Speak'],
                        ['effects.popOnSpeak', 'Pop Scale on Speak'],
                        ['effects.pulseRing', 'Avatar Pulse Ring'],
                        ['effects.dimWhenIdle', 'Dim When Idle']
                    ].map(([path, lbl]) => `
                        <label class="check-row">
                            <input type="checkbox" data-sb-bool="${path}" ${getByPath(sb, path) ? 'checked' : ''}>
                            <span>${lbl}</span>
                        </label>
                    `).join('')}
                </div>
                <div class="form-grid-2">
                    ${colorField('Speaking Accent', 'effects.activeColor', fx.activeColor)}
                    ${colorField('EQ Bar Color', 'effects.barColor', fx.barColor)}
                    ${colorField('Status Dot Color', 'effects.statusColor', fx.statusColor)}
                    <label class="field-label">
                        <span>Avatar Shape</span>
                        <select class="input" data-sb-field="profile.avatarShape">
                            ${SHAPES.map(([val, lbl]) => `<option value="${val}"${sb.profile?.avatarShape === val ? ' selected' : ''}>${lbl}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Glow Spread (${Number(fx.glowSpread ?? 16)}px)</span>
                        <input type="range" data-sb-num="effects.glowSpread" min="0" max="48" step="2" value="${Number(fx.glowSpread ?? 16)}">
                    </label>
                    <label class="field-label">
                        <span>Idle Opacity (${Math.round((Number(fx.idleOpacity ?? 0.7)) * 100)}%)</span>
                        <input type="range" data-sb-num="effects.idleOpacity" min="0.1" max="1" step="0.05" value="${Number(fx.idleOpacity ?? 0.7)}">
                    </label>
                </div>
            </div>

            <div class="inspector-section">
                <div class="micro-head">Typography</div>
                <div class="form-grid-2">
                    <label class="field-label">
                        <span>Font Family</span>
                        <select class="input" data-sb-field="style.fontFamily">
                            ${FONTS.map(([val, lbl]) => `<option value="${esc(val)}"${st.fontFamily === val ? ' selected' : ''}>${lbl}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Font Size (px)</span>
                        <input type="number" class="input" data-sb-num="style.fontSize" min="10" max="64" value="${Number(st.fontSize ?? 18)}">
                    </label>
                    <label class="field-label">
                        <span>Font Weight</span>
                        <select class="input" data-sb-field="style.fontWeight">
                            ${['400', '500', '600', '700', '800', '900'].map(w => `<option value="${w}"${String(st.fontWeight || '700') === w ? ' selected' : ''}>${w}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field-label">
                        <span>Text Align</span>
                        <select class="input" data-sb-field="style.align">
                            ${[['left', 'Left'], ['center', 'Center'], ['right', 'Right']].map(([v, l]) => `<option value="${v}"${st.align === v ? ' selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </label>
                </div>
            </div>
        `;
    }

    const handleEvent = e => {
        const sb = ensureSb();
        if (!sb) return;
        const simBtn = e.target.closest('[data-sb-sim]');
        if (simBtn && e.type === 'click') {
            setSimulateSpeaking(!getSimulateSpeaking());
            renderDesign();
            onChange();
            return;
        }
        const pickBtn = e.target.closest('[data-sb-pick-avatar]');
        if (pickBtn && e.type === 'click' && pickAsset) {
            pickAsset(url => {
                if (!url) return;
                setByPath(sb, 'profile.avatar', url);
                renderDesign();
                onChange();
            });
            return;
        }
        const boolEl = e.target.closest('[data-sb-bool]');
        if (boolEl && e.type === 'change') {
            setByPath(sb, boolEl.dataset.sbBool, Boolean(boolEl.checked));
            onChange();
            return;
        }
        const colorEl = e.target.closest('[data-sb-color]');
        if (colorEl && e.type === 'input') {
            const path = colorEl.dataset.sbColor;
            const prev = String(getByPath(sb, path) || '');
            const alpha = /^#[a-f0-9]{8}$/i.test(prev) ? prev.slice(7) : '';
            setByPath(sb, path, `${colorEl.value}${alpha}`);
            const host = e.currentTarget;
            const txt = host.querySelector(`[data-sb-field="${path}"]`);
            if (txt) txt.value = `${colorEl.value}${alpha}`;
            onChange();
            return;
        }
        const numEl = e.target.closest('[data-sb-num]');
        if (numEl && (e.type === 'input' || e.type === 'change')) {
            setByPath(sb, numEl.dataset.sbNum, Number(numEl.value));
            onChange();
            return;
        }
        const fieldEl = e.target.closest('[data-sb-field]');
        if (fieldEl && (e.type === 'input' || e.type === 'change')) {
            setByPath(sb, fieldEl.dataset.sbField, fieldEl.value);
            if (fieldEl.tagName === 'SELECT' && fieldEl.dataset.sbField === 'audio.inputName') renderDesign();
            onChange();
        }
    };

    for (const host of [designHost, appearanceHost]) {
        if (!host) continue;
        host.addEventListener('click', handleEvent);
        host.addEventListener('input', handleEvent);
        host.addEventListener('change', handleEvent);
    }

    return {
        renderDesign,
        renderAppearance,
        render() {
            renderDesign();
            renderAppearance();
        }
    };
}
