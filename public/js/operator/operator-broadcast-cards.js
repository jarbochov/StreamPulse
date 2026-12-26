'use strict';

import { api, esc, toast } from '../shared/client-core.js';
import { OP_ICONS } from './operator-icons.js';
import { registerCardType } from './operator-registry.js';
import { isEditLocked } from './operator-state.js';
import { fetchDisplaysCatalog } from './operator-live-cards.js';

let varsCache = null;
let scheduleCache = null;
let scheduleCacheAt = 0;

async function fetchVars(force = false) {
    if (varsCache && !force) return varsCache;
    varsCache = await api('/api/variables').catch(() => ({ variables: [], sets: [] }));
    return varsCache;
}

async function fetchScheduleBundle(force = false) {
    if (scheduleCache && !force && (Date.now() - scheduleCacheAt) < 1500) return scheduleCache;
    const [feedRes, ontimeRes] = await Promise.all([
        api('/api/schedule/feed').catch(() => ({ schedule: null })),
        api('/api/ontime/status').catch(() => ({ enabled: false }))
    ]);
    scheduleCache = { schedule: feedRes?.schedule || null, ontime: ontimeRes || { enabled: false } };
    scheduleCacheAt = Date.now();
    return scheduleCache;
}

async function fireLive(displayId, action, payload = {}) {
    await api(`/api/variable-displays/${encodeURIComponent(displayId)}/live/${encodeURIComponent(action)}`, 'POST', payload);
    await fetchDisplaysCatalog(true);
}

function registerSimpleBroadcastCard({ type, kind, label, description, renderBody, handleClick, handleSubmit, handleChange }) {
    registerCardType({
        type,
        moduleId: 'displays',
        label,
        description,
        iconSvg: OP_ICONS.board,
        isEnabled: () => true,
        async getPickerItems() {
            const res = await fetchDisplaysCatalog(true);
            return (res.displays || [])
                .filter(d => d.kind === kind)
                .map(d => ({
                    title: d.name,
                    subtitle: label,
                    defaultTitle: d.name,
                    config: { displayId: d.id }
                }));
        },
        mount(el, card) {
            const displayId = card.config?.displayId || '';
            const refresh = async () => {
                try {
                    const [dispRes, varsRes] = await Promise.all([fetchDisplaysCatalog(), fetchVars()]);
                    const display = (dispRes.displays || []).find(d => d.id === displayId && d.kind === kind);
                    if (!display) {
                        el.innerHTML = `<div style="color:var(--text-muted);font-size:.8rem;">Saved ${esc(label)} display not found.</div>`;
                        return;
                    }
                    const scheduleSource = (kind === 'timeline' && ['schedule', 'ontime'].includes(display.timeline?.sourceMode))
                        || (kind === 'lower-third' && display.lowerThird?.sourceMode === 'schedule')
                        || (kind === 'quote-card' && display.quoteCard?.sourceMode === 'schedule');
                    const extra = scheduleSource
                        ? await fetchScheduleBundle()
                        : {};
                    const needsOntime = (kind === 'timeline' && display.timeline?.sourceMode === 'ontime')
                        || (kind === 'lower-third' && display.lowerThird?.sourceMode === 'schedule')
                        || (kind === 'quote-card' && display.quoteCard?.sourceMode === 'schedule');
                    if (needsOntime && !extra.ontime?.enabled) {
                        el.innerHTML = '<p style="color:var(--text-muted);font-size:.8rem;">Ontime is disabled. This saved display will resume when Ontime is enabled.</p>';
                        return;
                    }
                    if ((kind === 'lower-third' && display.lowerThird?.sourceMode === 'schedule') || (kind === 'quote-card' && display.quoteCard?.sourceMode === 'schedule')) {
                        extra.rundown = (await api('/api/ontime/rundown')).rundown;
                    }
                    const live = dispRes.broadcastState?.[displayId] || {};
                    renderBody(el, { display, live, sets: varsRes.sets || [], vars: varsRes.variables || [], ...extra, readOnly: isEditLocked() });
                } catch (err) {
                    el.textContent = err?.message || 'Error loading display';
                }
            };
            const onClick = async e => {
                if (isEditLocked() || !displayId || !handleClick) return;
                try {
                    const changed = await handleClick(e, { displayId, el });
                    if (changed) refresh();
                } catch (err) {
                    toast(err?.message || 'Action failed', 'error');
                }
            };
            const onSubmit = async e => {
                if (isEditLocked() || !displayId || !handleSubmit) return;
                try {
                    const changed = await handleSubmit(e, { displayId, el });
                    if (changed) refresh();
                } catch (err) {
                    toast(err?.message || 'Action failed', 'error');
                }
            };
            const onChange = async e => {
                if (isEditLocked() || !displayId || !handleChange) return;
                try {
                    const changed = await handleChange(e, { displayId, el });
                    if (changed) refresh();
                } catch (err) {
                    toast(err?.message || 'Action failed', 'error');
                }
            };
            el.addEventListener('click', onClick);
            el.addEventListener('submit', onSubmit);
            el.addEventListener('change', onChange);
            el._opRefresh = refresh;
            el._opCleanup = () => {
                el.removeEventListener('click', onClick);
                el.removeEventListener('submit', onSubmit);
                el.removeEventListener('change', onChange);
            };
            refresh();
        },
        onSocket(el, card, msgType) {
            if (['variable-displays', 'variable-displays-update', 'variables', 'variables-update', 'schedule-feed-update', 'schedule-rundown-update', 'ontime-update'].includes(msgType)) {
                varsCache = null;
                scheduleCache = null;
                el._opRefresh?.();
            }
        },
        unmount(el) { el._opCleanup?.(); }
    });
}

