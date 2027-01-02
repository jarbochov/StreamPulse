/**
 * Subathon Poll Studio UI Module
 * Handles donation/bit cent-code polls, SortableJS drag-and-drop option ordering,
 * presets, live standings, Unassigned Donations Inbox, Vote Ledger, and Poll History.
 */

import {
    state,
    $,
    esc,
    toast,
    api,
    jsonBody
} from './timers-state.js';

let sortableInstance = null;
let reloadCallback = null;

function getPoll() {
    return state.subathonData?.config?.poll || null;
}

export function renderSubathonPollStudio() {
    const poll = getPoll();
    if (!poll) return;
    const st = state.subathonData?.state || {};
    const presets = state.subathonData?.config?.pollPresets || [];

    // Status pill & controls
    const pill = $('sb-poll-status-pill');
    if (pill) {
        pill.textContent = poll.status === 'open' ? 'LIVE' : (poll.status === 'closed' ? 'CLOSED' : 'DRAFT');
        pill.className = `pill ${poll.status === 'open' ? 'running' : (poll.status === 'closed' ? 'completed' : 'paused')}`;
    }
    if ($('sb-poll-open-btn')) $('sb-poll-open-btn').disabled = poll.status === 'open';
    if ($('sb-poll-close-btn')) $('sb-poll-close-btn').disabled = poll.status !== 'open';

    // Core form fields
    if ($('sb-poll-title')) $('sb-poll-title').value = poll.title || '';
    if ($('sb-poll-duration')) $('sb-poll-duration').value = poll.durationSeconds ? Math.round(poll.durationSeconds / 60) : 0;
    if ($('sb-poll-display-mode')) $('sb-poll-display-mode').value = poll.displayMode || 'both';
    if ($('sb-poll-show-codes')) $('sb-poll-show-codes').checked = poll.showCodes !== false;
    if ($('sb-poll-blind')) $('sb-poll-blind').checked = Boolean(poll.blind);
    if ($('sb-poll-unmatched')) $('sb-poll-unmatched').value = poll.unmatchedPolicy || 'inbox';

    // Donations math
    const d = poll.donations || {};
    if ($('sb-poll-don-enabled')) $('sb-poll-don-enabled').checked = d.enabled !== false;
    if ($('sb-poll-don-unit')) $('sb-poll-don-unit').value = d.unitAmount ?? 5;
    if ($('sb-poll-don-policy')) $('sb-poll-don-policy').value = d.multiplePolicy || 'strict_multiple';
    if ($('sb-poll-don-routing')) $('sb-poll-don-routing').value = d.routingMode || 'cent_code';

    // Bits math
    const b = poll.bits || {};
    if ($('sb-poll-bits-enabled')) $('sb-poll-bits-enabled').checked = b.enabled !== false;
    if ($('sb-poll-bits-unit')) $('sb-poll-bits-unit').value = b.unitBits ?? 500;
    if ($('sb-poll-bits-policy')) $('sb-poll-bits-policy').value = b.multiplePolicy || 'strict_multiple';
    if ($('sb-poll-bits-routing')) $('sb-poll-bits-routing').value = b.routingMode || 'bit_suffix';

    // Presets select
    const presetSel = $('sb-poll-preset-select');
    if (presetSel) {
        presetSel.innerHTML = '<option value="">Load saved preset…</option>' + presets.map(p =>
            `<option value="${esc(p.id)}">${esc(p.name || p.title)}</option>`
        ).join('');
    }

    renderPollOptionsEditor(poll);
    renderPollSummaryAndBanner(poll);
    renderPollStandings(poll);
    renderUnassignedInbox(st.unassignedInbox || [], poll);
    renderPollLedger(st.pollLedger || []);
    renderPollHistory(st.pollHistory || []);

    // Standalone & shared poll URL
    const origin = window.location.origin;
    if ($('sb-poll-obs-url')) $('sb-poll-obs-url').textContent = `${origin}/overlays/poll.html?source=subathon`;
    if ($('sb-poll-rules-url')) $('sb-poll-rules-url').textContent = `${origin}/overlays/subathon-rules.html?mode=poll`;
}

