export const escapeMotionHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const esc = escapeMotionHtml;
const choices = (values, selected) => values.map(value => {
    const [id, label] = Array.isArray(value) ? value : [value, value];
    return `<option value="${esc(id)}"${String(id) === String(selected) ? ' selected' : ''}>${esc(label)}</option>`;
}).join('');

export function effectControlsHtml(effect, prefix = '', { inherit = false, inheritLabel = 'Use Project Transition' } = {}) {
    const engine = window.StreamPulseCreditSuiteEngine;
    const field = (key, label, min, max, step = 0.1) => `<label class="cs-field">${label}<input type="number" data-motion="${prefix}${key}" min="${min}" max="${max}" step="${step}" value="${effect[key]}"></label>`;
    return `<div class="cs-field"><label>Effect</label><select data-motion="${prefix}type">${choices([...(inherit ? [['inherit', inheritLabel]] : []), ...engine.MOTION_EFFECTS], effect.type)}</select></div>
        ${['none', 'inherit'].includes(effect.type) ? '' : `<div class="cs-grid-2">${field('durationSec', 'Duration (s)', 0.05, 30)}${field('delaySec', 'Delay (s)', 0, 60)}</div>
        <div class="cs-field"><label>Easing</label><select data-motion="${prefix}easing">${choices(engine.MOTION_EASINGS, effect.easing)}</select></div>
        ${['slide', 'swipe', 'wipe'].includes(effect.type) ? `<div class="cs-grid-2"><label class="cs-field">Direction<select data-motion="${prefix}direction">${choices(engine.DIRECTIONS, effect.direction)}</select></label>${effect.type !== 'wipe' ? field('distance', 'Travel (% canvas)', 0, 200, 1) : ''}</div>` : ''}
        ${effect.type === 'path' ? `<div data-motion-path="${esc(prefix)}"></div>` : ''}`}`;
}

