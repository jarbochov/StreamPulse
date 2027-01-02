/**
 * StreamPulse Trivia Studio — State & API Service
 * Centralized state tracking, REST API methods, and WebSocket synchronization
 */

let currentState = null;
const stateListeners = new Set();

export function getState() {
    return currentState;
}

export function setCurrentState(state) {
    currentState = state;
    stateListeners.forEach(fn => {
        try { fn(currentState); } catch (err) { console.error('State listener error:', err); }
    });
}

export function onStateChange(fn) {
    stateListeners.add(fn);
    return () => stateListeners.delete(fn);
}

function spConfirm(title, message, options) {
    return window.StreamPulse.confirm(title, message, options);
}

function spNotify(msg, type = 'error') {
    if (window.StreamPulse?.toast) window.StreamPulse.toast(msg, type);
    else toast(msg);
}

export function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    el.classList.add('show');
    clearTimeout(el._toastTimer);
    el._toastTimer = setTimeout(() => {
        el.classList.remove('show');
        el.style.display = 'none';
    }, 2800);
}

export function esc(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function fetchState() {
    try {
        const res = await fetch('/api/trivia?includeAnswers=true');
        if (res.ok) {
            const data = await res.json();
            setCurrentState(data);
            return data;
        }
    } catch (err) {
        console.warn('Fetch trivia state failed:', err);
    }
    return null;
}

// ── Gameplay Lifecycle Triggers ──────────────────────────────────────────────

export async function startQuestion(targetIdOrIndex = null, options = {}) {
    const body = {};
    if (typeof targetIdOrIndex === 'string') body.id = targetIdOrIndex;
    else if (typeof targetIdOrIndex === 'number') body.index = targetIdOrIndex;
    if (options.duration) body.duration = options.duration;

    const res = await fetch('/api/trivia/question/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (res.ok) {
        toast('Question started!');
        await fetchState();
    }
    return res.ok;
}

export async function revealAnswer() {
    const res = await fetch('/api/trivia/question/reveal', { method: 'POST' });
    if (res.ok) {
        toast('Answer revealed!');
        await fetchState();
    }
    return res.ok;
}

export async function nextQuestion() {
    const res = await fetch('/api/trivia/question/next', { method: 'POST' });
    if (res.ok) {
        toast('Advanced to next question!');
        await fetchState();
    }
    return res.ok;
}

export async function prevQuestion() {
    const res = await fetch('/api/trivia/question/prev', { method: 'POST' });
    if (res.ok) {
        toast('Returned to previous question!');
        await fetchState();
    }
    return res.ok;
}

export async function clearQuestion() {
    const res = await fetch('/api/trivia/question/clear', { method: 'POST' });
    if (res.ok) {
        toast('Question cleared.');
        await fetchState();
    }
    return res.ok;
}

export async function resetTrivia() {
    const res = await fetch('/api/trivia/reset', { method: 'POST' });
    if (res.ok) {
        toast('Trivia reset to idle.');
        await fetchState();
    }
    return res.ok;
}

// ── Question Bank CRUD & Management ──────────────────────────────────────────

export async function toggleQuestionDone(id) {
    try {
        const res = await fetch(`/api/trivia/question/${encodeURIComponent(id)}/toggle-done`, { method: 'POST' });
        if (res.ok) {
            const data = await res.json();
            toast(data.done ? 'Marked as Done (Played)' : 'Marked as Unplayed');
            await fetchState();
            return true;
        }
    } catch (err) {
        toast(`Failed to toggle done: ${err.message}`);
    }
    return false;
}

export async function setQuestionDone(id, done) {
    try {
        const res = await fetch(`/api/trivia/question/${encodeURIComponent(id)}/done`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ done })
        });
        if (res.ok) {
            await fetchState();
            return true;
        }
    } catch (err) {
        toast(`Failed to set done: ${err.message}`);
    }
    return false;
}

