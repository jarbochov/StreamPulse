/**
 * StreamPulse Poll Studio — Poll Editor, Presets & History
 */

import {
    $,
    esc,
    toast,
    choiceCount,
    setChoiceCount,
    maxChoices,
    selectedDuration,
    setSelectedDuration,
    savedPresetsList,
    setSavedPresetsList
} from './polls-state.js';
import { api } from '../shared/client-core.js';
import { switchTab } from './polls-main.js';
import { updatePreview } from './polls-preview.js';

export { choiceCount, maxChoices, selectedDuration, setSelectedDuration, savedPresetsList };

export const DRAFT_STORAGE_KEY = 'sp-polls-draft';
let celebrationExtras = {};

export function getCelebrationSettings() {
    return {
        ...celebrationExtras,
        sound: $('celebration-sound').value,
        volume: Number($('celebration-volume').value),
        confetti: $('celebration-confetti').checked
    };
}

function setCelebrationSettings(settings = {}) {
    settings ||= {};
    celebrationExtras = { ...settings };
    const sound = String(settings.sound || '');
    const select = $('celebration-sound');
    if (![...select.options].some(option => option.value === sound)) select.add(new Option(sound, sound));
    select.value = sound;
    $('celebration-volume').value = settings.volume ?? 75;
    $('volume-val').textContent = `${$('celebration-volume').value}%`;
    $('celebration-confetti').checked = settings.confetti !== false;
}

function spConfirm(title, message, options) {
    return window.StreamPulse.confirm(title, message, options);
}