export function renderPollSummaryAndBanner(pollInput) {
    const poll = pollInput || collectPollFormPatch() || getPoll();
    if (!poll) return;
    const d = poll.donations || {};
    const b = poll.bits || {};
    const opts = poll.options || [];
    const firstOpt = opts[0] || { centCode: 1, bitSuffix: 1, title: 'Option 1' };
    const unit = Number(d.unitAmount) || 5;
    const unitBits = Number(b.unitBits) || 500;
    const MathEngine = window.SubathonMath;

    const ex1 = MathEngine ? MathEngine.formatDollarExample(unit, firstOpt.centCode || 1, 1) : `$${(unit + 0.01).toFixed(2)}`;
    const ex2 = MathEngine ? MathEngine.formatDollarExample(unit, firstOpt.centCode || 1, 2) : `$${(unit * 2 + 0.01).toFixed(2)}`;
    const polNames = {
        strict_multiple: 'Strict multiples',
        floor: 'Floor',
        proportional: 'Bid War',
        flat: 'Flat 1v'
    };
    const unmNames = {
        inbox: 'Unassigned Inbox',
        ignore: 'Ignored',
        timer: 'Timer Fallback'
    };

    // Plain-English "How Viewers Vote" banner
    const howto = $('sb-poll-howto-text');
    if (howto) {
        const lines = [];
        if (d.enabled !== false) {
            const nonMult = d.multiplePolicy === 'strict_multiple'
                ? ` · Non-multiples &rarr; <strong>${esc(unmNames[poll.unmatchedPolicy] || 'Inbox')}</strong>`
                : ` · ${esc(polNames[d.multiplePolicy] || d.multiplePolicy)}`;
            lines.push(`<strong>Donations:</strong> ${esc(ex1)} = 1 vote, ${esc(ex2)} = 2 votes for <em>${esc(firstOpt.title)}</em>${nonMult}`);
        }
        if (b.enabled !== false) {
            const b1 = unitBits + (firstOpt.bitSuffix || 1);
            const b2 = unitBits * 2 + (firstOpt.bitSuffix || 1);
            lines.push(`<strong>Cheer Bits:</strong> ${b1} bits = 1 vote, ${b2} bits = 2 votes`);
        }
        if (!lines.length) {
            lines.push('Enable Donations or Cheer Bits in Vote Math below so viewers can vote.');
        }
        howto.innerHTML = lines.join('<br>');
    }

    // Vote math accordion summary pill
    const mathPill = $('sb-sum-poll-math');
    if (mathPill) {
        const parts = [];
        if (d.enabled !== false) parts.push(`$${unit}/v (${polNames[d.multiplePolicy] || 'Strict'})`);
        if (b.enabled !== false) parts.push(`${unitBits}b/v`);
        mathPill.textContent = parts.length ? parts.join(' · ') : 'Disabled';
        mathPill.className = `sb-acc-summary-pill ${parts.length ? 'is-active' : 'is-off'}`;
    }

    // Display & unmatched accordion summary pill
    const dispPill = $('sb-sum-poll-display');
    if (dispPill) {
        const dm = { both: 'Votes + $', votes: 'Votes Only', currency: 'Currency Only' }[poll.displayMode || 'both'];
        const dur = poll.durationSeconds > 0 ? `${Math.round(poll.durationSeconds / 60)}m` : 'Manual close';
        const unm = unmNames[poll.unmatchedPolicy] || 'Inbox';
        dispPill.textContent = `${dm} · ${dur} · ${unm}${poll.blind ? ' · Blind' : ''}`;
    }
}

