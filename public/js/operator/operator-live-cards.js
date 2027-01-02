'use strict';

import { api, esc, toast } from '../shared/client-core.js';
import { OP_ICONS } from './operator-icons.js';
import { getCardType, registerCardType, registerOperatorModule } from './operator-registry.js';
import { isEditLocked } from './operator-state.js';
import { creditPresentationControls, creditPresentationClock, captureCreditPresentationUi, restoreCreditPresentationUi } from './operator-credit-presentation.js';

let displaysCache = null;
let varsCache = null;
let timersCache = null;

export async function fetchDisplaysCatalog(force = false) {
    if (!force && displaysCache) return displaysCache;
    displaysCache = await api('/api/variable-displays');
    return displaysCache;
}

const fetchDisplays = fetchDisplaysCatalog;

export function postDisplayLive(displayId, action, payload = {}) {
    return api(`/api/variable-displays/${encodeURIComponent(displayId)}/live/${encodeURIComponent(action)}`, 'POST', payload);
}

async function fetchVars(force = false) {
    if (!force && varsCache) return varsCache;
    varsCache = await api('/api/variables');
    return varsCache;
}

async function fetchTimers(force = false) {
    if (!force && timersCache) return timersCache;
    timersCache = await api('/api/timers');
    return timersCache;
}

function undoToast(message, undoFn) {
    if (typeof window.opUndoToast === 'function') {
        window.opUndoToast(message, undoFn);
    } else {
        toast(message, 'info');
    }
}

// ============================================================
// 1. Bingo Stamp Card (interactive 3x3 / 4x4 / 5x5 grid)
// ============================================================
async function renderBingoCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varRes] = await Promise.all([fetchDisplays(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'bingo');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Bingo Card display not found.</div>';
        return;
    }
    const shared = window.OverlayShared;
    const status = { customVars: varRes.variables || [], variableSets: varRes.sets || [], bingoState: dispRes.bingoState || {} };
    const board = shared?.resolveBingoBoard ? shared.resolveBingoBoard(display, {}, status) : null;
    if (!board) return;
    const readOnly = isEditLocked();
    el.innerHTML = `
        <div class="op-panel-row" style="margin-bottom:.4rem;">
            <div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap;">
                <span class="op-pill ${board.bingoCount > 0 ? 'is-ok' : ''}">${board.bingoCount > 0 ? `${board.bingoCount} BINGO` : 'No Bingo'}</span>
                <span class="op-pill">${board.stampedCount} / ${board.total}</span>
            </div>
            ${readOnly ? '' : `<div class="op-btn-row">
                <button type="button" class="op-btn sm" data-bingo-act="shuffle" data-pool="${board.poolLength}">Shuffle</button>
                <button type="button" class="op-btn sm" data-bingo-act="reset">Reset</button>
            </div>`}
        </div>
        <div class="op-bingo-grid" style="display:grid;grid-template-columns:repeat(${board.size},minmax(0,1fr));gap:4px;">
            ${board.cells.map(cell => `
                <button type="button" class="op-bingo-tile${cell.stamped ? ' is-stamped' : ''}${cell.winning ? ' is-winning' : ''}" data-bingo-cell="${cell.index}"${readOnly || cell.isFree ? ' disabled' : ''} title="${esc(cell.label)}">
                    <span>${esc(cell.label)}</span>
                </button>
            `).join('')}
        </div>`;
}

