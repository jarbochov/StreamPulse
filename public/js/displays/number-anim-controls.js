/**
 * Shared Display Library UI controls for Animated Numbers (KPI Strip, Counter, Meter).
 */

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MODES = [
    ['count', 'Smooth Count-Up'],
    ['odometer', 'Odometer Roll'],
    ['flip', '3D Split-Flap Flip'],
    ['pop', 'Pop / Bounce'],
    ['fade', 'Crossfade'],
    ['scramble', 'Slot-Spin Scramble']
];

const EASINGS = [
    ['ease-out', 'Ease Out'],
    ['expo', 'Expo (Snappy)'],
    ['smooth', 'Smooth In-Out'],
    ['linear', 'Linear']
];

const DIRECTIONS = [
    ['auto', 'Auto (Up +, Down -)'],
    ['up', 'Always Up'],
    ['down', 'Always Down']
];

const DECIMALS = [
    ['auto', 'Auto (match value)'],
    ['0', '0 (1,250)'],
    ['1', '1 (1,250.5)'],
    ['2', '2 (1,250.00)'],
    ['3', '3 (1,250.000)']
];

const SEPARATORS = [
    ['auto', 'Auto (match value)'],
    ['comma', 'Comma (1,000)'],
    ['space', 'Space (1 000)'],
    ['none', 'None (1000)']
];

function toHex7(val, fallback) {
    const s = String(val || '').trim();
    return /^#[a-f\d]{6}/i.test(s) ? s.slice(0, 7) : fallback;
}

