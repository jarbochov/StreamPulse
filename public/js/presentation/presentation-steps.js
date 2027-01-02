import { esc, state, primary, selectedElements, changed, toast } from '../editor/editor-state.js';
import { openStudioDialog } from '../studio-dialog.js';
import { openNotesPlaceholderPicker } from './presentation-notes-ui.js';

const clone = value => JSON.parse(JSON.stringify(value));

const STEP_TOP_KEYS = ['x', 'y', 'width', 'height', 'visible', 'feather', 'cutoutShape', 'textFit'];
const STEP_STYLE_KEYS = [
    'fontFamily', 'fontSize', 'fontWeight', 'color', 'textAlign', 'verticalAlign', 'lineHeight', 'letterSpacing',
    'textTransform', 'textDecoration', 'fontStyle', 'background', 'fill', 'borderColor', 'borderWidth',
    'borderStyle', 'borderPlacement', 'borderRadius', 'padding', 'opacity', 'rotate', 'blur', 'shape',
    'objectFit', 'focusX', 'focusY', 'gradient', 'textGradient', 'borderGradient', 'borderGlow', 'borderAnimation',
    'shadow', 'innerShadow', 'textStroke', 'textShadow', 'textAnimation'
];

function deepEq(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return a === b;
    if (typeof a !== typeof b) return false;
    if (typeof a === 'object') return JSON.stringify(a) === JSON.stringify(b);
    return false;
}

export function diffElementForStep(baseline, edited) {
    const patch = {};
    for (const key of STEP_TOP_KEYS) {
        if (!deepEq(baseline?.[key], edited?.[key])) patch[key] = clone(edited[key]);
    }
    const baseStyle = baseline?.style || {};
    const nextStyle = edited?.style || {};
    const stylePatch = {};
    for (const key of STEP_STYLE_KEYS) {
        if (!deepEq(baseStyle[key], nextStyle[key])) {
            stylePatch[key] = clone(nextStyle[key]);
        }
    }
    if (Object.keys(stylePatch).length) patch.style = stylePatch;
    return Object.keys(patch).length ? patch : null;
}

