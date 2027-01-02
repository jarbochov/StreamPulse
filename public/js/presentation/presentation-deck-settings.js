import { esc, toast } from '../editor/editor-state.js';
import { slideBgCss } from './presentation-filmstrip.js';
import { describeBackground } from './presentation-background-ui.js';

const clone = value => JSON.parse(JSON.stringify(value));

const CANVAS_PRESETS = {
    '1920x1080': { width: 1920, height: 1080, label: '1080p HD (1920 × 1080)' },
    '3840x2160': { width: 3840, height: 2160, label: '4K UHD (3840 × 2160)' },
    '1280x720': { width: 1280, height: 720, label: '720p HD (1280 × 720)' },
    '1080x1920': { width: 1080, height: 1920, label: 'Vertical 9:16 (1080 × 1920)' }
};

const EFFECTS = [
    ['fade', 'Fade'],
    ['slide', 'Slide'],
    ['zoom', 'Zoom'],
    ['blur', 'Blur'],
    ['wipe', 'Wipe'],
    ['none', 'None']
];

const DIRECTIONS = [
    ['right', 'Right'],
    ['left', 'Left'],
    ['up', 'Up'],
    ['down', 'Down']
];

const DIRECTIONAL_EFFECTS = new Set(['slide', 'swipe', 'wipe']);

function selectOptions(list, current) {
    return list.map(([val, label]) =>
        `<option value="${esc(val)}"${String(current) === String(val) ? ' selected' : ''}>${esc(label)}</option>`
    ).join('');
}

