import { renderNumberAnimControls, handleNumberAnimInput } from '../displays/number-anim-controls.js';

const ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 3H7a2 2 0 0 0-2 2v5l-2 2 2 2v5a2 2 0 0 0 2 2h1m8-18h1a2 2 0 0 1 2 2v5l2 2-2 2v5a2 2 0 0 1-2 2h-1"/></svg>';
const PREFIXES = [['b', ''], ['bs', 'style.'], ['ea', 'edgeAttachment.'], ['c', ''], ['p', '']];
const SUFFIXES = ['', '-num', '-optnum', '-chk', '-tri', '-color'];

function inspectorTarget(field, state) {
    for (const [prefix, pathPrefix] of PREFIXES) {
        for (const suffix of SUFFIXES) {
            const attr = `data-${prefix}${suffix}`;
            if (!field.hasAttribute(attr)) continue;
            const path = `${pathPrefix}${field.getAttribute(attr)}`;
            if (['type', 'elementType', 'id', 'anchorBlockId'].includes(path)) return null;
            const selected = prefix === 'p' ? null : prefix === 'c' ? state.getSelectedClip()?.clip : state.getSelectedBlock();
            const find = project => prefix === 'p' ? project : prefix === 'c'
                ? project.tracks.flatMap(track => track.clips).find(clip => clip.id === selected?.id)
                : project.blocks.find(block => block.id === selected?.id);
            return { path, find };
        }
    }
    return null;
}

function fieldTarget(field, state) {
    if (field.hasAttribute('data-te')) {
        const binding = field.closest('[data-credit-text-effects]')?._creditTextBinding;
        return binding ? { find: binding.find, path: `${binding.prefix}textEffects.${field.dataset.te}` } : null;
    }
    if (field.hasAttribute('data-cr-element')) return {
        path: field.dataset.field,
        find: project => project.blocks.find(block => block.id === field.dataset.crBlock)?.composite?.elements.find(element => element.id === field.dataset.crElement)
    };
    if (field.hasAttribute('data-ce') || field.hasAttribute('data-composite-canvas')) {
        if (field.hasAttribute('data-ce') && state.store.compositeElementIds?.length > 1) return null;
        const blockId = state.getSelectedBlock()?.id;
        const elementId = field.closest('[data-composite-editor]')?.dataset.elementId;
        return {
            path: field.dataset.ce || field.dataset.compositeCanvas,
            find: project => {
                const composite = project.blocks.find(block => block.id === blockId)?.composite;
                return field.hasAttribute('data-ce') ? composite?.elements.find(element => element.id === elementId) : composite;
            }
        };
    }
    const direct = inspectorTarget(field, state);
    if (direct) return direct;
    if (field.hasAttribute('data-cb')) {
        return { path: field.dataset.field, find: project => project.blocks.find(block => block.id === field.dataset.cb) };
    }
    if (field.hasAttribute('data-cc') && field.dataset.field !== 'name') {
        const [tid, cid] = field.dataset.cc.split(':');
        return { path: field.dataset.field, find: project => project.tracks.find(track => track.id === tid)?.clips.find(clip => clip.id === cid) };
    }
    return null;
}