function renderPollOptionsEditor(poll) {
    const list = $('sb-poll-options-list');
    if (!list) return;
    const d = poll.donations || {};
    const b = poll.bits || {};
    const unit = Number(d.unitAmount) || 5;
    const unitBits = Number(b.unitBits) || 500;
    const MathEngine = window.SubathonMath;

    list.innerHTML = (poll.options || []).map((opt, idx) => {
        const ex1 = MathEngine ? MathEngine.formatDollarExample(unit, opt.centCode, 1) : `$${(unit + opt.centCode / 100).toFixed(2)}`;
        const ex2 = MathEngine ? MathEngine.formatDollarExample(unit, opt.centCode, 2) : `$${(unit * 2 + opt.centCode / 100).toFixed(2)}`;
        const b1 = unitBits + (opt.bitSuffix || idx + 1);
        const pills = [];
        if (d.enabled !== false) {
            pills.push(`<span class="sb-poll-opt-code-pill">${esc(ex1)} = 1v</span><span class="sb-poll-opt-code-muted">${esc(ex2)} = 2v</span>`);
        }
        if (b.enabled !== false) {
            pills.push(`<span class="sb-poll-opt-code-pill">${b1} bits</span>`);
        }

        return `
            <div class="sb-poll-opt-row" data-opt-id="${esc(opt.id)}">
                <span class="sb-opt-grip" title="Drag to reorder" style="cursor:grab; color:var(--text-muted); display:inline-flex; justify-content:center;">
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><circle cx="5" cy="4" r="1.2"/><circle cx="11" cy="4" r="1.2"/><circle cx="5" cy="8" r="1.2"/><circle cx="11" cy="8" r="1.2"/><circle cx="5" cy="12" r="1.2"/><circle cx="11" cy="12" r="1.2"/></svg>
                </span>
                <input type="color" value="${esc(opt.color || '#3b82f6')}" data-opt-field="color" style="width:32px; height:30px; padding:2px; border:1px solid var(--border); border-radius:5px; background:transparent; cursor:pointer;" aria-label="Option color">
                <div style="min-width:0; display:flex; flex-direction:column; gap:4px;">
                    <input type="text" value="${esc(opt.title)}" data-opt-field="title" placeholder="Option title" style="width:100%;">
                    <div class="sb-poll-opt-code-badge">${pills.join(' ')}</div>
                </div>
                <div style="display:flex; flex-direction:column; gap:2px;">
                    <label style="font-size:10px; color:var(--text-muted);">Cents</label>
                    <input type="number" min="1" max="99" value="${opt.centCode}" data-opt-field="centCode" title="Cent suffix (1 = .01)">
                </div>
                <div style="display:flex; flex-direction:column; gap:2px;">
                    <label style="font-size:10px; color:var(--text-muted);">Bit +</label>
                    <input type="number" min="1" max="99" value="${opt.bitSuffix}" data-opt-field="bitSuffix" title="Bit suffix (1 = 501)">
                </div>
                <button type="button" class="btn sm danger" data-remove-opt="${esc(opt.id)}" title="Remove option" ${(poll.options || []).length <= 2 ? 'disabled' : ''}>&times;</button>
            </div>`;
    }).join('');

    if (sortableInstance) {
        sortableInstance.destroy();
        sortableInstance = null;
    }
    if (window.Sortable) {
        sortableInstance = new window.Sortable(list, {
            animation: 150,
            handle: '.sb-opt-grip',
            onEnd: () => {
                const orderedIds = [...list.querySelectorAll('.sb-poll-opt-row')].map(el => el.dataset.optId);
                const byId = new Map(poll.options.map(o => [o.id, o]));
                poll.options = orderedIds.map(id => byId.get(id)).filter(Boolean);
            }
        });
    }
}