// 1. LOWER-THIRD / CHYRON
registerSimpleBroadcastCard({
    type: 'lower-third-display',
    kind: 'lower-third',
    label: 'Lower-Third / Chyron',
    description: 'Show, hide, cycle cues, or fire an ad-hoc lower-third headline live.',
    renderBody(el, { display, live, readOnly, rundown, schedule, sets }) {
        const cfg = display.lowerThird || {};
        const shared = window.OverlayShared;
        const cues = cfg.sourceMode === 'schedule'
            ? shared.scheduleRows(rundown, schedule, cfg.scheduleRange, cfg.scheduleIncludeBreaks).map(row => ({
                headline: shared.scheduleFieldValue(row, cfg.scheduleHeadlineField, rundown, sets),
                kicker: shared.scheduleFieldValue(row, cfg.scheduleKickerField, rundown, sets)
            })) : (cfg.cues || []);
        const visible = live.visible !== false;
        const idx = Number(live.index) || 0;
        const dis = readOnly ? 'disabled' : '';
        el.innerHTML = `
            <div style="display:grid;gap:.5rem;">
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;align-items:center;">
                    <button type="button" class="op-btn sm ${visible ? 'primary' : ''}" data-lt-act="toggle" ${dis}>${visible ? 'On Air (Hide)' : 'Off Air (Show)'}</button>
                    <button type="button" class="op-btn sm" data-lt-act="prev" ${dis}>Prev</button>
                    <button type="button" class="op-btn sm" data-lt-act="next" ${dis}>Next</button>
                </div>
                <div style="display:grid;gap:.3rem;">
                    ${cues.map((c, i) => `
                        <button type="button" class="op-btn sm ${i === idx && visible ? 'primary' : ''}" data-lt-cue="${i}" ${dis} style="text-align:left;justify-content:flex-start;">
                            <strong>${esc(c.headline)}</strong>${c.kicker ? ` <span style="opacity:.7;font-size:.72rem;">· ${esc(c.kicker)}</span>` : ''}
                        </button>
                    `).join('')}
                </div>
                <form data-lt-quick="1" style="display:flex;gap:.3rem;flex-wrap:wrap;">
                    <input type="text" class="op-input" name="headline" placeholder="Quick headline…" style="flex:2;min-width:120px;" ${dis}>
                    <input type="text" class="op-input" name="kicker" placeholder="Kicker…" style="flex:1;min-width:90px;" ${dis}>
                    <button type="submit" class="op-btn sm primary" ${dis}>Fire</button>
                </form>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const act = e.target.closest('[data-lt-act]');
        if (act) { await fireLive(displayId, act.dataset.ltAct); return true; }
        const cue = e.target.closest('[data-lt-cue]');
        if (cue) { await fireLive(displayId, 'cue', { index: Number(cue.dataset.ltCue) }); return true; }
        return false;
    },
    async handleSubmit(e, { displayId }) {
        const form = e.target.closest('[data-lt-quick]');
        if (!form) return false;
        e.preventDefault();
        const fd = new FormData(form);
        const headline = String(fd.get('headline') || '').trim();
        if (!headline) return false;
        await fireLive(displayId, 'cue', { headline, kicker: String(fd.get('kicker') || '').trim(), visible: true });
        return true;
    }
});

// 2. FEATURED QUOTE CARD
registerSimpleBroadcastCard({
    type: 'quote-card-display',
    kind: 'quote-card',
    label: 'Featured Quote Card',
    description: 'Show, hide, cue, or fire a custom quote live.',
    renderBody(el, { display, live, readOnly, rundown, schedule, sets }) {
        const cfg = display.quoteCard || {};
        const shared = window.OverlayShared;
        const cues = cfg.sourceMode === 'schedule'
            ? shared.scheduleRows(rundown, schedule, cfg.scheduleRange, cfg.scheduleIncludeBreaks).map(row => ({
                quote: shared.scheduleFieldValue(row, cfg.scheduleQuoteField, rundown, sets),
                author: shared.scheduleFieldValue(row, cfg.scheduleAuthorField, rundown, sets)
            })) : (cfg.cues || []);
        const visible = live.visible !== false;
        const idx = Number(live.index) || 0;
        const dis = readOnly ? 'disabled' : '';
        el.innerHTML = `
            <div style="display:grid;gap:.45rem;">
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                    <button type="button" class="op-btn sm ${visible ? 'primary' : ''}" data-qc-act="toggle" ${dis}>${visible ? 'On Air (Hide)' : 'Off Air (Show)'}</button>
                    <button type="button" class="op-btn sm" data-qc-act="prev" ${dis}>Prev</button>
                    <button type="button" class="op-btn sm" data-qc-act="next" ${dis}>Next</button>
                </div>
                <div style="display:grid;gap:.3rem;">
                    ${cues.map((c, i) => `
                        <button type="button" class="op-btn sm ${i === idx && visible ? 'primary' : ''}" data-qc-cue="${i}" ${dis} style="text-align:left;justify-content:flex-start;">
                            ${esc(c.author ? `${c.author}: ` : '')}${esc((c.quote || '(Empty)').slice(0, 80))}
                        </button>
                    `).join('')}
                </div>
                <form data-qc-quick="1" style="display:flex;gap:.3rem;flex-wrap:wrap;">
                    <input type="text" class="op-input" name="quote" placeholder="Quick quote…" style="flex:2;min-width:130px;" ${dis}>
                    <input type="text" class="op-input" name="author" placeholder="Author…" style="flex:1;min-width:90px;" ${dis}>
                    <button type="submit" class="op-btn sm primary" ${dis}>Fire</button>
                </form>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const act = e.target.closest('[data-qc-act]');
        if (act) { await fireLive(displayId, act.dataset.qcAct); return true; }
        const cue = e.target.closest('[data-qc-cue]');
        if (cue) { await fireLive(displayId, 'cue', { index: Number(cue.dataset.qcCue) }); return true; }
        return false;
    },
    async handleSubmit(e, { displayId }) {
        const form = e.target.closest('[data-qc-quick]');
        if (!form) return false;
        e.preventDefault();
        const fd = new FormData(form);
        const quote = String(fd.get('quote') || '').trim();
        if (!quote) return false;
        await fireLive(displayId, 'cue', { quote, author: String(fd.get('author') || '').trim(), visible: true });
        return true;
    }
});

