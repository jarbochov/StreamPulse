import { esc } from '../shared/client-core.js';

export function creditPresentationControls(project, status, readOnly) {
    const live = status.projectId === project.id && status.cueId;
    const button = (action, label, disabled = false) => `<button type="button" class="op-btn sm" data-cs-cue="${action}"${readOnly || disabled ? ' disabled' : ''}>${label}</button>`;
    return `<div class="op-panel-row"><span class="op-pill${live ? ' is-live' : ''}">${live ? 'On Air' : 'Output Clear'}</span><strong>${esc(live ? status.cueName : project.name)}</strong></div>
        <p style="font-size:12px;color:var(--text-muted)">${live ? `${status.manualHold ? 'Manual Hold' : `${Number(status.remainingSec || 0).toFixed(1)}s remaining`} · ${esc(status.phase)} · Build ${status.buildIndex}/${status.buildCount}` : 'Select a slide, then Take. Selection does not change output.'}${status.pendingCueId ? ` · Pending: ${esc(status.pendingCueId)}` : ''}</p>
        <div class="op-panel-row"><select data-cs-cue-choice aria-label="Slide to take">${project.blocks.filter(block => block.enabled && block.type !== 'spacer').map(block => `<option value="${esc(block.id)}"${block.id === status.cueId ? ' selected' : ''}>${esc(block.title || block.id)}</option>`).join('')}</select>${button('take', 'Take Selected')}</div>
        <div class="op-btn-row">${button('previous', 'Previous Slide', !live)}${button('next', 'Next Slide')}${button('builds/previous', 'Previous Build', !live || !status.buildIndex)}${button('builds/next', 'Next Build', !live || !status.remainingBuilds)}</div>
        <div class="op-btn-row">${button(status.playing && live ? 'pause' : 'resume', status.playing && live ? 'Pause' : 'Resume')}${button('restart', 'Restart Cue', !live)}${button('update', 'Update Live Cue', !live)}${button('clear', 'Clear Output')}
        <a class="op-btn sm" href="/tools/credit-suite.html" target="_blank" rel="noopener">Studio</a></div>`;
}
