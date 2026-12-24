import { mountCreditNumberControls } from './credit-suite-variable-controls.js';
import { selectCompositeElement } from './credit-suite-composite.js';

const GRIP = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="19" r="2"/><circle cx="16" cy="19" r="2"/></svg>';

export function selectedCompositeElement(block, state) {
    let id = state.store.compositeElementOwner === `${state.store.project.id}:${block.id}` ? state.store.compositeElementId : '';
    if (!id) {
        try { id = localStorage.getItem(`sp_cs_element_${state.store.project.id}_${block.id}`); } catch {}
    }
    const element = block.composite.elements.find(e => e.id === id) || block.composite.elements[0];
    state.store.compositeElementOwner = `${state.store.project.id}:${block.id}`;
    state.store.compositeElementId = element?.id || '';
    return element;
}

export function compositeInspectorHtml(block, { state, esc, fontOptionsHtml, getBorderStyles, getBorderAnims, toColorHex6 }) {
    const config = block.composite, selected = selectedCompositeElement(block, state);
    const field = (key, label, type = 'number', min = '', max = '', step = '1') =>
        `<div class="cs-field"><label>${label}</label><input type="${type}" data-ce="${key}" value="${esc(selected[key])}"${type === 'number' ? ` min="${min}" max="${max}" step="${step}"` : ''}></div>`;
    const select = (key, label, options) => `<div class="cs-field"><label>${label}</label><select data-ce="${key}">${options.map(option => {
        const [value, text] = Array.isArray(option) ? option : [option, option];
        return `<option value="${esc(value)}"${String(selected[key]) === String(value) ? ' selected' : ''}>${esc(text)}</option>`;
    }).join('')}</select></div>`;
    const color = (key, label) => `<div class="cs-field"><label>${label}</label><div class="cs-composite-color"><input type="color" aria-label="${label} picker" data-ce="${key}" value="${toColorHex6(selected[key])}"><input type="text" aria-label="${label} hex with opacity" data-ce="${key}" value="${esc(selected[key])}" placeholder="#RRGGBBAA"></div></div>`;
    const check = (key, label) => `<label class="cs-check-row"><input type="checkbox" data-ce="${key}"${selected[key] ? ' checked' : ''}>${label}</label>`;
    return `<section class="cs-section" data-composite-editor data-element-id="${esc(selected?.id || '')}">
        <div class="cs-section-head">Composite Card</div>
        <div class="cs-field"><label>Card Name (not broadcast)</label><input type="text" data-b="title" value="${esc(block.title)}"></div>
        <p class="cs-audio-help">One timed card. Each element has independent content and styling. Drag elements on the stage; drag a corner to resize. Reorder layers with their grip; the last layer is on top.</p>
        <details class="cs-acc"><summary>Design Canvas</summary><div class="cs-acc-body cs-grid-2">
            <div class="cs-field"><label>Reference Width (px)</label><input type="number" min="200" max="3840" data-composite-canvas="canvasWidth" value="${config.canvasWidth}"></div>
            <div class="cs-field"><label>Reference Height (px)</label><input type="number" min="100" max="2160" data-composite-canvas="canvasHeight" value="${config.canvasHeight}"></div>
        </div></details>
        <div class="cs-composite-add"><select aria-label="New composite element type" data-composite-type>
            <option value="text">Text</option><option value="number">Number / Currency</option><option value="image">Logo / Image</option><option value="icon">Icon</option><option value="shape">Shape / Panel</option>
        </select><button type="button" class="cs-btn cs-btn-sm" data-composite-add${config.elements.length >= 64 ? ' disabled' : ''}>Add Element</button></div>
        <div class="cs-composite-layers">${config.elements.map(element => `<div class="cs-composite-row${element.id === selected?.id ? ' active' : ''}" data-element-row="${esc(element.id)}">
            <span class="cs-grip" title="Drag layer">${GRIP}</span>
            <button type="button" class="cs-composite-select" data-composite-select="${esc(element.id)}" aria-pressed="${element.id === selected?.id}">${esc(element.name)} <small>${esc(element.type)}</small></button>
            <input type="checkbox" data-composite-enabled="${esc(element.id)}" aria-label="Show ${esc(element.name)}"${element.enabled ? ' checked' : ''}${element.variableBindings?.enabled ? ' disabled title="Unlink Show Element in the element settings to edit visibility"' : ''}>
        </div>`).join('')}</div>
        ${selected ? `<div class="cs-composite-element-editor">
            <div class="cs-grid-2"><button type="button" class="cs-btn cs-btn-sm" data-composite-duplicate${config.elements.length >= 64 ? ' disabled' : ''}>Duplicate Element</button><button type="button" class="cs-btn cs-btn-sm danger" data-composite-delete>Remove Element</button></div>
            ${field('name', 'Element Name', 'text')}
            ${['text', 'number', 'shape'].includes(selected.type) ? `<div class="cs-field"><label>${selected.type === 'number' ? 'Number / Formatted Value' : 'Text'}</label><textarea data-ce="text">${esc(selected.text)}</textarea></div><p class="cs-audio-help">Use Var for live values. Number variables support $, decimal places, separators and suffixes in the shared picker.</p>` : ''}
            ${selected.type === 'image' ? `${field('mediaUrl', 'Image URL or Variable', 'text')}<button type="button" class="cs-btn cs-btn-sm" data-composite-asset>Choose Uploaded Image / Logo</button>${select('fit', 'Image Fit', ['contain', 'cover', 'fill'])}` : ''}
            ${selected.type === 'icon' ? `${field('iconClass', 'Icon Class', 'text')}<button type="button" class="cs-btn cs-btn-sm" data-composite-icon>Choose Icon</button>` : ''}
            <details class="cs-acc" open><summary>Position &amp; Size</summary><div class="cs-acc-body cs-grid-2">
                ${field('x', 'Left (%)', 'number', 0, 99, '0.1')}${field('y', 'Top (%)', 'number', 0, 99, '0.1')}
                ${field('width', 'Width (%)', 'number', 1, 100, '0.1')}${field('height', 'Height (%)', 'number', 1, 100, '0.1')}
                ${field('opacity', 'Opacity (0–1)', 'number', 0, 1, '0.05')}
                ${check('enabled', 'Show Element')}
            </div></details>
            ${selected.type !== 'image' ? `<details class="cs-acc" open><summary>Element Typography</summary><div class="cs-acc-body">
                ${selected.type !== 'icon' ? `<div class="cs-field"><label>Font Family</label><select data-ce="fontFamily">${fontOptionsHtml(selected.fontFamily, true, 'Inherit Card / Global Theme')}</select></div>` : ''}
                <div class="cs-grid-2">${field('fontSize', 'Font Size (reference px)', 'number', 8, 400)}${selected.type !== 'icon' ? select('fontWeight', 'Font Weight', [100, 200, 300, 400, 500, 600, 700, 800, 900].map(n => [String(n), String(n)])) : ''}</div>
                ${color('color', 'Text / Icon Color')}
                ${selected.type !== 'icon' ? select('textFit', 'Long Text', [['shrink', 'Wrap & shrink to fit'], ['wrap', 'Wrap at chosen font size']]) : ''}
                <div class="cs-grid-2">${select('align', 'Text Alignment', ['left', 'center', 'right'])}${select('verticalAlign', 'Vertical Alignment', [['start', 'Top'], ['center', 'Center'], ['end', 'Bottom']])}
                ${field('lineHeight', 'Line Height', 'number', '0.7', 3, '0.05')}${field('letterSpacing', 'Tracking (em)', 'number', '-0.1', '0.5', '0.01')}</div>
                ${check('italic', 'Italic')}${check('textShadow', 'Readable Text Shadow')}
            </div></details>` : ''}
            <details class="cs-acc"><summary>Element Background &amp; Border</summary><div class="cs-acc-body">
                ${select('bgMode', 'Background', ['transparent', 'solid', 'gradient'])}
                ${selected.bgMode !== 'transparent' ? color('bgColor', 'Background Color') : ''}
                ${selected.bgMode === 'gradient' ? color('bgColor2', 'Gradient End Color') + field('bgAngle', 'Gradient Angle', 'number', 0, 360) : ''}
                <div class="cs-grid-2">${field('padding', 'Padding (reference px)', 'number', 0, 100)}${field('radius', 'Corner Radius (reference px)', 'number', 0, 200)}
                ${select('borderStyle', 'Border Style', getBorderStyles())}${field('borderWidth', 'Border Width (px)', 'number', 0, 24)}</div>
                ${selected.borderWidth > 0 ? `${color('borderColor', 'Border Color')}${color('borderColor2', 'Border Accent Color')}${select('borderAnim', 'Border Animation', getBorderAnims())}${selected.borderAnim !== 'none' ? field('borderAnimSpeed', 'Border Animation Speed', 'number', '0.1', 30, '0.1') : ''}` : ''}
            </div></details>
            <div data-composite-numbers></div>
        </div>` : '<p class="cs-audio-help">Add an element to begin. An empty card stays blank for its configured duration.</p>'}
    </section>`;
}