// Returns true on a successful response; otherwise shows the server's error.
async function send(url, { method = 'POST', body, success, failure }) {
    try {
        const res = await fetch(url, body === undefined ? { method } : {
            method,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (res.ok) {
            if (success) toast(success);
            return true;
        }
        const data = await res.json().catch(() => ({}));
        spNotify(data.error ? `${failure}: ${data.error}` : failure);
    } catch (err) {
        spNotify(`${failure}: ${err.message}`);
    }
    return false;
}

export async function moveQuestion(id, direction) {
    const ok = await send(`/api/trivia/question/${encodeURIComponent(id)}/move`, { body: { direction }, failure: 'Could not move question' });
    if (ok) await fetchState();
    return ok;
}

export async function deleteQuestion(id) {
    if (!(await spConfirm('Delete Question', 'Are you sure you want to delete this question?', { danger: true, confirmText: 'Delete' }))) return false;
    const ok = await send(`/api/trivia/question/${encodeURIComponent(id)}`, {
        method: 'DELETE', success: 'Question deleted.', failure: 'Could not delete question'
    });
    if (ok) await fetchState();
    return ok;
}

export async function saveQuestion(payload, id = null) {
    const url = id ? `/api/trivia/question/${encodeURIComponent(id)}` : '/api/trivia/question';
    if (!await send(url, { method: id ? 'PUT' : 'POST', body: payload, failure: 'Could not save question' })) return false;
    const doneSaved = !id || payload.done === undefined || await send(`${url}/done`, {
        body: { done: Boolean(payload.done) }, failure: 'Question saved, but its played status was not updated'
    });
    if (doneSaved) toast('Question saved!');
    await fetchState();
    return true;
}

export async function reorderQuestions(ids) {
    const ok = await send('/api/trivia/questions/reorder', {
        body: { ids }, success: 'Question bank reordered!', failure: 'Could not reorder questions'
    });
    await fetchState();
    return ok;
}

export async function shuffleQuestions() {
    const ok = await send('/api/trivia/questions/shuffle', { success: 'Question bank shuffled!', failure: 'Could not shuffle questions' });
    if (ok) await fetchState();
    return ok;
}

export async function resetDoneQuestions() {
    const ok = await send('/api/trivia/questions/reset-done', {
        success: 'All questions marked as unplayed!', failure: 'Could not reset played questions'
    });
    if (ok) await fetchState();
    return ok;
}

export async function importQuestions(questionsOrCsv, replace = false) {
    const payload = typeof questionsOrCsv === 'string'
        ? { csv: questionsOrCsv, replace }
        : { questions: questionsOrCsv, replace };
    const res = await fetch('/api/trivia/questions/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
    });
    if (res.ok) {
        toast('Questions imported successfully!');
        await fetchState();
        return true;
    }
    const err = await res.json().catch(() => ({}));
    spNotify(err.error || 'Import failed');
    return false;
}

// ── Presets ──────────────────────────────────────────────────────────────────

export async function loadPreset(id) {
    const ok = await send(`/api/trivia/presets/${encodeURIComponent(id)}/load`, { success: 'Preset loaded!', failure: 'Could not load preset' });
    if (ok) await fetchState();
    return ok;
}

export async function savePreset(name, description = '') {
    const ok = await send('/api/trivia/presets/save', {
        body: { name, description }, success: 'Preset saved successfully!', failure: 'Could not save preset'
    });
    if (ok) await fetchState();
    return ok;
}

export async function deletePreset(id) {
    const ok = await send(`/api/trivia/presets/${encodeURIComponent(id)}`, {
        method: 'DELETE', success: 'Preset deleted.', failure: 'Could not delete preset'
    });
    if (ok) await fetchState();
    return ok;
}

// ── Settings & Theme Persistence ─────────────────────────────────────────────

export async function saveSettings(settings) {
    const res = await fetch('/api/trivia', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings })
    });
    if (res.ok) {
        toast('Settings saved!');
        await fetchState();
        return true;
    }
    return false;
}

export async function saveTheme(theme) {
    const res = await fetch('/api/trivia', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme })
    });
    if (res.ok) {
        toast('Theme saved!');
        await fetchState();
        return true;
    }
    return false;
}

// ── Leaderboard & Question Export/Import ─────────────────────────────────────

export async function resetLeaderboard(scope = 'session') {
    const res = await fetch('/api/trivia/leaderboard/reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scope })
    });
    if (res.ok) {
        toast(scope === 'season' ? 'Season leaderboard reset!' : 'Session stats cleared!');
        await fetchState();
        return true;
    }
    return false;
}

export async function importLeaderboard(data, { replace = false, scope = 'season' } = {}) {
    const body = Array.isArray(data) ? { players: data, replace, scope } : { ...data, replace, scope };
    const res = await fetch('/api/trivia/leaderboard/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
    if (res.ok) {
        toast('Leaderboard stats imported!');
        await fetchState();
        return true;
    }
    const err = await res.json().catch(() => ({}));
    spNotify(err.error || 'Failed to import leaderboard');
    return false;
}

export async function saveLeaderboardTheme(leaderboardTheme) {
    const res = await fetch('/api/trivia/leaderboard/theme', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(leaderboardTheme)
    });
    if (res.ok) {
        toast('Leaderboard overlay theme saved!');
        await fetchState();
        return true;
    }
    return false;
}

export async function resetLeaderboardTheme() {
    const res = await fetch('/api/trivia/leaderboard/theme', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reset: true })
    });
    if (res.ok) {
        toast('Leaderboard overlay reset to defaults!');
        await fetchState();
        return true;
    }
    return false;
}

export async function exportQuestions(format = 'json') {
    const ext = String(format).toLowerCase() === 'csv' ? 'csv' : 'json';
    const res = await fetch(`/api/trivia/export?format=${encodeURIComponent(ext)}`);
    if (!res.ok) {
        toast('Export failed');
        return false;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trivia-questions-${new Date().toISOString().slice(0, 10)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(`Question bank exported (${ext.toUpperCase()})!`);
    return true;
}

export async function exportLeaderboard(scope = 'season', format = 'json') {
    const res = await fetch(`/api/trivia/leaderboard/export?scope=${encodeURIComponent(scope)}&format=${encodeURIComponent(format)}`);
    if (!res.ok) {
        toast('Export failed');
        return false;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trivia-leaderboard-${scope}-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(`Leaderboard exported (${format.toUpperCase()})!`);
    return true;
}

// ── Live WebSocket Feeds ─────────────────────────────────────────────────────

export function connectWs() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/ws`);
    ws.onmessage = (event) => {
        try {
            const msg = JSON.parse(event.data);
            if (msg.type && msg.type.startsWith('trivia:')) {
                fetchState();
            }
        } catch {}
    };
    ws.onclose = () => setTimeout(connectWs, 2500);
    return ws;
}