function renderPollStandings(poll) {
    const host = $('sb-poll-standings');
    if (!host) return;
    const opts = poll.options || [];
    const totalVotes = opts.reduce((s, o) => s + (Number(o.votes) || 0), 0);
    const totalDollars = opts.reduce((s, o) => s + (Number(o.dollars) || 0), 0);
    const totalBits = opts.reduce((s, o) => s + (Number(o.bits) || 0), 0);

    host.innerHTML = `
        <div style="display:flex; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.65rem;">
            <span class="pill running">${totalVotes} vote${totalVotes === 1 ? '' : 's'}</span>
            <span class="pill">$${totalDollars.toFixed(2)}</span>
            ${totalBits > 0 ? `<span class="pill">${totalBits.toLocaleString()} bits</span>` : ''}
        </div>
        <div style="display:flex; flex-direction:column; gap:0.5rem;">
            ${opts.map(opt => {
                const pct = totalVotes > 0 ? Math.round(((Number(opt.votes) || 0) / totalVotes) * 100) : 0;
                return `
                    <div style="background:var(--bg-inset); border:1px solid var(--border); border-radius:6px; padding:0.5rem 0.65rem;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; font-size:0.8rem; margin-bottom:0.3rem;">
                            <strong style="display:inline-flex; align-items:center; gap:6px;">
                                <span style="width:9px; height:9px; border-radius:50%; background:${esc(opt.color || '#3b82f6')}; display:inline-block;"></span>
                                ${esc(opt.title)}
                            </strong>
                            <span style="font-variant-numeric:tabular-nums;">
                                <strong>${opt.votes || 0}</strong> (${pct}%) · $${Number(opt.dollars || 0).toFixed(2)}
                                <button type="button" class="btn sm" data-manual-vote="${esc(opt.id)}" title="Add +1 manual vote" style="margin-left:4px;">+1</button>
                            </span>
                        </div>
                        <div style="height:6px; border-radius:999px; background:var(--bg-raised); overflow:hidden;">
                            <div style="height:100%; width:${pct}%; background:${esc(opt.color || '#3b82f6')}; transition:width .2s;"></div>
                        </div>
                    </div>`;
            }).join('')}
        </div>`;
}

function renderUnassignedInbox(inbox, poll) {
    const host = $('sb-poll-inbox-list');
    const badge = $('sb-poll-inbox-count');
    const card = $('sb-poll-inbox-card');
    if (badge) {
        badge.textContent = String(inbox.length);
        badge.hidden = inbox.length === 0;
    }
    if (card) {
        card.classList.toggle('has-items', inbox.length > 0);
    }
    if (!host) return;
    if (!inbox.length) {
        host.innerHTML = '<div class="hint">No unmatched donations or bits waiting for assignment.</div>';
        return;
    }
    const opts = poll.options || [];
    host.innerHTML = inbox.map(item => {
        const amtLabel = item.type === 'bits' ? `${item.bits} bits` : `$${Number(item.amount || 0).toFixed(2)}`;
        return `
            <div style="padding:0.55rem 0.65rem; background:var(--bg-inset); border:1px solid var(--border); border-radius:6px; display:flex; flex-direction:column; gap:0.4rem;">
                <div style="display:flex; justify-content:space-between; gap:0.5rem; font-size:0.78rem;">
                    <span><strong>${esc(item.user)}</strong> · <strong>${esc(amtLabel)}</strong> <span class="pill paused">${esc(item.reason)}</span></span>
                    <button type="button" class="btn sm" data-inbox-dismiss="${esc(item.id)}" title="Dismiss">&times;</button>
                </div>
                ${item.message ? `<div style="font-size:0.74rem; color:var(--text-muted);">&ldquo;${esc(item.message)}&rdquo;</div>` : ''}
                <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                    ${opts.map(o => `<button type="button" class="btn sm primary" data-inbox-assign="${esc(item.id)}" data-option-id="${esc(o.id)}">&rarr; ${esc(o.title)}</button>`).join('')}
                    <button type="button" class="btn sm" data-inbox-timer="${esc(item.id)}">Send to Timer</button>
                </div>
            </div>`;
    }).join('');
}

