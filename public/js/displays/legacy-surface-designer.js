import { esc, buildFontOptionsHtml, buildBorderStyleOptionsHtml, buildBorderAnimOptionsHtml } from './broadcast-designer-shared.js';

const KINDS = new Set(['counter', 'meter', 'ticker', 'bingo', 'checklist']);

export function createLegacySurfaceDesigner(host, { getDraft, onChange, pickColor, pickFont }) {
    const config = () => {
        const draft = getDraft();
        return KINDS.has(draft?.kind) ? draft[draft.kind] : null;
    };
    const select = (key, label, options, selected) => `<label class="field-label"><span>${esc(label)}</span><select class="input" data-surface-field="${key}">${options.map(([value, name]) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
    const number = (key, label, value, max) => `<label class="field-label"><span>${esc(label)}</span><input class="input" type="number" min="0" max="${max}" data-surface-field="${key}" value="${esc(value)}"></label>`;
    const color = (key, label, value) => `<label class="field-label"><span>${esc(label)}</span><span class="display-color-pair"><input type="color" data-surface-color="${key}" value="${/^#[a-f\d]{6}/i.test(value) ? esc(value.slice(0, 7)) : '#38bdf8'}"><input class="input" type="text" data-surface-field="${key}" value="${esc(value)}" placeholder="#RRGGBBAA, transparent, or variable"><button type="button" class="btn btn-sm" data-surface-pick="${key}" aria-label="Bind ${esc(label)} variable">Var</button></span></label>`;
    function render() {
        const cfg = config();
        if (!cfg || !host) return;
        const mode = cfg.bgMode || 'solid';
        const anim = typeof cfg.borderAnimation === 'string' ? cfg.borderAnimation : cfg.borderAnimation?.type || 'none';
        host.innerHTML = `<div class="builder-card-heading"><div><h3>Shared surface &amp; effects</h3><p class="display-muted">Customize the surface locally or choose overrides in the Shared Theme bar.</p></div></div>
            <div class="control-grid appearance-grid">
                <label class="field-label"><span>Font family</span><span class="display-color-pair"><select class="input" data-surface-field="fontFamily">${buildFontOptionsHtml(cfg.fontFamily)}</select><button type="button" class="btn btn-sm" data-surface-font>Var</button></span></label>
                ${select('fontWeight', 'Font weight', [['', 'Legacy default'], ['400', 'Normal'], ['500', 'Medium'], ['600', 'Semi-bold'], ['700', 'Bold'], ['800', 'Extra-bold'], ['900', 'Black']], cfg.fontWeight || '')}
                ${select('bgMode', 'Background mode', [['solid', 'Solid'], ['gradient', 'Gradient'], ['transparent', 'Transparent']], mode)}
                ${mode === 'gradient' ? color('bgGradientTo', 'Gradient end color', cfg.bgGradientTo || '#1e1b4be6')
                    + select('bgGradientType', 'Gradient type', [['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']], cfg.bgGradientType || 'linear')
                    + (cfg.bgGradientType === 'radial' ? '' : number('bgGradientAngle', 'Gradient angle', cfg.bgGradientAngle ?? 135, 360))
                    + `<label class="field-label"><span>Animate gradient</span><input type="checkbox" data-surface-field="bgGradientAnimate"${cfg.bgGradientAnimate ? ' checked' : ''}></label>` : ''}
                ${number('blur', 'Background blur', cfg.blur ?? 0, 32)}
                ${select('shadow', 'Shadow', [['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['glow', 'Glow']], cfg.shadow || 'none')}
                ${cfg.shadow === 'glow' ? color('accent', 'Shadow glow color', cfg.accent || '#38bdf8') : ''}
                ${select('textShadow', 'Text shadow', [['none', 'None'], ['soft', 'Soft'], ['crisp', 'Crisp'], ['strong', 'Strong']], cfg.textShadow || 'none')}
                <label class="field-label"><span>Border style</span><select class="input" data-surface-field="borderStyle">${buildBorderStyleOptionsHtml(cfg.borderStyle || 'solid')}</select></label>
                <label class="field-label"><span>Border animation</span><select class="input" data-surface-field="borderAnimation">${buildBorderAnimOptionsHtml(anim)}</select></label>
                <label class="field-label"><span>Border glow</span><input type="checkbox" data-surface-field="borderGlow"${cfg.borderGlow?.enabled ? ' checked' : ''}></label>
            </div>`;
    }
    host?.addEventListener('input', event => {
        const cfg = config();
        if (!cfg) return;
        const input = event.target;
        if (input.dataset.surfaceColor) {
            const key = input.dataset.surfaceColor;
            const previous = String(cfg[key] || '');
            cfg[key] = input.value + (/^#[a-f\d]{8}$/i.test(previous) ? previous.slice(7) : '');
            const text = input.parentElement.querySelector('[data-surface-field]');
            if (text) text.value = cfg[key];
        } else {
            const key = input.dataset.surfaceField;
            if (!key) return;
            if (key === 'borderGlow') cfg.borderGlow = { ...(cfg.borderGlow || {}), enabled: input.checked };
            else if (key === 'borderAnimation') cfg.borderAnimation = { ...(cfg.borderAnimation || {}), type: input.value };
            else if (key === 'fontWeight' && !input.value) delete cfg.fontWeight;
            else cfg[key] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
            if (key === 'fontFamily') window.OverlayShared?.loadGoogleFont?.(input.value);
        }
        onChange();
    });
    host?.addEventListener('change', event => {
        if (['bgMode', 'bgGradientType', 'shadow'].includes(event.target.dataset.surfaceField)) render();
    });
    host?.addEventListener('click', event => {
        const cfg = config();
        if (!cfg) return;
        const button = event.target.closest('[data-surface-pick]');
        if (button) pickColor({ allowMember: false, onSelect: token => { cfg[button.dataset.surfacePick] = token; render(); onChange(); } });
        if (event.target.closest('[data-surface-font]')) pickFont({ onSelect: token => { cfg.fontFamily = token; render(); onChange(); } });
    });
    return { render };
}