export function mountMotionPathEditor(root, points, onChange) {
    if (!root) return;
    root.innerHTML = `<svg class="cs-motion-path" viewBox="-110 -110 220 220" role="group" aria-label="Drag motion path start, end and Bézier handles">
        <path class="cs-motion-path-grid" d="M-100 0H100M0-100V100"/><path data-guide fill="none" stroke="currentColor" opacity=".35"/>
        <path data-curve fill="none" stroke="var(--accent)" stroke-width="2"/>
        ${points.map((_, i) => `<circle data-point="${i}" r="${i === 0 || i === 3 ? 5 : 4}" fill="var(--accent)" tabindex="0" role="slider" aria-label="${['Start', 'Control 1', 'Control 2', 'End'][i]}" />`).join('')}
        </svg><p class="cs-audio-help">Offsets are percentages of the reference canvas. Drag endpoints or control handles; arrow keys adjust by 1%. End at 0,0 to land on the saved layout.</p>`;
    const svg = root.querySelector('svg'), path = points.map(point => ({ ...point }));
    const draw = () => {
        root.querySelector('[data-guide]').setAttribute('d', `M${path[0].x} ${path[0].y}L${path[1].x} ${path[1].y}M${path[2].x} ${path[2].y}L${path[3].x} ${path[3].y}`);
        root.querySelector('[data-curve]').setAttribute('d', `M${path[0].x} ${path[0].y}C${path.slice(1).map(point => `${point.x} ${point.y}`).join(' ')}`);
        root.querySelectorAll('[data-point]').forEach((node, i) => { node.setAttribute('cx', path[i].x); node.setAttribute('cy', path[i].y); });
    };
    let active = null;
    svg.addEventListener('pointerdown', event => {
        const node = event.target.closest('[data-point]');
        if (!node) return;
        event.preventDefault(); active = Number(node.dataset.point); svg.setPointerCapture(event.pointerId);
    });
    svg.addEventListener('pointermove', event => {
        if (active === null) return;
        const point = new window.DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
        path[active] = { x: Math.max(-200, Math.min(200, point.x)), y: Math.max(-200, Math.min(200, point.y)) };
        draw();
    });
    svg.addEventListener('pointerup', () => { if (active !== null) { active = null; onChange(path); } });
    svg.addEventListener('pointercancel', () => { active = null; });
    svg.addEventListener('keydown', event => {
        const node = event.target.closest('[data-point]');
        if (!node || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const i = Number(node.dataset.point), axis = ['ArrowLeft', 'ArrowRight'].includes(event.key) ? 'x' : 'y';
        path[i][axis] += ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
        path[i][axis] = Math.max(-200, Math.min(200, path[i][axis])); draw(); onChange(path);
    });
    draw();
}

export function bindMotionControls(root, value, onChange) {
    const set = (path, next) => {
        const result = structuredClone(value), keys = path.split('.');
        let target = result;
        for (const key of keys.slice(0, -1)) target = target[key] ||= {};
        if (keys.at(-1) === 'type' && ['none', 'inherit'].includes(target.type) &&
            !['none', 'inherit'].includes(next) && !(target.durationSec > 0)) target.durationSec = 0.6;
        target[keys.at(-1)] = keys.at(-1) === 'buildIndex' ? Math.max(1, Math.round(Number(next) || 1)) : next;
        onChange(result);
    };
    root.querySelectorAll('[data-motion]').forEach(input => input.addEventListener('change', () => {
        set(input.dataset.motion, input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value);
    }));
    root.querySelectorAll('[data-motion-path]').forEach(node => {
        const prefix = node.dataset.motionPath;
        const effect = prefix.split('.').filter(Boolean).reduce((obj, key) => obj[key], value);
        mountMotionPathEditor(node, effect.path, path => set(`${prefix}path`, path));
    });
}

export function mountMotionPathOverlay(root, points, { origin, width, height, onChange }) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('cs-motion-path-overlay');
    const bounds = root.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
    const path = points.map(point => ({ ...point }));
    const screen = point => ({ x: origin.x + point.x / 100 * width, y: origin.y + point.y / 100 * height });
    const paint = () => {
        const p = path.map(screen);
        svg.innerHTML = `<path d="M${p[0].x} ${p[0].y}L${p[1].x} ${p[1].y}M${p[2].x} ${p[2].y}L${p[3].x} ${p[3].y}" fill="none" stroke="white" opacity=".5"/>
            <path d="M${p[0].x} ${p[0].y}C${p.slice(1).map(point => `${point.x} ${point.y}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2"/>
            ${p.map((point, index) => `<circle data-stage-path-point="${index}" cx="${point.x}" cy="${point.y}" r="${index === 0 || index === 3 ? 6 : 5}" fill="var(--accent)" stroke="white" tabindex="0" role="slider" aria-label="${['Path start', 'Control handle 1', 'Control handle 2', 'Path end'][index]}"/>`).join('')}`;
    };
    let active = null, raf = 0;
    svg.addEventListener('pointerdown', event => {
        const point = event.target.closest('[data-stage-path-point]');
        if (!point) return;
        event.preventDefault(); event.stopPropagation();
        active = Number(point.dataset.stagePathPoint); svg.setPointerCapture(event.pointerId);
    });
    svg.addEventListener('pointermove', event => {
        if (active === null) return;
        const rect = svg.getBoundingClientRect();
        path[active] = {
            x: Math.max(-200, Math.min(200, (event.clientX - rect.left - origin.x) / width * 100)),
            y: Math.max(-200, Math.min(200, (event.clientY - rect.top - origin.y) / height * 100))
        };
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); });
    });
    const finish = event => {
        if (active === null) return;
        active = null; if (raf) cancelAnimationFrame(raf); raf = 0;
        if (event.type !== 'pointercancel') onChange(path);
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);
    svg.addEventListener('keydown', event => {
        const point = event.target.closest('[data-stage-path-point]');
        if (!point || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const index = Number(point.dataset.stagePathPoint), axis = ['ArrowLeft', 'ArrowRight'].includes(event.key) ? 'x' : 'y';
        path[index][axis] = Math.max(-200, Math.min(200, path[index][axis] + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1)));
        onChange(path);
    });
    paint(); root.append(svg);
    return () => { if (raf) cancelAnimationFrame(raf); svg.remove(); };
}

export function itemMotionHtml(raw, { layerDefaults = false, presentationSteps = null } = {}) {
    const motion = window.StreamPulseCreditSuiteEngine.normalizeItemMotion(raw);
    const isPresentation = presentationSteps !== null;
    const stepList = Array.isArray(presentationSteps) ? presentationSteps : [];
    const stepNames = new Map(stepList.map(s => [Number(s.index), s.name || `Step ${s.index}`]));
    const maxStep = Math.min(32, Math.max(
        Number(motion.buildIndex) || 1,
        ...stepList.map(s => Number(s.index) || 0),
        0
    ) + 1);
    const stepChoices = [];
    for (let i = 1; i <= maxStep; i++) {
        const custom = stepNames.get(i);
        const label = custom && custom !== `Step ${i}`
            ? `Step ${i} · ${custom}`
            : (stepNames.has(i) ? `Step ${i}` : `Step ${i} (New Step)`);
        stepChoices.push([String(i), label]);
    }
    return `<label class="cs-field">${isPresentation ? 'Appears On' : 'Start'}<select data-motion="startMode">${choices(isPresentation ? [
        ['with-previous', 'Base (with slide)'], ['after-previous', 'After previous layer'], ['at', 'At time offset'], ['build', 'On Step']
    ] : [
        ['with-previous', 'With Previous'], ['after-previous', 'After Previous'], ['at', 'At Cue Time'], ['build', 'On Next Build']
    ], motion.startMode)}</select></label><div class="cs-grid-2">
        ${motion.startMode === 'at' ? `<label class="cs-field">${isPresentation ? 'Start Time (s)' : 'Cue Offset (s)'}<input type="number" data-motion="atSec" min="0" max="3600" step=".1" value="${motion.atSec}"></label>` : ''}
        ${motion.startMode === 'build' ? (isPresentation
            ? `<label class="cs-field">Step<select data-motion="buildIndex">${choices(stepChoices, String(motion.buildIndex || 1))}</select></label>`
            : `<label class="cs-field">Build Group<input type="number" data-motion="buildIndex" min="1" max="64" value="${motion.buildIndex}"></label>`) : ''}
        <label class="cs-field">${isPresentation ? 'Delay (s)' : 'Additional Delay (s)'}<input type="number" data-motion="delaySec" min="0" max="3600" step=".1" value="${motion.delaySec}"></label>
        </div><details class="cs-acc" open><summary>Entrance</summary><div class="cs-acc-body">${effectControlsHtml(motion.enter, 'enter.', { inherit: layerDefaults, inheritLabel: 'Use Default Layer Entrance' })}</div></details>
        <details class="cs-acc"><summary>Motion / Emphasis</summary><div class="cs-acc-body">
        <label class="cs-field">Motion<select data-motion="emphasis.type">${choices(['none', 'pulse', 'float', 'wave', 'wiggle', 'bounce', 'path'], motion.emphasis.type)}</select></label>
        ${motion.emphasis.type === 'none' ? '' : `<div class="cs-grid-2"><label class="cs-field">Duration (s)<input type="number" data-motion="emphasis.durationSec" min=".1" max="60" step=".1" value="${motion.emphasis.durationSec}"></label>
        <label class="cs-field">Delay (s)<input type="number" data-motion="emphasis.delaySec" min="0" max="60" step=".1" value="${motion.emphasis.delaySec}"></label>
        ${motion.emphasis.type === 'path' ? '' : `<label class="cs-field">Intensity<input type="number" data-motion="emphasis.intensity" min="0" max="100" value="${motion.emphasis.intensity}"></label>`}</div>
        <label class="cs-check-row"><input type="checkbox" data-motion="emphasis.loop"${motion.emphasis.loop ? ' checked' : ''}>Loop Motion</label>
        ${motion.emphasis.type === 'path' ? '<div data-motion-path="emphasis."></div>' : ''}`}
        </div></details><details class="cs-acc"><summary>Exit</summary><div class="cs-acc-body">${effectControlsHtml(motion.exit, 'exit.', { inherit: layerDefaults, inheritLabel: 'Use Default Layer Exit' })}</div></details>`;
}
