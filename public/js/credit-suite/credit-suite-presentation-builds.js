import { openStudioDialog } from '../studio-dialog.js';
import { escapeMotionHtml as esc } from '../motion-controls.js';

export function createPresentationBuildControls({ state, stage }) {
    const engine = window.StreamPulseCreditSuiteEngine;

    function html(info, names) {
        if (!info.tracks.length) return '<div class="cs-build-steps"><p>Add layers or media to this slide to set up reveals.</p></div>';
        const lastStep = Math.min(64, Math.max(3, ...info.builds.map(step => step + 1)));
        const delayedReveals = info.tracks.some(track => track.buildIndex && track.startSec + track.motion.enter.delaySec > 0.001);
        return `<div class="cs-build-steps">
            <p>Choose when each item appears. Items on the same step appear together. To rehearse, choose <strong>Replay Slide</strong>, then <strong>Next Reveal</strong> above. To broadcast, take the slide on air in <strong>Live Operation</strong> and use its <strong>Next Reveal</strong> or <strong>Previous Reveal</strong>.</p>
            ${delayedReveals ? '<p class="cs-audio-help" role="status">Some reveals have an advanced delay after the click. Choose the same reveal step again to remove an individual delay, or make all reveals immediate. Save, then use Update Live Cue to apply changes to an on-air slide.</p><button type="button" class="cs-btn cs-btn-sm" data-reveals-immediate>Make Reveals Immediate</button>' : ''}
            ${info.tracks.map(track => {
                const motion = track.motion;
                const delay = track.startSec + motion.enter.delaySec;
                const value = motion.startMode === 'build' && delay <= 0.001 ? `step:${motion.buildIndex}` :
                    motion.startMode === 'at' && delay <= 0.001 ? 'slide' : 'custom';
                return `<label class="cs-build-step"><span>${esc(names.get(track.id))}</span>
                    <select data-simple-build="${esc(track.id)}" aria-label="Reveal timing for ${esc(names.get(track.id))}">
                        ${value === 'custom' ? `<option value="custom" selected>Existing timing${track.buildIndex ? ` (step ${track.buildIndex}${delay > 0.001 ? `, +${Number(delay.toFixed(2))}s` : ''})` : ''}</option>` : ''}
                        <option value="slide"${value === 'slide' ? ' selected' : ''}>With slide</option>
                        ${Array.from({ length: lastStep }, (_, index) => `<option value="step:${index + 1}"${value === `step:${index + 1}` ? ' selected' : ''}>Reveal step ${index + 1}</option>`).join('')}
                    </select></label>`;
            }).join('')}
        </div>`;
    }

    function bind(root, block, info) {
        root.querySelector('[data-reveals-immediate]')?.addEventListener('click', () => {
            stage.pause();
            state.mutateProject(project => {
                const slide = project.blocks.find(item => item.id === block.id);
                if (!slide) return;
                for (const track of info.tracks.filter(item => item.buildIndex)) {
                    const target = track.isClip ? project.tracks.flatMap(item => item.clips).find(item => item.id === track.id)
                        : slide.composite?.elements.find(item => item.id === track.id);
                    if (!target) continue;
                    const motion = track.isClip ? engine.normalizeItemMotion(target.motion || { startMode: 'at' }) : engine.normalizeLayerMotion(target.motion);
                    if (motion.enter.type === 'inherit' && track.motion.enter.delaySec) motion.enter = { ...track.motion.enter };
                    motion.startMode = 'build'; motion.buildIndex = track.buildIndex;
                    motion.atSec = 0; motion.delaySec = 0; motion.enter.delaySec = 0;
                    if (track.isClip) target.anchorOffsetSec = 0;
                    target.motion = motion;
                }
            }, { reason: 'project-structure' });
        });
        root.querySelectorAll('[data-simple-build]').forEach(select => select.addEventListener('change', async () => {
            const value = select.value;
            if (value === 'custom') return;
            const projectId = state.store.project?.id;
            const track = info.tracks.find(item => item.id === select.dataset.simpleBuild);
            if (!track) return;
            if (value.startsWith('step:') && block.cue.advance === 'auto') {
                const accepted = await openStudioDialog({
                    title: 'Hold Slide for Reveals?', accept: 'Hold for Reveals',
                    content: '<p>Manual reveals need time for an operator to advance them. Change this slide to Hold Until Next Slide?</p><p>Automatic playback and export timings can still be configured in advanced timing.</p>'
                });
                if (!accepted || state.store.project?.id !== projectId || !select.isConnected) {
                    if (select.isConnected) select.value = select.dataset.previous;
                    return;
                }
            }
            stage.pause();
            state.mutateProject(project => {
                const slide = project.blocks.find(item => item.id === block.id);
                const target = track.isClip ? project.tracks.flatMap(item => item.clips).find(item => item.id === track.id)
                    : slide?.composite?.elements.find(item => item.id === track.id);
                if (!slide || !target) return;
                const motion = track.isClip ? engine.normalizeItemMotion(target.motion || { startMode: 'at' }) : engine.normalizeLayerMotion(target.motion);
                if (motion.enter.type === 'inherit' && track.motion.enter.delaySec) motion.enter = { ...track.motion.enter };
                motion.startMode = value === 'slide' ? 'at' : 'build';
                motion.atSec = 0;
                motion.delaySec = 0;
                motion.enter.delaySec = 0;
                if (value !== 'slide') {
                    motion.buildIndex = Number(value.slice(5));
                    slide.cue.advance = 'hold';
                }
                if (track.isClip) target.anchorOffsetSec = 0;
                target.motion = motion;
            }, { reason: 'project-structure' });
        }));
        root.querySelectorAll('[data-simple-build]').forEach(select => { select.dataset.previous = select.value; });
    }
    return { html, bind };
}
