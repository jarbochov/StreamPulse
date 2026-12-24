import { mountCreditVariableControls } from './credit-suite-variable-controls.js';

export function inheritedCreditTextEffects(project, owner, parent = project.theme, legacy = {}) {
    const effects = { ...(parent.textEffects || project.theme.textEffects) };
    if (!parent.textEffects && parent.textShadow) Object.assign(effects, {
        shadowEnabled: true, shadowX: 0, shadowY: 4, shadowBlur: 20, shadowColor: '#000000BF'
    });
    if (owner.textShadow) Object.assign(effects, {
        shadowEnabled: true, shadowX: 0, shadowY: 4, shadowBlur: 20, shadowColor: '#000000BF', ...legacy
    });
    return effects;
}

export function mountCreditTextControls(root, state, target) {
    const owner = target.find(state.store.project);
    if (!owner) return;
    const engine = window.StreamPulseCreditSuiteEngine;
    const global = owner === state.store.project.theme;
    const inherited = inheritedCreditTextEffects(state.store.project, owner, target.parent?.(state.store.project), target.legacy);
    const effects = engine.normalizeTextEffects(owner.textEffects || inherited);
    const section = document.createElement('details');
    section.className = 'cs-acc cs-text-effects';
    section.dataset.creditTextEffects = '';
    section._creditTextBinding = target.binding;
    const summary = document.createElement('summary');
    summary.textContent = target.title || (global ? 'Global Text Outline & Shadow' : 'Text Outline & Shadow');
    section.append(summary);
    const content = document.createElement('div');
    content.className = 'cs-acc-body';
    section.append(content);
    root.append(section);

    if (!global) {
        const label = document.createElement('label');
        label.className = 'cs-field';
        label.textContent = 'Text Effects';
        const mode = document.createElement('select');
        mode.dataset.textEffectsMode = '';
        mode.add(new Option(target.parent ? 'Inherit Card / Global Theme' : 'Inherit Global Theme', 'inherit'));
        mode.add(new Option('Custom Outline & Shadow', 'custom'));
        mode.value = owner.textEffects ? 'custom' : 'inherit';
        label.append(mode);
        content.append(label);
        mode.addEventListener('change', () => state.mutateProject(project => {
            const value = target.find(project);
            if (mode.value === 'custom') {
                const resolved = engine.resolveProjectVariables(project, state.variableFeed.resolve);
                value.textEffects = engine.normalizeTextEffects(inheritedCreditTextEffects(
                    resolved, target.find(resolved), target.parent?.(resolved), target.legacy));
            }
            else {
                delete value.textEffects;
                const binding = target.binding;
                const bindingOwner = binding.find(project);
                for (const path of Object.keys(bindingOwner.variableBindings || {})) {
                    if (path === `${binding.prefix}textShadow` || path.startsWith(`${binding.prefix}textEffects.`)) delete bindingOwner.variableBindings[path];
                }
            }
            value.textShadow = false;
        }, { reason: 'project-structure' }));
        if (!owner.textEffects) {
            const note = document.createElement('p');
            note.className = 'cs-audio-help';
            note.textContent = owner.textShadow
                ? 'Legacy shadow preserved. Choose Custom to edit it, or switch back to Inherit to use the current theme.'
                : 'Follows the card or global theme. Choose Custom to override, including turning either effect off.';
            content.append(note);
            return;
        }
    }

    const field = (key, labelText, type, min, max) => {
        const label = document.createElement('label');
        label.className = type === 'checkbox' ? 'cs-check-row' : 'cs-field';
        const input = document.createElement('input');
        input.type = type;
        input.dataset.te = key;
        input.setAttribute('aria-label', labelText);
        if (type === 'checkbox') input.checked = effects[key];
        else input.value = effects[key];
        if (type === 'number') {
            input.min = String(min); input.max = String(max); input.step = key === 'outlineWidth' ? '0.1' : '0.5';
        }
        if (type === 'checkbox') label.append(input, document.createTextNode(labelText));
        else if (type === 'text') {
            const row = document.createElement('div');
            row.className = 'cs-color-row';
            const picker = document.createElement('input');
            picker.type = 'color';
            picker.value = /^#[\da-f]{6}/i.test(effects[key]) ? effects[key].slice(0, 7) : '#000000';
            picker.setAttribute('aria-label', `${labelText} picker`);
            picker.dataset.te = key;
            picker.addEventListener('input', () => {
                const current = target.find(state.store.project).textEffects[key];
                input.value = `${picker.value}${/^#[\da-f]{8}$/i.test(current) ? current.slice(7) : 'FF'}`;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            });
            row.append(picker, input);
            label.append(document.createTextNode(labelText), row);
        } else label.append(document.createTextNode(labelText), input);
        content.append(label);
        input.addEventListener(type === 'checkbox' ? 'change' : 'input', () => {
            if (input.disabled) return;
            if (type === 'number' && (input.value === '' || !input.validity.valid)) return;
            state.mutateProject(project => {
                const value = target.find(project);
                value.textEffects[key] = type === 'checkbox' ? input.checked : type === 'number' ? Number(input.value) : input.value;
            }, { reason: type === 'checkbox' ? 'project-structure' : 'project', undoGroup: `text-effects:${target.title || 'item'}:${key}` });
        });
    };
    field('outlineEnabled', 'Text Outline', 'checkbox');
    if (effects.outlineEnabled) {
        field('outlineWidth', 'Outline Width (px)', 'number', 0, 12);
        field('outlineColor', 'Outline Color (#RRGGBBAA)', 'text');
    }
    field('shadowEnabled', 'Text Shadow', 'checkbox');
    if (effects.shadowEnabled) {
        field('shadowX', 'Shadow Horizontal Offset (px)', 'number', -100, 100);
        field('shadowY', 'Shadow Vertical Offset (px)', 'number', -100, 100);
        field('shadowBlur', 'Shadow Blur (px)', 'number', 0, 100);
        field('shadowColor', 'Shadow Color (#RRGGBBAA)', 'text');
    }
    mountCreditVariableControls(section, state);
    for (const picker of section.querySelectorAll('.cs-color-row input[type="color"]')) {
        picker.disabled = Boolean(picker.parentElement.querySelector('input[type="text"]')?.disabled);
    }
}