export function createPresentationSteps({
    toolbarHost,
    getSlideCue,
    getProject,
    getSlide,
    onRenderAll,
    onSyncDirty,
    onOpenActionsForStep = () => {},
    onOpenNotesForStep = () => {}
}) {
    const engine = window.StreamPulseCreditSuiteEngine;
    let activeStep = 0;
    let canonicalBaseMap = new Map(); // id -> base element (geometry & style at step 0)
    let morphAnimTimer = 0;

    function getStepsList() {
        const cue = getSlideCue();
        if (!cue) return [];
        if (!Array.isArray(cue.steps)) cue.steps = [];
        const indices = new Set(cue.steps.map(s => s.index).filter(n => Number.isInteger(n) && n > 0));
        for (const el of state.overlay?.elements || []) {
            if (el?.stepStates) {
                for (const k of Object.keys(el.stepStates)) {
                    const idx = Number.parseInt(k, 10);
                    if (Number.isInteger(idx) && idx > 0) indices.add(idx);
                }
            }
            if (el?.motion?.startMode === 'build' && Number.isInteger(el.motion.buildIndex) && el.motion.buildIndex > 0) {
                indices.add(el.motion.buildIndex);
            }
        }
        for (const idx of indices) {
            if (!cue.steps.some(s => s.index === idx)) {
                cue.steps.push(engine.normalizeCueStep({ index: idx, name: `Step ${idx}` }, idx));
            }
        }
        cue.steps.sort((a, b) => a.index - b.index);
        return cue.steps;
    }

    function snapshotBaseFromOverlay() {
        canonicalBaseMap = new Map();
        for (const el of state.overlay?.elements || []) {
            if (!el || el.shared) continue;
            const base = clone(el);
            delete base.stepStates;
            canonicalBaseMap.set(el.id, base);
        }
    }

    function commitActiveStepToElements() {
        const elements = state.overlay?.elements || [];
        if (activeStep === 0) {
            snapshotBaseFromOverlay();
            return;
        }
        const key = String(activeStep);
        for (const el of elements) {
            if (!el || el.shared) continue;
            let base = canonicalBaseMap.get(el.id);
            if (!base) {
                // Element was newly created while editing Step N.
                // If it enters on Step N via motion.startMode === 'build', keep Base visible=true
                // so its entrance animation drives appearance cleanly without a redundant stepState patch.
                base = clone(el);
                delete base.stepStates;
                const entersOnThisStep = el.motion?.startMode === 'build' && Number(el.motion?.buildIndex) === activeStep;
                if (!entersOnThisStep) base.visible = false;
                canonicalBaseMap.set(el.id, base);
            }
            const beforeStep = engine.resolveElementStepState({ ...base, stepStates: el.stepStates }, activeStep - 1);
            const patch = diffElementForStep(beforeStep, el);
            if (patch) {
                el.stepStates = { ...(el.stepStates || {}), [key]: patch };
            } else if (el.stepStates && el.stepStates[key]) {
                delete el.stepStates[key];
                if (!Object.keys(el.stepStates).length) delete el.stepStates;
            }
        }
    }

    function applyCanonicalBaseToElement(el) {
        const base = canonicalBaseMap.get(el.id);
        if (!base) return el;
        const stepStates = el.stepStates ? clone(el.stepStates) : undefined;
        const motion = el.motion ? clone(el.motion) : undefined;
        const morphId = el.morphId;
        const next = { ...clone(base), ...(stepStates ? { stepStates } : {}), ...(motion ? { motion } : {}), ...(morphId ? { morphId } : {}) };
        // Keep latest non-step content/metadata edits (name, content, src, locked, group, etc.)
        for (const keepKey of ['name', 'content', 'src', 'locked', 'group', 'groupName', 'zIndex', 'video', 'progress', 'poll', 'display', 'speakerBadge', 'mediaFilter', 'pattern', 'slideshow', 'gameList', 'alert', 'qr', 'embed', 'cycle', 'numberAnim']) {
            if (el[keepKey] !== undefined) next[keepKey] = clone(el[keepKey]);
        }
        return next;
    }

    function exportCanonicalElements(rawElements = state.overlay?.elements || []) {
        commitActiveStepToElements();
        return rawElements.map(el => {
            if (!el || el.shared) return clone(el);
            return applyCanonicalBaseToElement(el);
        });
    }

    function captureNodeRects() {
        const rects = new Map();
        const canvas = document.getElementById('canvas');
        if (!canvas) return rects;
        canvas.querySelectorAll('[data-id]').forEach(node => {
            rects.set(node.dataset.id, {
                left: node.style.left,
                top: node.style.top,
                width: node.style.width,
                height: node.style.height,
                transform: node.style.transform,
                opacity: node.style.opacity,
                fontSize: node.style.fontSize,
                borderRadius: node.style.borderRadius
            });
        });
        return rects;
    }

    function animateStageMorph(prevRects, durationMs = 420, easing = 'quint-out') {
        if (!prevRects.size || durationMs <= 0) return;
        const canvas = document.getElementById('canvas');
        if (!canvas) return;
        clearTimeout(morphAnimTimer);
        const cssEase = window.StreamPulseMotion?.toCss?.(easing) || 'cubic-bezier(0.22, 1, 0.36, 1)';
        const props = ['left', 'top', 'width', 'height', 'transform', 'opacity', 'font-size', 'border-radius'];
        const transitionCss = props.map(p => `${p} ${durationMs}ms ${cssEase}`).join(', ');
        const animated = [];
        canvas.querySelectorAll('[data-id]').forEach(node => {
            const prev = prevRects.get(node.dataset.id);
            if (!prev) return;
            const target = {
                left: node.style.left,
                top: node.style.top,
                width: node.style.width,
                height: node.style.height,
                transform: node.style.transform,
                opacity: node.style.opacity,
                fontSize: node.style.fontSize,
                borderRadius: node.style.borderRadius
            };
            const changedAny = Object.keys(target).some(k => target[k] !== prev[k]);
            if (!changedAny) return;
            node.style.transition = 'none';
            for (const [k, v] of Object.entries(prev)) node.style[k] = v;
            animated.push({ node, target });
        });
        if (!animated.length) return;
        void canvas.offsetWidth;
        requestAnimationFrame(() => {
            for (const { node, target } of animated) {
                node.style.transition = transitionCss;
                for (const [k, v] of Object.entries(target)) node.style[k] = v;
            }
        });
        morphAnimTimer = setTimeout(() => {
            morphAnimTimer = 0;
            for (const { node } of animated) node.style.transition = '';
        }, durationMs + 40);
    }

    function selectStep(nextStep, { animate = true } = {}) {
        const target = Math.max(0, Math.round(Number(nextStep) || 0));
        if (target === activeStep) { renderToolbar(); return; }
        commitActiveStepToElements();
        const prevRects = animate ? captureNodeRects() : new Map();
        const prevStep = activeStep;
        activeStep = target;

        state.overlay.elements = state.overlay.elements.map(el => {
            if (!el || el.shared) return el;
            const canonical = applyCanonicalBaseToElement(el);
            if (activeStep === 0) return canonical;
            const resolved = engine.resolveElementStepState(canonical, activeStep);
            return {
                ...resolved,
                ...(canonical.stepStates ? { stepStates: canonical.stepStates } : {}),
                ...(canonical.motion ? { motion: canonical.motion } : {}),
                ...(canonical.morphId ? { morphId: canonical.morphId } : {})
            };
        });

        onRenderAll();
        if (animate && prevRects.size) {
            const steps = getStepsList();
            const stepDef = steps.find(s => s.index === (target > prevStep ? target : prevStep));
            animateStageMorph(prevRects, stepDef?.transitionMs ?? 420, stepDef?.transitionEasing || 'quint-out');
        }
        renderToolbar();
    }

    function addStep() {
        commitActiveStepToElements();
        const steps = getStepsList();
        const nextIndex = steps.length ? Math.max(...steps.map(s => s.index)) + 1 : 1;
        if (nextIndex > 32) { toast('Maximum 32 steps per slide', 'info'); return; }
        const cue = getSlideCue();
        cue.steps.push(engine.normalizeCueStep({ index: nextIndex, name: `Step ${nextIndex}` }, nextIndex));
        onSyncDirty();
        selectStep(nextIndex, { animate: false });
        toast(`Added Step ${nextIndex} — add layers to enter here, or move/restyle existing layers to morph them`, 'info');
    }

    async function editStepSettings(stepIndex = activeStep) {
        if (!stepIndex) return;
        const steps = getStepsList();
        const stepDef = steps.find(s => s.index === stepIndex);
        if (!stepDef) return;
        const easings = engine.MOTION_EASINGS || [['quint-out', 'Quint Out'], ['smooth', 'Smooth'], ['back-out', 'Back Out'], ['linear', 'Linear']];
        const values = await openStudioDialog({
            title: `Step ${stepIndex} Settings`,
            accept: 'Save Step',
            content: `
                <label>Step Name<input name="name" maxlength="80" value="${esc(stepDef.name || `Step ${stepIndex}`)}"></label>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                    <label>Morph Duration (ms)<input type="number" name="transitionMs" min="0" max="5000" step="20" value="${Number(stepDef.transitionMs ?? 420)}"></label>
                    <label>Easing Curve<select name="transitionEasing">
                        ${easings.map(([id, label]) => `<option value="${esc(id)}"${stepDef.transitionEasing === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select></label>
                </div>
                <label>
                    <span style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                        <span>Step Speaker Notes (private — shown on Teleprompter)</span>
                        <span style="display:inline-flex;gap:4px;">
                            <button type="button" id="ps-step-notes-var" class="ps-rail-btn" style="padding:1px 6px;font-size:10.5px;">+ {{Var}}</button>
                            <button type="button" id="ps-step-open-notes" class="ps-rail-btn" style="padding:1px 6px;font-size:10.5px;">Full Editor…</button>
                        </span>
                    </span>
                    <textarea name="notes" rows="4" maxlength="20000" placeholder="Talking points or live {{placeholders}} for this step...">${esc(stepDef.notes || '')}</textarea>
                </label>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
                    <button type="button" id="ps-step-open-actions" class="ps-rail-btn">Configure Step Actions (${(stepDef.actions || []).length})…</button>
                    <button type="button" id="ps-step-delete-btn" class="ps-rail-btn" style="color:var(--danger);">Delete Step</button>
                </div>
            `,
            onOpen: dialog => {
                dialog.querySelector('#ps-step-notes-var')?.addEventListener('click', () => {
                    openNotesPlaceholderPicker(dialog.querySelector('textarea[name="notes"]'), () => state.liveStatus);
                });
                dialog.querySelector('#ps-step-open-notes')?.addEventListener('click', () => {
                    const ta = dialog.querySelector('textarea[name="notes"]');
                    if (ta) {
                        stepDef.notes = String(ta.value || '').slice(0, 20000);
                        onSyncDirty();
                    }
                    dialog.close();
                    onOpenNotesForStep(stepIndex);
                });
                dialog.querySelector('#ps-step-open-actions')?.addEventListener('click', () => {
                    dialog.close();
                    onOpenActionsForStep(stepIndex);
                });
                dialog.querySelector('#ps-step-delete-btn')?.addEventListener('click', () => {
                    dialog.close();
                    deleteStep(stepIndex);
                });
            }
        });
        if (!values) return;
        stepDef.name = (values.name || '').trim().slice(0, 80) || `Step ${stepIndex}`;
        stepDef.transitionMs = Math.max(0, Math.min(5000, Math.round(Number(values.transitionMs) || 420)));
        stepDef.transitionEasing = values.transitionEasing || 'quint-out';
        stepDef.notes = String(values.notes || '').slice(0, 20000);
        onSyncDirty();
        renderToolbar();
        onRenderAll();
    }

    function deleteStep(stepIndex) {
        const cue = getSlideCue();
        if (!cue) return;
        commitActiveStepToElements();
        const key = String(stepIndex);
        cue.steps = (cue.steps || []).filter(s => s.index !== stepIndex);
        for (const el of state.overlay?.elements || []) {
            if (el?.stepStates?.[key]) {
                delete el.stepStates[key];
                if (!Object.keys(el.stepStates).length) delete el.stepStates;
            }
        }
        activeStep = 0;
        state.overlay.elements = state.overlay.elements.map(el => (el && !el.shared ? applyCanonicalBaseToElement(el) : el));
        onSyncDirty();
        changed(true);
        onRenderAll();
        renderToolbar();
        toast(`Removed Step ${stepIndex}`, 'info');
    }

    function previewMorphSequence() {
        const steps = getStepsList();
        if (!steps.length) { toast('Add a Step first to preview morph transitions', 'info'); return; }
        const seq = [0, ...steps.map(s => s.index)];
        let i = 0;
        const advance = () => {
            if (i >= seq.length) return;
            selectStep(seq[i], { animate: i > 0 });
            const curDef = steps.find(s => s.index === seq[i]);
            i++;
            if (i < seq.length) {
                setTimeout(advance, Math.max(600, (curDef?.transitionMs ?? 420) + 450));
            }
        };
        advance();
    }

    function resetElementStepOverride(element) {
        if (!element || !activeStep) return;
        const key = String(activeStep);
        if (element.stepStates?.[key]) {
            delete element.stepStates[key];
            if (!Object.keys(element.stepStates).length) delete element.stepStates;
        }
        const canonical = applyCanonicalBaseToElement(element);
        const resolved = engine.resolveElementStepState(canonical, activeStep);
        Object.assign(element, resolved);
        if (canonical.stepStates) element.stepStates = canonical.stepStates;
        else delete element.stepStates;
        changed(true);
        onRenderAll();
        toast(`Reset "${element.name || element.id}" to Base for Step ${activeStep}`, 'info');
    }

    function neighborMorphIds() {
        const proj = getProject();
        const curSlide = getSlide();
        if (!proj || !curSlide) return [];
        const ids = new Set();
        for (const block of proj.blocks || []) {
            if (block.id === curSlide.id || block.type === 'spacer') continue;
            for (const el of block.nativeCanvas?.elements || []) {
                if (el?.morphId) ids.add(el.morphId);
            }
        }
        return [...ids].sort();
    }

    function renderStepInspectorCard(container) {
        const element = primary();
        if (!element || selectedElements().length !== 1 || element.shared) return;
        commitActiveStepToElements();
        const patch = activeStep > 0 ? element.stepStates?.[String(activeStep)] : null;
        const overrideKeys = patch ? [
            ...Object.keys(patch).filter(k => k !== 'style'),
            ...Object.keys(patch.style || {})
        ] : [];
        const entersOnActive = activeStep > 0 && element.motion?.startMode === 'build' && Number(element.motion?.buildIndex) === activeStep;
        const stepDef = activeStep > 0 ? getStepsList().find(s => s.index === activeStep) : null;
        const stepLabel = stepDef?.name || `Step ${activeStep}`;
        const neighbors = neighborMorphIds();
        const card = document.createElement('div');
        card.className = 'ps-step-inspector-card';
        card.innerHTML = `
            ${activeStep > 0 ? `
                <div class="ps-step-override-banner${overrideKeys.length ? ' has-overrides' : (entersOnActive ? ' is-entry' : '')}">
                    <div class="ps-step-override-head">
                        <strong>${esc(stepLabel)}${entersOnActive ? ' · Enters Here' : (overrideKeys.length ? ' · Morphs' : '')}</strong>
                        ${overrideKeys.length ? `<button type="button" class="ps-rail-btn" id="ps-step-reset-el">Reset Morph</button>` : ''}
                    </div>
                    <span class="hint">${overrideKeys.length
                        ? `Morphs: ${esc(overrideKeys.slice(0, 6).join(', '))}${overrideKeys.length > 6 ? ` (+${overrideKeys.length - 6})` : ''}`
                        : (entersOnActive
                            ? 'Enters with its entrance animation on this Step. Move or restyle to also adjust its position here.'
                            : 'Visible from Base. Move or restyle this layer on stage to morph it on this Step.')}</span>
                </div>
            ` : ''}
            <div class="ps-morph-id-row">
                <label>Cross-Slide Magic Move ID
                    <div class="ps-morph-input-group">
                        <input type="text" id="ps-morph-id-input" list="ps-morph-id-suggestions" maxlength="40" value="${esc(element.morphId || '')}" placeholder="e.g. hero-title">
                        <button type="button" id="ps-morph-id-auto" class="ps-rail-btn" title="Auto-assign Morph ID from layer name">Auto</button>
                    </div>
                </label>
                <datalist id="ps-morph-id-suggestions">
                    ${neighbors.map(id => `<option value="${esc(id)}"></option>`).join('')}
                </datalist>
                <span class="hint">Give two elements on adjacent slides the same Morph ID to smoothly glide &amp; resize between slides.</span>
            </div>
        `;
        container.prepend(card);
        card.querySelector('#ps-step-reset-el')?.addEventListener('click', () => resetElementStepOverride(element));
        const morphInput = card.querySelector('#ps-morph-id-input');
        morphInput?.addEventListener('change', () => {
            const clean = morphInput.value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
            if (clean) element.morphId = clean;
            else delete element.morphId;
            morphInput.value = clean;
            changed(true);
        });
        card.querySelector('#ps-morph-id-auto')?.addEventListener('click', () => {
            const base = (element.name || element.type || 'layer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'layer';
            element.morphId = base;
            if (morphInput) morphInput.value = base;
            changed(true);
        });
    }

    function decorateLayerBadges() {
        const host = document.getElementById('layers');
        if (!host) return;
        const byId = new Map((state.overlay?.elements || []).map(el => [el.id, el]));
        host.querySelectorAll('[data-id]').forEach(row => {
            const el = byId.get(row.dataset.id);
            if (!el || el.shared) return;
            const nameNode = row.querySelector('.name, .layer-name') || row;
            const enterStep = el.motion?.startMode === 'build' ? Math.max(1, Number(el.motion.buildIndex) || 1) : 0;
            const hasStepOverride = activeStep > 0 && Boolean(el.stepStates?.[String(activeStep)]);
            const totalSteps = Object.keys(el.stepStates || {}).length;
            if (enterStep > 0 && !nameNode.querySelector('.ps-layer-step-badge')) {
                const sb = document.createElement('span');
                sb.className = 'ps-layer-step-badge';
                sb.textContent = `S${enterStep}`;
                sb.title = `Enters on Step ${enterStep}`;
                nameNode.appendChild(sb);
            }
            if (hasStepOverride && !nameNode.querySelector('.ps-step-dot')) {
                const dot = document.createElement('span');
                dot.className = 'ps-step-dot';
                dot.title = `Morphs on Step ${activeStep}`;
                nameNode.appendChild(dot);
            } else if (!activeStep && totalSteps > 0 && !nameNode.querySelector('.ps-step-count-badge')) {
                const b = document.createElement('span');
                b.className = 'ps-step-count-badge';
                b.textContent = `Morph`;
                b.title = `Morphs across ${totalSteps} step(s)`;
                nameNode.appendChild(b);
            }
            if (el.morphId && !nameNode.querySelector('.ps-morph-badge')) {
                const m = document.createElement('span');
                m.className = 'ps-morph-badge';
                m.textContent = 'M';
                m.title = `Magic Move ID: ${el.morphId}`;
                nameNode.appendChild(m);
            }
        });
    }

    function renderToolbar() {
        if (!toolbarHost) return;
        const steps = getStepsList();
        const activeDef = activeStep ? steps.find(s => s.index === activeStep) : null;
        toolbarHost.innerHTML = `
            <div class="ps-step-pills" role="tablist" aria-label="Slide Steps">
                <button type="button" class="ps-step-pill${activeStep === 0 ? ' active' : ''}" data-step-select="0" role="tab" aria-selected="${activeStep === 0}">Base</button>
                ${steps.map(s => {
                    const actCount = (s.actions || []).filter(a => a.enabled !== false).length;
                    return `<button type="button" class="ps-step-pill${activeStep === s.index ? ' active' : ''}" data-step-select="${s.index}" role="tab" aria-selected="${activeStep === s.index}" title="${esc(s.name)}${actCount ? ` · ${actCount} action(s)` : ''}">
                        <span>${esc(s.name || `Step ${s.index}`)}</span>
                        ${actCount ? `<span class="ps-step-act-dot" aria-label="${actCount} action(s)"></span>` : ''}
                    </button>`;
                }).join('')}
                <button type="button" class="ps-step-pill ps-step-add" id="ps-add-step-btn" title="Add a new step to reveal layers, morph layouts, or trigger actions">+ Step</button>
            </div>
            ${activeDef ? `<button type="button" class="ps-step-util-btn" id="ps-step-actions-quick-btn" title="Configure Companion, OBS, Overlay &amp; Webhook actions for ${esc(activeDef.name)}">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                <span>Actions${(activeDef.actions || []).length ? ` (${activeDef.actions.length})` : ''}</span>
            </button>
            <button type="button" class="ps-step-util-btn" id="ps-step-settings-btn" title="Configure ${esc(activeDef.name)} morph timing, notes &amp; actions">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                <span>Step</span>
            </button>` : ''}
            ${steps.length ? `<button type="button" class="ps-step-util-btn" id="ps-step-preview-btn" title="Animate through Base and all Steps right on the stage">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                <span>Morph</span>
            </button>` : ''}
        `;
        toolbarHost.querySelectorAll('[data-step-select]').forEach(btn => {
            btn.addEventListener('click', () => selectStep(Number(btn.dataset.stepSelect), { animate: true }));
        });
        toolbarHost.querySelector('#ps-add-step-btn')?.addEventListener('click', addStep);
        toolbarHost.querySelector('#ps-step-actions-quick-btn')?.addEventListener('click', () => onOpenActionsForStep(activeStep));
        toolbarHost.querySelector('#ps-step-settings-btn')?.addEventListener('click', () => editStepSettings(activeStep));
        toolbarHost.querySelector('#ps-step-preview-btn')?.addEventListener('click', previewMorphSequence);
    }

    return {
        resetForSlide() {
            clearTimeout(morphAnimTimer);
            activeStep = 0;
            snapshotBaseFromOverlay();
            renderToolbar();
        },
        getActiveStep: () => activeStep,
        getStepsList,
        selectStep,
        addStep,
        editStepSettings,
        commitActiveStepToElements,
        exportCanonicalElements,
        renderToolbar,
        renderStepInspectorCard,
        decorateLayerBadges,
        destroy() { clearTimeout(morphAnimTimer); }
    };
}