// 3. BROADCAST STATUS BUG
registerSimpleBroadcastCard({
    type: 'status-bug-display',
    kind: 'status-bug',
    label: 'Broadcast Status Bug',
    description: 'Switch corner status pill states or toggle visibility live.',
    renderBody(el, { display, live, readOnly }) {
        const states = display.statusBug?.states || [];
        const visible = live.visible !== false;
        const idx = Number(live.index) || 0;
        const dis = readOnly ? 'disabled' : '';
        el.innerHTML = `
            <div style="display:grid;gap:.45rem;">
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                    <button type="button" class="op-btn sm ${visible ? 'primary' : ''}" data-sb-act="toggle" ${dis}>${visible ? 'Visible' : 'Hidden'}</button>
                    <button type="button" class="op-btn sm" data-sb-act="next" ${dis}>Cycle Next</button>
                </div>
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                    ${states.map((st, i) => `
                        <button type="button" class="op-btn sm ${i === idx && visible ? 'primary' : ''}" data-sb-state="${i}" ${dis}>
                            <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:${esc(st.color || '#ef4444')};margin-right:4px;"></span>${esc(st.label)}
                        </button>
                    `).join('')}
                </div>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const act = e.target.closest('[data-sb-act]');
        if (act) { await fireLive(displayId, act.dataset.sbAct); return true; }
        const st = e.target.closest('[data-sb-state]');
        if (st) { await fireLive(displayId, 'state', { index: Number(st.dataset.sbState) }); return true; }
        return false;
    }
});

// 4. AUTO-SORTED LEADERBOARD
registerSimpleBroadcastCard({
    type: 'leaderboard-display',
    kind: 'leaderboard',
    label: 'Leaderboard Control',
    description: 'Adjust Variable Set scores live with instant ranked standings updates.',
    renderBody(el, { display, sets, readOnly }) {
        const cfg = display.leaderboard || {};
        const set = sets.find(s => s.id === cfg.setId);
        const field = cfg.scoreField || (set?.fields || []).find(f => f.type === 'number' || f.type === 'counter')?.key || '';
        if (!set || !field) {
            el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Bind a Variable Set and numeric score field in Display Library.</div>';
            return;
        }
        const rows = (set.roster || []).filter(e => e.enabled !== false).map(e => ({
            id: e.id,
            label: e.label || e.id,
            score: Number(e.values?.[field]) || 0
        })).sort((a, b) => (cfg.sortDir === 'asc' ? a.score - b.score : b.score - a.score));
        const dis = readOnly ? 'disabled' : '';
        el._lbMeta = { setId: set.id, field };
        el.innerHTML = `
            <div style="display:grid;gap:.35rem;">
                ${rows.map((r, i) => `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:.4rem;padding:5px 8px;border-radius:6px;background:var(--bg-inset);">
                        <span style="font-size:.8rem;"><strong>#${i + 1}</strong> ${esc(r.label)}</span>
                        <div style="display:flex;align-items:center;gap:4px;">
                            <button type="button" class="op-btn sm" data-lb-entry="${esc(r.id)}" data-lb-delta="-1" ${dis}>-1</button>
                            <span style="min-width:44px;text-align:center;font-weight:700;font-variant-numeric:tabular-nums;">${r.score}</span>
                            <button type="button" class="op-btn sm primary" data-lb-entry="${esc(r.id)}" data-lb-delta="1" ${dis}>+1</button>
                            <button type="button" class="op-btn sm" data-lb-entry="${esc(r.id)}" data-lb-delta="5" ${dis}>+5</button>
                        </div>
                    </div>
                `).join('')}
            </div>`;
    },
    async handleClick(e, { el }) {
        const btn = e.target.closest('[data-lb-entry]');
        if (!btn || !el._lbMeta) return false;
        await api(`/api/variables/sets/${encodeURIComponent(el._lbMeta.setId)}/entry/step`, 'POST', {
            entry: btn.dataset.lbEntry,
            field: el._lbMeta.field,
            delta: Number(btn.dataset.lbDelta) || 1
        });
        await fetchVars(true);
        return true;
    }
});

// 5. BROADCAST SCORE BUG
registerSimpleBroadcastCard({
    type: 'score-bug-display',
    kind: 'score-bug',
    label: 'Score Bug Control',
    description: 'Update match scores, Best-Of series pips, round label, and swap sides live.',
    renderBody(el, { display, live, readOnly }) {
        const cfg = display.scoreBug || {};
        const scoreA = live.scoreA != null ? Number(live.scoreA) : (Number(cfg.sideA?.score) || 0);
        const scoreB = live.scoreB != null ? Number(live.scoreB) : (Number(cfg.sideB?.score) || 0);
        const seriesA = live.seriesA != null ? Number(live.seriesA) : (Number(cfg.sideA?.series) || 0);
        const seriesB = live.seriesB != null ? Number(live.seriesB) : (Number(cfg.sideB?.series) || 0);
        const round = live.roundLabel != null ? live.roundLabel : (cfg.roundLabel || '');
        const dis = readOnly ? 'disabled' : '';
        el.innerHTML = `
            <div style="display:grid;gap:.5rem;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem;">
                    <div style="padding:8px;border-radius:8px;background:var(--bg-inset);display:grid;gap:6px;">
                        <strong style="font-size:.82rem;">${esc(cfg.sideA?.name || 'Side A')}</strong>
                        <div style="display:flex;align-items:center;gap:4px;">
                            <button type="button" class="op-btn sm" data-sc-side="a" data-sc-act="score" data-sc-delta="-1" ${dis}>-1</button>
                            <span style="flex:1;text-align:center;font-size:1.1rem;font-weight:800;font-variant-numeric:tabular-nums;">${scoreA}</span>
                            <button type="button" class="op-btn sm primary" data-sc-side="a" data-sc-act="score" data-sc-delta="1" ${dis}>+1</button>
                        </div>
                        <div style="display:flex;align-items:center;justify-content:space-between;font-size:.72rem;color:var(--text-muted);">
                            <span>Series: ${seriesA}</span>
                            <button type="button" class="op-btn sm" data-sc-side="a" data-sc-act="series" data-sc-delta="1" ${dis}>+Win</button>
                        </div>
                    </div>
                    <div style="padding:8px;border-radius:8px;background:var(--bg-inset);display:grid;gap:6px;">
                        <strong style="font-size:.82rem;">${esc(cfg.sideB?.name || 'Side B')}</strong>
                        <div style="display:flex;align-items:center;gap:4px;">
                            <button type="button" class="op-btn sm" data-sc-side="b" data-sc-act="score" data-sc-delta="-1" ${dis}>-1</button>
                            <span style="flex:1;text-align:center;font-size:1.1rem;font-weight:800;font-variant-numeric:tabular-nums;">${scoreB}</span>
                            <button type="button" class="op-btn sm primary" data-sc-side="b" data-sc-act="score" data-sc-delta="1" ${dis}>+1</button>
                        </div>
                        <div style="display:flex;align-items:center;justify-content:space-between;font-size:.72rem;color:var(--text-muted);">
                            <span>Series: ${seriesB}</span>
                            <button type="button" class="op-btn sm" data-sc-side="b" data-sc-act="series" data-sc-delta="1" ${dis}>+Win</button>
                        </div>
                    </div>
                </div>
                <form data-sc-round-form="1" style="display:flex;gap:.35rem;flex-wrap:wrap;align-items:center;">
                    <input type="text" class="op-input" name="round" value="${esc(round)}" placeholder="Round / Map label" style="flex:1;min-width:110px;" ${dis}>
                    <button type="submit" class="op-btn sm" ${dis}>Set Round</button>
                    <button type="button" class="op-btn sm" data-sc-simple="swap" ${dis}>Swap</button>
                    <button type="button" class="op-btn sm" data-sc-simple="reset" ${dis}>Reset</button>
                </form>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const btn = e.target.closest('[data-sc-act]');
        if (btn) {
            await fireLive(displayId, btn.dataset.scAct, { side: btn.dataset.scSide, delta: Number(btn.dataset.scDelta) || 1 });
            return true;
        }
        const sim = e.target.closest('[data-sc-simple]');
        if (sim) { await fireLive(displayId, sim.dataset.scSimple); return true; }
        return false;
    },
    async handleSubmit(e, { displayId }) {
        const form = e.target.closest('[data-sc-round-form]');
        if (!form) return false;
        e.preventDefault();
        const fd = new FormData(form);
        await fireLive(displayId, 'round', { label: String(fd.get('round') || '') });
        return true;
    }
});