function renderPollLedger(ledger) {
    const host = $('sb-poll-ledger-list');
    if (!host) return;
    if (!ledger.length) {
        host.innerHTML = '<div class="hint">No poll votes recorded yet.</div>';
        return;
    }
    host.innerHTML = ledger.slice(0, 30).map(e => {
        const amt = e.type === 'bits' ? `${e.bits}b` : (e.amount > 0 ? `$${Number(e.amount).toFixed(2)}` : 'Manual');
        return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; padding:0.35rem 0.55rem; background:var(--bg-inset); border:1px solid var(--border); border-radius:5px; font-size:0.75rem; ${e.undone ? 'opacity:0.45;text-decoration:line-through;' : ''}">
                <span><strong>${esc(e.user)}</strong> (${esc(amt)}) &rarr; <strong>${esc(e.optionTitle)}</strong> (+${e.votes}v)</span>
                ${e.undoable ? `<button type="button" class="btn sm warn" data-undo-vote="${esc(e.id)}">Undo</button>` : ''}
            </div>`;
    }).join('');
}

function renderPollHistory(history) {
    const host = $('sb-poll-history-list');
    if (!host) return;
    if (!history.length) {
        host.innerHTML = '<div class="hint">Completed Subathon Polls will be archived here for export.</div>';
        return;
    }
    host.innerHTML = history.slice(0, 15).map(h => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap; padding:0.45rem 0.6rem; background:var(--bg-inset); border:1px solid var(--border); border-radius:6px; font-size:0.76rem;">
            <div>
                <strong>${esc(h.title)}</strong>
                <div style="color:var(--text-muted); font-size:0.71rem;">Winner: ${esc((h.winners || []).join(', ') || 'None')} · ${h.totalVotes} votes · $${Number(h.totalDollars || 0).toFixed(2)}</div>
            </div>
            <div style="display:flex; gap:0.35rem;">
                <a class="btn sm" href="/api/subathon/poll/history/export?format=csv&id=${encodeURIComponent(h.id)}" download>CSV</a>
                <a class="btn sm" href="/api/subathon/poll/history/export?format=json&id=${encodeURIComponent(h.id)}" download>JSON</a>
            </div>
        </div>`).join('');
}

export function collectPollFormPatch() {
    const poll = getPoll();
    if (!poll) return null;
    const options = [];
    document.querySelectorAll('#sb-poll-options-list .sb-poll-opt-row').forEach((row, idx) => {
        const id = row.dataset.optId || `opt-${idx + 1}`;
        const existing = (poll.options || []).find(o => o.id === id) || {};
        options.push({
            ...existing,
            id,
            title: row.querySelector('[data-opt-field="title"]')?.value?.trim() || `Option ${idx + 1}`,
            color: row.querySelector('[data-opt-field="color"]')?.value || '#3b82f6',
            centCode: parseInt(row.querySelector('[data-opt-field="centCode"]')?.value, 10) || (idx + 1),
            bitSuffix: parseInt(row.querySelector('[data-opt-field="bitSuffix"]')?.value, 10) || (idx + 1)
        });
    });

    return {
        title: $('sb-poll-title')?.value?.trim() || 'Subathon Poll',
        durationSeconds: Math.max(0, Math.round((parseFloat($('sb-poll-duration')?.value) || 0) * 60)),
        displayMode: $('sb-poll-display-mode')?.value || 'both',
        showCodes: Boolean($('sb-poll-show-codes')?.checked),
        blind: Boolean($('sb-poll-blind')?.checked),
        unmatchedPolicy: $('sb-poll-unmatched')?.value || 'inbox',
        donations: {
            enabled: Boolean($('sb-poll-don-enabled')?.checked),
            unitAmount: parseFloat($('sb-poll-don-unit')?.value) || 5,
            minAmount: parseFloat($('sb-poll-don-unit')?.value) || 5,
            multiplePolicy: $('sb-poll-don-policy')?.value || 'strict_multiple',
            routingMode: $('sb-poll-don-routing')?.value || 'cent_code'
        },
        bits: {
            enabled: Boolean($('sb-poll-bits-enabled')?.checked),
            unitBits: parseInt($('sb-poll-bits-unit')?.value, 10) || 500,
            minBits: parseInt($('sb-poll-bits-unit')?.value, 10) || 500,
            multiplePolicy: $('sb-poll-bits-policy')?.value || 'strict_multiple',
            routingMode: $('sb-poll-bits-routing')?.value || 'bit_suffix'
        },
        options: options.length >= 2 ? options : poll.options
    };
}

export async function savePollSettings() {
    const patch = collectPollFormPatch();
    if (!patch) return;
    try {
        await api('/api/subathon/poll', jsonBody('PUT', patch));
        toast('Subathon Poll settings saved');
        reloadCallback?.();
    } catch (err) {
        toast(err.message, 'error');
    }
}

export function initSubathonPollUI({ onReload }) {
    reloadCallback = onReload;

    $('sb-poll-save-btn')?.addEventListener('click', savePollSettings);

    $('sb-poll-open-btn')?.addEventListener('click', async () => {
        const patch = collectPollFormPatch() || {};
        try {
            await api('/api/subathon/poll/open', jsonBody('POST', { ...patch, switchMode: true }));
            toast('Subathon Poll opened & switched to Poll Mode');
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    $('sb-poll-close-btn')?.addEventListener('click', async () => {
        try {
            await api('/api/subathon/poll/close', jsonBody('POST', {}));
            toast('Subathon Poll closed & archived to history');
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    $('sb-poll-reset-btn')?.addEventListener('click', async () => {
        try {
            await api('/api/subathon/poll/reset', jsonBody('POST', {}));
            toast('Subathon Poll reset to Draft');
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    $('sb-poll-add-opt-btn')?.addEventListener('click', () => {
        const poll = getPoll();
        if (!poll) return;
        const patch = collectPollFormPatch();
        if (patch) Object.assign(poll, patch);
        if (poll.options.length >= 10) { toast('Maximum 10 options', 'error'); return; }
        const nextIdx = poll.options.length + 1;
        const colors = window.SubathonMath?.DEFAULT_POLL_OPTIONS_COLORS || ['#3b82f6', '#ec4899', '#10b981', '#f59e0b'];
        const maxCent = Math.max(0, ...poll.options.map(o => o.centCode || 0));
        const maxBit = Math.max(0, ...poll.options.map(o => o.bitSuffix || 0));
        poll.options.push({
            id: `opt-${Date.now().toString(36)}`,
            title: `Option ${nextIdx}`,
            color: colors[(nextIdx - 1) % colors.length],
            centCode: Math.min(99, maxCent + 1),
            bitSuffix: Math.min(99, maxBit + 1),
            keywords: [],
            votes: 0,
            dollars: 0,
            bits: 0,
            entriesCount: 0
        });
        renderPollOptionsEditor(poll);
    });

    // Live refresh code hints & "How Viewers Vote" banner when poll math/display changes
    const refreshLivePollHelpers = () => {
        const poll = getPoll();
        if (!poll) return;
        const patch = collectPollFormPatch();
        if (patch) Object.assign(poll, patch);
        renderPollOptionsEditor(poll);
        renderPollSummaryAndBanner(poll);
    };
    ['sb-poll-don-unit', 'sb-poll-don-enabled', 'sb-poll-bits-unit', 'sb-poll-bits-enabled'].forEach(id => {
        $(id)?.addEventListener('input', refreshLivePollHelpers);
        $(id)?.addEventListener('change', refreshLivePollHelpers);
    });
    ['sb-poll-don-policy', 'sb-poll-don-routing', 'sb-poll-bits-policy', 'sb-poll-bits-routing', 'sb-poll-unmatched', 'sb-poll-display-mode', 'sb-poll-duration', 'sb-poll-blind'].forEach(id => {
        $(id)?.addEventListener('input', () => renderPollSummaryAndBanner());
        $(id)?.addEventListener('change', () => renderPollSummaryAndBanner());
    });
    $('sb-poll-options-list')?.addEventListener('input', () => renderPollSummaryAndBanner());

    $('sb-poll-options-list')?.addEventListener('click', e => {
        const rm = e.target.closest('[data-remove-opt]');
        if (!rm) return;
        const poll = getPoll();
        if (!poll || poll.options.length <= 2) return;
        const patch = collectPollFormPatch();
        if (patch) Object.assign(poll, patch);
        poll.options = poll.options.filter(o => o.id !== rm.dataset.removeOpt);
        renderPollOptionsEditor(poll);
    });

    // Load / Save Preset
    $('sb-poll-preset-select')?.addEventListener('change', async () => {
        const id = $('sb-poll-preset-select').value;
        if (!id) return;
        const preset = (state.subathonData?.config?.pollPresets || []).find(p => p.id === id);
        if (!preset) return;
        try {
            await api('/api/subathon/poll', jsonBody('PUT', { ...preset, resetVotes: true }));
            toast(`Loaded preset: ${preset.name}`);
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    $('sb-poll-save-preset-btn')?.addEventListener('click', async () => {
        const patch = collectPollFormPatch();
        if (!patch) return;
        try {
            await api('/api/subathon/poll/presets', jsonBody('POST', { ...patch, name: patch.title }));
            toast(`Saved preset "${patch.title}"`);
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    // Standings manual +1 vote
    $('sb-poll-standings')?.addEventListener('click', async e => {
        const btn = e.target.closest('[data-manual-vote]');
        if (!btn) return;
        try {
            await api('/api/subathon/poll/vote', jsonBody('POST', { optionId: btn.dataset.manualVote, votes: 1, user: 'Operator' }));
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    // Inbox assign / timer / dismiss
    $('sb-poll-inbox-list')?.addEventListener('click', async e => {
        const assignBtn = e.target.closest('[data-inbox-assign]');
        if (assignBtn) {
            try {
                await api('/api/subathon/poll/assign', jsonBody('POST', { inboxId: assignBtn.dataset.inboxAssign, optionId: assignBtn.dataset.optionId }));
                toast('Assigned donation to poll option');
                reloadCallback?.();
            } catch (err) {
                toast(err.message, 'error');
            }
            return;
        }
        const timerBtn = e.target.closest('[data-inbox-timer]');
        if (timerBtn) {
            try {
                await api('/api/subathon/poll/assign-timer', jsonBody('POST', { inboxId: timerBtn.dataset.inboxTimer }));
                toast('Applied donation to Subathon Timer');
                reloadCallback?.();
            } catch (err) {
                toast(err.message, 'error');
            }
            return;
        }
        const dismissBtn = e.target.closest('[data-inbox-dismiss]');
        if (dismissBtn) {
            try {
                await api('/api/subathon/poll/dismiss', jsonBody('POST', { inboxId: dismissBtn.dataset.inboxDismiss }));
                reloadCallback?.();
            } catch (err) {
                toast(err.message, 'error');
            }
        }
    });

    // Vote ledger undo
    $('sb-poll-ledger-list')?.addEventListener('click', async e => {
        const undoBtn = e.target.closest('[data-undo-vote]');
        if (!undoBtn) return;
        try {
            await api('/api/subathon/poll/undo', jsonBody('POST', { entryId: undoBtn.dataset.undoVote }));
            toast('Vote undone');
            reloadCallback?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    $('sb-poll-copy-url')?.addEventListener('click', () => {
        const url = $('sb-poll-obs-url')?.textContent;
        if (url) navigator.clipboard.writeText(url).then(() => toast('Subathon Poll overlay URL copied'));
    });
    $('sb-poll-copy-rules-url')?.addEventListener('click', () => {
        const url = $('sb-poll-rules-url')?.textContent;
        if (url) navigator.clipboard.writeText(url).then(() => toast('Poll Rules overlay URL copied'));
    });
}