export function createPresentationDeckSettings({
    getProject,
    onOpenDeckBackground,
    onSaveDeckSettings
}) {
    const engine = window.StreamPulseCreditSuiteEngine;
    let dialog = null;

    function ensureDialog() {
        if (dialog) return dialog;
        dialog = document.createElement('dialog');
        dialog.id = 'ps-deck-settings-dialog';
        dialog.className = 'ps-deck-settings-dialog';
        document.body.appendChild(dialog);
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
        return dialog;
    }

    function motionBlockHtml(prefix, title, subtitle, fx, easings) {
        const type = fx?.type || 'none';
        const dur = Math.max(0.05, Number(fx?.durationSec) || (prefix === 'exit' ? 0.4 : 0.6));
        const easing = fx?.easing || 'smooth';
        const dir = fx?.direction || 'right';
        const hasTiming = type !== 'none';
        const hasDir = DIRECTIONAL_EFFECTS.has(type);

        return `
            <div class="ps-ds-motion-block" data-motion-group="${prefix}">
                <div class="ps-ds-subhead">
                    <strong>${esc(title)}</strong>
                    ${subtitle ? `<span class="hint">${esc(subtitle)}</span>` : ''}
                </div>
                <div class="ps-ds-grid-2">
                    <label><span>Effect</span>
                        <select data-ds-field="${prefix}Type">${selectOptions(EFFECTS, type)}</select>
                    </label>
                    <label data-ds-timing="${prefix}"${hasTiming ? '' : ' hidden'}><span>Duration (s)</span>
                        <input type="number" data-ds-field="${prefix}Dur" min="0.05" max="10" step="0.05" value="${dur}"${hasTiming ? '' : ' disabled'}>
                    </label>
                    <label data-ds-timing="${prefix}"${hasTiming ? '' : ' hidden'}><span>Easing Curve</span>
                        <select data-ds-field="${prefix}Easing"${hasTiming ? '' : ' disabled'}>${selectOptions(easings, easing)}</select>
                    </label>
                    <label data-ds-dir="${prefix}"${hasDir ? '' : ' hidden'}><span>Direction</span>
                        <select data-ds-field="${prefix}Dir"${hasDir ? '' : ' disabled'}>${selectOptions(DIRECTIONS, dir)}</select>
                    </label>
                </div>
            </div>
        `;
    }

    function open() {
        const project = getProject();
        if (!project) return;
        const dlg = ensureDialog();
        const pres = project.presentation || {};
        const trans = pres.transition || { type: 'slide', durationSec: 0.6, easing: 'smooth', direction: 'right' };
        const enter = pres.layerDefaults?.enter || { type: 'fade', durationSec: 0.6, easing: 'smooth', direction: 'up' };
        const exit = pres.layerDefaults?.exit || { type: 'none', durationSec: 0.4, easing: 'smooth', direction: 'down' };
        const endBehavior = pres.endBehavior || 'hold';
        const curCanvasKey = `${project.canvas?.width || 1920}x${project.canvas?.height || 1080}`;
        const easings = engine?.MOTION_EASINGS || [['smooth', 'Smooth'], ['quint-out', 'Quint Out'], ['cubic-out', 'Cubic Out'], ['back-out', 'Back Out'], ['linear', 'Linear']];
        const bg = project.background || { type: 'solid', color1: '#07080CFF', color2: '#11141FFF', angle: 180 };
        const bgIsTransparent = bg.type === 'transparent';
        const bgSwatchCss = bgIsTransparent ? '' : slideBgCss(bg, null);
        const obsUrl = `${window.location.origin}/overlays/credit-suite.html?project=${encodeURIComponent(project.id)}&mediaAuthority=1`;

        dlg.innerHTML = `
            <div class="ps-act-modal-head">
                <div>
                    <h3>Deck Settings &amp; Defaults</h3>
                    <span class="hint">Configure canvas size, default background, slide transitions, and default layer motion for this deck.</span>
                </div>
                <button type="button" id="ps-ds-close" class="ps-rail-btn">Close</button>
            </div>
            <form id="ps-ds-form" class="ps-ds-body">
                <section class="ps-ds-section">
                    <div class="ps-ds-section-title">General &amp; Output</div>
                    <label><span>Deck Name</span>
                        <input type="text" data-ds-field="name" required maxlength="80" value="${esc(project.name || '')}">
                    </label>
                    <div class="ps-ds-grid-2">
                        <label><span>Canvas Resolution</span>
                            <select data-ds-field="canvas">
                                ${Object.entries(CANVAS_PRESETS).map(([k, v]) => `<option value="${k}"${curCanvasKey === k ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}
                            </select>
                        </label>
                        <label><span>End of Deck Behavior</span>
                            <select data-ds-field="endBehavior">
                                <option value="hold"${endBehavior === 'hold' ? ' selected' : ''}>Hold last slide</option>
                                <option value="clear"${endBehavior === 'clear' ? ' selected' : ''}>Clear live output</option>
                                <option value="loop"${endBehavior === 'loop' ? ' selected' : ''}>Loop back to Slide 1</option>
                            </select>
                        </label>
                    </div>
                    <div class="ps-ds-url-row">
                        <label style="flex:1;min-width:0;"><span>OBS Browser Source URL</span>
                            <input type="text" id="ps-ds-obs-url" readonly value="${esc(obsUrl)}">
                        </label>
                        <button type="button" id="ps-ds-copy-url" class="ps-rail-btn">Copy URL</button>
                    </div>
                </section>

                <section class="ps-ds-section">
                    <div class="ps-ds-section-title">Default Deck Background</div>
                    <div class="ps-ds-bg-card">
                        <div class="ps-ds-bg-swatch${bgIsTransparent ? ' bd-checker' : ''}"${bgSwatchCss ? ` style="background:${esc(bgSwatchCss)};"` : ''}>
                            ${bg.type === 'video' && bg.mediaUrl ? `<video src="${esc(bg.mediaUrl)}" muted autoplay loop playsinline></video>` : ''}
                        </div>
                        <div class="ps-ds-bg-info">
                            <strong>${esc(describeBackground(bg, true))}</strong>
                            <span class="hint">Inherited automatically by every slide set to “Deck Default”. Supports palettes, 31 animated patterns, images, and looping video.</span>
                        </div>
                        <button type="button" id="ps-ds-edit-bg" class="primary ps-rail-btn">Customize Background…</button>
                    </div>
                </section>

                <section class="ps-ds-section">
                    <div class="ps-ds-section-title">Default Slide Transition</div>
                    ${motionBlockHtml('trans', 'Slide-to-Slide Transition', 'Used by slides set to “Inherit deck default”.', trans, easings)}
                </section>

                <section class="ps-ds-section">
                    <div class="ps-ds-section-title">Default Layer Motion</div>
                    <div class="ps-ds-motion-split">
                        ${motionBlockHtml('enter', 'Layer Entrance', 'Applies to layers using default entrance.', enter, easings)}
                        ${motionBlockHtml('exit', 'Layer Exit', 'Applies to layers using default exit.', exit, easings)}
                    </div>
                </section>
            </form>
            <div class="ps-act-modal-foot">
                <span class="hint" style="margin-right:auto;">Slides can override background, transition, and layer motion individually.</span>
                <button type="button" id="ps-ds-cancel">Cancel</button>
                <button type="submit" form="ps-ds-form" id="ps-ds-save" class="primary">Save Deck Settings</button>
            </div>
        `;

        const syncVisibility = prefix => {
            const typeSel = dlg.querySelector(`[data-ds-field="${prefix}Type"]`);
            const val = typeSel?.value || 'none';
            const showTiming = val !== 'none';
            const showDir = DIRECTIONAL_EFFECTS.has(val);
            dlg.querySelectorAll(`[data-ds-timing="${prefix}"]`).forEach(el => {
                el.hidden = !showTiming;
                el.querySelectorAll('input, select').forEach(ctl => { ctl.disabled = !showTiming; });
            });
            dlg.querySelectorAll(`[data-ds-dir="${prefix}"]`).forEach(el => {
                el.hidden = !showDir;
                el.querySelectorAll('input, select').forEach(ctl => { ctl.disabled = !showDir; });
            });
        };

        for (const prefix of ['trans', 'enter', 'exit']) {
            dlg.querySelector(`[data-ds-field="${prefix}Type"]`)?.addEventListener('change', () => syncVisibility(prefix));
        }

        dlg.querySelector('#ps-ds-close')?.addEventListener('click', () => dlg.close());
        dlg.querySelector('#ps-ds-cancel')?.addEventListener('click', () => dlg.close());

        dlg.querySelector('#ps-ds-copy-url')?.addEventListener('click', async e => {
            const btn = e.currentTarget;
            try {
                await navigator.clipboard.writeText(obsUrl);
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = 'Copy URL'; }, 1400);
            } catch {
                toast('Could not copy URL to clipboard', 'error');
            }
        });

        dlg.querySelector('#ps-ds-edit-bg')?.addEventListener('click', () => {
            dlg.close();
            onOpenDeckBackground?.();
        });

        dlg.querySelector('#ps-ds-form')?.addEventListener('submit', async e => {
            e.preventDefault();
            const val = field => dlg.querySelector(`[data-ds-field="${field}"]`)?.value ?? '';
            const next = clone(getProject());
            const trimmedName = val('name').trim();
            if (trimmedName) next.name = trimmedName.slice(0, 80);
            const size = CANVAS_PRESETS[val('canvas')];
            if (size) next.canvas = { ...next.canvas, width: size.width, height: size.height };
            next.presentation = {
                ...(next.presentation || {}),
                endBehavior: val('endBehavior') || 'hold',
                transition: {
                    ...(trans || {}),
                    type: val('transType') || 'slide',
                    durationSec: Math.max(0.05, Number(val('transDur')) || 0.6),
                    easing: val('transEasing') || 'smooth',
                    direction: val('transDir') || 'right'
                },
                layerDefaults: {
                    enter: {
                        ...(enter || {}),
                        type: val('enterType') || 'fade',
                        durationSec: Math.max(0.05, Number(val('enterDur')) || 0.6),
                        easing: val('enterEasing') || 'smooth',
                        direction: val('enterDir') || 'up'
                    },
                    exit: {
                        ...(exit || {}),
                        type: val('exitType') || 'none',
                        durationSec: Math.max(0.05, Number(val('exitDur')) || 0.4),
                        easing: val('exitEasing') || 'smooth',
                        direction: val('exitDir') || 'down'
                    }
                }
            };
            const saveBtn = dlg.querySelector('#ps-ds-save');
            if (saveBtn) saveBtn.disabled = true;
            try {
                await onSaveDeckSettings?.(next);
                dlg.close();
            } finally {
                if (saveBtn) saveBtn.disabled = false;
            }
        });

        if (!dlg.open) dlg.showModal();
    }

    return {
        open,
        destroy() {
            dialog?.remove();
            dialog = null;
        }
    };
}