// 6. KPI STRIP
registerSimpleBroadcastCard({
    type: 'kpi-strip-display',
    kind: 'kpi-strip',
    label: 'KPI Strip Control',
    description: 'Monitor live KPI metrics and step bound numeric variables.',
    renderBody(el, { display, vars, readOnly }) {
        const items = display.kpiStrip?.items || [];
        const dis = readOnly ? 'disabled' : '';
        el.innerHTML = `
            <div style="display:grid;gap:.35rem;">
                ${items.map(it => {
                    const v = it.sourceType === 'variable' ? vars.find(x => x.name === it.variableName) : null;
                    const isNum = v && (v.type === 'counter' || v.type === 'number');
                    return `
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:.4rem;padding:5px 8px;border-radius:6px;background:var(--bg-inset);">
                            <span style="font-size:.78rem;"><strong>${esc(it.label)}</strong></span>
                            ${isNum ? `
                                <div style="display:flex;align-items:center;gap:4px;">
                                    <button type="button" class="op-btn sm" data-kpi-var="${esc(v.name)}" data-kpi-op="decrement" ${dis}>-1</button>
                                    <span style="min-width:36px;text-align:center;font-weight:700;">${esc(v.value)}</span>
                                    <button type="button" class="op-btn sm primary" data-kpi-var="${esc(v.name)}" data-kpi-op="increment" ${dis}>+1</button>
                                </div>
                            ` : `<span style="font-size:.78rem;color:var(--text-muted);">${esc(v ? v.value : it.valueTemplate)}</span>`}
                        </div>`;
                }).join('')}
            </div>`;
    },
    async handleClick(e) {
        const btn = e.target.closest('[data-kpi-var]');
        if (!btn) return false;
        await api(`/api/variables/${encodeURIComponent(btn.dataset.kpiVar)}/${btn.dataset.kpiOp}`, 'POST', { amount: 1 });
        await fetchVars(true);
        return true;
    }
});