export function savePollDraft() {
    try {
        const title = $('poll-question')?.value || '';
        const inputs = $('choices-container')?.querySelectorAll('.choice-input') || [];
        const choices = [...inputs].map(inp => inp.value);
        const draft = {
            title,
            choices,
            duration: selectedDuration,
            blind: $('poll-blind')?.checked || false,
            numberVoting: $('poll-numbers')?.checked !== false,
            keywordVoting: $('poll-keywords')?.checked !== false,
            allowVoteChange: Boolean($('poll-vote-change')?.checked),
            subMultiplier: $('poll-sub-multiplier')?.checked ? 2 : 1,
            celebration: getCelebrationSettings(),
            presetId: $('preset-select')?.value || ''
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {}
}

export function restorePollDraft() {
    try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (!raw) return false;
        const draft = JSON.parse(raw);
        if (!draft || !Array.isArray(draft.choices) || draft.choices.length < 2) return false;
        if ($('poll-question')) $('poll-question').value = draft.title || '';
        const container = $('choices-container');
        if (container) container.innerHTML = '';
        setChoiceCount(0);
        draft.choices.forEach(c => addChoiceField(c));
        if (draft.duration !== undefined) {
            setSelectedDuration(draft.duration);
            document.querySelectorAll('#duration-chips .chip-btn').forEach(b => {
                b.classList.toggle('active', parseInt(b.dataset.dur, 10) === draft.duration);
            });
        }
        if (draft.blind !== undefined && $('poll-blind')) $('poll-blind').checked = !!draft.blind;
        if ($('poll-numbers')) $('poll-numbers').checked = draft.numberVoting !== false;
        if (draft.keywordVoting !== undefined && $('poll-keywords')) $('poll-keywords').checked = !!draft.keywordVoting;
        if ($('poll-vote-change')) $('poll-vote-change').checked = Boolean(draft.allowVoteChange);
        if (draft.subMultiplier !== undefined && $('poll-sub-multiplier')) $('poll-sub-multiplier').checked = draft.subMultiplier > 1;
        setCelebrationSettings(draft.celebration);
        if (draft.presetId && $('preset-select')) $('preset-select').value = draft.presetId;
        savePollDraft();
        updatePreview();
        return true;
    } catch {
        return false;
    }
}

export function addChoiceField(initialValue = '') {
    if (choiceCount >= maxChoices) return;
    setChoiceCount(choiceCount + 1);
    const container = $('choices-container');
    const row = document.createElement('div');
    row.className = 'choice-row';
    row.dataset.id = String(choiceCount);
    row.innerHTML = `
        <span class="choice-num">${choiceCount}</span>
        <input type="text" class="form-control choice-input" placeholder="Option ${choiceCount}" value="${esc(initialValue)}" required autocomplete="off">
        ${choiceCount > 2 ? `
            <button type="button" class="choice-del-btn" onclick="removeChoiceField(this)" title="Remove option">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
        ` : '<div style="width: 28px; flex-shrink: 0;"></div>'}
    `;
    container.appendChild(row);
    updateAddButtonState();
    row.querySelector('.choice-input').addEventListener('input', () => {
        savePollDraft();
        updatePreview();
    });
    savePollDraft();
    updatePreview();
}

export function removeChoiceField(btn) {
    if (choiceCount <= 2) return;
    const row = btn.closest('.choice-row');
    row.remove();
    setChoiceCount(choiceCount - 1);
    reindexChoices();
    updateAddButtonState();
    savePollDraft();
    updatePreview();
}

export function reindexChoices() {
    const rows = $('choices-container').querySelectorAll('.choice-row');
    setChoiceCount(rows.length);
    rows.forEach((r, idx) => {
        const num = idx + 1;
        r.dataset.id = String(num);
        r.querySelector('.choice-num').textContent = num;
        r.querySelector('.choice-input').placeholder = `Option ${num}`;
    });
}

export function updateAddButtonState() {
    const btn = $('btn-add-choice');
    if (!btn) return;
    btn.disabled = choiceCount >= maxChoices;
    btn.style.opacity = choiceCount >= maxChoices ? '0.5' : '1';
}

// Duration Chips
const chips = document.querySelectorAll('#duration-chips .chip-btn');
chips.forEach(btn => {
    btn.addEventListener('click', () => {
        chips.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        setSelectedDuration(parseInt(btn.dataset.dur, 10));
        savePollDraft();
        updatePreview();
    });
});

// Watch poll question and spice toggles
$('poll-question')?.addEventListener('input', () => {
    savePollDraft();
    updatePreview();
});
$('poll-blind')?.addEventListener('change', savePollDraft);
$('poll-keywords')?.addEventListener('change', savePollDraft);
$('poll-numbers')?.addEventListener('change', savePollDraft);
$('poll-vote-change')?.addEventListener('change', savePollDraft);
$('poll-sub-multiplier')?.addEventListener('change', savePollDraft);
['celebration-sound', 'celebration-volume', 'celebration-confetti'].forEach(id => $(id)?.addEventListener('input', savePollDraft));

        // Pull from Game Plan
export async function pullFromGamePlan() {
            try {
                const res = await fetch('/api/game-plan');
                const plan = await res.json();
                const tonight = (plan.items || []).filter(i => i.list === 'tonight' || i.period === '@today');
                const pool = tonight.length >= 2 ? tonight : (plan.items || []);

                if (pool.length < 2) {
                    toast('Need at least 2 games in Game Plan to pull from!');
                    return;
                }

                $('poll-question').value = 'Which game should we play next?';
                $('choices-container').innerHTML = '';
                setChoiceCount(0);
                pool.slice(0, 4).forEach(item => {
                    addChoiceField(item.title);
                });
                toast(`Loaded ${Math.min(4, pool.length)} games from Game Plan!`);
            } catch (err) {
                toast('Could not fetch Game Plan data.');
            }
        }

        // Pull from Active Chatters
export async function pullFromChatters() {
            try {
                const res = await fetch('/api/stats');
                const stats = await res.json();
                const chatters = (stats.chatters || []).map(c => c.name || c.user || c.chatname).filter(Boolean);
                if (chatters.length < 2) {
                    toast('Need at least 2 active chatters to populate poll!');
                    return;
                }
                $('poll-question').value = 'Who is your champion tonight?';
                $('choices-container').innerHTML = '';
                setChoiceCount(0);
                chatters.slice(0, 4).forEach(name => {
                    addChoiceField(name);
                });
                toast(`Loaded ${Math.min(4, chatters.length)} active chatters!`);
            } catch (err) {
                toast('Could not load chatter list.');
            }
        }

        // Live Poll Monitor Renderer

export async function loadPresets() {
    try {
        const res = await fetch('/api/polls/presets');
        const data = await res.json();
        setSavedPresetsList(data.presets || []);

        // Populate select while preserving current selection
        const sel = $('preset-select');
        if (sel) {
            const curVal = sel.value;
            sel.innerHTML = '<option value="">-- Load a saved poll template --</option>' +
                savedPresetsList.map(p => `<option value="${p.id}">${esc(p.title)} (${p.choices.length} options)</option>`).join('');
            if (curVal && savedPresetsList.some(p => p.id === curVal)) {
                sel.value = curVal;
            }
        }

        // Populate templates list in tab 3
        const list = $('templates-list');
        if (list) {
            if (savedPresetsList.length === 0) {
                list.innerHTML = '<div style="color: var(--text-muted); font-size: 0.8rem;">No saved templates yet.</div>';
            } else {
                list.innerHTML = savedPresetsList.map(p => `
                    <div class="history-item">
                        <div>
                            <div class="history-title">${esc(p.title)}</div>
                            <div class="history-meta">${p.choices.length} choices · ${p.duration > 0 ? p.duration + 's' : 'Manual'} ${p.blind ? '· Blind' : ''}</div>
                        </div>
                        <div style="display: flex; gap: 0.35rem;">
                            <button type="button" class="btn-secondary btn-sm" onclick="applyPresetById('${p.id}')">Load</button>
                            <button type="button" class="btn-danger btn-sm" onclick="deletePresetById('${p.id}')">Delete</button>
                        </div>
                    </div>
                `).join('');
            }
        }
    } catch (err) {
        console.warn('Error loading presets:', err);
    }
}

export function loadSelectedPreset(id) {
    if (!id) return;
    applyPresetById(id);
}

export function applyPresetById(id) {
    const p = savedPresetsList.find(x => x.id === id);
    if (!p) return;
    if ($('preset-select')) $('preset-select').value = id;
    $('poll-question').value = p.title;
    $('choices-container').innerHTML = '';
    setChoiceCount(0);
    p.choices.forEach(c => addChoiceField(c));

    $('poll-blind').checked = !!p.blind;
    $('poll-numbers').checked = p.numberVoting !== false;
    $('poll-keywords').checked = p.keywordVoting !== false;
    $('poll-vote-change').checked = Boolean(p.allowVoteChange);
    $('poll-sub-multiplier').checked = p.subMultiplier > 1;
    setCelebrationSettings(p.celebration);

    chips.forEach(b => {
        b.classList.toggle('active', parseInt(b.dataset.dur, 10) === p.duration);
    });
    setSelectedDuration(p.duration);

    if (window.switchTab) switchTab('poll');
    savePollDraft();
    updatePreview();
    toast(`Loaded template: "${p.title}"`);
}

export async function saveCurrentAsTemplate() {
    const title = $('poll-question').value.trim();
    const inputs = $('choices-container').querySelectorAll('.choice-input');
    const choices = [...inputs].map(inp => inp.value.trim()).filter(Boolean);

    if (!title) { toast('Please enter a poll title.'); return; }
    if (choices.length < 2) { toast('Please enter at least 2 choices.'); return; }

    const selectedPresetId = $('preset-select')?.value || undefined;

    const payload = {
        id: selectedPresetId,
        title,
        choices,
        duration: selectedDuration,
        blind: $('poll-blind').checked,
        numberVoting: $('poll-numbers').checked,
        keywordVoting: $('poll-keywords').checked,
        allowVoteChange: $('poll-vote-change').checked,
        subMultiplier: $('poll-sub-multiplier').checked ? 2 : 1,
        celebration: getCelebrationSettings()
    };

    try {
        const res = await fetch('/api/polls/presets', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.status === 'ok') {
            toast('Template saved!');
            await loadPresets();
            if (data.preset?.id && $('preset-select')) {
                $('preset-select').value = data.preset.id;
            }
            savePollDraft();
        } else {
            toast(data.error || 'Failed to save template.');
        }
    } catch {
        toast('Failed to save template.');
    }
}

export async function deletePresetById(id) {
    if (!(await spConfirm('Delete Template', 'Delete this template?', { danger: true, confirmText: 'Delete' }))) return;
    try {
        await api(`/api/polls/presets/${encodeURIComponent(id)}`, 'DELETE');
        toast('Template deleted.');
        if ($('preset-select')?.value === id) {
            $('preset-select').value = '';
            savePollDraft();
        }
        loadPresets();
    } catch (err) {
        toast(`Failed to delete template: ${err.message}`, 'error');
    }
}


let cachedPollHistory = [];

function formatHistoryTimestamp(iso) {
    if (!iso) return '';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function renderPollHistoryList() {
    const list = $('poll-history-list');
    if (!list) return;
    const q = String($('poll-history-search')?.value || '').trim().toLowerCase();
    const items = q
        ? cachedPollHistory.filter(p => {
            const hay = [
                p.title,
                p.winner,
                ...(p.choices || []).map(c => c.title),
                ...(p.votes || []).map(v => `${v.username || ''} ${v.choiceTitle || ''}`)
            ].join(' ').toLowerCase();
            return hay.includes(q);
        })
        : cachedPollHistory;

    if (!cachedPollHistory.length) {
        list.innerHTML = '<div style="color:var(--text-muted); font-size:0.8rem; text-align:center; padding:1.5rem 0;">No completed polls yet.</div>';
        return;
    }
    if (!items.length) {
        list.innerHTML = '<div style="color:var(--text-muted); font-size:0.8rem; text-align:center; padding:1.5rem 0;">No matching polls.</div>';
        return;
    }

    list.innerHTML = items.map(p => {
        const voters = Array.isArray(p.votes) ? p.votes : [];
        const uniqueCount = Number(p.uniqueVoters) || voters.length;
        const when = formatHistoryTimestamp(p.endedAt || p.startedAt);
        const choicesHtml = (p.choices || []).map((c, idx) => {
            const pct = Math.max(0, Math.min(100, Number(c.percent) || 0));
            const isWinner = p.winner && c.title === p.winner && !p.isTie;
            return `<div style="display:grid; gap:2px; font-size:0.78rem;">
                <div style="display:flex; justify-content:space-between; gap:0.5rem;">
                    <span><strong>${idx + 1}.</strong> ${esc(c.title)}</span>
                    <span style="font-variant-numeric:tabular-nums; color:var(--text-muted);">${Number(c.votes) || 0} (${pct}%)</span>
                </div>
                <div style="height:5px; border-radius:999px; background:var(--bg-inset); overflow:hidden;">
                    <div style="height:100%; width:${pct}%; background:${isWinner ? 'var(--success, #3fb950)' : 'var(--accent)'};"></div>
                </div>
            </div>`;
        }).join('');
        const ballotsHtml = voters.length
            ? `<details style="margin-top:0.5rem;">
                <summary style="cursor:pointer; font-size:0.74rem; color:var(--accent); font-weight:600;">Voter Ballots (${voters.length})</summary>
                <div style="max-height:160px; overflow-y:auto; margin-top:0.35rem; display:grid; gap:0.2rem; font-size:0.74rem;">
                    ${voters.map(v => `<div style="display:flex; justify-content:space-between; gap:0.5rem; padding:0.2rem 0.35rem; background:var(--bg-inset); border-radius:4px;">
                        <span><strong>${esc(v.username || v.userId)}</strong>${v.isSub ? ' <span class="badge-pill" style="font-size:0.65rem;">Sub</span>' : ''}${Number(v.weight) > 1 ? ` <span class="badge-pill" style="font-size:0.65rem;">${Number(v.weight)}x</span>` : ''}</span>
                        <span style="color:var(--text-muted);">${esc(v.choiceTitle || `#${(Number(v.choiceIndex) || 0) + 1}`)}</span>
                    </div>`).join('')}
                </div>
            </details>`
            : '<div style="margin-top:0.4rem; font-size:0.74rem; color:var(--text-muted);">No individual voter ballots recorded for this poll.</div>';
        const encId = encodeURIComponent(p.id || '');
        return `
            <details class="history-item" style="display:block; padding:0.55rem 0.65rem;">
                <summary style="list-style:none; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:0.6rem; flex-wrap:wrap;">
                    <div style="min-width:0;">
                        <div class="history-title">${esc(p.title)}</div>
                        <div class="history-meta">${when ? `${esc(when)} · ` : ''}${uniqueCount ? `${uniqueCount} voters · ` : ''}${p.totalVotes} total votes · ${p.choices?.length || 0} choices</div>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;" onclick="event.stopPropagation()">
                        ${p.isTie ? '<span class="badge-pill" style="background:var(--bg-inset); color:var(--text-muted);">Tie</span>' : (p.winner ? `<span class="badge-pill badge-winner">${esc(p.winner)}</span>` : '<span class="badge-pill" style="background:var(--bg-inset); color:var(--text-muted);">No votes</span>')}
                        <button type="button" class="btn-secondary btn-sm" data-rerun-poll-id="${esc(p.id)}">Re-run</button>
                    </div>
                </summary>
                <div style="margin-top:0.55rem; padding-top:0.55rem; border-top:1px solid var(--border); display:grid; gap:0.4rem;">
                    ${choicesHtml}
                    ${ballotsHtml}
                    <div style="display:flex; gap:0.35rem; flex-wrap:wrap; margin-top:0.3rem; justify-content:flex-end;">
                        <a class="btn-secondary btn-sm" href="/api/polls/history/export?format=csv&id=${encId}" download="poll-${esc(p.id)}.csv" style="text-decoration:none;">CSV</a>
                        <a class="btn-secondary btn-sm" href="/api/polls/history/export?format=csv-votes&id=${encId}" download="poll-votes-${esc(p.id)}.csv" style="text-decoration:none;">Votes CSV</a>
                        <a class="btn-secondary btn-sm" href="/api/polls/history/export?format=json&id=${encId}" download="poll-${esc(p.id)}.json" style="text-decoration:none;">JSON</a>
                        <button type="button" class="btn-secondary btn-sm" data-del-poll-id="${esc(p.id)}" style="color:var(--danger, #f87171);">Delete</button>
                    </div>
                </div>
            </details>`;
    }).join('');
}

if (typeof window !== 'undefined') {
    window.filterPollHistory = renderPollHistoryList;
    document.addEventListener('click', async e => {
        const rerunBtn = e.target.closest('[data-rerun-poll-id]');
        if (rerunBtn) {
            const p = cachedPollHistory.find(item => item.id === rerunBtn.dataset.rerunPollId);
            if (p) rerunPoll(p);
            return;
        }
        const delBtn = e.target.closest('[data-del-poll-id]');
        if (delBtn) {
            const id = delBtn.dataset.delPollId;
            if (!(await spConfirm('Delete Poll Record', 'Remove this poll from history?', { danger: true, confirmText: 'Delete' }))) return;
            try {
                await api(`/api/polls/history/${encodeURIComponent(id)}`, 'DELETE');
                cachedPollHistory = cachedPollHistory.filter(item => item.id !== id);
                renderPollHistoryList();
                toast('Removed poll from history');
            } catch (err) {
                toast(`Failed to delete poll record: ${err.message}`, 'error');
            }
        }
    });
}

export async function loadHistory() {
            try {
                const res = await fetch('/api/polls/history');
                const data = await res.json();
                cachedPollHistory = Array.isArray(data.history) ? data.history : [];
                renderPollHistoryList();
            } catch (err) {
                console.warn('Error loading history:', err);
            }
        }

export function rerunPoll(poll) {
            $('poll-question').value = poll.title;
            $('choices-container').innerHTML = '';
            setChoiceCount(0);
            (poll.choices || []).forEach(c => addChoiceField(c.title));
            const settings = poll.settings || {};
            $('poll-blind').checked = Boolean(settings.blind ?? poll.blind);
            $('poll-numbers').checked = settings.numberVoting !== false;
            $('poll-keywords').checked = (settings.keywordVoting ?? poll.keywordVoting) !== false;
            $('poll-vote-change').checked = Boolean(settings.allowVoteChange);
            $('poll-sub-multiplier').checked = settings.subMultiplier > 1;
            setCelebrationSettings(settings.celebration);
            setSelectedDuration(poll.duration ?? 60);
            chips.forEach(b => b.classList.toggle('active', Number(b.dataset.dur) === selectedDuration));
            savePollDraft();
            switchTab('poll');
            updatePreview();
            toast('Loaded past poll into form!');
        }

export async function clearPollHistory() {
            if (!(await spConfirm('Clear Poll History', 'Clear all poll history?', { danger: true, confirmText: 'Clear All' }))) return;
            try {
                await api('/api/polls/history', 'DELETE');
                loadHistory();
                toast('Poll history cleared.');
            } catch (err) {
                toast(`Failed to clear history: ${err.message}`, 'error');
            }
        }

export function exportPollPresetsJson() {
    if (!Array.isArray(savedPresetsList) || !savedPresetsList.length) {
        toast('No saved poll templates to export.');
        return;
    }
    const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        presets: savedPresetsList
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'streampulse-poll-templates.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Exported ${savedPresetsList.length} poll template(s).`);
}

export async function importPollPresetsJson(event) {
    const input = event?.target;
    const file = input?.files?.[0];
    if (!file) return;
    try {
        const parsed = JSON.parse(await file.text());
        const list = Array.isArray(parsed)
            ? parsed
            : (Array.isArray(parsed?.presets) ? parsed.presets : null);
        if (!Array.isArray(list)) {
            toast('Invalid JSON: expected an array or { presets: [...] }.');
            return;
        }
        const valid = list.filter(p => p && typeof p.title === 'string' && p.title.trim() && Array.isArray(p.choices) && p.choices.filter(c => String(c || '').trim()).length >= 2);
        if (!valid.length) {
            toast('No valid poll templates found (title and at least 2 choices required).');
            return;
        }
        let importedCount = 0;
        for (const p of valid) {
            const payload = {
                ...(p.id ? { id: String(p.id) } : {}),
                title: String(p.title).trim(),
                choices: p.choices.map(c => String(c || '').trim()).filter(Boolean),
                duration: Number.isFinite(Number(p.duration)) ? Number(p.duration) : 60,
                blind: Boolean(p.blind),
                numberVoting: p.numberVoting !== false,
                keywordVoting: p.keywordVoting !== false,
                allowVoteChange: Boolean(p.allowVoteChange),
                subMultiplier: Number(p.subMultiplier) > 1 ? Number(p.subMultiplier) : 1,
                celebration: p.celebration
            };
            const res = await fetch('/api/polls/presets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.ok && data.status === 'ok') importedCount++;
        }
        await loadPresets();
        toast(importedCount > 0 ? `Imported ${importedCount} poll template(s).` : 'Failed to import templates.');
    } catch (err) {
        toast(`Import failed: ${err?.message || 'Invalid JSON'}`);
    } finally {
        if (input) input.value = '';
    }
}

