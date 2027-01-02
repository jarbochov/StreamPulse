import { esc, state } from '../editor/editor-state.js';

const MAX_NOTES_LEN = 20000;

export function countWordsAndTime(text, wpm = 130) {
    const clean = String(text || '').replace(/\{\{[^}]+\}\}/g, 'word').trim();
    if (!clean) return { words: 0, seconds: 0, label: '0 words' };
    const words = clean.split(/\s+/).filter(Boolean).length;
    const seconds = Math.max(1, Math.round((words / wpm) * 60));
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    const timeStr = m > 0 ? `~${m}m ${s}s` : `~${s}s`;
    return { words, seconds, label: `${words} word${words === 1 ? '' : 's'} · ${timeStr} read` };
}

export function resolveNotesText(raw, status = state.liveStatus) {
    const text = String(raw || '');
    if (!text.includes('{{')) return text;
    if (window.OverlayShared?.expandVariables) {
        try {
            return window.OverlayShared.expandVariables(text, status || {}, {}, true);
        } catch {}
    }
    return text;
}

export function formatNotesPreviewHtml(raw, status = state.liveStatus) {
    const resolved = resolveNotesText(raw, status);
    if (!resolved.trim()) return '<p class="ps-notes-preview-empty">Start typing speaker notes or insert live {{placeholders}}...</p>';
    const lines = resolved.split(/\r?\n/);
    const out = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (/^-{3,}$/.test(trimmed)) {
            out.push('<hr class="ps-notes-divider">');
            continue;
        }
        const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
        if (headingMatch) {
            out.push(`<div class="ps-notes-section-head">${formatInlineTokens(headingMatch[2])}</div>`);
            continue;
        }
        if (!trimmed) {
            out.push('<div class="ps-notes-blank"></div>');
            continue;
        }
        out.push(`<p class="ps-notes-line">${formatInlineTokens(line)}</p>`);
    }
    return out.join('');
}

function formatInlineTokens(line) {
    let html = esc(line);
    // Highlight [PAUSE], [CUE], [LOOK AT CAM], etc.
    html = html.replace(/\[([^\]]{1,48})\]/g, '<span class="ps-notes-cue-tag">[$1]</span>');
    // Highlight **bold** emphasis
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong class="ps-notes-emph">$1</strong>');
    // Highlight unresolved {{tokens}} subtly
    html = html.replace(/(\{\{[^}]+\}\})/g, '<code class="ps-notes-var-chip">$1</code>');
    return html;
}