registerCardType({
    type: 'bingo-display',
    moduleId: 'displays',
    label: 'Bingo Stamp Card',
    description: 'Interactive click-to-stamp Bingo grid with automatic line detection and Shuffle/Reset.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'bingo')
            .map(d => ({
                title: d.name,
                subtitle: `${d.bingo?.size || 5}×${d.bingo?.size || 5} Bingo · ${d.bingo?.stampStyle || 'dauber'}`,
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const displayId = card.config?.displayId || '';
        const refresh = () => renderBingoCard(el, card).catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            if (isEditLocked() || !displayId) return;
            const cellBtn = e.target.closest('[data-bingo-cell]');
            if (cellBtn) {
                const cell = Number(cellBtn.dataset.bingoCell);
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/bingo/toggle`, 'POST', { cell });
                await fetchDisplays(true);
                refresh();
                return;
            }
            const actBtn = e.target.closest('[data-bingo-act]');
            if (!actBtn) return;
            const act = actBtn.dataset.bingoAct;
            if (act === 'shuffle') {
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/bingo/shuffle`, 'POST', { count: Number(actBtn.dataset.pool) || 25 });
                await fetchDisplays(true);
                refresh();
                toast('Shuffled Bingo board', 'info');
            } else if (act === 'reset') {
                const prev = (await fetchDisplays()).bingoState?.[displayId]?.stamped || [];
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/bingo/reset`, 'POST', {});
                await fetchDisplays(true);
                refresh();
                if (prev.length) {
                    undoToast('Cleared Bingo stamps', async () => {
                        for (const c of prev) await api(`/api/variable-displays/${encodeURIComponent(displayId)}/bingo/toggle`, 'POST', { cell: c, stamped: true });
                        await fetchDisplays(true);
                        refresh();
                    });
                }
            }
        };
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => el.removeEventListener('click', onClick);
        refresh();
    },
    onSocket(el, card, type) {
        if (['variable-displays', 'variable-displays-update', 'variables', 'variables-update'].includes(type)) {
            displaysCache = null;
            varsCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 1b. Checklist / Objectives Control Card
// ============================================================
async function renderChecklistCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varRes] = await Promise.all([fetchDisplays(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'checklist');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Checklist display not found.</div>';
        return;
    }
    const cfg = display.checklist || {};
    const checked = new Set(dispRes.checklistState?.[displayId]?.checked || []);
    let items = [];
    let meta = { sourceMode: cfg.sourceMode || 'custom', setId: display.catalogId || '', doneField: cfg.doneField || '', doneFieldType: '' };
    if (cfg.sourceMode === 'set') {
        const set = (varRes.sets || []).find(s => s.id === display.catalogId);
        const fieldDef = cfg.doneField ? (set?.fields || []).find(f => f.key === cfg.doneField) : null;
        meta.doneFieldType = fieldDef?.type || '';
        items = (set?.roster || []).map((r, i) => ({
            index: i,
            entryId: r.id,
            label: cfg.labelField && cfg.labelField !== '$label' ? (r.values?.[cfg.labelField] || r.label || r.id) : (r.label || r.id),
            done: cfg.doneField ? Boolean(r.values?.[cfg.doneField] && !['false', '0', 'off', 'no'].includes(String(r.values[cfg.doneField]).toLowerCase())) : checked.has(i)
        }));
    } else if (cfg.sourceMode === 'variables') {
        const varsByName = new Map((varRes.variables || []).map(v => [String(v.name || v.key).toLowerCase(), v]));
        items = (cfg.variables || []).map((name, i) => {
            const v = varsByName.get(String(name).toLowerCase());
            const val = v?.value;
            const done = val === true || val === 1 || ['true', '1', 'on', 'yes'].includes(String(val || '').toLowerCase());
            return { index: i, varName: v?.name || name, varType: v?.type || 'toggle', label: v?.label || name, done };
        });
    } else {
        items = (cfg.items || []).map((label, i) => ({ index: i, label, done: checked.has(i) }));
    }
    el._opChecklistState = { meta, items };
    const doneCount = items.filter(i => i.done).length;
    el.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <span class="op-pill">${doneCount} / ${items.length} Done</span>
            ${items.length ? `<div style="display:flex;gap:6px;">
                <button type="button" class="op-btn sm primary" data-cl-act="next" data-count="${items.length}">Check Next</button>
                <button type="button" class="op-btn sm" data-cl-act="reset">Reset</button>
            </div>` : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:360px;overflow-y:auto;">
            ${items.map(item => `
                <button type="button" class="op-btn sm" data-cl-item="${item.index}" style="justify-content:flex-start;text-align:left;white-space:normal;height:auto;line-height:1.3;${item.done ? 'opacity:.65;text-decoration:line-through;border-color:var(--success,#22c55e);' : ''}">
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="${item.done ? '#22c55e' : 'currentColor'}" stroke-width="2.4" style="flex:none;"><rect x="3" y="3" width="18" height="18" rx="4"/>${item.done ? '<polyline points="7 12.5 10.5 16 17 9"/>' : ''}</svg>
                    <span>${esc(item.label)}</span>
                </button>
            `).join('') || '<div style="font-size:.8rem;color:var(--text-muted);">No checklist items configured.</div>'}
        </div>`;
}

registerCardType({
    type: 'checklist-display',
    moduleId: 'displays',
    label: 'Checklist Objectives',
    description: 'Check off stream objectives live with Check Next and Reset controls.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'checklist')
            .map(d => ({
                title: d.name,
                subtitle: `${d.checklist?.title || 'Checklist'} · ${(d.checklist?.items || []).length} items`,
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const displayId = card.config?.displayId || '';
        const refresh = () => renderChecklistCard(el, card).catch(err => { el.textContent = err.message; });
        const setItemDone = async (item, wantDone, meta) => {
            if (meta.sourceMode === 'set' && meta.doneField && meta.setId && item.entryId) {
                const isNum = meta.doneFieldType === 'number' || meta.doneFieldType === 'counter';
                const val = wantDone ? (isNum ? 1 : 'true') : (isNum ? 0 : 'false');
                await api(`/api/variables/sets/${encodeURIComponent(meta.setId)}/entry/set`, 'POST', {
                    entry: item.entryId,
                    field: meta.doneField,
                    value: val
                });
                await fetchVars(true);
                return;
            }
            if (meta.sourceMode === 'variables' && item.varName) {
                if (item.varType === 'toggle') {
                    await api(`/api/variables/${encodeURIComponent(item.varName)}/toggle`, 'POST', { value: wantDone ? 'true' : 'false' });
                } else {
                    const isNum = item.varType === 'number' || item.varType === 'counter';
                    await api(`/api/variables/${encodeURIComponent(item.varName)}/set`, 'POST', { value: wantDone ? (isNum ? 1 : 'true') : (isNum ? 0 : 'false') });
                }
                await fetchVars(true);
                return;
            }
            await api(`/api/variable-displays/${encodeURIComponent(displayId)}/checklist/toggle`, 'POST', { index: item.index, done: wantDone });
            await fetchDisplays(true);
        };
        const onClick = async e => {
            if (isEditLocked() || !displayId) return;
            const st = el._opChecklistState || { meta: {}, items: [] };
            try {
                const itemBtn = e.target.closest('[data-cl-item]');
                if (itemBtn && !itemBtn.disabled) {
                    const idx = Number(itemBtn.dataset.clItem);
                    const item = st.items.find(x => x.index === idx);
                    if (!item) return;
                    await setItemDone(item, !item.done, st.meta);
                    refresh();
                    return;
                }
                const actBtn = e.target.closest('[data-cl-act]');
                if (!actBtn) return;
                if (actBtn.dataset.clAct === 'next') {
                    if ((st.meta.sourceMode === 'set' && st.meta.doneField) || st.meta.sourceMode === 'variables') {
                        const nextItem = st.items.find(x => !x.done);
                        if (nextItem) await setItemDone(nextItem, true, st.meta);
                    } else {
                        await api(`/api/variable-displays/${encodeURIComponent(displayId)}/checklist/next`, 'POST', { count: Number(actBtn.dataset.count) || 40 });
                        await fetchDisplays(true);
                    }
                    refresh();
                } else if (actBtn.dataset.clAct === 'reset') {
                    if (st.meta.sourceMode === 'set' && st.meta.doneField && st.meta.setId) {
                        const isNum = st.meta.doneFieldType === 'number' || st.meta.doneFieldType === 'counter';
                        await api(`/api/variables/sets/${encodeURIComponent(st.meta.setId)}/column/reset`, 'POST', {
                            field: st.meta.doneField,
                            value: isNum ? 0 : 'false'
                        });
                        await fetchVars(true);
                    } else if (st.meta.sourceMode === 'variables') {
                        await Promise.all(st.items.filter(x => x.done).map(item => setItemDone(item, false, st.meta)));
                    } else {
                        await api(`/api/variable-displays/${encodeURIComponent(displayId)}/checklist/reset`, 'POST', {});
                        await fetchDisplays(true);
                    }
                    refresh();
                    toast('Reset checklist', 'info');
                }
            } catch (err) {
                toast(err?.message || 'Could not update checklist', 'error');
            }
        };
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => el.removeEventListener('click', onClick);
        refresh();
    },
    onSocket(el, card, type) {
        if (['variable-displays', 'variable-displays-update', 'variables', 'variables-update'].includes(type)) {
            displaysCache = null;
            varsCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 1c. Showcase Carousel Control Card
// ============================================================
async function renderCarouselCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varRes] = await Promise.all([fetchDisplays(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'carousel');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Carousel display not found.</div>';
        return;
    }
    const cfg = display.carousel || {};
    const live = dispRes.carouselState?.[displayId] || { index: 0, paused: false };
    let slides = [];
    if (cfg.sourceMode === 'set') {
        const set = (varRes.sets || []).find(s => s.id === display.catalogId);
        const scope = cfg.rowScope || 'all';
        const filtered = window.OverlayShared?.filterSetEntriesByScope
            ? window.OverlayShared.filterSetEntriesByScope(set, scope, {}, varRes.sets || [])
            : (set?.roster || []).filter(r => r && r.enabled !== false);
        slides = filtered.map(r => ({
            title: cfg.titleField && cfg.titleField !== '$label' ? (r.values?.[cfg.titleField] || r.label || r.id) : (r.label || r.id),
            subtitle: cfg.subtitleField ? (r.values?.[cfg.subtitleField] || '') : ''
        }));
    } else {
        slides = cfg.slides || [];
    }
    const count = slides.length;
    const idx = count ? ((Number(live.index) || 0) % count + count) % count : 0;
    const cur = slides[idx];
    const jumpHtml = count > 1 && count <= 12
        ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;">${slides.map((s, i) => `<button type="button" class="op-btn sm ${i === idx ? 'primary' : ''}" data-car-goto="${i}" title="${esc(s.title || `Slide ${i + 1}`)}">${i + 1}</button>`).join('')}</div>`
        : '';
    el.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <span class="op-pill">${count ? `Slide ${idx + 1} / ${count}` : 'No slides'}${live.paused ? ' · Paused' : ''}</span>
            <div style="display:flex;gap:5px;">
                <button type="button" class="op-btn sm" data-car-act="prev" data-count="${count}">Prev</button>
                <button type="button" class="op-btn sm ${live.paused ? 'primary' : ''}" data-car-act="pause">${live.paused ? 'Resume' : 'Pause'}</button>
                <button type="button" class="op-btn sm" data-car-act="next" data-count="${count}">Next</button>
            </div>
        </div>
        ${cur ? `<div style="padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-inset);">
            <div style="font-size:.86rem;font-weight:700;color:var(--text);">${esc(cur.title || 'Untitled slide')}</div>
            ${cur.subtitle ? `<div style="font-size:.76rem;color:var(--text-muted);margin-top:2px;">${esc(cur.subtitle)}</div>` : ''}
        </div>` : ''}${jumpHtml}`;
}

registerCardType({
    type: 'carousel-display',
    moduleId: 'displays',
    label: 'Showcase Carousel',
    description: 'Step through slides or pause/resume an auto-cycling Showcase Carousel live.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'carousel')
            .map(d => ({
                title: d.name,
                subtitle: `${d.carousel?.layout || 'auto'} carousel`,
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const displayId = card.config?.displayId || '';
        const refresh = () => renderCarouselCard(el, card).catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            if (isEditLocked() || !displayId) return;
            const gotoBtn = e.target.closest('[data-car-goto]');
            if (gotoBtn) {
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/carousel/goto`, 'POST', { index: Number(gotoBtn.dataset.carGoto) || 0 });
                await fetchDisplays(true);
                refresh();
                return;
            }
            const actBtn = e.target.closest('[data-car-act]');
            if (!actBtn) return;
            const act = actBtn.dataset.carAct;
            if (act === 'prev' || act === 'next') {
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/carousel/${act}`, 'POST', { count: Number(actBtn.dataset.count) || 1 });
                await fetchDisplays(true);
                refresh();
            } else if (act === 'pause') {
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/carousel/pause`, 'POST', {});
                await fetchDisplays(true);
                refresh();
            }
        };
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => el.removeEventListener('click', onClick);
        refresh();
    },
    onSocket(el, card, type) {
        if (['variable-displays', 'variable-displays-update', 'variables', 'variables-update'].includes(type)) {
            displaysCache = null;
            varsCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 2c. Escalating Countdown Controller Card
// ============================================================
function resolveCountdownLiveMs(t) {
    if (!t) return 0;
    const now = Date.now();
    if (t.state === 'running') {
        if (t.endsAt) return Math.max(0, Number(t.endsAt) - now);
        if (t.startedAt && t.startingRemainingMs !== undefined) {
            return Math.max(0, Number(t.startingRemainingMs) - Math.max(0, now - Number(t.startedAt)));
        }
    }
    return Math.max(0, Number(t.remainingMs) || 0);
}

function formatCountdownReadout(ms) {
    const totalSec = Math.ceil(Math.max(0, Number(ms) || 0) / 1000);
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = n => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function findActiveCountdownStage(stages, remSec) {
    if (!Array.isArray(stages) || !stages.length) return null;
    const ordered = [...stages].sort((a, b) => (Number(b.fromSeconds) || 0) - (Number(a.fromSeconds) || 0));
    for (let i = 0; i < ordered.length; i++) {
        if (remSec > (Number(ordered[i].toSeconds) || 0) || i === ordered.length - 1) return ordered[i];
    }
    return ordered[ordered.length - 1];
}

async function renderCountdownCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, timersRes] = await Promise.all([fetchDisplays(), fetchTimers()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'countdown');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Escalating Countdown display not found.</div>';
        return;
    }
    const cfg = display.countdown || {};
    const timersObj = timersRes?.timers && typeof timersRes.timers === 'object' ? timersRes.timers : {};
    const timersList = Object.values(timersObj).filter(Boolean);
    const selectedTimerId = el._opSelectedTimerId || cfg.timerId || '';
    const timer = selectedTimerId ? (timersObj[selectedTimerId] || timersList.find(t => t.id === selectedTimerId) || null) : null;
    el._opCountdownState = { display, timer };

    if (!timer) {
        el.innerHTML = `
            <div style="display:flex;flex-direction:column;gap:8px;">
                <div style="font-size:.82rem;color:var(--text-muted);">
                    ${cfg.timerId ? `Bound timer <code>${esc(cfg.timerId)}</code> was not found.` : 'No StreamPulse timer is bound to this countdown yet.'}
                </div>
                ${timersList.length ? `
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <select class="op-select" data-cd-pick-timer style="flex:1;min-width:160px;">
                            <option value="">Control a timer…</option>
                            ${timersList.map(t => `<option value="${esc(t.id)}">${esc(t.label || t.name || t.id)} (${esc(t.state || 'idle')})</option>`).join('')}
                        </select>
                    </div>
                ` : '<a class="op-btn sm" href="/timers-editor.html">Create a Timer</a>'}
                <div>
                    <a class="op-btn sm" href="/variable-displays.html?id=${encodeURIComponent(display.id)}">Edit in Display Library</a>
                </div>
            </div>`;
        return;
    }

    const ms = resolveCountdownLiveMs(timer);
    const remSec = ms / 1000;
    const running = timer.state === 'running';
    const stages = Array.isArray(cfg.stages) ? cfg.stages : [];
    const activeStage = findActiveCountdownStage(stages, remSec);
    const orderedStages = [...stages].sort((a, b) => (Number(b.fromSeconds) || 0) - (Number(a.fromSeconds) || 0));

    el.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <div style="min-width:0;">
                <div style="font-size:.82rem;font-weight:700;color:var(--text);">${esc(timer.label || timer.name || timer.id)}</div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:3px;">
                    <span class="op-pill ${running ? 'is-live' : ''}">${esc(timer.state || 'idle')}</span>
                    ${activeStage ? `<span class="op-pill" data-cd-stage-pill>${esc(activeStage.label || 'Stage')}</span>` : ''}
                </div>
            </div>
            <div class="op-timer-readout ${running ? 'is-running' : ''}" data-cd-live-readout style="font-size:1.55rem;font-weight:800;font-variant-numeric:tabular-nums;">${esc(formatCountdownReadout(ms))}</div>
        </div>
        <div class="op-btn-row" style="margin-bottom:8px;">
            <button type="button" class="op-btn sm ${running ? 'active' : 'primary'}" data-cd-timer-act="${running ? 'pause' : timer.state === 'completed' ? 'start' : 'resume'}" data-cd-timer-id="${esc(timer.id)}">
                ${running ? OP_ICONS.pause : OP_ICONS.play} ${running ? 'Pause' : timer.state === 'paused' ? 'Resume' : 'Start'}
            </button>
            <button type="button" class="op-btn sm" data-cd-timer-act="reset" data-cd-timer-id="${esc(timer.id)}">Reset</button>
            <button type="button" class="op-btn sm" data-cd-timer-act="subtract" data-cd-sec="60" data-cd-timer-id="${esc(timer.id)}">-1m</button>
            <button type="button" class="op-btn sm" data-cd-timer-act="subtract" data-cd-sec="10" data-cd-timer-id="${esc(timer.id)}">-10s</button>
            <button type="button" class="op-btn sm" data-cd-timer-act="add" data-cd-sec="10" data-cd-timer-id="${esc(timer.id)}">+10s</button>
            <button type="button" class="op-btn sm" data-cd-timer-act="add" data-cd-sec="60" data-cd-timer-id="${esc(timer.id)}">+1m</button>
        </div>
        ${orderedStages.length ? `
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                <span style="font-size:.72rem;color:var(--text-muted);font-weight:600;">Jump:</span>
                ${orderedStages.map(st => `
                    <button type="button" class="op-btn sm ${activeStage?.id === st.id ? 'active' : ''}" data-cd-timer-act="set" data-cd-sec="${Number(st.fromSeconds) || 0}" data-cd-timer-id="${esc(timer.id)}" title="Set timer to ${esc(formatCountdownReadout((Number(st.fromSeconds) || 0) * 1000))}">
                        ${esc(st.label || 'Stage')} (${esc(formatCountdownReadout((Number(st.fromSeconds) || 0) * 1000))})
                    </button>
                `).join('')}
            </div>
        ` : ''}`;
}

registerCardType({
    type: 'countdown-display',
    moduleId: 'displays',
    label: 'Escalating Countdown',
    description: 'Start, pause, reset, adjust time, or jump stages on a live Escalating Countdown.',
    iconSvg: OP_ICONS.timers || OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'countdown')
            .map(d => ({
                title: d.name,
                subtitle: d.countdown?.timerId ? `Timer: ${d.countdown.timerId}` : 'Escalating countdown',
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        let tickTimer = null;
        const syncTick = () => {
            const st = el._opCountdownState;
            const running = st?.timer?.state === 'running';
            if (running && !document.hidden) {
                if (!tickTimer) {
                    tickTimer = setInterval(() => {
                        if (document.hidden || !el._opCountdownState?.timer) return;
                        const ms = resolveCountdownLiveMs(el._opCountdownState.timer);
                        const readout = el.querySelector('[data-cd-live-readout]');
                        if (readout) readout.textContent = formatCountdownReadout(ms);
                        const stagePill = el.querySelector('[data-cd-stage-pill]');
                        const stage = findActiveCountdownStage(el._opCountdownState.display?.countdown?.stages, ms / 1000);
                        if (stagePill && stage) stagePill.textContent = stage.label || 'Stage';
                    }, 500);
                }
            } else if (tickTimer) {
                clearInterval(tickTimer);
                tickTimer = null;
            }
        };
        const refresh = () => renderCountdownCard(el, card).then(syncTick).catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            if (isEditLocked()) return;
            const btn = e.target.closest('[data-cd-timer-act]');
            if (!btn) return;
            const timerId = btn.dataset.cdTimerId;
            const action = btn.dataset.cdTimerAct;
            if (!timerId || !action) return;
            const payload = btn.dataset.cdSec !== undefined ? { seconds: Number(btn.dataset.cdSec) || 0 } : {};
            try {
                const { display, timer } = el._opCountdownState || {};
                if (display?.countdown?.timerId === timerId && timer?.kind === 'countdown') {
                    await postDisplayLive(display.id, action, payload);
                } else {
                    // A timer picked only for this card is not part of the saved display.
                    const control = { add: 'add_time', subtract: 'subtract_time', set: 'set_time' }[action] || action;
                    await api(`/api/timers/${encodeURIComponent(timerId)}/${control}`, 'POST', payload);
                }
                await fetchTimers(true);
                refresh();
            } catch (err) {
                toast(err.message || 'Timer action failed', 'error');
            }
        };
        const onChange = e => {
            const sel = e.target.closest('[data-cd-pick-timer]');
            if (!sel || !sel.value) return;
            el._opSelectedTimerId = sel.value;
            refresh();
        };
        el.addEventListener('click', onClick);
        el.addEventListener('change', onChange);
        const onVisibility = () => {
            if (document.hidden) {
                if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
            } else {
                syncTick();
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
            document.removeEventListener('visibilitychange', onVisibility);
            el.removeEventListener('click', onClick);
            el.removeEventListener('change', onChange);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (type === 'variable-displays' || type === 'variable-displays-update') {
            displaysCache = null;
            el._opRefresh?.();
        } else if (type === 'timers' || type === 'timer-update' || type === 'timers-update') {
            timersCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 2. Meter & Gauge Control Card
// ============================================================
async function renderMeterCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varRes] = await Promise.all([fetchDisplays(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'meter');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Meter display not found.</div>';
        return;
    }
    const rows = window.OverlayShared?.resolveMeterRows
        ? window.OverlayShared.resolveMeterRows(display, {}, { customVars: varRes.variables || [], variableSets: varRes.sets || [] })
        : [];
    if (!rows.length) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">No sources bound to this meter.</div>';
        return;
    }
    const readOnly = isEditLocked();
    el.innerHTML = `<div style="display:grid;gap:.55rem;">${rows.map(row => {
        const attrs = `data-mtr-row="${esc(row.kind === 'set-entry' ? row.entryId : row.variableName)}"`;
        return `<div style="display:grid;gap:.35rem;padding:.45rem .55rem;border:1px solid var(--border);border-radius:7px;background:var(--bg-inset);">
            <div class="op-panel-row"><strong style="font-size:.82rem;">${esc(row.label)}</strong><span class="op-pill" style="font-variant-numeric:tabular-nums;">${row.value} / ${row.cap} (${Math.round(row.pct)}%)</span></div>
            <div style="height:8px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;"><div style="height:100%;width:${row.pct}%;background:${esc(display.meter?.fillColor || '#22c55e')};transition:width .25s ease;"></div></div>
            ${readOnly ? '' : `<div class="op-btn-row">
                <button type="button" class="op-btn sm" data-mtr-act="step" data-delta="-10" ${attrs}>-10</button>
                <button type="button" class="op-btn sm" data-mtr-act="step" data-delta="-1" ${attrs}>-1</button>
                <button type="button" class="op-btn sm" data-mtr-act="step" data-delta="1" ${attrs}>+1</button>
                <button type="button" class="op-btn sm" data-mtr-act="step" data-delta="10" ${attrs}>+10</button>
                <button type="button" class="op-btn sm" data-mtr-act="full" ${attrs}>Full</button>
                <button type="button" class="op-btn sm" data-mtr-act="zero" ${attrs}>0</button>
            </div>`}
        </div>`;
    }).join('')}</div>`;
}

registerCardType({
    type: 'meter-display',
    moduleId: 'displays',
    label: 'Meter & Gauge Controls',
    description: 'Quick HP bar / meter controls (-10, -1, +1, +10, Full, 0) for a saved Meter display.',
    iconSvg: OP_ICONS.variables,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'meter')
            .map(d => ({ title: d.name, subtitle: `${d.meter?.style || 'bar'} meter`, defaultTitle: d.name, config: { displayId: d.id } }));
    },
    mount(el, card) {
        const refresh = () => renderMeterCard(el, card).catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            if (isEditLocked()) return;
            const btn = e.target.closest('[data-mtr-act]');
            if (!btn) return;
            const act = btn.dataset.mtrAct;
            try {
                await postDisplayLive(card.config?.displayId || '', act, {
                    row: btn.dataset.mtrRow,
                    ...(act === 'step' ? { delta: Number(btn.dataset.delta) || 1 } : {})
                });
                await fetchVars(true);
                refresh();
            } catch (err) { toast(err.message, 'error'); }
        };
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => el.removeEventListener('click', onClick);
        refresh();
    },
    onSocket(el, card, type) {
        if (['variables', 'variables-update', 'variable-displays', 'variable-displays-update'].includes(type)) {
            varsCache = null; displaysCache = null; el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 3. News Ticker Feed Card
// ============================================================
async function renderTickerCard(el, card) {
    const displayId = card.config?.displayId || '';
    const [dispRes, varRes] = await Promise.all([fetchDisplays(), fetchVars()]);
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'ticker');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved News Ticker not found.</div>';
        return;
    }
    const cfg = display.ticker || {};
    const items = window.OverlayShared?.resolveTickerItems
        ? window.OverlayShared.resolveTickerItems(display, {}, { customVars: varRes.variables || [], variableSets: varRes.sets || [] })
        : [];
    const readOnly = isEditLocked();
    const isList = cfg.sourceMode === 'list' && cfg.listVariable;
    el.innerHTML = `
        <div class="op-panel-row" style="margin-bottom:.35rem;">
            <span class="op-pill">${items.length} headlines</span>
            <span class="op-pill">${esc(cfg.badgeText || 'Ticker')}</span>
        </div>
        ${isList && !readOnly ? `<form class="op-inline-group" data-tkr-add="1" style="margin-bottom:.4rem;">
            <input type="text" class="op-cell-input" data-tkr-input placeholder="Add headline…" autocomplete="off">
            <button type="submit" class="op-btn sm primary">Add</button>
        </form>` : ''}
        <div style="display:grid;gap:.3rem;max-height:190px;overflow:auto;">
            ${items.map((it, idx) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:.4rem;padding:.25rem .45rem;border:1px solid var(--border);border-radius:5px;font-size:.78rem;">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.text)}</span>
                ${isList && !readOnly ? `<button type="button" class="op-icon-btn danger" data-tkr-del="${esc(it.text)}" data-tkr-idx="${idx}" title="Remove">&times;</button>` : ''}
            </div>`).join('') || '<div style="font-size:.78rem;color:var(--text-muted);">No headlines yet.</div>'}
        </div>`;
}

registerCardType({
    type: 'ticker-display',
    moduleId: 'displays',
    label: 'News Ticker Feed',
    description: 'View and quick-add live headlines for a saved News Ticker display.',
    iconSvg: OP_ICONS.variables,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'ticker')
            .map(d => ({ title: d.name, subtitle: d.ticker?.badgeText || 'News Ticker', defaultTitle: d.name, config: { displayId: d.id } }));
    },
    mount(el, card) {
        const refresh = () => renderTickerCard(el, card).catch(err => { el.textContent = err.message; });
        const onSubmit = async e => {
            const form = e.target.closest('[data-tkr-add]');
            if (!form || isEditLocked()) return;
            e.preventDefault();
            const input = form.querySelector('[data-tkr-input]');
            const line = (input?.value || '').trim();
            if (!line) return;
            try {
                await postDisplayLive(card.config?.displayId || '', 'add', { text: line });
                input.value = '';
                await fetchVars(true);
                refresh();
            } catch (err) { toast(err.message, 'error'); }
        };
        const onClick = async e => {
            const del = e.target.closest('[data-tkr-del]');
            if (!del || isEditLocked()) return;
            try {
                await postDisplayLive(card.config?.displayId || '', 'remove', { index: Number(del.dataset.tkrIdx), text: del.dataset.tkrDel });
            } catch (err) { toast(err.message, 'error'); }
            await fetchVars(true);
            refresh();
        };
        el.addEventListener('submit', onSubmit);
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => { el.removeEventListener('submit', onSubmit); el.removeEventListener('click', onClick); };
        refresh();
    },
    onSocket(el, card, type) {
        if (['variables', 'variables-update', 'variable-displays', 'variable-displays-update'].includes(type)) {
            varsCache = null; displaysCache = null; el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 4. Active Poll & Quick Poll Launcher Card
// ============================================================
function formatPollRemaining(poll) {
    if (!poll || poll.status !== 'ACTIVE' || !poll.duration || !poll.startedAt) return '';
    const startedMs = Date.parse(poll.startedAt);
    if (Number.isNaN(startedMs)) return '';
    const elapsed = Math.floor((Date.now() - startedMs) / 1000);
    const rem = Math.max(0, Number(poll.duration) - elapsed);
    const m = Math.floor(rem / 60);
    const s = rem % 60;
    return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`;
}

const POLL_COMPOSER_PREFS_KEY = 'streampulse:operator:pollComposerPrefs';

function loadPollComposerPrefs() {
    try {
        const saved = JSON.parse(localStorage.getItem(POLL_COMPOSER_PREFS_KEY) || '{}');
        return {
            numberVoting: saved.numberVoting !== false,
            keywordVoting: saved.keywordVoting !== false
        };
    } catch {
        return { numberVoting: true, keywordVoting: true };
    }
}

function savePollComposerPrefs(prefs) {
    try {
        localStorage.setItem(POLL_COMPOSER_PREFS_KEY, JSON.stringify({
            numberVoting: prefs.numberVoting !== false,
            keywordVoting: prefs.keywordVoting !== false
        }));
    } catch {}
}

function renderPollComposerHtml(presets, openByDefault) {
    const prefs = loadPollComposerPrefs();
    const presetChips = presets.length
        ? `<div style="display:grid;gap:.3rem;margin-bottom:.5rem;">
            <span style="font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted);">Quick Launch Preset</span>
            <div class="op-btn-row" style="flex-wrap:wrap;">
                ${presets.slice(0, 8).map((p, idx) => `<button type="button" class="op-btn sm" data-poll-launch-preset="${idx}" title="${esc(p.title || p.name || '')}">${esc(p.name || p.title || `Preset ${idx + 1}`)}</button>`).join('')}
            </div>
        </div>`
        : '';

    const formHtml = `
        ${presetChips}
        <form data-poll-create-form="1" style="display:grid;gap:.45rem;">
            <input type="text" class="op-cell-input" name="title" placeholder="Poll question (e.g. What should we play next?)" required autocomplete="off">
            <textarea class="op-cell-input" name="choices" rows="3" placeholder="Choices (one per line, 2–10 choices)" required style="resize:vertical;min-height:66px;font-family:inherit;"></textarea>
            <div class="op-panel-row" style="flex-wrap:wrap;gap:.4rem;">
                <div style="display:flex;align-items:center;gap:.55rem;flex-wrap:wrap;">
                    <label style="display:inline-flex;align-items:center;gap:.3rem;font-size:.75rem;color:var(--text-muted);">
                        Duration
                        <select name="duration" class="op-profile-select" style="min-width:86px;max-width:110px;">
                            <option value="60" selected>60s</option>
                            <option value="30">30s</option>
                            <option value="120">2 min</option>
                            <option value="300">5 min</option>
                            <option value="0">Manual</option>
                        </select>
                    </label>
                    <label style="display:inline-flex;align-items:center;gap:.3rem;font-size:.75rem;color:var(--text-muted);cursor:pointer;">
                        <input type="checkbox" name="blind">
                        <span>Blind</span>
                    </label>
                    <label style="display:inline-flex;align-items:center;gap:.3rem;font-size:.75rem;color:var(--text-muted);cursor:pointer;" title="Allow viewers to vote with bare numbers (1, 2, 3...) without typing !vote">
                        <input type="checkbox" name="numberVoting"${prefs.numberVoting ? ' checked' : ''}>
                        <span>Bare numbers (1–N)</span>
                    </label>
                    <label style="display:inline-flex;align-items:center;gap:.3rem;font-size:.75rem;color:var(--text-muted);cursor:pointer;" title="Allow viewers to vote by typing a choice title keyword in chat">
                        <input type="checkbox" name="keywordVoting"${prefs.keywordVoting ? ' checked' : ''}>
                        <span>Keywords</span>
                    </label>
                </div>
                <button type="submit" class="op-btn sm primary">Start Poll</button>
            </div>
        </form>`;

    if (openByDefault) {
        return `<div style="display:grid;gap:.35rem;padding:.55rem;border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);">
            <strong style="font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);">Start New Poll</strong>
            ${formHtml}
        </div>`;
    }
    return `<details style="margin-top:.55rem;padding:.45rem .55rem;border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);">
        <summary style="cursor:pointer;font-size:.76rem;font-weight:700;color:var(--text-muted);">Start Another Poll / Presets</summary>
        <div style="margin-top:.5rem;">${formHtml}</div>
    </details>`;
}

registerCardType({
    type: 'poll-quick',
    moduleId: 'polls',
    label: 'Active Poll Controls',
    description: 'Start new polls or saved presets, monitor live votes, extend timer, toggle voting/blind mode, End, or Cancel.',
    iconSvg: OP_ICONS.polls,
    isEnabled: status => status?.modules?.polls !== false,
    mount(el) {
        let latestPoll = null;
        let savedPresets = [];
        let pollTimer = null;

        const stopPollTimer = () => {
            if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        };

        const syncPollTimer = () => {
            if (!latestPoll || latestPoll.status !== 'ACTIVE' || !latestPoll.duration || !latestPoll.startedAt) {
                stopPollTimer();
                return;
            }
            if (!pollTimer) {
                pollTimer = setInterval(() => {
                    if (document.hidden) return;
                    const pill = el.querySelector('[data-poll-remaining]');
                    if (pill) pill.textContent = formatPollRemaining(latestPoll) || '0s';
                }, 500);
            }
        };

        const render = async () => {
            const [latestRes, presetsRes] = await Promise.all([
                api('/api/polls/latest').catch(() => ({ poll: null })),
                api('/api/polls/presets').catch(() => ({ presets: [] }))
            ]);
            latestPoll = latestRes?.poll || null;
            savedPresets = Array.isArray(presetsRes?.presets) ? presetsRes.presets : [];
            const poll = latestPoll;
            const choices = Array.isArray(poll?.choices) ? poll.choices : [];
            const isActive = poll?.status === 'ACTIVE';
            const total = Number(poll?.totalVotes) || choices.reduce((s, c) => s + (Number(c.votes) || 0), 0);
            const readOnly = isEditLocked();
            const remText = formatPollRemaining(poll);

            const pollView = poll && choices.length ? `
                <div style="display:grid;gap:.45rem;margin-bottom:${isActive ? '0' : '.6rem'};">
                    <div class="op-panel-row" style="flex-wrap:wrap;gap:.35rem;">
                        <strong style="font-size:.86rem;">${esc(poll.title || 'Poll')}</strong>
                        <div style="display:flex;gap:.3rem;align-items:center;flex-wrap:wrap;">
                            ${remText ? `<span class="op-pill is-live" data-poll-remaining="1" style="font-variant-numeric:tabular-nums;">${esc(remText)}</span>` : ''}
                            ${poll.blind ? '<span class="op-pill">Blind</span>' : ''}
                            ${poll.votingPaused ? '<span class="op-pill">Voting Paused</span>' : ''}
                            <span class="op-pill ${isActive ? 'is-live' : ''}">${isActive ? 'Live' : esc(poll.status || 'Ended')} · ${total}</span>
                        </div>
                    </div>
                    <div style="display:grid;gap:.35rem;">
                        ${choices.map((c, idx) => {
                            const votes = Number(c.votes) || 0;
                            const pct = c.percent !== undefined ? Math.round(Number(c.percent) || 0) : (total ? Math.round((votes / total) * 100) : 0);
                            return `<div style="font-size:.78rem;">
                                <div style="display:flex;justify-content:space-between;gap:.4rem;"><span><strong>${idx + 1}.</strong> ${esc(c.title || c.label || '')}</span><span style="font-variant-numeric:tabular-nums;">${votes} (${pct}%)</span></div>
                                <div style="height:6px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;margin-top:2px;"><div style="height:100%;width:${pct}%;background:var(--accent);transition:width .2s ease;"></div></div>
                            </div>`;
                        }).join('')}
                    </div>
                    ${readOnly || !isActive ? '' : `<div class="op-btn-row" style="flex-wrap:wrap;">
                        <button type="button" class="op-btn sm" data-poll-act="extend" data-seconds="30">+30s</button>
                        <button type="button" class="op-btn sm ${poll.votingPaused ? 'active' : ''}" data-poll-act="toggle-voting">${poll.votingPaused ? 'Resume Voting' : 'Pause Voting'}</button>
                        <button type="button" class="op-btn sm ${poll.blind ? 'active' : ''}" data-poll-act="toggle-blind">${poll.blind ? 'Show Results' : 'Blind Mode'}</button>
                        <button type="button" class="op-btn sm primary" data-poll-act="end">End Poll</button>
                        <button type="button" class="op-btn sm danger" data-poll-act="cancel">Cancel</button>
                    </div>`}
                </div>` : '<div style="font-size:.8rem;color:var(--text-muted);margin-bottom:.55rem;">No poll running right now. Launch one below or open <a href="/polls.html" style="color:var(--accent);">Polls Studio</a>.</div>';

            el.innerHTML = pollView + (readOnly ? '' : renderPollComposerHtml(savedPresets, !isActive));
            syncPollTimer();
        };

        const refresh = () => render().catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            if (isEditLocked()) return;
            const presetBtn = e.target.closest('[data-poll-launch-preset]');
            if (presetBtn) {
                const preset = savedPresets[Number(presetBtn.dataset.pollLaunchPreset)];
                if (!preset) return;
                try {
                    await api('/api/polls/create', 'POST', {
                        title: preset.title || preset.name,
                        choices: preset.choices || [],
                        duration: preset.duration ?? 60,
                        blind: Boolean(preset.blind),
                        numberVoting: preset.numberVoting !== false,
                        keywordVoting: preset.keywordVoting !== false,
                        allowVoteChange: Boolean(preset.allowVoteChange),
                        subMultiplier: Number(preset.subMultiplier) || 1,
                        celebration: preset.celebration
                    });
                    toast(`Started poll "${preset.title || preset.name}"`, 'success');
                    refresh();
                } catch (err) { toast(err.message, 'error'); }
                return;
            }
            const btn = e.target.closest('[data-poll-act]');
            if (!btn) return;
            const act = btn.dataset.pollAct;
            try {
                const payload = act === 'extend' ? { seconds: Number(btn.dataset.seconds) || 30 } : {};
                await api(`/api/polls/${act}`, 'POST', payload);
                refresh();
            } catch (err) { toast(err.message, 'error'); }
        };
        const onSubmit = async e => {
            const form = e.target.closest('[data-poll-create-form]');
            if (!form || isEditLocked()) return;
            e.preventDefault();
            const title = (form.elements.title?.value || '').trim();
            const rawChoices = String(form.elements.choices?.value || '')
                .split(/\r?\n/)
                .map(s => s.trim())
                .filter(Boolean);
            const choices = rawChoices.length >= 2
                ? rawChoices
                : String(form.elements.choices?.value || '').split(',').map(s => s.trim()).filter(Boolean);
            const duration = Number(form.elements.duration?.value) || 0;
            const blind = Boolean(form.elements.blind?.checked);
            const numberVoting = Boolean(form.elements.numberVoting?.checked);
            const keywordVoting = Boolean(form.elements.keywordVoting?.checked);
            savePollComposerPrefs({ numberVoting, keywordVoting });
            if (!title) { toast('Enter a poll question', 'error'); return; }
            if (choices.length < 2) { toast('Enter at least 2 poll choices (one per line)', 'error'); return; }
            try {
                await api('/api/polls/create', 'POST', { title, choices, duration, blind, numberVoting, keywordVoting });
                toast(`Started poll "${title}"`, 'success');
                refresh();
            } catch (err) { toast(err.message, 'error'); }
        };
        el.addEventListener('click', onClick);
        el.addEventListener('submit', onSubmit);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            stopPollTimer();
            el.removeEventListener('click', onClick);
            el.removeEventListener('submit', onSubmit);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (type === 'poll' || type === 'poll-update') el._opRefresh?.();
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 5. Trivia Quick Control Card (with Up-Next preview & live timer)
// ============================================================
registerCardType({
    type: 'trivia-quick',
    moduleId: 'trivia',
    label: 'Trivia Controls',
    description: 'Create quick on-demand Q&A or multiple-choice questions, preview up-next bank questions, and run Start/Prev/Next/Reveal/Clear/Reset.',
    iconSvg: OP_ICONS.trivia,
    isEnabled: status => status?.modules?.trivia !== false,
    mount(el) {
        let triviaTimer = null;
        let selectedStartIndex = 0;
        let activeEndsAt = 0;
        let activePhase = 'idle';
        let quickOpen = false;
        let quickAutoOpenedOnce = false;
        const draft = {
            mode: 'direct', // 'direct' | 'multi' | 'tf'
            question: '',
            answer: '',
            category: '',
            funfact: '',
            choices: ['', '', '', ''],
            correctIndex: 0,
            duration: 0,
            saveToBank: false
        };

        const stopTriviaTimer = () => {
            if (triviaTimer) { clearInterval(triviaTimer); triviaTimer = null; }
        };

        const syncTriviaTimer = () => {
            if (activePhase !== 'question' || !activeEndsAt) {
                stopTriviaTimer();
                return;
            }
            if (!triviaTimer) {
                triviaTimer = setInterval(() => {
                    if (document.hidden) return;
                    const pill = el.querySelector('[data-triv-timer]');
                    if (!pill) return;
                    const rem = Math.max(0, Math.ceil((activeEndsAt - Date.now()) / 1000));
                    pill.textContent = `${rem}s`;
                    pill.classList.toggle('is-live', rem > 0);
                }, 250);
            }
        };

        const syncDraftFromDom = () => {
            const qInput = el.querySelector('[data-triv-q="question"]');
            if (!qInput) return;
            draft.question = qInput.value;
            const catEl = el.querySelector('[data-triv-q="category"]');
            if (catEl) draft.category = catEl.value;
            const ansEl = el.querySelector('[data-triv-q="answer"]');
            if (ansEl) draft.answer = ansEl.value;
            const ffEl = el.querySelector('[data-triv-q="funfact"]');
            if (ffEl) draft.funfact = ffEl.value;
            const saveEl = el.querySelector('[data-triv-q="saveToBank"]');
            if (saveEl) draft.saveToBank = saveEl.checked;
            const choiceEls = el.querySelectorAll('[data-triv-q-choice]');
            if (choiceEls.length) {
                draft.choices = [...choiceEls].map(inp => inp.value);
            }
        };

        const renderQuickComposerHtml = () => {
            if (!quickOpen) return '';
            const choiceRows = draft.mode === 'multi'
                ? draft.choices.map((val, idx) => {
                    const letter = String.fromCharCode(65 + idx);
                    return `<div style="display:flex;align-items:center;gap:.35rem;">
                        <input type="radio" name="triv-quick-correct" value="${idx}" data-triv-q-correct="${idx}" ${draft.correctIndex === idx ? 'checked' : ''} title="Mark ${letter} as correct answer" style="accent-color:var(--accent);">
                        <span style="font-size:.75rem;font-weight:700;min-width:16px;color:var(--text-muted);">${letter}.</span>
                        <input type="text" class="op-cell-input" data-triv-q-choice="${idx}" value="${esc(val)}" placeholder="Choice ${letter}" style="flex:1;height:30px;">
                        ${draft.choices.length > 2 ? `<button type="button" class="op-btn sm" data-triv-q-rm-choice="${idx}" title="Remove choice">&times;</button>` : ''}
                    </div>`;
                }).join('')
                : '';

            return `
                <div data-triv-quick-panel="1" style="border:1px solid var(--border);border-radius:8px;background:var(--bg-inset);padding:.65rem;display:grid;gap:.5rem;">
                    <div class="op-panel-row" style="gap:.4rem;flex-wrap:wrap;">
                        <div class="op-filter-seg" role="group" aria-label="Quick question type">
                            <button type="button" class="op-filter-btn ${draft.mode === 'direct' ? 'active' : ''}" data-triv-q-mode="direct">Direct Q&amp;A</button>
                            <button type="button" class="op-filter-btn ${draft.mode === 'multi' ? 'active' : ''}" data-triv-q-mode="multi">Multiple Choice</button>
                            <button type="button" class="op-filter-btn ${draft.mode === 'tf' ? 'active' : ''}" data-triv-q-mode="tf">True / False</button>
                        </div>
                        <button type="button" class="op-btn sm" data-triv-quick-toggle="1" title="Close quick question composer">Close</button>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr minmax(120px, 160px);gap:.4rem;">
                        <input type="text" class="op-cell-input" data-triv-q="question" value="${esc(draft.question)}" placeholder="Type your question…" style="height:32px;">
                        <input type="text" class="op-cell-input" data-triv-q="category" value="${esc(draft.category)}" placeholder="Category (optional)" style="height:32px;">
                    </div>
                    ${draft.mode === 'direct' ? `
                        <input type="text" class="op-cell-input" data-triv-q="answer" value="${esc(draft.answer)}" placeholder="Answer (stays hidden on stream until you click Reveal)…" style="height:32px;">
                        <input type="text" class="op-cell-input" data-triv-q="funfact" value="${esc(draft.funfact)}" placeholder="Optional note / fun fact shown on Reveal…" style="height:30px;">
                    ` : draft.mode === 'tf' ? `
                        <div style="display:flex;gap:.5rem;align-items:center;font-size:.8rem;">
                            <span style="color:var(--text-muted);">Correct answer:</span>
                            <label style="display:inline-flex;align-items:center;gap:.3rem;cursor:pointer;"><input type="radio" name="triv-quick-correct" value="0" data-triv-q-correct="0" ${draft.correctIndex === 0 ? 'checked' : ''} style="accent-color:var(--accent);"> True</label>
                            <label style="display:inline-flex;align-items:center;gap:.3rem;cursor:pointer;"><input type="radio" name="triv-quick-correct" value="1" data-triv-q-correct="1" ${draft.correctIndex === 1 ? 'checked' : ''} style="accent-color:var(--accent);"> False</label>
                        </div>
                        <input type="text" class="op-cell-input" data-triv-q="funfact" value="${esc(draft.funfact)}" placeholder="Optional note / fun fact shown on Reveal…" style="height:30px;">
                    ` : `
                        <div style="display:grid;gap:.3rem;">${choiceRows}</div>
                        <div class="op-panel-row" style="gap:.4rem;flex-wrap:wrap;">
                            ${draft.choices.length < 6 ? '<button type="button" class="op-btn sm" data-triv-q-add-choice="1">+ Add Choice</button>' : '<span></span>'}
                            <span style="font-size:.72rem;color:var(--text-muted);">Select the radio button next to the correct answer.</span>
                        </div>
                        <input type="text" class="op-cell-input" data-triv-q="funfact" value="${esc(draft.funfact)}" placeholder="Optional note / fun fact shown on Reveal…" style="height:30px;">
                    `}
                    <div class="op-panel-row" style="gap:.4rem;flex-wrap:wrap;">
                        <div style="display:flex;align-items:center;gap:.3rem;flex-wrap:wrap;">
                            <span style="font-size:.74rem;color:var(--text-muted);">Timer:</span>
                            ${[0, 15, 20, 30, 60].map(sec => `<button type="button" class="op-btn sm ${draft.duration === sec ? 'active' : ''}" data-triv-q-dur="${sec}">${sec === 0 ? 'Manual' : `${sec}s`}</button>`).join('')}
                        </div>
                        ${draft.mode !== 'direct' ? `<label style="display:inline-flex;align-items:center;gap:.3rem;font-size:.76rem;color:var(--text-muted);cursor:pointer;"><input type="checkbox" data-triv-q="saveToBank" ${draft.saveToBank ? 'checked' : ''} style="accent-color:var(--accent);"> Save to bank</label>` : ''}
                    </div>
                    <div class="op-btn-row" style="justify-content:space-between;flex-wrap:wrap;">
                        <button type="button" class="op-btn sm primary" data-triv-q-launch="1">Go Live Now</button>
                        <button type="button" class="op-btn sm" data-triv-q-clear="1">Clear Form</button>
                    </div>
                </div>`;
        };

        const render = async ({ force = false } = {}) => {
            syncDraftFromDom();
            // Prefer full admin state (gives questions bank + endsAt + correctIndex), fall back to /api/trivia/status
            let data = await api('/api/trivia?includeAnswers=true').catch(() => null);
            if (!data || !data.status) {
                data = await api('/api/trivia/status');
            }
            const readOnly = isEditLocked();
            const stateLabel = data?.status || 'idle';
            activePhase = stateLabel;
            const questions = Array.isArray(data?.questions) ? data.questions : [];
            const totalQ = Number(data?.totalQuestions ?? questions.length) || 0;
            const curIdx = Number(data?.currentIndex);
            const activeQ = data?.activeQuestion || null;
            const defaultDur = data?.settings?.defaultDuration === 0 ? 0 : (Number(data?.settings?.defaultDuration) || 20);

            if (!quickAutoOpenedOnce && totalQ === 0 && !readOnly) {
                quickOpen = true;
                quickAutoOpenedOnce = true;
            }

            let upcomingIdx = 0;
            if (questions.length) {
                if (selectedStartIndex >= 0 && selectedStartIndex < questions.length) {
                    upcomingIdx = selectedStartIndex;
                } else {
                    const firstUnplayed = questions.findIndex(q => !q.done && !q.played);
                    upcomingIdx = firstUnplayed !== -1 ? firstUnplayed : 0;
                    selectedStartIndex = upcomingIdx;
                }
            }
            const upcomingQ = stateLabel === 'idle' && questions.length ? questions[upcomingIdx] : null;

            const isQuickLive = Boolean(activeQ?.isQuick && stateLabel !== 'idle');
            const isDirectLive = Boolean(activeQ?.isDirectAnswer && stateLabel !== 'idle');
            const qNum = stateLabel === 'idle'
                ? (upcomingQ ? upcomingIdx + 1 : 0)
                : (Number.isInteger(curIdx) && curIdx >= 0 ? curIdx + 1 : 1);
            const questionText = activeQ?.question || data?.activeQuestionText || upcomingQ?.question || '';
            const category = activeQ?.category || data?.activeCategory || upcomingQ?.category || '';
            const votes = Number(activeQ?.totalVotes ?? data?.totalVotes) || 0;

            const isUntimed = stateLabel === 'idle'
                ? (defaultDur === 0)
                : Boolean(activeQ?.untimed || (activeQ?.duration === 0 && !activeQ?.endsAt));
            const endsAtMs = !isUntimed && activeQ?.endsAt ? Number(activeQ.endsAt) : 0;
            const rawRem = !isUntimed ? (Number(activeQ?.remainingSeconds ?? data?.remainingSeconds) || 0) : 0;
            activeEndsAt = stateLabel === 'question' && !isUntimed
                ? (endsAtMs || (rawRem > 0 ? Date.now() + rawRem * 1000 : 0))
                : 0;
            const timerSeconds = isUntimed
                ? 0
                : (stateLabel === 'question'
                    ? (activeEndsAt ? Math.max(0, Math.ceil((activeEndsAt - Date.now()) / 1000)) : rawRem)
                    : (Number(activeQ?.duration || upcomingQ?.duration || defaultDur) || 0));

            const choices = Array.isArray(activeQ?.choices)
                ? activeQ.choices.map((c, idx) => ({
                    letter: isDirectLive ? '' : (c.letter || c.label || String.fromCharCode(65 + idx)),
                    text: c.text || '',
                    votes: Number(c.votes) || 0,
                    percent: c.percent !== undefined ? Math.round(Number(c.percent) || 0) : (votes ? Math.round(((Number(c.votes) || 0) / votes) * 100) : 0),
                    isCorrect: Boolean(c.isCorrect) || (activeQ.correctIndex !== null && activeQ.correctIndex !== undefined && Number(activeQ.correctIndex) === idx)
                }))
                : (upcomingQ && Array.isArray(upcomingQ.choices)
                    ? upcomingQ.choices.map((txt, idx) => ({
                        letter: String.fromCharCode(65 + idx),
                        text: typeof txt === 'string' ? txt : (txt?.text || ''),
                        votes: 0,
                        percent: 0,
                        isCorrect: upcomingQ.correctIndex !== undefined && Number(upcomingQ.correctIndex) === idx
                    }))
                    : []);

            const statusBadgeText = stateLabel === 'idle'
                ? (upcomingQ ? 'Up Next' : 'Idle')
                : stateLabel === 'question'
                    ? 'Live'
                    : 'Revealed';

            // Avoid clobbering actively typed inputs inside the quick composer during background WS ticks
            const activeEl = document.activeElement;
            const isTypingInQuick = !force
                && el.contains(activeEl)
                && ['INPUT', 'TEXTAREA'].includes(activeEl?.tagName)
                && Boolean(activeEl?.closest('[data-triv-quick-panel]'));
            if (isTypingInQuick) {
                syncTriviaTimer();
                return;
            }

            el.innerHTML = `
                <div style="display:grid;gap:.5rem;">
                    <div class="op-panel-row" style="flex-wrap:wrap;gap:.35rem;">
                        <div style="display:flex;gap:.3rem;align-items:center;flex-wrap:wrap;">
                            <span class="op-pill ${stateLabel === 'question' ? 'is-live' : (stateLabel === 'reveal' ? 'is-ok' : '')}">${esc(statusBadgeText)}</span>
                            ${isQuickLive ? `<span class="op-pill is-live">${isDirectLive ? 'Quick Q&amp;A' : 'Quick Question'}</span>` : (totalQ > 0 ? `<span class="op-pill">Q ${qNum || 1} / ${totalQ}</span>` : '')}
                            ${category ? `<span class="op-pill">${esc(category)}</span>` : ''}
                        </div>
                        <div style="display:flex;gap:.3rem;align-items:center;">
                            ${isUntimed ? `<span class="op-pill ${stateLabel === 'question' ? 'is-live' : ''}">Untimed</span>` : (timerSeconds > 0 ? `<span class="op-pill ${stateLabel === 'question' ? 'is-live' : ''}" data-triv-timer="1" style="font-family:monospace;font-weight:700;font-variant-numeric:tabular-nums;">${timerSeconds}s</span>` : '')}
                            ${stateLabel !== 'idle' && !isDirectLive ? `<span class="op-pill">${votes} vote${votes === 1 ? '' : 's'}</span>` : ''}
                            ${!readOnly ? `<button type="button" class="op-btn sm ${quickOpen ? 'active' : 'primary'}" data-triv-quick-toggle="1">${OP_ICONS.plus} Quick Q&amp;A</button>` : ''}
                        </div>
                    </div>
                    ${!readOnly ? renderQuickComposerHtml() : ''}
                    ${questions.length > 1 && !readOnly ? `<select class="op-profile-select" style="max-width:100%;width:100%;" data-triv-pick="1" aria-label="Select trivia question">
                        ${questions.map((q, idx) => `<option value="${idx}"${(stateLabel === 'idle' ? idx === upcomingIdx : idx === curIdx) ? ' selected' : ''}>Q${idx + 1}${q.done || q.played ? ' [Done]' : ''}: ${esc((q.question || '').slice(0, 72))}</option>`).join('')}
                    </select>` : ''}
                    <div style="font-size:.9rem;font-weight:600;line-height:1.35;">${questionText ? esc(questionText) : 'No active question. Use <strong>+ Quick Q&amp;A</strong> above or add a bank in <a href="/trivia.html" style="color:var(--accent);">Trivia Studio</a>.'}</div>
                    ${choices.length ? `<div style="display:grid;gap:.3rem;">
                        ${choices.map((c, idx) => {
                            const showCorrect = stateLabel === 'reveal' && c.isCorrect;
                            const showHintCorrect = stateLabel !== 'reveal' && c.isCorrect;
                            return `<div style="padding:.35rem .5rem;border:1px solid ${showCorrect ? 'rgba(34,197,94,.55)' : 'var(--border)'};border-radius:6px;background:${showCorrect ? 'rgba(34,197,94,.12)' : 'var(--bg-inset)'};font-size:.8rem;">
                                <div style="display:flex;justify-content:space-between;gap:.4rem;align-items:center;">
                                    <span>${c.letter ? `<strong>${esc(c.letter)}.</strong> ` : ''}${esc(c.text)}${showCorrect ? ` <span class="op-pill is-ok" style="margin-left:.25rem;font-size:.65rem;">${isDirectLive ? 'Answer Revealed' : 'Correct'}</span>` : (showHintCorrect ? ` <span class="op-pill" style="margin-left:.25rem;font-size:.63rem;opacity:.8;">${isDirectLive ? 'Answer (hidden on stream)' : 'Answer'}</span>` : '')}</span>
                                    <span style="display:inline-flex;align-items:center;gap:.35rem;">
                                        ${stateLabel !== 'idle' && !isDirectLive ? `<span style="font-variant-numeric:tabular-nums;color:var(--text-muted);">${c.votes} (${c.percent}%)</span>` : ''}
                                        ${stateLabel === 'question' && !isDirectLive && !readOnly ? `<button type="button" class="op-btn sm" data-triv-reveal-idx="${idx}" title="Reveal with ${esc(c.letter)} as correct">Reveal ${esc(c.letter)}</button>` : ''}
                                    </span>
                                </div>
                                ${stateLabel !== 'idle' && !isDirectLive ? `<div style="height:4px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:3px;"><div style="height:100%;width:${c.percent}%;background:${showCorrect ? '#22c55e' : 'var(--accent)'};"></div></div>` : ''}
                            </div>`;
                        }).join('')}
                    </div>` : ''}
                    ${stateLabel === 'reveal' && activeQ?.funfact ? `<div style="font-size:.76rem;color:var(--text-muted);padding:.35rem .5rem;border-left:3px solid var(--accent);background:var(--bg-inset);border-radius:4px;">${esc(activeQ.funfact)}</div>` : ''}
                    ${readOnly ? '' : `<div class="op-btn-row" style="flex-wrap:wrap;padding-top:.2rem;">
                        ${stateLabel === 'question' ? '<button type="button" class="op-btn sm primary" data-triv-act="question/reveal">Reveal Answer</button>' : ''}
                        ${stateLabel === 'idle' ? `<button type="button" class="op-btn sm primary" data-triv-start-idx="${upcomingIdx}" ${totalQ > 0 ? '' : 'disabled'}>Start Q${qNum || 1}</button>` : ''}
                        <button type="button" class="op-btn sm" data-triv-act="question/prev" ${totalQ > 0 ? '' : 'disabled'}>Prev</button>
                        <button type="button" class="op-btn sm" data-triv-act="question/next" ${totalQ > 0 ? '' : 'disabled'}>Next</button>
                        ${stateLabel !== 'question' ? '<button type="button" class="op-btn sm" data-triv-act="question/reveal" disabled>Reveal</button>' : ''}
                        <button type="button" class="op-btn sm" data-triv-act="question/clear" ${stateLabel !== 'idle' ? '' : 'disabled'}>Clear</button>
                        <button type="button" class="op-btn sm danger" data-triv-act="reset">Reset</button>
                    </div>`}
                </div>`;
            syncTriviaTimer();
        };

        const launchQuick = async () => {
            syncDraftFromDom();
            const question = draft.question.trim();
            if (!question) { toast('Enter a question first', 'error'); return; }
            const payload = {
                question,
                category: draft.category.trim(),
                funfact: draft.funfact.trim(),
                duration: draft.duration,
                saveToBank: draft.saveToBank
            };
            if (draft.mode === 'direct') {
                const answer = draft.answer.trim();
                if (!answer) { toast('Enter the answer to reveal', 'error'); return; }
                payload.isDirectAnswer = true;
                payload.answer = answer;
            } else if (draft.mode === 'tf') {
                payload.choices = ['True', 'False'];
                payload.correctIndex = draft.correctIndex === 1 ? 1 : 0;
            } else {
                const filled = draft.choices.map(s => s.trim());
                const nonEmpty = [];
                let mappedCorrect = 0;
                filled.forEach((txt, i) => {
                    if (!txt) return;
                    if (i === draft.correctIndex) mappedCorrect = nonEmpty.length;
                    nonEmpty.push(txt);
                });
                if (nonEmpty.length < 2) { toast('Enter at least 2 choices', 'error'); return; }
                payload.choices = nonEmpty;
                payload.correctIndex = mappedCorrect;
            }
            try {
                await api('/api/trivia/question/quick', 'POST', payload);
                quickOpen = false;
                toast('Quick question is now LIVE');
                refresh(true);
            } catch (err) {
                toast(err.message, 'error');
            }
        };

        const refresh = (force = false) => render({ force }).catch(err => { el.textContent = err.message; });
        const onClick = async e => {
            if (isEditLocked()) return;
            if (e.target.closest('[data-triv-quick-toggle]')) {
                syncDraftFromDom();
                quickOpen = !quickOpen;
                await render({ force: true });
                if (quickOpen) el.querySelector('[data-triv-q="question"]')?.focus();
                return;
            }
            const modeBtn = e.target.closest('[data-triv-q-mode]');
            if (modeBtn) {
                syncDraftFromDom();
                draft.mode = modeBtn.dataset.trivQMode;
                if (draft.mode === 'tf' && draft.correctIndex > 1) draft.correctIndex = 0;
                if (draft.mode === 'multi' && draft.choices.length < 2) draft.choices = ['', '', '', ''];
                await render({ force: true });
                return;
            }
            const durBtn = e.target.closest('[data-triv-q-dur]');
            if (durBtn) {
                syncDraftFromDom();
                draft.duration = Number(durBtn.dataset.trivQDur) || 0;
                await render({ force: true });
                return;
            }
            if (e.target.closest('[data-triv-q-add-choice]')) {
                syncDraftFromDom();
                if (draft.choices.length < 6) draft.choices.push('');
                await render({ force: true });
                return;
            }
            const rmChoice = e.target.closest('[data-triv-q-rm-choice]');
            if (rmChoice) {
                syncDraftFromDom();
                const idx = Number(rmChoice.dataset.trivQRmChoice);
                if (draft.choices.length > 2) {
                    draft.choices.splice(idx, 1);
                    if (draft.correctIndex >= draft.choices.length) draft.correctIndex = 0;
                }
                await render({ force: true });
                return;
            }
            if (e.target.closest('[data-triv-q-clear]')) {
                draft.question = '';
                draft.answer = '';
                draft.funfact = '';
                draft.choices = ['', '', '', ''];
                draft.correctIndex = 0;
                await render({ force: true });
                return;
            }
            if (e.target.closest('[data-triv-q-launch]')) {
                await launchQuick();
                return;
            }
            const revIdxBtn = e.target.closest('[data-triv-reveal-idx]');
            if (revIdxBtn) {
                try {
                    await api('/api/trivia/question/reveal', 'POST', { correctIndex: Number(revIdxBtn.dataset.trivRevealIdx) });
                    refresh();
                } catch (err) { toast(err.message, 'error'); }
                return;
            }
            const startBtn = e.target.closest('[data-triv-start-idx]');
            if (startBtn) {
                try {
                    await api('/api/trivia/question/start', 'POST', { index: Number(startBtn.dataset.trivStartIdx) || 0 });
                    refresh();
                } catch (err) { toast(err.message, 'error'); }
                return;
            }
            const btn = e.target.closest('[data-triv-act]');
            if (!btn) return;
            try {
                await api(`/api/trivia/${btn.dataset.trivAct}`, 'POST', {});
                refresh();
            } catch (err) { toast(err.message, 'error'); }
        };
        const onChange = async e => {
            if (isEditLocked()) return;
            const correctRadio = e.target.closest('[data-triv-q-correct]');
            if (correctRadio) {
                draft.correctIndex = Number(correctRadio.dataset.trivQCorrect) || 0;
                return;
            }
            const pick = e.target.closest('[data-triv-pick]');
            if (!pick) return;
            const idx = Number(pick.value) || 0;
            selectedStartIndex = idx;
            if (activePhase === 'idle') {
                refresh();
            } else {
                try {
                    await api('/api/trivia/question/start', 'POST', { index: idx });
                    refresh();
                } catch (err) { toast(err.message, 'error'); }
            }
        };
        const onKeyDown = e => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.target.closest('[data-triv-quick-panel]')) {
                e.preventDefault();
                launchQuick();
            }
        };
        el.addEventListener('click', onClick);
        el.addEventListener('change', onChange);
        el.addEventListener('keydown', onKeyDown);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            stopTriviaTimer();
            el.removeEventListener('click', onClick);
            el.removeEventListener('change', onChange);
            el.removeEventListener('keydown', onKeyDown);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (type === 'trivia' || type === 'trivia-update' || String(type || '').startsWith('trivia:')) {
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 6. Collapsible Mini-Monitor (zero idle cost when collapsed)
// ============================================================
registerCardType({
    type: 'live-monitor',
    moduleId: 'displays',
    label: 'Display Mini-Monitor',
    description: 'Collapsible live preview of any saved Display Library design (pauses completely when collapsed).',
    iconSvg: OP_ICONS.overlays,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || []).map(d => ({
            title: d.name,
            subtitle: `${d.kind || 'inventory'} display`,
            defaultTitle: `Monitor: ${d.name}`,
            config: { displayId: d.id }
        }));
    },
    mount(el, card) {
        const displayId = card.config?.displayId || '';
        const storageKey = `streampulse_op_monitor_open_${card.id}`;
        const savedOpen = localStorage.getItem(storageKey);
        let isOpen = savedOpen !== null ? savedOpen === '1' : Boolean(card.config?.autoOpen);

        const renderPreview = async () => {
            const stage = el.querySelector('[data-mon-stage]');
            if (!stage) return;
            if (!isOpen) {
                window.OverlayShared?.cleanupNode?.(stage);
                stage.replaceChildren();
                return;
            }
            const [dispRes, varRes, timersRes] = await Promise.all([fetchDisplays(), fetchVars(), fetchTimers().catch(() => ({ timers: {} }))]);
            const def = (dispRes.displays || []).find(d => d.id === displayId);
            if (!def) { stage.textContent = 'Display not found.'; return; }
            window.OverlayShared?.renderVariableDisplay?.(stage, {
                type: 'data-display',
                display: { displayId: def.id }
            }, {
                variableDisplays: [def],
                displayThemes: dispRes.themes || [],
                variableSets: varRes.sets || [],
                customVars: varRes.variables || [],
                bingoState: dispRes.bingoState || {},
                checklistState: dispRes.checklistState || {},
                carouselState: dispRes.carouselState || {},
                timers: timersRes?.timers || {}
            });
        };

        const draw = () => {
            el.innerHTML = `
                <div class="op-panel-row" style="margin-bottom:${isOpen ? '.45rem' : '0'};">
                    <span class="op-pill ${isOpen ? 'is-live' : ''}">${isOpen ? 'Live Monitor On' : 'Paused (Collapsed)'}</span>
                    <button type="button" class="op-btn sm" data-mon-toggle="1">${isOpen ? 'Collapse' : 'Show Live Preview'}</button>
                </div>
                <div data-mon-stage style="${isOpen ? 'width:100%;min-height:140px;max-height:260px;background:#090d16;border:1px solid var(--border);border-radius:7px;overflow:hidden;padding:6px;box-sizing:border-box;' : 'display:none;'}"></div>`;
            renderPreview().catch(() => {});
        };

        const onClick = e => {
            if (!e.target.closest('[data-mon-toggle]')) return;
            isOpen = !isOpen;
            try { localStorage.setItem(storageKey, isOpen ? '1' : '0'); } catch { /* ignore */ }
            draw();
        };
        el.addEventListener('click', onClick);
        el._opRefresh = () => { if (isOpen) renderPreview().catch(() => {}); };
        el._opCleanup = () => {
            el.removeEventListener('click', onClick);
            const stage = el.querySelector('[data-mon-stage]');
            if (stage) window.OverlayShared?.cleanupNode?.(stage);
        };
        draw();
    },
    onSocket(el, card, type) {
        if (['variables', 'variables-update', 'variable-displays', 'variable-displays-update', 'timers', 'timer-update', 'timers-update'].includes(type)) {
            displaysCache = null; varsCache = null; timersCache = null; el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 7. Speaker Badge Live Control Card (Display Library)
// ============================================================
async function renderSpeakerBadgeCard(el, card) {
    const displayId = card.config?.displayId || '';
    const dispRes = await fetchDisplays();
    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === 'speaker-badge');
    if (!display) {
        el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Saved Speaker Badge display not found.</div>';
        return;
    }
    const sb = display.speakerBadge || {};
    const prof = sb.profile || {};
    const aud = sb.audio || {};
    const vis = sb.visibility || {};
    const readOnly = isEditLocked();
    el.innerHTML = `
        <form class="op-sb-form" data-sb-form="1" style="display:grid;gap:.45rem;">
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4rem;">
                <label style="display:grid;gap:2px;font-size:.72rem;color:var(--text-muted);">Name
                    <input type="text" class="op-input" name="name" value="${esc(prof.name || '')}" ${readOnly ? 'disabled' : ''}>
                </label>
                <label style="display:grid;gap:2px;font-size:.72rem;color:var(--text-muted);">Handle / Role
                    <input type="text" class="op-input" name="handle" value="${esc(prof.handle || '')}" ${readOnly ? 'disabled' : ''}>
                </label>
                <label style="display:grid;gap:2px;font-size:.72rem;color:var(--text-muted);">Pronouns
                    <input type="text" class="op-input" name="pronouns" value="${esc(prof.pronouns || '')}" ${readOnly ? 'disabled' : ''}>
                </label>
                <label style="display:grid;gap:2px;font-size:.72rem;color:var(--text-muted);">OBS Audio Input
                    <input type="text" class="op-input" name="inputName" value="${esc(aud.inputName || 'Mic/Aux')}" ${readOnly ? 'disabled' : ''}>
                </label>
            </div>
            <div style="display:flex;gap:.35rem;flex-wrap:wrap;align-items:center;justify-content:space-between;">
                <div style="display:flex;gap:.3rem;flex-wrap:wrap;">
                    ${[['showAvatar', 'Avatar'], ['showHandle', 'Handle'], ['showPronouns', 'Pronouns'], ['showStatus', 'Status'], ['showEq', 'EQ']].map(([k, lbl]) => `
                        <button type="button" class="op-btn sm ${vis[k] ? 'primary' : ''}" data-sb-vis="${k}" data-sb-val="${vis[k] ? '0' : '1'}" ${readOnly ? 'disabled' : ''}>${lbl}</button>
                    `).join('')}
                </div>
                ${readOnly ? '' : '<button type="submit" class="op-btn sm primary">Update Live</button>'}
            </div>
        </form>`;
}

registerCardType({
    type: 'speaker-badge-display',
    moduleId: 'displays',
    label: 'Speaker Badge Control',
    description: 'Update Speaker Badge name, handle, pronouns, OBS audio source, and detail visibility live.',
    iconSvg: OP_ICONS.board,
    isEnabled: () => true,
    async getPickerItems() {
        const res = await fetchDisplays(true);
        return (res.displays || [])
            .filter(d => d.kind === 'speaker-badge')
            .map(d => ({
                title: d.name,
                subtitle: `${d.speakerBadge?.profile?.name || 'Host'} · ${d.speakerBadge?.audio?.inputName || 'Mic/Aux'}`,
                defaultTitle: d.name,
                config: { displayId: d.id }
            }));
    },
    mount(el, card) {
        const displayId = card.config?.displayId || '';
        const refresh = () => renderSpeakerBadgeCard(el, card).catch(err => { el.textContent = err.message; });
        const onSubmit = async e => {
            const form = e.target.closest('[data-sb-form]');
            if (!form || isEditLocked() || !displayId) return;
            e.preventDefault();
            const fd = new FormData(form);
            try {
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/speaker`, 'POST', {
                    name: String(fd.get('name') || ''),
                    handle: String(fd.get('handle') || ''),
                    pronouns: String(fd.get('pronouns') || ''),
                    inputName: String(fd.get('inputName') || '')
                });
                await fetchDisplays(true);
                refresh();
                toast('Updated Speaker Badge', 'success');
            } catch (err) {
                toast(err?.message || 'Failed to update Speaker Badge', 'error');
            }
        };
        const onClick = async e => {
            const btn = e.target.closest('[data-sb-vis]');
            if (!btn || isEditLocked() || !displayId) return;
            try {
                await api(`/api/variable-displays/${encodeURIComponent(displayId)}/speaker`, 'POST', {
                    [btn.dataset.sbVis]: btn.dataset.sbVal === '1'
                });
                await fetchDisplays(true);
                refresh();
            } catch (err) {
                toast(err?.message || 'Failed to toggle detail', 'error');
            }
        };
        el.addEventListener('submit', onSubmit);
        el.addEventListener('click', onClick);
        el._opRefresh = refresh;
        el._opCleanup = () => {
            el.removeEventListener('submit', onSubmit);
            el.removeEventListener('click', onClick);
        };
        refresh();
    },
    onSocket(el, card, type) {
        if (['variable-displays', 'variable-displays-update'].includes(type)) {
            displaysCache = null;
            el._opRefresh?.();
        }
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// 8. Credit Suite Live Transport Card
// ============================================================
registerCardType({
    type: 'credit-suite',
    moduleId: 'overlays',
    label: 'Graphics & Credits Transport',
    description: 'Control scrolling credits or Presentation slides, manual builds and captured on-air graphics.',
    iconSvg: OP_ICONS.overlays,
    isEnabled: status => status?.modules?.creditSuite === true,
    async getPickerItems() {
        try {
            const res = await fetch('/api/credit-suite').then(r => r.json());
            if (res.enabled === false) return [];
            return (res.projects || []).map(p => ({
                title: p.name,
                subtitle: `${(p.blocks || []).length} blocks`,
                defaultTitle: `Credits: ${p.name}`,
                config: { projectId: p.id }
            }));
        } catch {
            return [{ title: 'Active Graphics & Credits Project', subtitle: 'Uses active project', defaultTitle: 'Graphics & Credits', config: { projectId: '' } }];
        }
    },
    mount(el, card) {
        const projectId = card.config?.projectId || '';
        const viewStates = new Map();
        let projectCatalog = null, drawVersion = 0, destroyed = false, renderedHtml = '', liveStatus = null, clockTimer = 0;
        const cardElement = el.closest('.op-board-card');
        const formatCreditsClock = (st, now = Date.now()) => {
            const dur = Math.max(0, Number(st.durationSec) || 0);
            const rate = Number(st.speedRate) || 1;
            const delta = st.playing ? Math.max(0, (now - (st.capturedAt || now)) / 1000) * rate : 0;
            const raw = Math.max(0, (Number(st.timeSec) || 0) + delta);
            const cur = dur > 0 ? Math.min(dur, raw) : raw;
            return { text: `${Math.floor(cur)}s / ${Math.round(dur)}s`, ended: st.playing && dur > 0 && cur >= dur };
        };
        const updateClock = () => {
            clearTimeout(clockTimer); clockTimer = 0;
            const node = el.querySelector('[data-cs-clock]');
            if (destroyed || !node || !liveStatus || document.hidden || cardElement?.classList.contains('is-collapsed')) return;
            if (liveStatus.mode === 'credits') {
                const { text, ended } = formatCreditsClock(liveStatus);
                if (node.textContent !== text) node.textContent = text;
                if (ended) {
                    liveStatus = { ...liveStatus, playing: false, timeSec: liveStatus.durationSec };
                    void draw();
                    return;
                }
                if (liveStatus.playing) clockTimer = setTimeout(updateClock, 250);
                return;
            }
            const text = creditPresentationClock(liveStatus);
            if (node.textContent !== text) node.textContent = text;
            if (liveStatus.playing) clockTimer = setTimeout(updateClock, 1000);
        };
        const observer = cardElement ? new MutationObserver(updateClock) : null;
        observer?.observe(cardElement, { attributes: true, attributeFilter: ['class'] });
        document.addEventListener('visibilitychange', updateClock);
        const uiKey = id => `streampulse:operator:credit-presentation:${card.id}:${id}`;
        const getUi = id => {
            if (!viewStates.has(id)) {
                let saved = {};
                try { saved = JSON.parse(localStorage.getItem(uiKey(id)) || '{}') || {}; } catch {}
                viewStates.set(id, saved);
            }
            return viewStates.get(id);
        };
        const captureUi = () => {
            const id = el.querySelector('[data-cs-project-id]')?.dataset.csProjectId;
            if (!id) return null;
            const ui = getUi(id), focus = captureCreditPresentationUi(el, ui);
            try {
                localStorage.setItem(uiKey(id), JSON.stringify({
                    'cue-choice': ui['cue-choice'], moreOpen: ui.moreOpen, layersOpen: ui.layersOpen,
                    openLayers: ui.openLayers, 'layer-placement': ui['layer-placement'], 'layer-background': ui['layer-background'],
                    'layer-bed': ui['layer-bed']
                }));
            } catch {}
            return focus;
        };
        const draw = async () => {
            const version = ++drawVersion;
            try {
                const status = await api('/api/credit-suite/status');
                if (destroyed || version !== drawVersion) return;
                if (status.enabled === false) {
                    liveStatus = null; updateClock();
                    renderedHtml = '';
                    el.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Graphics &amp; Credits Studio is disabled in System Config.</div>';
                    return;
                }
                if (!projectCatalog) {
                    const catalog = await api('/api/credit-suite');
                    if (destroyed || version !== drawVersion) return;
                    projectCatalog = catalog;
                }
                const project = projectCatalog.projects?.find(project => project.id === (projectId || status.projectId || projectCatalog.activeProjectId));
                if (project?.mode === 'presentation') {
                    const layers = await api('/api/credit-suite/cues/layers');
                    if (destroyed || version !== drawVersion) return;
                    const oldId = el.querySelector('[data-cs-project-id]')?.dataset.csProjectId;
                    const focus = captureUi();
                    const ui = getUi(project.id);
                    const html = creditPresentationControls(project, status, isEditLocked(), layers.layers || [], ui['cue-choice']);
                    if (renderedHtml !== html) {
                        el.innerHTML = html;
                        renderedHtml = html;
                        restoreCreditPresentationUi(el, ui, oldId === project.id ? focus : null);
                        ui['cue-choice'] = el.querySelector('[data-cs-cue-choice]')?.value || '';
                    }
                    liveStatus = status.mode === 'presentation' && status.projectId === project.id && status.cueId ? status : null;
                    updateClock();
                    return;
                }
                captureUi();
                renderedHtml = '';
                const markers = Array.isArray(status.markers) ? status.markers : [];
                const isPlaying = Boolean(status.playing);
                const readOnly = isEditLocked();
                liveStatus = {
                    mode: 'credits',
                    playing: isPlaying,
                    timeSec: Number(status.timeSec) || 0,
                    durationSec: Number(status.durationSec) || 0,
                    speedRate: Number(status.speedRate) || 1,
                    capturedAt: Date.now()
                };
                el.innerHTML = `
                    <div class="op-panel-row" style="margin-bottom:.45rem;">
                        <span class="op-pill ${isPlaying ? 'is-live' : ''}">${isPlaying ? 'Rolling' : 'Paused'}</span>
                        <span data-cs-clock style="font-size:11px;color:var(--text-muted);font-variant-numeric:tabular-nums;">${formatCreditsClock(liveStatus).text}</span>
                    </div>
                    <div style="display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:${markers.length ? '.45rem' : '0'};">
                        <button type="button" class="op-btn sm primary" data-cs-act="${isPlaying ? 'pause' : 'play'}" ${readOnly ? 'disabled' : ''}>${isPlaying ? 'Pause' : 'Play'}</button>
                        <button type="button" class="op-btn sm" data-cs-act="restart" ${readOnly ? 'disabled' : ''}>Restart</button>
                        <button type="button" class="op-btn sm" data-cs-act="stop" ${readOnly ? 'disabled' : ''}>Stop</button>
                        <a class="op-btn sm" href="/tools/credit-suite.html" style="text-decoration:none;">Studio</a>
                    </div>
                    ${markers.length ? `<div style="display:flex;gap:.3rem;flex-wrap:wrap;">${markers.map(m => `<button type="button" class="op-btn sm" data-cs-jump="${esc(m.name || '')}" ${readOnly ? 'disabled' : ''}>${esc(m.name || '')}</button>`).join('')}</div>` : ''}
                `;
                updateClock();
            } catch {
                if (destroyed || version !== drawVersion) return;
                liveStatus = null; updateClock();
                renderedHtml = '';
                el.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Graphics &amp; Credits Studio unavailable.</div>';
            }
        };
        const onClick = async e => {
            if (isEditLocked()) return;
            const layerButton = e.target.closest('[data-cs-layer-action]');
            if (layerButton) {
                try {
                    const action = layerButton.dataset.csLayerAction;
                    const layer = layerButton.dataset.csLayerId || el.querySelector('[data-cs-layer-name]')?.value.trim();
                    if (action !== 'clear-all' && !layer) throw new Error('Enter a layer name.');
                    await api(`/api/credit-suite/cues/layers/${action}`, 'POST', {
                        layer, ...(action === 'take' ? { projectId: el.querySelector('[data-cs-project-id]')?.dataset.csProjectId } : {}),
                        cueId: el.querySelector('[data-cs-cue-choice]')?.value,
                        placement: layerButton.dataset.csLayerPosition || el.querySelector('[data-cs-layer-placement]')?.value,
                        background: el.querySelector('[data-cs-layer-background]')?.value,
                        includeBed: el.querySelector('[data-cs-layer-bed]')?.checked
                    });
                    draw();
                } catch (error) { toast(error.message, 'error'); draw(); }
                return;
            }
            const cueButton = e.target.closest('[data-cs-cue]');
            if (cueButton) {
                try {
                    const action = cueButton.dataset.csCue;
                    const targetProjectId = el.querySelector('[data-cs-project-id]')?.dataset.csProjectId;
                    const response = await fetch(`/api/credit-suite/cues/${cueButton.dataset.csCue}`, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ projectId: targetProjectId, ...(action === 'take'
                            ? { cueId: el.querySelector('[data-cs-cue-choice]')?.value }
                            : { requireLive: true }) })
                    });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error || 'Presentation command failed');
                    draw();
                } catch (error) { toast(error.message, 'error'); draw(); }
                return;
            }
            const actBtn = e.target.closest('[data-cs-act]');
            if (actBtn) {
                try {
                    await api(`/api/credit-suite/${encodeURIComponent(actBtn.dataset.csAct)}`, 'POST', { projectId });
                } catch (error) { toast(error.message, 'error'); }
                draw();
                return;
            }
            const jumpBtn = e.target.closest('[data-cs-jump]');
            if (jumpBtn) {
                try {
                    await api('/api/credit-suite/jump', 'POST', { projectId, marker: jumpBtn.dataset.csJump });
                } catch (error) { toast(error.message, 'error'); }
                draw();
            }
        };
        el.addEventListener('click', onClick);
        el.addEventListener('input', captureUi);
        el.addEventListener('change', captureUi);
        el.addEventListener('toggle', captureUi, true);
        el._opRefresh = type => { if (type === 'credit-suite-update') projectCatalog = null; return draw(); };
        el._opCleanup = () => {
            destroyed = true; drawVersion++;
            clearTimeout(clockTimer);
            observer?.disconnect();
            document.removeEventListener('visibilitychange', updateClock);
            el.removeEventListener('click', onClick);
            el.removeEventListener('input', captureUi);
            el.removeEventListener('change', captureUi);
            el.removeEventListener('toggle', captureUi, true);
        };
        draw();
    },
    onSocket(el, card, type) {
        if (type === 'credit-suite-update' || type === 'credit-suite-transport') el._opRefresh?.(type);
    },
    unmount(el) { el._opCleanup?.(); }
});

// ============================================================
// Top-Level Operator Domain Tabs for Displays, Versus, Polls, Trivia & Runbook
// ============================================================

function registerCardBackedDomain({ id, label, iconSvg, order, cardType, studioHref, studioLabel, description, isEnabled = () => true, getCardId = () => `domain-${id}` }) {
    let mountedBody = null;
    let mountedCard = null;
    let mountedDef = null;

    registerOperatorModule({
        id,
        label,
        iconSvg,
        order,
        isEnabled,
        async mount(container, ctx) {
            if (mountedDef && mountedBody) {
                try { mountedDef.unmount?.(mountedBody); } catch { /* ignore */ }
            }
            mountedDef = getCardType(cardType);
            mountedCard = { id: getCardId(ctx), type: cardType, title: label, config: {} };
            container.innerHTML = `
                <div class="op-domain-stack">
                    <section class="op-toolbar" aria-label="${esc(label)} controls">
                        <div class="op-toolbar-left">
                            <span style="display:inline-flex;align-items:center;gap:.45rem;font-weight:700;font-size:.9rem;">${iconSvg} ${esc(label)}</span>
                            <span style="font-size:.78rem;color:var(--text-muted);">${esc(description || '')}</span>
                        </div>
                        <div class="op-toolbar-right">
                            ${studioHref ? `<a class="op-btn sm" href="${esc(studioHref)}">${esc(studioLabel || `Open ${label}`)}</a>` : ''}
                        </div>
                    </section>
                    <section class="op-panel" style="max-width:780px;">
                        <div class="op-panel-body" data-domain-card-host="1"></div>
                    </section>
                </div>`;
            mountedBody = container.querySelector('[data-domain-card-host]');
            if (mountedDef && mountedBody) {
                await mountedDef.mount(mountedBody, mountedCard, ctx);
            }
        },
        unmount() {
            if (mountedDef && mountedBody) {
                try { mountedDef.unmount?.(mountedBody); } catch { /* ignore */ }
            }
            mountedBody = null;
            mountedCard = null;
            mountedDef = null;
        },
        onSocket(type, payload) {
            if (mountedDef && mountedBody && mountedCard) {
                mountedDef.onSocket?.(mountedBody, mountedCard, type, payload);
            }
        }
    });
}

registerCardBackedDomain({
    id: 'polls',
    label: 'Polls',
    iconSvg: OP_ICONS.polls,
    order: 65,
    cardType: 'poll-quick',
    studioHref: '/polls.html',
    studioLabel: 'Open Poll Manager',
    description: 'Start, close, and monitor live polls.',
    isEnabled: status => status?.modules?.polls !== false
});

registerCardBackedDomain({
    id: 'trivia',
    label: 'Trivia',
    iconSvg: OP_ICONS.trivia,
    order: 70,
    cardType: 'trivia-quick',
    studioHref: '/trivia.html',
    studioLabel: 'Open Trivia Studio',
    description: 'Advance questions, reveal answers, and control live trivia rounds.',
    isEnabled: status => status?.modules?.trivia !== false
});

// ============================================================
// 9. Ontime Schedule Sync Card
// ============================================================
registerCardType({
    type: 'ontime-sync',
    moduleId: 'variables',
    label: 'Ontime Schedule Sync',
    description: 'Monitor Now & Up Next cues, toggle automatic Variable Set role sync, re-sync active cue, or push Twitch category.',
    iconSvg: OP_ICONS.timers,
    isEnabled: status => status?.modules?.ontime === true,
    getPickerItems() {
        return [{ title: 'Ontime Schedule Sync', subtitle: 'Now/Next rundown, Auto-Sync & Twitch push', defaultTitle: 'Ontime Schedule', config: {} }];
    },
    mount(el) {
        const draw = async () => {
            try {
                const st = await api('/api/ontime/status');
                if (!st?.enabled) {
                    el.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Ontime integration is disabled in System Config.</div>';
                    return;
                }
                const readOnly = isEditLocked();
                const cur = st.current;
                const next = st.next;
                el.innerHTML = `
                    <div style="display:grid;gap:.5rem;">
                        <div class="op-panel-row" style="flex-wrap:wrap;gap:.35rem;">
                            <span class="op-pill ${st.connected ? 'is-live' : ''}">${st.connected ? 'Connected' : 'Disconnected'}</span>
                            <span class="op-pill">${st.countdownActive ? 'Live Clock' : 'Frozen'}</span>
                            ${st.warningCount > 0 ? `<span class="op-pill">${st.warningCount} warning${st.warningCount === 1 ? '' : 's'}</span>` : ''}
                        </div>
                        <div style="display:grid;gap:.2rem;padding:.45rem .55rem;border:1px solid var(--border);border-radius:7px;background:var(--bg-inset);">
                            <span style="font-size:.66rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);">${cur?.isUpNext ? 'Up Next (Break)' : 'Current Cue'}</span>
                            <strong style="font-size:.86rem;">${esc(cur?.title || 'No active cue')}</strong>
                            ${next ? `<span style="font-size:.74rem;color:var(--text-muted);">Next: ${esc(next.title)}${next.inText ? ` (${esc(next.inText)})` : ''}</span>` : ''}
                        </div>
                        <div class="op-btn-row" style="flex-wrap:wrap;">
                            <button type="button" class="op-btn sm ${st.autoAssignEnabled ? 'primary' : ''}" data-op-ot="auto" ${readOnly ? 'disabled' : ''}>Auto-Sync: ${st.autoAssignEnabled ? 'ON' : 'OFF'}</button>
                            <button type="button" class="op-btn sm" data-op-ot="resync" ${readOnly ? 'disabled' : ''}>Re-Sync</button>
                            <button type="button" class="op-btn sm" data-op-ot="twitch" ${readOnly ? 'disabled' : ''}>Push Twitch</button>
                            <a class="op-btn sm" href="/tools/ontime.html" target="_blank" rel="noopener" style="text-decoration:none;">Studio</a>
                        </div>
                    </div>
                `;
            } catch (err) {
                el.innerHTML = `<div style="font-size:12px;color:#f87171;">${esc(err.message)}</div>`;
            }
        };
        const onClick = async e => {
            const btn = e.target.closest('[data-op-ot]');
            if (!btn || isEditLocked()) return;
            const act = btn.dataset.opOt;
            try {
                if (act === 'auto') {
                    await api('/api/ontime/auto-assign', 'POST', { enabled: 'toggle' });
                    toast('Toggled Ontime Auto-Sync', 'success');
                } else if (act === 'resync') {
                    await api('/api/ontime/resync', 'POST', {});
                    toast('Re-synced active cue', 'success');
                } else if (act === 'twitch') {
                    const res = await api('/api/twitch/category-mappings/apply', 'POST', {});
                    if (res?.ok) toast(`Updated Twitch: ${res.categoryName || res.title || 'ok'}`, 'success');
                    else toast(res?.error || 'Twitch update failed', 'error');
                }
                await draw();
            } catch (err) {
                toast(err.message, 'error');
            }
        };
        el.addEventListener('click', onClick);
        el._opOtCleanup = () => el.removeEventListener('click', onClick);
        el._opOtDraw = draw;
        draw();
    },
    unmount(el) {
        if (typeof el._opOtCleanup === 'function') el._opOtCleanup();
        delete el._opOtCleanup;
        delete el._opOtDraw;
    },
    onSocket(el, _card, type) {
        if (['ontime-update', 'schedule-feed-update'].includes(type)) {
            el._opOtDraw?.();
        }
    }
});