export function mountCompositeInspector(root, state, block) {
    const editor = root.querySelector('[data-composite-editor]');
    if (!editor) return () => {};
    const id = editor.dataset.elementId;
    const findBlock = project => project.blocks.find(b => b.id === block.id);
    const find = project => findBlock(project)?.composite.elements.find(e => e.id === id);
    const mutate = (fn, structure = false) => state.mutateProject(project => {
        const card = findBlock(project);
        if (card) {
            fn(card.composite, card);
            card.composite = window.StreamPulseCreditSuiteEngine.normalizeBlock(card).composite;
        }
    }, { reason: structure ? 'project-structure' : 'project' });
    const select = selectedId => {
        selectCompositeElement(state, block.id, selectedId);
    };
    editor.querySelectorAll('[data-composite-select]').forEach(button => button.addEventListener('click', () => select(button.dataset.compositeSelect)));
    editor.querySelectorAll('[data-composite-enabled]').forEach(input => input.addEventListener('change', () => mutate(config => {
        config.elements.find(e => e.id === input.dataset.compositeEnabled).enabled = input.checked;
    })));
    editor.querySelector('[data-composite-add]').addEventListener('click', () => {
        const type = editor.querySelector('[data-composite-type]').value;
        const newId = `element-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        state.store.compositeElementId = newId;
        mutate(config => {
            if (config.elements.length >= 64) return;
            config.elements.push({ id: newId, type, name: type === 'image' ? 'Logo / Image' : type,
                text: type === 'number' ? '1250' : type === 'text' ? 'Your text' : '',
                x: 10, y: 10, width: type === 'image' || type === 'icon' ? 25 : 80, height: 25,
                ...(type === 'shape' ? { bgMode: 'solid' } : {}) });
        }, true);
    });
    editor.querySelector('[data-composite-duplicate]')?.addEventListener('click', () => {
        const copy = JSON.parse(JSON.stringify(find(state.store.project)));
        copy.id = `element-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        copy.name += ' copy';
        state.store.compositeElementId = copy.id;
        mutate(config => { if (config.elements.length < 64) config.elements.push(copy); }, true);
    });
    editor.querySelector('[data-composite-delete]')?.addEventListener('click', () => mutate(config => {
        config.elements = config.elements.filter(e => e.id !== id);
    }, true));
    editor.querySelectorAll('[data-ce], [data-composite-canvas]').forEach(input => {
        const change = () => {
            if (input.disabled) return;
            const key = input.dataset.ce || input.dataset.compositeCanvas;
            const currentColor = input.type === 'color' ? find(state.store.project)[key] : '';
            const alpha = /^#[\da-f]{8}$/i.test(currentColor) ? currentColor.slice(7) : 'FF';
            const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value)
                : input.type === 'color' ? `${input.value}${alpha}` : input.value;
            state.mutateProject(project => {
                const owner = input.hasAttribute('data-composite-canvas') ? findBlock(project)?.composite : find(project);
                if (owner) owner[key] = value;
            }, { reason: ['bgMode', 'borderAnim'].includes(key) ? 'project-structure' : 'project',
                undoGroup: `composite-${block.id}-${id}-${key}` });
        };
        input.addEventListener(input.matches('select, [type="checkbox"]') ? 'change' : 'input', change);
        if (input.dataset.ce === 'borderWidth') input.addEventListener('change', () => state.emit('project-structure'));
    });
    editor.querySelector('[data-composite-asset]')?.addEventListener('click', () => window.ImagePicker?.open({
        kind: 'image', value: find(state.store.project).mediaUrl,
        onPick: value => state.mutateProject(project => { find(project).mediaUrl = value; }, { reason: 'project-structure' })
    }));
    editor.querySelector('[data-composite-icon]')?.addEventListener('click', () => window.IconPicker?.open({
        value: find(state.store.project).iconClass,
        onPick: value => state.mutateProject(project => { find(project).iconClass = value; }, { reason: 'project-structure' })
    }));
    const selected = find(state.store.project);
    if (selected && ['text', 'number', 'shape'].includes(selected.type)) mountCreditNumberControls(editor.querySelector('[data-composite-numbers]'), state, {
        find, title: 'Element Number Animation & Formatting',
        inherit: project => findBlock(project)?.style.numberAnim || project.theme.numberAnim
    });
    const sortable = window.Sortable ? new window.Sortable(editor.querySelector('.cs-composite-layers'), {
        handle: '.cs-grip', animation: 120,
        onEnd: event => mutate(config => {
            const [element] = config.elements.splice(event.oldIndex, 1);
            config.elements.splice(event.newIndex, 0, element);
        }, true)
    }) : null;
    return () => sortable?.destroy();
}