export function insertTextAtCursor(textarea, snippet) {
    if (!textarea) return;
    const text = String(snippet ?? '');
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
    const nextPos = start + text.length;
    textarea.focus();
    textarea.setSelectionRange(nextPos, nextPos);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

export function openNotesPlaceholderPicker(textarea, getStatus = () => state.liveStatus) {
    if (!textarea || !window.PlaceholderPicker?.open) return;
    window.PlaceholderPicker.open({
        getStatus,
        title: 'Insert Live Placeholder into Speaker Notes',
        onPick: token => {
            if (window.PlaceholderPicker?.insertInto) {
                window.PlaceholderPicker.insertInto(textarea, token);
            } else {
                const wrapped = /^\{\{.*\}\}$/.test(String(token)) ? String(token) : `{{${token}}}`;
                insertTextAtCursor(textarea, wrapped);
            }
        }
    });
}

export function createPresentationNotesUI({
    getProject,
    getSlide,
    getSlideCue,
    getStepsList = () => [],
    getActiveStep = () => 0,
    onChanged = () => {}
}) {
    let dialog = null;
    let activeScope = 'slide'; // 'slide' | 'step:N'
    let splitPreview = true;
    try {
        const saved = localStorage.getItem('streampulse.presentation-studio.notes-preview');
        if (saved === 'false') splitPreview = false;
    } catch {}

    function ensureDialog() {
        if (dialog) return dialog;
        dialog = document.createElement('dialog');
        dialog.id = 'ps-notes-dialog';
        dialog.className = 'ps-notes-dialog';
        document.body.appendChild(dialog);
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
        return dialog;
    }

    function getTarget(scope) {
        const cue = getSlideCue();
        if (!cue) return { text: '', set: () => {}, label: 'Slide Script' };
        if (scope.startsWith('step:')) {
            const idx = Number(scope.slice(5));
            const stepDef = (cue.steps || []).find(s => Number(s.index) === idx);
            if (stepDef) {
                return {
                    text: stepDef.notes || '',
                    set: val => { stepDef.notes = String(val || '').slice(0, MAX_NOTES_LEN); },
                    label: stepDef.name || `Step ${idx}`
                };
            }
        }
        return {
            text: cue.notes || '',
            set: val => { cue.notes = String(val || '').slice(0, MAX_NOTES_LEN); },
            label: 'Slide Script (Base)'
        };
    }

    function render() {
        const cue = getSlideCue();
        const slide = getSlide();
        const project = getProject();
        if (!dialog || !cue || !slide) return;
        const steps = getStepsList();
        if (activeScope.startsWith('step:')) {
            const idx = Number(activeScope.slice(5));
            if (!steps.some(s => Number(s.index) === idx)) activeScope = 'slide';
        }
        const target = getTarget(activeScope);
        const stats = countWordsAndTime(target.text);
        const notesUrl = project
            ? `/overlays/presentation-notes.html?project=${encodeURIComponent(project.id)}`
            : '/overlays/presentation-notes.html';

        dialog.innerHTML = `
            <div class="ps-act-modal-head">
                <div>
                    <h3>Speaker Notes &amp; Teleprompter Script — ${esc(state.overlay?.name || slide.title || slide.id)}</h3>
                    <span class="hint">Private notes synced live to Teleprompter. Use <code>{{placeholders}}</code> for live values, <code>## Heading</code> or <code>---</code> for scroll sections, and <code>[PAUSE]</code> / <code>**bold**</code> for cues.</span>
                </div>
                <button type="button" id="ps-notes-close" class="ps-rail-btn">Done</button>
            </div>
            <div class="ps-act-scope-tabs" role="tablist" aria-label="Notes scope">
                <button type="button" class="ps-act-scope-tab${activeScope === 'slide' ? ' active' : ''}" data-notes-scope="slide">
                    Slide Script (Base)${(cue.notes || '').trim() ? ' •' : ''}
                </button>
                ${steps.map(s => {
                    const key = `step:${s.index}`;
                    const has = Boolean((s.notes || '').trim());
                    return `<button type="button" class="ps-act-scope-tab${activeScope === key ? ' active' : ''}" data-notes-scope="${key}">
                        ${esc(s.name || `Step ${s.index}`)}${has ? ' •' : ''}
                    </button>`;
                }).join('')}
            </div>
            <div class="ps-notes-toolbar">
                <button type="button" id="ps-notes-pick-var" class="primary ps-rail-btn" title="Insert a live StreamPulse placeholder (donations, game, variables, timers, chat, etc.)">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H6a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h2"/><path d="M16 3h2a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-2"/></svg>
                    <span>Insert Placeholder</span>
                </button>
                <span class="divider"></span>
                <button type="button" class="ps-rail-btn" data-notes-insert="## Section Title&#10;" title="Insert a Teleprompter section heading">Section</button>
                <button type="button" class="ps-rail-btn" data-notes-insert="&#10;---&#10;" title="Insert a horizontal divider">Divider</button>
                <button type="button" class="ps-rail-btn" data-notes-insert="[PAUSE] " title="Insert a pause cue">[PAUSE]</button>
                <button type="button" class="ps-rail-btn" data-notes-insert="[LOOK AT CAM] " title="Insert camera cue">[CAM]</button>
                <button type="button" class="ps-rail-btn" data-notes-insert="**important** " title="Insert bold emphasis">**Bold**</button>
                <span class="spacer"></span>
                <span id="ps-notes-stats" class="ps-notes-stats">${esc(stats.label)}</span>
                <button type="button" id="ps-notes-toggle-preview" class="ps-rail-btn${splitPreview ? ' active' : ''}" aria-pressed="${splitPreview}" title="Toggle live Teleprompter preview pane">Live Preview</button>
            </div>
            <div class="ps-notes-workspace${splitPreview ? ' is-split' : ''}">
                <textarea id="ps-notes-editor" class="ps-notes-editor" maxlength="${MAX_NOTES_LEN}" spellcheck="true" placeholder="Write your full talking points, segment script, shoutouts, or live {{placeholders}} here...">${esc(target.text)}</textarea>
                ${splitPreview ? `
                    <div class="ps-notes-preview-pane">
                        <div class="ps-notes-preview-head">Teleprompter Preview (Live Placeholders Resolved)</div>
                        <div id="ps-notes-preview" class="ps-notes-preview-body">${formatNotesPreviewHtml(target.text)}</div>
                    </div>
                ` : ''}
            </div>
            <div class="ps-act-modal-foot">
                <span class="hint" style="margin-right:auto;">Max 20,000 characters per slide/step. Changes sync to Teleprompter when saved &amp; taken live (or Updated Live).</span>
                <a class="ps-top-link" href="${esc(notesUrl)}" target="_blank" rel="noopener">Open Teleprompter</a>
                <button type="button" id="ps-notes-done" class="primary">Done</button>
            </div>
        `;

        const textarea = dialog.querySelector('#ps-notes-editor');
        const statsEl = dialog.querySelector('#ps-notes-stats');
        const previewEl = dialog.querySelector('#ps-notes-preview');

        textarea?.addEventListener('input', () => {
            target.set(textarea.value);
            const nextStats = countWordsAndTime(textarea.value);
            if (statsEl) statsEl.textContent = nextStats.label;
            if (previewEl) previewEl.innerHTML = formatNotesPreviewHtml(textarea.value);
            onChanged();
        });

        dialog.querySelector('#ps-notes-pick-var')?.addEventListener('click', () => {
            openNotesPlaceholderPicker(textarea, () => state.liveStatus);
        });

        dialog.querySelectorAll('[data-notes-insert]').forEach(btn => {
            btn.addEventListener('click', () => {
                insertTextAtCursor(textarea, btn.dataset.notesInsert);
            });
        });

        dialog.querySelectorAll('[data-notes-scope]').forEach(btn => {
            btn.addEventListener('click', () => {
                activeScope = btn.dataset.notesScope;
                render();
                dialog.querySelector('#ps-notes-editor')?.focus();
            });
        });

        dialog.querySelector('#ps-notes-toggle-preview')?.addEventListener('click', () => {
            splitPreview = !splitPreview;
            try { localStorage.setItem('streampulse.presentation-studio.notes-preview', String(splitPreview)); } catch {}
            render();
        });

        dialog.querySelector('#ps-notes-close')?.addEventListener('click', () => dialog.close());
        dialog.querySelector('#ps-notes-done')?.addEventListener('click', () => dialog.close());
    }

    function open(preferredScope = null) {
        const dlg = ensureDialog();
        if (preferredScope) {
            activeScope = preferredScope;
        } else {
            const step = getActiveStep() || 0;
            activeScope = step > 0 ? `step:${step}` : 'slide';
        }
        render();
        if (!dlg.open) dlg.showModal();
        requestAnimationFrame(() => dlg.querySelector('#ps-notes-editor')?.focus());
    }

    return {
        open,
        destroy() {
            dialog?.remove();
            dialog = null;
        }
    };
}
