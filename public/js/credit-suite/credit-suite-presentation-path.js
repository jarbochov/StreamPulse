import { mountMotionPathOverlay } from '../motion-controls.js';

export function mountPresentationPathStage({ root, scaler, state }) {
    const editing = state.store.presentationPath;
    if (!editing || state.store.project?.mode !== 'presentation' || state.store.selection.id !== editing.blockId ||
        state.store.compositeElementId !== editing.elementId || state.store.compositeTab !== 'motion') return;
    const block = state.store.project.blocks.find(block => block.id === editing.blockId);
    const element = block?.composite?.elements.find(element => element.id === editing.elementId);
    const canvas = scaler.querySelector(`.cs-block[data-block-id="${CSS.escape(editing.blockId)}"] .cs-composite-canvas`);
    if (!element || !canvas || !root.clientWidth) return;
    const config = window.StreamPulseCreditSuiteEngine.normalizeItemMotion(element.motion);
    if (config[editing.phase]?.type !== 'path') return;
    const bounds = canvas.getBoundingClientRect(), parent = root.getBoundingClientRect();
    return mountMotionPathOverlay(root, config[editing.phase].path, {
        width: bounds.width, height: bounds.height,
        origin: {
            x: bounds.left - parent.left + (element.x + element.width / 2) / 100 * bounds.width,
            y: bounds.top - parent.top + (element.y + element.height / 2) / 100 * bounds.height
        },
        onChange: path => state.mutateProject(project => {
            const target = project.blocks.find(block => block.id === editing.blockId)?.composite.elements.find(element => element.id === editing.elementId);
            if (!target) return;
            target.motion = window.StreamPulseCreditSuiteEngine.normalizeItemMotion(target.motion);
            target.motion[editing.phase].path = path;
        }, { reason: 'project' })
    });
}