export function mountCreditVariableControls(root, state) {
    const engine = window.StreamPulseCreditSuiteEngine;
    for (const field of root.querySelectorAll('input, textarea, select')) {
        if (field.readOnly || field.disabled || field.closest('[data-na-root]') || field.dataset.csVarMounted) continue;
        const target = fieldTarget(field, state);
        const inlineRow = field.matches('[data-row-role], [data-row-name], [data-name-val], [data-logo-lbl], [data-logo-url], [data-slide-url], [data-cr-rrole], [data-cr-rname], [data-cr-nval], [data-cr-llbl]');
        if (!target && !inlineRow) continue;
        if (field.type === 'color' && field.parentElement.querySelector('input[type="text"]')) continue;
        field.dataset.csVarMounted = '1';
        const inline = (field.tagName === 'TEXTAREA' || (field.tagName === 'INPUT' && field.type === 'text')) &&
            !/color|tint|font|weight|style\.|accent|secondary/i.test(target?.path || '');
        const object = target?.find(state.store.project);
        const token = object?.variableBindings?.[target?.path];
        const wrap = document.createElement('span');
        wrap.className = 'cs-variable-field';
        field.replaceWith(wrap);
        wrap.append(field);
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.className = `cs-variable-pick${token ? ' bound' : ''}`;
        pick.innerHTML = `${ICON}<span>Var</span>`;
        pick.title = token ? `Bound to ${token}. Saved value is the fallback.` : 'Insert a StreamPulse placeholder or variable';
        pick.setAttribute('aria-label', pick.title);
        wrap.append(pick);
        if (token) {
            field.disabled = true;
            const pairedColor = wrap.parentElement?.querySelector('input[type="color"]');
            if (pairedColor && pairedColor !== field) pairedColor.disabled = true;
            const resolved = state.variableFeed.resolve(token);
            const saved = engine.bindingPath(object, target.path)?.owner[engine.bindingPath(object, target.path)?.key];
            const value = engine.coerceValue(resolved, saved);
            if (field.type === 'checkbox') field.checked = value;
            else if (field.type === 'color') field.value = /^#[\da-f]{6}/i.test(String(value)) ? String(value).slice(0, 7) : '#000000';
            else field.value = value;
            if (pairedColor && pairedColor !== field && /^#[\da-f]{6}/i.test(String(value))) {
                pairedColor.value = String(value).slice(0, 7);
            }
            const unlink = document.createElement('button');
            unlink.type = 'button';
            unlink.className = 'cs-variable-pick';
            unlink.textContent = 'Unlink';
            unlink.title = `Remove ${token} and restore the saved value`;
            unlink.addEventListener('click', () => state.mutateProject(project => {
                const owner = target.find(project);
                if (owner?.variableBindings) delete owner.variableBindings[target.path];
            }, { reason: 'project-structure' }));
            wrap.append(unlink);
            const note = document.createElement('small');
            note.className = 'cs-variable-note';
            note.dataset.csBoundToken = token;
            note.dataset.csBoundFallback = String(saved);
            note.textContent = `${token} · fallback: ${String(saved)}`;
            wrap.append(note);
        }
        pick.addEventListener('click', async () => {
            try {
                await state.variableFeed.refresh();
                const color = /color|tint/i.test(target?.path || '');
                window.PlaceholderPicker.open({
                    getStatus: state.variableFeed.getStatus,
                    getContext: () => ({}),
                    filter: color ? 'color' : undefined,
                    onPick: (value, meta) => {
                        const expression = meta?.raw ? value : `{{${value}}}`;
                        if (inline && !token) {
                            window.PlaceholderPicker.insertInto(field, value);
                        } else {
                            state.mutateProject(project => {
                                const owner = target.find(project);
                                if (!owner) return;
                                if (!engine.bindingPath(owner, target.path)) {
                                    const parts = target.path.split('.');
                                    const key = parts.pop();
                                    const parent = parts.reduce((value, part) => value?.[part], owner);
                                    if (!parent || Array.isArray(parent)) return;
                                    const inherited = target.path.startsWith('style.') ? project.theme[key] : undefined;
                                    if (field.type === 'number') {
                                        const fallback = Number(field.value || inherited);
                                        parent[key] = Number.isFinite(fallback) ? fallback : Number(field.min) || 0;
                                    } else if (field.type === 'checkbox') parent[key] = field.checked;
                                    else parent[key] = String(field.value || inherited || '');
                                }
                                if (!engine.bindingPath(owner, target.path)) return;
                                owner.variableBindings = { ...owner.variableBindings, [target.path]: expression };
                            }, { reason: 'project-structure' });
                        }
                    }
                });
            } catch (error) {
                const notice = document.createElement('small');
                notice.className = 'cs-audio-error';
                notice.setAttribute('role', 'alert');
                notice.textContent = error.message;
                wrap.append(notice);
            }
        });
    }
}

export function mountCreditNumberControls(root, state, target) {
    if (!target) return;
    const object = target.find(state.store.project);
    if (!object) return;
    const section = document.createElement('details');
    section.className = 'cs-acc cs-number-controls';
    const summary = document.createElement('summary');
    summary.textContent = target.title || 'Number Animation & Formatting';
    section.append(summary);
    const content = document.createElement('div');
    const global = object === state.store.project.theme;
    const effective = object.numberAnim || target.inherit?.(state.store.project) || state.store.project.theme.numberAnim || {};
    if (!global) {
        const note = document.createElement('p');
        note.className = 'cs-audio-help';
        note.textContent = object.numberAnim ? 'This item overrides inherited number settings.' : 'Inheriting number settings. Editing creates an override.';
        section.append(note);
        if (object.numberAnim) {
            const reset = document.createElement('button');
            reset.type = 'button';
            reset.className = 'cs-btn cs-btn-sm';
            reset.textContent = target.inherit ? 'Use Inherited Number Settings' : 'Use Global Number Settings';
            reset.addEventListener('click', () => state.mutateProject(project => {
                delete target.find(project).numberAnim;
            }, { reason: 'project-structure' }));
            section.append(reset);
        }
    }
    content.innerHTML = renderNumberAnimControls(effective, { compactHeading: true });
    section.append(content);
    root.append(section);
    const change = event => {
        if (!event.target.matches('[data-na-field], [data-na-num], [data-na-bool], [data-na-color]')) return;
        if (event.type === 'input' && ['checkbox', 'select-one'].includes(event.target.type)) return;
        state.mutateProject(project => {
            const owner = target.find(project);
            if (!owner.numberAnim) owner.numberAnim = { ...effective };
            handleNumberAnimInput(event, () => target.find(project), { rerender() {}, onChange() {} });
        }, { reason: event.target.dataset.naRerender ? 'project-structure' : 'project', undoGroup: 'number-animation' });
    };
    content.addEventListener('input', change);
    content.addEventListener('change', change);
}