// 7. SPLITS / SEGMENTS
registerSimpleBroadcastCard({
    type: 'splits-display',
    kind: 'splits',
    label: 'Splits Control',
    description: 'Start, split, skip, undo, and reset live speedrun segments.',
    renderBody(el, { display, live, readOnly }) {
        const segs = display.splits?.segments || [];
        const idx = Number(live.activeIndex) || 0;
        const curSeg = segs[idx];
        const dis = readOnly ? 'disabled' : '';
        el.innerHTML = `
            <div style="display:grid;gap:.5rem;">
                <div style="font-size:.8rem;color:var(--text-muted);">
                    ${curSeg ? `Active Split <strong>${idx + 1}/${segs.length}</strong>: ${esc(curSeg.name)}` : `Run Complete (${segs.length}/${segs.length})`}
                </div>
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                    <button type="button" class="op-btn sm" data-sp-act="start" ${dis}>Start</button>
                    <button type="button" class="op-btn sm primary" data-sp-act="split" ${dis}>Split</button>
                    <button type="button" class="op-btn sm" data-sp-act="skip" ${dis}>Skip</button>
                    <button type="button" class="op-btn sm" data-sp-act="undo" ${dis}>Undo</button>
                    <button type="button" class="op-btn sm" data-sp-act="reset" ${dis}>Reset</button>
                </div>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const btn = e.target.closest('[data-sp-act]');
        if (!btn) return false;
        await fireLive(displayId, btn.dataset.spAct);
        return true;
    }
});

// 8. RUN-OF-SHOW TIMELINE (Live Schedule Feed / Ontime, Variable Set, or Custom Segments)
registerSimpleBroadcastCard({
    type: 'timeline-display',
    kind: 'timeline',
    label: 'Run-of-Show Timeline',
    description: 'Monitor live Ontime / Schedule feeds or control rundown segments.',
    renderBody(el, { display, live, sets, schedule, ontime, readOnly }) {
        const cfg = display.timeline || {};
        const dis = readOnly ? 'disabled' : '';

        if (['schedule', 'ontime'].includes(cfg.sourceMode)) {
            const cur = schedule?.current || null;
            const upcoming = (schedule?.upcoming || []).slice(0, Math.max(4, Number(cfg.maxItems) || 4));
            const provider = schedule?.provider || (ontime?.enabled ? 'ontime' : 'schedule');
            const isOntime = Boolean(ontime?.enabled);
            const statusText = isOntime
                ? (ontime.connected ? `Ontime · ${ontime.countdownActive ? 'Live Clock' : (ontime.playback || 'Frozen')}` : 'Ontime · Disconnected')
                : (cur ? `${provider} · Active` : 'Waiting for Schedule Feed');

            el.innerHTML = `
                <div style="display:grid;gap:.55rem;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:.4rem;flex-wrap:wrap;">
                        <span class="op-pill ${ontime?.connected || cur ? 'is-live' : ''}" style="font-size:.72rem;">${esc(statusText)}</span>
                        <div style="display:flex;gap:.3rem;flex-wrap:wrap;">
                            ${isOntime ? `
                                <button type="button" class="op-btn sm" data-tl-ot="auto-assign" ${dis}>Auto-Sync: ${ontime.autoAssignEnabled ? 'ON' : 'OFF'}</button>
                                <button type="button" class="op-btn sm" data-tl-ot="refresh" ${dis}>Refresh</button>
                                <button type="button" class="op-btn sm primary" data-tl-ot="resync" ${dis}>Re-Sync</button>
                                <a class="op-btn sm" href="/tools/ontime.html" target="_blank" rel="noopener">Ontime Studio</a>
                            ` : `<a class="op-btn sm" href="/tools/ontime.html" target="_blank" rel="noopener">Schedule Studio</a>`}
                        </div>
                    </div>

                    ${cur ? `
                        <div style="padding:.55rem .7rem;border-radius:8px;border:1px solid var(--accent-border, rgba(56,189,248,.4));background:var(--accent-bg, rgba(56,189,248,.08));display:grid;gap:.2rem;">
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:.4rem;font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;color:var(--accent);">
                                <strong>${esc(cur.isUpNext ? (cfg.upNextLabel || 'UP NEXT') : (cfg.nowLabel || 'NOW'))}</strong>
                                ${cur.system ? `<span style="color:var(--text-muted);">${esc([cur.system, cur.year].filter(Boolean).join(' · '))}</span>` : ''}
                            </div>
                            <div style="font-weight:700;font-size:.92rem;">${esc(cur.title)}</div>
                            ${(cur.players?.length || cur.hosts?.length) ? `<div style="font-size:.74rem;color:var(--text-muted);">${esc([...(cur.players || []), ...(cur.hosts || []).map(h => `Host: ${h}`)].join(' · '))}</div>` : ''}
                        </div>
                    ` : '<div style="font-size:.8rem;color:var(--text-muted);padding:.4rem 0;">No active schedule cue yet. Connect Ontime or push a schedule to <code>/api/schedule/feed</code>.</div>'}

                    ${upcoming.length ? `
                        <div style="display:grid;gap:.28rem;">
                            ${upcoming.map(u => `
                                <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.38rem .55rem;border-radius:6px;border:1px solid var(--border);background:var(--bg-inset);font-size:.78rem;">
                                    <div style="min-width:0;flex:1;">
                                        <div style="font-weight:600;overflow-wrap:anywhere;">${esc(u.title)}</div>
                                        ${(u.system || u.players?.length) ? `<div style="font-size:.7rem;color:var(--text-muted);">${esc([u.system, (u.players || []).join(', ')].filter(Boolean).join(' · '))}</div>` : ''}
                                    </div>
                                    ${u.inText ? `<span style="font-size:.72rem;color:var(--accent);font-variant-numeric:tabular-nums;white-space:nowrap;">${esc(u.inText)}</span>` : ''}
                                </div>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>`;
            return;
        }

        const idx = Number(live.activeIndex) || 0;
        let segs = cfg.segments || [];
        if (cfg.sourceMode === 'set' && cfg.setId) {
            const set = (sets || []).find(s => s.id === cfg.setId);
            if (set?.roster?.length) {
                segs = set.roster.filter(e => e.enabled !== false).map(e => ({
                    title: cfg.titleField === 'label' || !cfg.titleField ? (e.label || e.id) : String(e.values?.[cfg.titleField] ?? e.label ?? ''),
                    durationMin: 0
                }));
            }
        }
        el.innerHTML = `
            <div style="display:grid;gap:.45rem;">
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                    <button type="button" class="op-btn sm" data-tl-act="prev" ${dis}>Prev</button>
                    <button type="button" class="op-btn sm primary" data-tl-act="next" ${dis}>Next Segment</button>
                    <button type="button" class="op-btn sm" data-tl-act="reset" ${dis}>Reset</button>
                </div>
                <div style="display:grid;gap:.3rem;">
                    ${segs.map((s, i) => `
                        <button type="button" class="op-btn sm ${i === idx ? 'primary' : ''}" data-tl-jump="${i}" ${dis} style="text-align:left;justify-content:space-between;">
                            <span>${i + 1}. ${esc(s.title)}</span>
                            ${s.durationMin ? `<span style="opacity:.7;font-size:.72rem;">${s.durationMin}m</span>` : ''}
                        </button>
                    `).join('')}
                </div>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const ot = e.target.closest('[data-tl-ot]');
        if (ot) {
            const action = ot.dataset.tlOt;
            if (action === 'auto-assign') await api('/api/ontime/auto-assign', 'POST', { enabled: 'toggle' });
            else if (action === 'refresh') await api('/api/ontime/refresh', 'POST', {});
            else if (action === 'resync') await api('/api/ontime/resync', 'POST', {});
            scheduleCache = null;
            return true;
        }
        const act = e.target.closest('[data-tl-act]');
        if (act) { await fireLive(displayId, act.dataset.tlAct); return true; }
        const jump = e.target.closest('[data-tl-jump]');
        if (jump) { await fireLive(displayId, 'jump', { index: Number(jump.dataset.tlJump) }); return true; }
        return false;
    }
});

// 9. HEAD-TO-HEAD COMPARISON
registerSimpleBroadcastCard({
    type: 'comparison-display',
    kind: 'comparison',
    label: 'Head-to-Head Compare',
    description: 'Pick Left and Right entries or swap sides live.',
    renderBody(el, { display, live, sets, readOnly }) {
        const cfg = display.comparison || {};
        const set = sets.find(s => s.id === cfg.setId);
        const roster = (set?.roster || []).filter(e => e.enabled !== false);
        const leftId = live.leftEntryId || cfg.leftEntryId || roster[0]?.id || '';
        const rightId = live.rightEntryId || cfg.rightEntryId || roster[1]?.id || '';
        const dis = readOnly ? 'disabled' : '';
        if (!roster.length) {
            el.innerHTML = '<div style="color:var(--text-muted);font-size:.8rem;">Bind a Variable Set in Display Library to compare entries.</div>';
            return;
        }
        const opts = sel => roster.map(e => `<option value="${esc(e.id)}"${e.id === sel ? ' selected' : ''}>${esc(e.label || e.id)}</option>`).join('');
        el.innerHTML = `
            <div style="display:flex;gap:.4rem;align-items:center;flex-wrap:wrap;">
                <select class="op-input" data-cmp-side="left" style="flex:1;min-width:110px;" ${dis}>${opts(leftId)}</select>
                <button type="button" class="op-btn sm" data-cmp-swap="1" ${dis}>Swap</button>
                <select class="op-input" data-cmp-side="right" style="flex:1;min-width:110px;" ${dis}>${opts(rightId)}</select>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        if (e.target.closest('[data-cmp-swap]')) { await fireLive(displayId, 'swap'); return true; }
        return false;
    },
    async handleChange(e, { displayId }) {
        const sel = e.target.closest('[data-cmp-side]');
        if (!sel) return false;
        await fireLive(displayId, sel.dataset.cmpSide, { entry: sel.value });
        return true;
    }
});

// 10. CLOCK & DATE
registerSimpleBroadcastCard({
    type: 'clock-display',
    kind: 'clock',
    label: 'Clock & Date Control',
    description: 'Toggle visibility, switch Digital/Analog mode, 12h/24h, seconds, or timezone live.',
    renderBody(el, { display, live, readOnly }) {
        const cfg = display.clock || {};
        const visible = live.visible !== false;
        const mode = live.mode || cfg.mode || 'digital';
        const hour12 = live.hour12 !== undefined ? Boolean(live.hour12) : cfg.hour12 !== false;
        const showSeconds = live.showSeconds !== undefined ? Boolean(live.showSeconds) : cfg.showSeconds !== false;
        const tz = live.timeZone || cfg.timeZone || 'local';
        const dis = readOnly ? 'disabled' : '';
        const tzs = [['local', 'Local'], ['America/New_York', 'ET'], ['America/Chicago', 'CT'], ['America/Denver', 'MT'], ['America/Los_Angeles', 'PT'], ['UTC', 'UTC'], ['Europe/London', 'London'], ['Asia/Tokyo', 'Tokyo']];
        el.innerHTML = `
            <div style="display:grid;gap:.45rem;">
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                    <button type="button" class="op-btn sm ${visible ? 'primary' : ''}" data-clk-act="toggle" ${dis}>${visible ? 'Visible' : 'Hidden'}</button>
                    <button type="button" class="op-btn sm ${hour12 ? 'primary' : ''}" data-clk-act="hour12" ${dis}>${hour12 ? '12h' : '24h'}</button>
                    <button type="button" class="op-btn sm ${showSeconds ? 'primary' : ''}" data-clk-act="seconds" ${dis}>Sec: ${showSeconds ? 'On' : 'Off'}</button>
                </div>
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;align-items:center;">
                    ${[['digital', 'Digital'], ['analog', 'Analog'], ['analog-digital', 'Hybrid']].map(([m, l]) => `
                        <button type="button" class="op-btn sm ${mode === m ? 'primary' : ''}" data-clk-mode="${m}" ${dis}>${l}</button>
                    `).join('')}
                    <select class="op-input" data-clk-tz="1" style="width:auto;margin-left:auto;" ${dis}>
                        ${tzs.map(([v, l]) => `<option value="${esc(v)}"${tz === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}
                    </select>
                </div>
            </div>`;
    },
    async handleClick(e, { displayId }) {
        const act = e.target.closest('[data-clk-act]');
        if (act) { await fireLive(displayId, act.dataset.clkAct); return true; }
        const m = e.target.closest('[data-clk-mode]');
        if (m) { await fireLive(displayId, 'mode', { mode: m.dataset.clkMode }); return true; }
        return false;
    },
    async handleChange(e, { displayId }) {
        const sel = e.target.closest('[data-clk-tz]');
        if (!sel) return false;
        await fireLive(displayId, 'tz', { timeZone: sel.value });
        return true;
    }
});