export function renderNumberAnimControls(rawCfg = {}, options = {}) {
    const na = rawCfg && typeof rawCfg === 'object' ? rawCfg : {};
    const on = na.enabled === true;
    const mode = na.mode || 'odometer';
    const flashOn = na.flashOnChange !== false;
    const flashUp = na.flashColor || '#22c55e';
    const flashDown = na.flashDownColor || '#f43f5e';
    const showFormatting = options.showFormatting !== false;
    const compactHeading = options.compactHeading === true;

    const head = compactHeading
        ? `<div class="micro-head">Number &amp; Count-Up Animation</div>`
        : `<div class="builder-card-heading" style="margin-top:20px;"><div><h3>${esc(options.title || 'Number & Count-Up Animation')}</h3><p class="display-muted">${esc(options.subtitle || 'Smoothly count up or roll digits when values update live — ideal for donation totals, scores, and counters.')}</p></div></div>`;

    return `
        <div class="${compactHeading ? 'inspector-section' : ''}" data-na-root="1">
            ${head}
            <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:${on ? '10px' : '0'};">
                <label class="check-row"><input type="checkbox" data-na-bool="enabled" data-na-rerender="1"${on ? ' checked' : ''}><span>Enable animated count-up / digit roll</span></label>
            </div>
            ${on ? `
                <div class="${compactHeading ? 'dl-theme-form-grid' : 'control-grid'}">
                    <div class="control-field">
                        <label>Animation style</label>
                        <select class="select input" data-na-field="mode">
                            ${MODES.map(([v, l]) => `<option value="${v}"${mode === v ? ' selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label>Duration (ms)</label>
                        <input class="input" type="number" min="150" max="15000" step="50" value="${esc(na.durationMs ?? 900)}" data-na-num="durationMs">
                    </div>
                    <div class="control-field">
                        <label>Easing</label>
                        <select class="select input" data-na-field="easing">
                            ${EASINGS.map(([v, l]) => `<option value="${v}"${(na.easing || 'ease-out') === v ? ' selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </div>
                    <div class="control-field">
                        <label>Roll direction</label>
                        <select class="select input" data-na-field="direction">
                            ${DIRECTIONS.map(([v, l]) => `<option value="${v}"${(na.direction || 'auto') === v ? ' selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </div>
                    ${showFormatting ? `
                        <div class="control-field">
                            <label>Decimal places</label>
                            <select class="select input" data-na-field="decimals">
                                ${DECIMALS.map(([v, l]) => `<option value="${v}"${String(na.decimals ?? 'auto') === v ? ' selected' : ''}>${l}</option>`).join('')}
                            </select>
                        </div>
                        <div class="control-field">
                            <label>Thousands separator</label>
                            <select class="select input" data-na-field="thousandsSep">
                                ${SEPARATORS.map(([v, l]) => `<option value="${v}"${(na.thousandsSep || 'auto') === v ? ' selected' : ''}>${l}</option>`).join('')}
                            </select>
                        </div>
                    ` : ''}
                    ${flashOn ? `
                        <div class="control-field">
                            <label>Increase flash color</label>
                            <span class="display-color-pair">
                                <input type="color" data-na-color="flashColor" value="${esc(toHex7(flashUp, '#22c55e'))}" aria-label="Increase flash color picker">
                                <input class="input" type="text" maxlength="40" value="${esc(flashUp)}" data-na-field="flashColor">
                            </span>
                        </div>
                        <div class="control-field">
                            <label>Decrease flash color</label>
                            <span class="display-color-pair">
                                <input type="color" data-na-color="flashDownColor" value="${esc(toHex7(flashDown, '#f43f5e'))}" aria-label="Decrease flash color picker">
                                <input class="input" type="text" maxlength="40" value="${esc(flashDown)}" data-na-field="flashDownColor">
                            </span>
                        </div>
                    ` : ''}
                </div>
                <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:8px;">
                    <label class="check-row"><input type="checkbox" data-na-bool="flashOnChange" data-na-rerender="1"${flashOn ? ' checked' : ''}><span>Glow &amp; color flash</span></label>
                    <label class="check-row"><input type="checkbox" data-na-bool="scalePulse"${na.scalePulse !== false ? ' checked' : ''}><span>Scale bounce</span></label>
                    <label class="check-row"><input type="checkbox" data-na-bool="autoScaleDuration"${na.autoScaleDuration === true ? ' checked' : ''}><span>Auto-scale speed</span></label>
                    <label class="check-row"><input type="checkbox" data-na-bool="animateOnLoad"${na.animateOnLoad === true ? ' checked' : ''}><span>Count up from 0 on load</span></label>
                </div>
            ` : ''}
        </div>`;
}

export function handleNumberAnimInput(event, getContainerCfg, { rerender, onChange }) {
    const t = event.target;
    if (!t || (!t.dataset.naField && !t.dataset.naBool && !t.dataset.naNum && !t.dataset.naColor)) return false;
    const parent = getContainerCfg();
    if (!parent) return false;
    const defaults = window.OverlayShared?.defaultNumberAnim ? window.OverlayShared.defaultNumberAnim() : {
        enabled: false, mode: 'odometer', durationMs: 900, easing: 'ease-out', direction: 'auto',
        animateOnLoad: false, flashOnChange: true, flashColor: '#22c55e', flashDownColor: '#f43f5e',
        scalePulse: true, autoScaleDuration: false, decimals: 'auto', thousandsSep: 'auto'
    };
    parent.numberAnim = { ...defaults, ...(parent.numberAnim || {}) };
    const na = parent.numberAnim;

    if (t.dataset.naBool) {
        if (event.type !== 'change') return true;
        na[t.dataset.naBool] = Boolean(t.checked);
        if (t.dataset.naRerender) rerender();
        onChange();
        return true;
    }
    if (t.dataset.naColor) {
        na[t.dataset.naColor] = t.value;
        const txt = t.closest('.display-color-pair')?.querySelector('input[type="text"]');
        if (txt) txt.value = t.value;
        onChange();
        return true;
    }
    if (t.dataset.naNum) {
        if (t.value === '') return true;
        na[t.dataset.naNum] = Number(t.value);
        onChange();
        return true;
    }
    if (t.dataset.naField) {
        na[t.dataset.naField] = t.value;
        if (t.closest('.display-color-pair') && /^#[a-f\d]{6}/i.test(t.value)) {
            const picker = t.closest('.display-color-pair').querySelector('input[type="color"]');
            if (picker) picker.value = t.value.slice(0, 7);
        }
        onChange();
        return true;
    }
    return false;
}
