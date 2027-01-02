/**
 * Subathon Timer Math UI Module (Timer A / Timer B, Tiers, Diminishing Returns,
 * Subtract-Time Rules, Safety Caps, and Live Math Simulator).
 */

import {
    state,
    $,
    esc,
    toast,
    api,
    jsonBody,
    secToMinSec,
    fromMinSec,
    secToHrMin,
    fromHrMin,
    formatDuration
} from './timers-state.js';

let activeTimerSlot = 'primary';

export function getActiveTimerSlot() {
    return activeTimerSlot;
}

export function setActiveTimerSlot(slot) {
    activeTimerSlot = slot === 'secondary' ? 'secondary' : 'primary';
    $('sb-slot-primary')?.classList.toggle('active', activeTimerSlot === 'primary');
    $('sb-slot-secondary')?.classList.toggle('active', activeTimerSlot === 'secondary');
    renderTimerSlotEditor();
}

export function getSlotProfile(slot = activeTimerSlot) {
    const cfg = state.subathonData?.config;
    if (!cfg) return null;
    if (!cfg.timers) {
        cfg.timers = {
            primary: { targetTimerId: cfg.targetTimerId, rules: cfg.rules, caps: cfg.caps },
            secondary: { enabled: false, label: 'Timer B', targetTimerId: '', rules: {}, caps: {} }
        };
    }
    return cfg.timers[slot] || cfg.timers.primary;
}

export function renderTimerSlotEditor() {
    const profile = getSlotProfile();
    if (!profile) return;
    const r = profile.rules || {};
    const caps = profile.caps || {};
    const dr = profile.diminishingReturns || {};
    const ef = profile.eventFilter || { mode: 'all' };

    // Secondary timer visibility & enable toggle
    const secRow = $('sb-slot-secondary-row');
    if (secRow) secRow.hidden = activeTimerSlot !== 'secondary';
    if ($('sb-slot-enabled')) $('sb-slot-enabled').checked = profile.enabled !== false;
    if ($('sb-slot-label')) $('sb-slot-label').value = profile.label || (activeTimerSlot === 'secondary' ? 'Timer B' : 'Main Subathon Timer');
    if ($('sb-slot-filter-mode')) $('sb-slot-filter-mode').value = ef.mode || 'all';
    if ($('sb-slot-filter-cent')) $('sb-slot-filter-cent').value = ef.centCode ?? '';
    if ($('sb-slot-filter-bit')) $('sb-slot-filter-bit').value = ef.bitSuffix ?? '';
    if ($('sb-slot-filter-code-row')) $('sb-slot-filter-code-row').hidden = (ef.mode || 'all') !== 'cent_code';

    // Target timer dropdown
    const targetSel = $('subathon-target-timer');
    if (targetSel) {
        const countdowns = Object.values(state.timersData || {}).filter(t => t.kind === 'countdown');
        const currentTarget = profile.targetTimerId || '';
        const options = [];
        if (activeTimerSlot === 'secondary') {
            options.push(`<option value=""${!currentTarget ? ' selected' : ''}>(None selected)</option>`);
        }
        countdowns.forEach(t => {
            options.push(`<option value="${esc(t.id)}"${t.id === currentTarget ? ' selected' : ''}>${esc(t.label || t.id)} (${esc(t.id)})</option>`);
        });
        if (currentTarget && !countdowns.find(t => t.id === currentTarget)) {
            options.push(`<option value="${esc(currentTarget)}" selected>${esc(currentTarget)} (Missing timer)</option>`);
        }
        targetSel.innerHTML = options.length ? options.join('') : '<option value="subathon">subathon (create countdown first)</option>';
    }

    // Subs
    if ($('sb-subs-enabled')) $('sb-subs-enabled').checked = r.subs?.enabled !== false;
    const t1 = secToMinSec(r.subs?.tier1Seconds ?? 120);
    if ($('sb-sub-t1-min')) $('sb-sub-t1-min').value = t1.min;
    if ($('sb-sub-t1-sec')) $('sb-sub-t1-sec').value = t1.sec;
    const t2 = secToMinSec(r.subs?.tier2Seconds ?? 240);
    if ($('sb-sub-t2-min')) $('sb-sub-t2-min').value = t2.min;
    if ($('sb-sub-t2-sec')) $('sb-sub-t2-sec').value = t2.sec;
    const t3 = secToMinSec(r.subs?.tier3Seconds ?? 600);
    if ($('sb-sub-t3-min')) $('sb-sub-t3-min').value = t3.min;
    if ($('sb-sub-t3-sec')) $('sb-sub-t3-sec').value = t3.sec;
    const gift = secToMinSec(r.subs?.giftSecondsPerSub ?? 120);
    if ($('sb-sub-gift-min')) $('sb-sub-gift-min').value = gift.min;
    if ($('sb-sub-gift-sec')) $('sb-sub-gift-sec').value = gift.sec;

    // Donations
    const d = r.donations || {};
    if ($('sb-donations-enabled')) $('sb-donations-enabled').checked = d.enabled !== false;
    if ($('sb-donations-pricing-mode')) $('sb-donations-pricing-mode').value = d.pricingMode || 'linear';
    const donRate = secToMinSec(d.secondsPerDollar ?? 60);
    if ($('sb-donations-rate-min')) $('sb-donations-rate-min').value = donRate.min;
    if ($('sb-donations-rate-sec')) $('sb-donations-rate-sec').value = donRate.sec;
    if ($('sb-donations-min')) $('sb-donations-min').value = d.minAmount ?? 1;
    if ($('sb-donations-step-unit')) $('sb-donations-step-unit').value = d.stepUnitDollars ?? 5;
    const stepTime = secToMinSec(d.stepSeconds ?? 300);
    if ($('sb-donations-step-min')) $('sb-donations-step-min').value = stepTime.min;
    if ($('sb-donations-step-sec')) $('sb-donations-step-sec').value = stepTime.sec;
    if ($('sb-donations-step-policy')) $('sb-donations-step-policy').value = d.stepPolicy || 'floor';
    if ($('sb-donations-tier-mode')) $('sb-donations-tier-mode').value = d.tierMode || 'bracket';

    // Donation subtract rule
    if ($('sb-donations-sub-enabled')) $('sb-donations-sub-enabled').checked = Boolean(d.subtract?.enabled);
    if ($('sb-donations-sub-code')) $('sb-donations-sub-code').value = d.subtract?.centCode ?? 99;
    if ($('sb-donations-sub-mult')) $('sb-donations-sub-mult').value = d.subtract?.rateMultiplier ?? 1;
    if ($('sb-donations-sub-label')) $('sb-donations-sub-label').value = d.subtract?.label || 'Subtract Time';

    syncDonationModeVisibility();
    renderDonationTiersList();
    renderExactAmountsList();

    // Bits
    const b = r.bits || {};
    if ($('sb-bits-enabled')) $('sb-bits-enabled').checked = b.enabled !== false;
    if ($('sb-bits-pricing-mode')) $('sb-bits-pricing-mode').value = b.pricingMode || 'linear';
    const bitsRate = secToMinSec(b.secondsPer100Bits ?? 30);
    if ($('sb-bits-rate-min')) $('sb-bits-rate-min').value = bitsRate.min;
    if ($('sb-bits-rate-sec')) $('sb-bits-rate-sec').value = bitsRate.sec;
    if ($('sb-bits-min')) $('sb-bits-min').value = b.minBits ?? 100;
    if ($('sb-bits-step-unit')) $('sb-bits-step-unit').value = b.stepUnitBits ?? 500;
    const bStep = secToMinSec(b.stepSeconds ?? 150);
    if ($('sb-bits-step-min')) $('sb-bits-step-min').value = bStep.min;
    if ($('sb-bits-step-sec')) $('sb-bits-step-sec').value = bStep.sec;
    if ($('sb-bits-step-policy')) $('sb-bits-step-policy').value = b.stepPolicy || 'floor';
    if ($('sb-bits-sub-enabled')) $('sb-bits-sub-enabled').checked = Boolean(b.subtract?.enabled);
    if ($('sb-bits-sub-code')) $('sb-bits-sub-code').value = b.subtract?.bitSuffix ?? 99;
    syncBitsModeVisibility();

    // Follows & Raids
    if ($('sb-follows-enabled')) $('sb-follows-enabled').checked = r.follows?.enabled === true;
    const fol = secToMinSec(r.follows?.seconds ?? 15);
    if ($('sb-follows-min')) $('sb-follows-min').value = fol.min;
    if ($('sb-follows-sec')) $('sb-follows-sec').value = fol.sec;
    if ($('sb-raids-enabled')) $('sb-raids-enabled').checked = r.raids?.enabled !== false;
    const rb = secToMinSec(r.raids?.baseSeconds ?? 30);
    if ($('sb-raids-base-min')) $('sb-raids-base-min').value = rb.min;
    if ($('sb-raids-base-sec')) $('sb-raids-base-sec').value = rb.sec;
    if ($('sb-raids-per-viewer')) $('sb-raids-per-viewer').value = r.raids?.secondsPerViewer ?? 2;

    // Diminishing Returns
    if ($('sb-decay-enabled')) $('sb-decay-enabled').checked = Boolean(dr.enabled);
    if ($('sb-decay-metric')) $('sb-decay-metric').value = dr.metric || 'elapsed_hours';
    if ($('sb-decay-apply-subs')) $('sb-decay-apply-subs').checked = dr.applyToSubs !== false;
    if ($('sb-decay-apply-donations')) $('sb-decay-apply-donations').checked = dr.applyToDonations !== false;
    if ($('sb-decay-apply-bits')) $('sb-decay-apply-bits').checked = dr.applyToBits !== false;
    if ($('sb-decay-apply-exact')) $('sb-decay-apply-exact').checked = Boolean(dr.applyToExact);
    if ($('sb-decay-body')) $('sb-decay-body').hidden = !dr.enabled;
    renderDecayStagesList();

    // Safety Caps
    const capMax = secToHrMin(caps.maxRemainingSeconds ?? 43200);
    if ($('sb-cap-hours')) $('sb-cap-hours').value = capMax.hr;
    if ($('sb-cap-mins')) $('sb-cap-mins').value = capMax.min;
    const capFloor = secToMinSec(caps.minRemainingSeconds ?? 0);
    if ($('sb-cap-floor-min')) $('sb-cap-floor-min').value = capFloor.min;
    if ($('sb-cap-floor-sec')) $('sb-cap-floor-sec').value = capFloor.sec;
    const capTotal = secToHrMin(caps.maxTotalAddedSeconds ?? 0);
    if ($('sb-cap-total-hours')) $('sb-cap-total-hours').value = capTotal.hr;
    if ($('sb-cap-total-mins')) $('sb-cap-total-mins').value = capTotal.min;
    const capEvent = secToMinSec(caps.maxSecondsPerEvent ?? 0);
    if ($('sb-cap-event-min')) $('sb-cap-event-min').value = capEvent.min;
    if ($('sb-cap-event-sec')) $('sb-cap-event-sec').value = capEvent.sec;

    renderEffectiveMathPreview();
}

export function renderRuleSummaryPills(patch) {
    const p = patch || collectSlotProfilePatch();
    if (!p) return;
    const fmt = (sec, signed = true) => window.SubathonMath
        ? window.SubathonMath.formatDurationSeconds(sec, { signed })
        : `${signed && sec >= 0 ? '+' : ''}${formatDuration(Math.abs(sec))}`;

    // Donations summary
    const donPill = $('sb-sum-donations');
    if (donPill) {
        const d = p.rules.donations;
        if (!d.enabled) {
            donPill.textContent = 'Off';
            donPill.className = 'sb-acc-summary-pill is-off';
        } else {
            const parts = [];
            if (d.pricingMode === 'step') {
                parts.push(`$${d.stepUnitDollars} = ${fmt(d.stepSeconds)}`);
            } else if (d.pricingMode === 'tiered') {
                parts.push(`${(d.tiers || []).length} Tiers (${d.tierMode === 'progressive' ? 'Prog' : 'Bracket'})`);
            } else {
                parts.push(`$1 = ${fmt(d.secondsPerDollar)}`);
            }
            if (d.subtract?.enabled) parts.push(`Sub .${String(d.subtract.centCode).padStart(2, '0')}`);
            if ((d.exactAmounts || []).length) parts.push(`${d.exactAmounts.length} Exact`);
            donPill.textContent = parts.join(' · ');
            donPill.className = 'sb-acc-summary-pill is-active';
        }
    }

    // Subs summary
    const subPill = $('sb-sum-subs');
    if (subPill) {
        const s = p.rules.subs;
        if (!s.enabled) {
            subPill.textContent = 'Off';
            subPill.className = 'sb-acc-summary-pill is-off';
        } else {
            subPill.textContent = `T1 ${fmt(s.tier1Seconds)} · T3 ${fmt(s.tier3Seconds)} · Gift ${fmt(s.giftSecondsPerSub)}`;
            subPill.className = 'sb-acc-summary-pill is-active';
        }
    }

    // Bits summary
    const bitsPill = $('sb-sum-bits');
    if (bitsPill) {
        const b = p.rules.bits;
        if (!b.enabled) {
            bitsPill.textContent = 'Off';
            bitsPill.className = 'sb-acc-summary-pill is-off';
        } else {
            const parts = [
                b.pricingMode === 'step'
                    ? `${b.stepUnitBits}b = ${fmt(b.stepSeconds)}`
                    : `100b = ${fmt(b.secondsPer100Bits)}`
            ];
            if (b.subtract?.enabled) parts.push(`Sub +${String(b.subtract.bitSuffix).padStart(2, '0')}`);
            bitsPill.textContent = parts.join(' · ');
            bitsPill.className = 'sb-acc-summary-pill is-active';
        }
    }

    // Decay summary
    const decayPill = $('sb-sum-decay');
    if (decayPill) {
        const dr = p.diminishingReturns;
        if (!dr.enabled) {
            decayPill.textContent = 'Off';
            decayPill.className = 'sb-acc-summary-pill is-off';
        } else {
            const active = window.SubathonMath
                ? window.SubathonMath.resolveDecayStage(p, {
                    sessionStartedAt: state.subathonData?.state?.sessionStartedAt,
                    totalTimeAddedSeconds: state.subathonData?.state?.totalTimeAddedSeconds || 0,
                    totalDonations: state.subathonData?.state?.totalDonations || 0
                })
                : { multiplier: 1, label: 'Active' };
            decayPill.textContent = `${active.label || 'Active'} (${Math.round((active.multiplier || 1) * 100)}%)`;
            decayPill.className = 'sb-acc-summary-pill is-active';
        }
    }

    // Social summary
    const socialPill = $('sb-sum-social');
    if (socialPill) {
        const parts = [];
        if (p.rules.follows?.enabled) parts.push(`Follow ${fmt(p.rules.follows.seconds)}`);
        if (p.rules.raids?.enabled) parts.push(`Raid ${fmt(p.rules.raids.baseSeconds)} + ${p.rules.raids.secondsPerViewer}s/v`);
        socialPill.textContent = parts.length ? parts.join(' · ') : 'Off';
        socialPill.className = `sb-acc-summary-pill ${parts.length ? 'is-active' : 'is-off'}`;
    }

    // Caps summary
    const capsPill = $('sb-sum-caps');
    if (capsPill) {
        const c = p.caps || {};
        const parts = [];
        if (c.maxRemainingSeconds > 0) parts.push(`Max ${fmt(c.maxRemainingSeconds, false)}`);
        if (c.minRemainingSeconds > 0) parts.push(`Floor ${fmt(c.minRemainingSeconds, false)}`);
        if (c.maxTotalAddedSeconds > 0) parts.push(`Session ${fmt(c.maxTotalAddedSeconds, false)}`);
        if (c.maxSecondsPerEvent > 0) parts.push(`Event ${fmt(c.maxSecondsPerEvent, false)}`);
        capsPill.textContent = parts.length ? parts.join(' · ') : 'No caps';
        capsPill.className = `sb-acc-summary-pill ${parts.length ? 'is-active' : ''}`;
    }
}

export function renderLiveCheatSheet(patch) {
    const host = $('sb-live-cheatsheet');
    if (!host || !window.SubathonMath || !state.subathonData?.config) return;
    const cfg = state.subathonData.config;
    const p = window.SubathonMath.normalizeTimerProfile(patch || collectSlotProfilePatch() || getSlotProfile());
    const ctx = {
        sessionStartedAt: state.subathonData.state?.sessionStartedAt,
        totalTimeAddedSeconds: state.subathonData.state?.totalTimeAddedSeconds || 0,
        totalDonations: state.subathonData.state?.totalDonations || 0,
        boostMultiplier: cfg.activeMultiplier || 1
    };

    const items = [];
    const evalItem = (label, ev, extraClass = '') => {
        const r = window.SubathonMath.evaluateTimerEvent(p, ev, ctx);
        if (!r.matched) return;
        const val = window.SubathonMath.formatDurationSeconds(r.deltaSeconds, { signed: true });
        items.push({ label, val, cls: r.deltaSeconds < 0 ? 'is-sub' : extraClass });
    };

    if (p.rules.donations?.enabled) {
        const d = p.rules.donations;
        const sample1 = d.pricingMode === 'step' ? (d.stepUnitDollars || 5) : 5;
        const sample2 = d.pricingMode === 'step' ? (d.stepUnitDollars || 5) * 2 : 20;
        evalItem(`$${sample1.toFixed(0)} Tip`, { type: 'donation', amount: sample1, user: 'Viewer' });
        evalItem(`$${sample2.toFixed(0)} Tip`, { type: 'donation', amount: sample2, user: 'Viewer' });
        if (d.subtract?.enabled) {
            const subAmt = 5 + (Number(d.subtract.centCode) || 99) / 100;
            evalItem(`$${subAmt.toFixed(2)} Tip`, { type: 'donation', amount: subAmt, user: 'Viewer' });
        }
        (d.exactAmounts || []).slice(0, 2).forEach(ea => {
            const v = window.SubathonMath.formatDurationSeconds(ea.seconds, { signed: true });
            items.push({
                label: `$${Number(ea.amount).toFixed(2)}${ea.label ? ` ${ea.label}` : ''}`,
                val: v,
                cls: ea.seconds < 0 ? 'is-sub' : ''
            });
        });
    }
    if (p.rules.subs?.enabled) {
        evalItem('Tier 1 Sub', { type: 'sub', tier: '1000', user: 'Viewer' });
    }
    if (p.rules.bits?.enabled) {
        const bAmt = p.rules.bits.pricingMode === 'step' ? (p.rules.bits.stepUnitBits || 500) : 500;
        evalItem(`${bAmt} Bits`, { type: 'bits', amount: bAmt, user: 'Viewer' });
    }

    if (!items.length) {
        host.innerHTML = '<div class="hint" style="grid-column:1 / -1;">Enable at least one event rule to see live calculated examples.</div>';
        return;
    }
    host.innerHTML = items.slice(0, 6).map(it => `
        <div class="sb-cheat-chip ${it.cls}">
            <span class="sb-cheat-k">${esc(it.label)}</span>
            <span class="sb-cheat-v">${esc(it.val)}</span>
        </div>`).join('');
}

export function syncDonationModeVisibility() {
    const mode = $('sb-donations-pricing-mode')?.value || 'linear';
    if ($('sb-donations-linear-wrap')) $('sb-donations-linear-wrap').hidden = mode !== 'linear';
    if ($('sb-donations-step-wrap')) $('sb-donations-step-wrap').hidden = mode !== 'step';
    if ($('sb-donations-tiered-wrap')) $('sb-donations-tiered-wrap').hidden = mode !== 'tiered';
}

export function syncBitsModeVisibility() {
    const mode = $('sb-bits-pricing-mode')?.value || 'linear';
    if ($('sb-bits-linear-wrap')) $('sb-bits-linear-wrap').hidden = mode !== 'linear';
    if ($('sb-bits-step-wrap')) $('sb-bits-step-wrap').hidden = mode !== 'step';
}

export function renderDonationTiersList() {
    const host = $('sb-donation-tiers-list');
    const profile = getSlotProfile();
    if (!host || !profile) return;
    const tiers = profile.rules?.donations?.tiers || [];
    if (!tiers.length) {
        host.innerHTML = '<div class="hint">No tiers configured. Add a tier below.</div>';
        return;
    }
    host.innerHTML = tiers.map((t, idx) => `
        <div class="sb-tier-row" data-tier-idx="${idx}" style="display:grid; grid-template-columns:80px 80px 88px 1fr auto; gap:6px; align-items:center; padding:6px 8px; background:var(--bg-inset); border:1px solid var(--border); border-radius:6px;">
            <input type="number" step="0.01" min="0" value="${t.minAmount}" data-tier-field="minAmount" title="Min $" aria-label="Tier min dollars">
            <input type="number" step="0.01" min="0" value="${t.maxAmount ?? ''}" placeholder="∞" data-tier-field="maxAmount" title="Max $ (blank = unlimited)" aria-label="Tier max dollars">
            <input type="number" step="1" min="0" value="${t.secondsPerDollar}" data-tier-field="secondsPerDollar" title="Seconds per $1" aria-label="Seconds per dollar">
            <input type="text" value="${esc(t.label || '')}" placeholder="Tier label" data-tier-field="label" aria-label="Tier label">
            <button type="button" class="btn sm danger" data-remove-tier="${idx}" title="Remove tier" aria-label="Remove tier">&times;</button>
        </div>`).join('');
}

export function renderExactAmountsList() {
    const list = $('sb-exact-list');
    const profile = getSlotProfile();
    if (!list || !profile) return;
    const exacts = profile.rules?.donations?.exactAmounts || [];
    if (!exacts.length) {
        list.innerHTML = '<div class="hint" style="font-size:0.75rem;">No exact amount overrides yet (supports positive +time or negative -time).</div>';
        return;
    }
    list.innerHTML = exacts.map((ea, idx) => {
        const isNeg = ea.seconds < 0;
        const formatted = window.SubathonMath
            ? window.SubathonMath.formatDurationSeconds(ea.seconds, { signed: true })
            : `${isNeg ? '-' : '+'}${formatDuration(Math.abs(ea.seconds))}`;
        return `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; padding:0.4rem 0.6rem; background:var(--bg-inset); border:1px solid var(--border); border-radius:6px; font-size:0.78rem;">
                <div>
                    <strong>$${Number(ea.amount).toFixed(2)}</strong> &rarr;
                    <span class="pill ${isNeg ? 'completed' : 'running'}">${esc(formatted)}</span>
                    ${ea.label ? `<span style="color:var(--text-muted); margin-left:0.3rem;">${esc(ea.label)}</span>` : ''}
                </div>
                <button type="button" class="btn sm danger" data-remove-exact="${idx}" title="Remove rule">&times;</button>
            </div>`;
    }).join('');
}

export function renderDecayStagesList() {
    const host = $('sb-decay-stages-list');
    const profile = getSlotProfile();
    if (!host || !profile) return;
    const dr = profile.diminishingReturns || {};
    const stages = dr.stages || [];
    const metricUnit = {
        elapsed_hours: 'hrs elapsed',
        total_time_added_hours: 'hrs added',
        total_raised: '$ raised',
        remaining_hours: 'hrs remaining',
        manual: 'stage'
    }[dr.metric || 'elapsed_hours'] || '';

    const activeDecay = window.SubathonMath
        ? window.SubathonMath.resolveDecayStage(profile, {
            sessionStartedAt: state.subathonData?.state?.sessionStartedAt,
            totalTimeAddedSeconds: state.subathonData?.state?.totalTimeAddedSeconds || 0,
            totalDonations: state.subathonData?.state?.totalDonations || 0
        })
        : { stageIndex: 0 };

    host.innerHTML = stages.map((st, idx) => {
        const isCurrent = dr.enabled && activeDecay.stageIndex === idx;
        return `
            <div class="sb-decay-row" data-decay-idx="${idx}" style="display:grid; grid-template-columns:86px 76px 1fr auto auto; gap:6px; align-items:center; padding:6px 8px; background:var(--bg-inset); border:1px solid ${isCurrent ? 'var(--accent)' : 'var(--border)'}; border-radius:6px;">
                <input type="number" step="0.5" min="0" value="${st.threshold}" data-decay-field="threshold" title="Threshold (${esc(metricUnit)})">
                <input type="number" step="5" min="5" max="200" value="${Math.round((st.multiplier || 1) * 100)}" data-decay-field="percent" title="Rate %">
                <input type="text" value="${esc(st.label || '')}" placeholder="Stage label" data-decay-field="label">
                <button type="button" class="btn sm ${isCurrent ? 'primary' : ''}" data-activate-decay="${idx}" title="Force this stage live">${isCurrent ? 'Active' : 'Use'}</button>
                <button type="button" class="btn sm danger" data-remove-decay="${idx}" title="Remove stage">&times;</button>
            </div>`;
    }).join('');
}

export function collectSlotProfilePatch() {
    const profile = getSlotProfile();
    if (!profile) return null;

    // Sync inline tier rows
    const tiers = [];
    document.querySelectorAll('#sb-donation-tiers-list [data-tier-idx]').forEach(row => {
        const minAmount = parseFloat(row.querySelector('[data-tier-field="minAmount"]')?.value) || 0;
        const maxRaw = row.querySelector('[data-tier-field="maxAmount"]')?.value;
        const maxAmount = maxRaw === '' || maxRaw === undefined ? null : parseFloat(maxRaw);
        const secondsPerDollar = parseInt(row.querySelector('[data-tier-field="secondsPerDollar"]')?.value, 10) || 0;
        const label = row.querySelector('[data-tier-field="label"]')?.value || '';
        tiers.push({ minAmount, maxAmount, secondsPerDollar, label });
    });

    const stages = [];
    document.querySelectorAll('#sb-decay-stages-list [data-decay-idx]').forEach(row => {
        const threshold = parseFloat(row.querySelector('[data-decay-field="threshold"]')?.value) || 0;
        const pct = parseFloat(row.querySelector('[data-decay-field="percent"]')?.value) || 100;
        const label = row.querySelector('[data-decay-field="label"]')?.value || '';
        stages.push({ threshold, multiplier: Math.max(0.05, Math.min(2, pct / 100)), label });
    });

    const filterMode = $('sb-slot-filter-mode')?.value || 'all';
    const filterCentRaw = $('sb-slot-filter-cent')?.value;
    const filterBitRaw = $('sb-slot-filter-bit')?.value;

    return {
        enabled: activeTimerSlot === 'primary' ? true : Boolean($('sb-slot-enabled')?.checked),
        label: $('sb-slot-label')?.value?.trim() || profile.label,
        targetTimerId: $('subathon-target-timer')?.value || (activeTimerSlot === 'primary' ? 'subathon' : ''),
        eventFilter: {
            mode: filterMode,
            centCode: filterCentRaw === '' || filterCentRaw === undefined ? null : parseInt(filterCentRaw, 10),
            bitSuffix: filterBitRaw === '' || filterBitRaw === undefined ? null : parseInt(filterBitRaw, 10)
        },
        rules: {
            subs: {
                enabled: Boolean($('sb-subs-enabled')?.checked),
                tier1Seconds: fromMinSec($('sb-sub-t1-min'), $('sb-sub-t1-sec'), 120),
                tier2Seconds: fromMinSec($('sb-sub-t2-min'), $('sb-sub-t2-sec'), 240),
                tier3Seconds: fromMinSec($('sb-sub-t3-min'), $('sb-sub-t3-sec'), 600),
                giftSecondsPerSub: fromMinSec($('sb-sub-gift-min'), $('sb-sub-gift-sec'), 120)
            },
            donations: {
                enabled: Boolean($('sb-donations-enabled')?.checked),
                pricingMode: $('sb-donations-pricing-mode')?.value || 'linear',
                secondsPerDollar: fromMinSec($('sb-donations-rate-min'), $('sb-donations-rate-sec'), 60),
                minAmount: parseFloat($('sb-donations-min')?.value) || 0,
                stepUnitDollars: parseFloat($('sb-donations-step-unit')?.value) || 5,
                stepSeconds: fromMinSec($('sb-donations-step-min'), $('sb-donations-step-sec'), 300),
                stepPolicy: $('sb-donations-step-policy')?.value || 'floor',
                tierMode: $('sb-donations-tier-mode')?.value || 'bracket',
                tiers: tiers.length ? tiers : (profile.rules?.donations?.tiers || []),
                subtract: {
                    enabled: Boolean($('sb-donations-sub-enabled')?.checked),
                    centCode: parseInt($('sb-donations-sub-code')?.value, 10) || 99,
                    rateMultiplier: parseFloat($('sb-donations-sub-mult')?.value) || 1.0,
                    label: $('sb-donations-sub-label')?.value?.trim() || 'Subtract Time'
                },
                exactAmounts: profile.rules?.donations?.exactAmounts || []
            },
            bits: {
                enabled: Boolean($('sb-bits-enabled')?.checked),
                pricingMode: $('sb-bits-pricing-mode')?.value || 'linear',
                secondsPer100Bits: fromMinSec($('sb-bits-rate-min'), $('sb-bits-rate-sec'), 30),
                minBits: parseInt($('sb-bits-min')?.value, 10) || 0,
                stepUnitBits: parseInt($('sb-bits-step-unit')?.value, 10) || 500,
                stepSeconds: fromMinSec($('sb-bits-step-min'), $('sb-bits-step-sec'), 150),
                stepPolicy: $('sb-bits-step-policy')?.value || 'floor',
                subtract: {
                    enabled: Boolean($('sb-bits-sub-enabled')?.checked),
                    bitSuffix: parseInt($('sb-bits-sub-code')?.value, 10) || 99,
                    rateMultiplier: 1.0,
                    label: 'Subtract Time'
                }
            },
            follows: {
                enabled: Boolean($('sb-follows-enabled')?.checked),
                seconds: fromMinSec($('sb-follows-min'), $('sb-follows-sec'), 15)
            },
            raids: {
                enabled: Boolean($('sb-raids-enabled')?.checked),
                baseSeconds: fromMinSec($('sb-raids-base-min'), $('sb-raids-base-sec'), 30),
                secondsPerViewer: parseInt($('sb-raids-per-viewer')?.value, 10) || 0
            }
        },
        diminishingReturns: {
            enabled: Boolean($('sb-decay-enabled')?.checked),
            metric: $('sb-decay-metric')?.value || 'elapsed_hours',
            manualStageIndex: profile.diminishingReturns?.manualStageIndex ?? null,
            applyToSubs: Boolean($('sb-decay-apply-subs')?.checked),
            applyToDonations: Boolean($('sb-decay-apply-donations')?.checked),
            applyToBits: Boolean($('sb-decay-apply-bits')?.checked),
            applyToExact: Boolean($('sb-decay-apply-exact')?.checked),
            stages: stages.length ? stages : (profile.diminishingReturns?.stages || [])
        },
        caps: {
            maxRemainingSeconds: fromHrMin($('sb-cap-hours'), $('sb-cap-mins')),
            minRemainingSeconds: fromMinSec($('sb-cap-floor-min'), $('sb-cap-floor-sec'), 0),
            maxTotalAddedSeconds: fromHrMin($('sb-cap-total-hours'), $('sb-cap-total-mins')),
            maxSecondsPerEvent: fromMinSec($('sb-cap-event-min'), $('sb-cap-event-sec'), 0)
        }
    };
}

export function renderEffectiveMathPreview() {
    const patch = collectSlotProfilePatch();
    renderRuleSummaryPills(patch);
    renderLiveCheatSheet(patch);

    const out = $('sb-sim-result');
    if (!out || !window.SubathonMath || !state.subathonData?.config) return;
    const type = $('sb-sim-type')?.value || 'donation';
    const rawVal = parseFloat($('sb-sim-amount')?.value) || 0;
    const msg = $('sb-sim-message')?.value || '';
    const cfg = state.subathonData.config;
    const mode = cfg.mode || 'timer';

    const ev = type === 'donation'
        ? { type: 'donation', amount: rawVal, user: 'TestViewer', message: msg }
        : type === 'bits'
            ? { type: 'bits', amount: Math.round(rawVal), user: 'TestViewer', message: msg }
            : type === 'sub_t1'
                ? { type: 'sub', tier: '1000', user: 'TestViewer' }
                : type === 'gift_5'
                    ? { type: 'gift', count: Math.max(1, Math.round(rawVal || 5)), user: 'TestViewer' }
                    : { type: 'raid', viewers: Math.max(1, Math.round(rawVal || 25)), user: 'TestViewer' };

    if (mode === 'poll' && (ev.type === 'donation' || ev.type === 'bits')) {
        const res = window.SubathonMath.evaluatePollEvent(cfg.poll, ev);
        if (res.matched) {
            out.innerHTML = `<span class="pill running">Poll Vote</span> <strong>${esc(res.label)}</strong> <span style="color:var(--text-muted);">(${esc(res.matchedVia)})</span>`;
        } else {
            out.innerHTML = `<span class="pill paused">Ignored / Unmatched</span> <strong>${esc(res.reason)}</strong>${cfg.poll?.unmatchedPolicy === 'inbox' ? ' &rarr; Queues to Operator Inbox' : ''}`;
        }
        return;
    }

    const profile = window.SubathonMath.normalizeTimerProfile(patch || getSlotProfile());
    const res = window.SubathonMath.evaluateTimerEvent(profile, ev, {
        sessionStartedAt: state.subathonData.state?.sessionStartedAt,
        totalTimeAddedSeconds: state.subathonData.state?.totalTimeAddedSeconds || 0,
        totalDonations: state.subathonData.state?.totalDonations || 0,
        boostMultiplier: cfg.activeMultiplier || 1
    });

    if (res.matched) {
        const cls = res.deltaSeconds < 0 ? 'completed' : 'running';
        const deltaStr = window.SubathonMath.formatDurationSeconds(res.deltaSeconds, { signed: true });
        out.innerHTML = `<span class="pill ${cls}">${esc(deltaStr)}</span> <strong>${esc(res.label)}</strong> <span style="color:var(--text-muted);">— ${esc(res.breakdown)}</span>`;
    } else {
        out.innerHTML = `<span class="pill paused">No Time Change</span> <span style="color:var(--text-muted);">${esc(res.reason)}</span>`;
    }
}

export function initSubathonMathUI({ onSaved }) {
    $('sb-slot-primary')?.addEventListener('click', () => setActiveTimerSlot('primary'));
    $('sb-slot-secondary')?.addEventListener('click', () => setActiveTimerSlot('secondary'));

    $('sb-slot-filter-mode')?.addEventListener('change', () => {
        if ($('sb-slot-filter-code-row')) {
            $('sb-slot-filter-code-row').hidden = $('sb-slot-filter-mode').value !== 'cent_code';
        }
    });

    $('sb-donations-pricing-mode')?.addEventListener('change', () => {
        syncDonationModeVisibility();
        renderEffectiveMathPreview();
    });
    $('sb-bits-pricing-mode')?.addEventListener('change', () => {
        syncBitsModeVisibility();
        renderEffectiveMathPreview();
    });
    $('sb-decay-enabled')?.addEventListener('change', () => {
        if ($('sb-decay-body')) $('sb-decay-body').hidden = !$('sb-decay-enabled').checked;
        renderEffectiveMathPreview();
    });
    $('sb-decay-metric')?.addEventListener('change', () => {
        renderDecayStagesList();
        renderEffectiveMathPreview();
    });

    // Add / Remove Donation Tier
    $('sb-tier-add-btn')?.addEventListener('click', () => {
        const profile = getSlotProfile();
        if (!profile) return;
        profile.rules.donations.tiers = profile.rules.donations.tiers || [];
        const last = profile.rules.donations.tiers[profile.rules.donations.tiers.length - 1];
        const nextMin = last ? (last.maxAmount ? Number(last.maxAmount) + 0.01 : Number(last.minAmount) + 25) : 1;
        profile.rules.donations.tiers.push({
            minAmount: Number(nextMin.toFixed(2)),
            maxAmount: null,
            secondsPerDollar: (last?.secondsPerDollar || 60) + 30,
            label: `Tier ${profile.rules.donations.tiers.length + 1}`
        });
        renderDonationTiersList();
        renderEffectiveMathPreview();
    });

    $('sb-donation-tiers-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-remove-tier]');
        if (!btn) return;
        const idx = parseInt(btn.dataset.removeTier, 10);
        const profile = getSlotProfile();
        if (profile?.rules?.donations?.tiers) {
            profile.rules.donations.tiers.splice(idx, 1);
            renderDonationTiersList();
            renderEffectiveMathPreview();
        }
    });
    $('sb-donation-tiers-list')?.addEventListener('input', renderEffectiveMathPreview);

    // Add / Remove Exact Amount (now supports +Add OR -Subtract!)
    $('sb-exact-add')?.addEventListener('click', () => {
        const profile = getSlotProfile();
        if (!profile) return;
        const amt = parseFloat($('sb-exact-amount')?.value);
        const sign = $('sb-exact-sign')?.value === '-' ? -1 : 1;
        const secs = sign * fromMinSec($('sb-exact-min'), $('sb-exact-sec'), 0);
        const label = $('sb-exact-label')?.value.trim() || '';
        if (!amt || amt <= 0) { toast('Enter a valid dollar amount', 'error'); return; }
        if (secs === 0) { toast('Enter a non-zero duration', 'error'); return; }
        profile.rules.donations.exactAmounts = profile.rules.donations.exactAmounts || [];
        profile.rules.donations.exactAmounts.push({ amount: amt, seconds: secs, label });
        $('sb-exact-amount').value = '';
        $('sb-exact-min').value = '';
        $('sb-exact-sec').value = '';
        $('sb-exact-label').value = '';
        renderExactAmountsList();
        renderEffectiveMathPreview();
    });

    $('sb-exact-list')?.addEventListener('click', e => {
        const btn = e.target.closest('[data-remove-exact]');
        if (!btn) return;
        const idx = parseInt(btn.dataset.removeExact, 10);
        const profile = getSlotProfile();
        if (profile?.rules?.donations?.exactAmounts) {
            profile.rules.donations.exactAmounts.splice(idx, 1);
            renderExactAmountsList();
            renderEffectiveMathPreview();
        }
    });

    // Decay stage add / remove / live override
    $('sb-decay-add-btn')?.addEventListener('click', () => {
        const profile = getSlotProfile();
        if (!profile) return;
        profile.diminishingReturns.stages = profile.diminishingReturns.stages || [];
        const last = profile.diminishingReturns.stages[profile.diminishingReturns.stages.length - 1];
        profile.diminishingReturns.stages.push({
            threshold: last ? Number(last.threshold) + 4 : 0,
            multiplier: last ? Math.max(0.1, Number((last.multiplier - 0.25).toFixed(2))) : 1.0,
            label: `Stage ${profile.diminishingReturns.stages.length + 1}`
        });
        renderDecayStagesList();
    });

    $('sb-decay-auto-btn')?.addEventListener('click', async () => {
        try {
            await api('/api/subathon/decay/stage', jsonBody('POST', { timer: activeTimerSlot, stage: 'auto' }));
            toast('Diminishing returns returned to automatic progression');
            onSaved?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    $('sb-decay-stages-list')?.addEventListener('click', async e => {
        const rm = e.target.closest('[data-remove-decay]');
        if (rm) {
            const profile = getSlotProfile();
            profile?.diminishingReturns?.stages?.splice(parseInt(rm.dataset.removeDecay, 10), 1);
            renderDecayStagesList();
            return;
        }
        const act = e.target.closest('[data-activate-decay]');
        if (act) {
            try {
                await api('/api/subathon/decay/stage', jsonBody('POST', { timer: activeTimerSlot, stage: parseInt(act.dataset.activateDecay, 10) }));
                toast('Diminishing returns stage overridden');
                onSaved?.();
            } catch (err) {
                toast(err.message, 'error');
            }
        }
    });

    // Interactive Live Simulator & Quick-Fill Chips
    ['sb-sim-type', 'sb-sim-amount', 'sb-sim-message'].forEach(id => {
        $(id)?.addEventListener('input', renderEffectiveMathPreview);
        $(id)?.addEventListener('change', renderEffectiveMathPreview);
    });

    document.querySelectorAll('[data-sim-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
            const [type, val] = (btn.dataset.simPreset || '').split(':');
            if ($('sb-sim-type') && type) $('sb-sim-type').value = type;
            if ($('sb-sim-amount') && val !== undefined) $('sb-sim-amount').value = val;
            renderEffectiveMathPreview();
        });
    });

    document.querySelectorAll('[data-boost-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
            const [factor, mins] = (btn.dataset.boostPreset || '').split(',');
            if ($('hh-factor') && factor) $('hh-factor').value = factor;
            if ($('hh-minutes') && mins) $('hh-minutes').value = mins;
        });
    });

    $('sb-sim-fire-btn')?.addEventListener('click', async () => {
        const type = $('sb-sim-type')?.value || 'donation';
        const rawVal = parseFloat($('sb-sim-amount')?.value) || 0;
        const msg = $('sb-sim-message')?.value || '';
        const payload = type === 'donation'
            ? { type: 'donation', amount: rawVal, user: 'TestViewer', message: msg }
            : type === 'bits'
                ? { type: 'bits', amount: Math.round(rawVal), user: 'TestViewer', message: msg }
                : type === 'sub_t1'
                    ? { type: 'sub', tier: '1000', user: 'TestViewer' }
                    : type === 'gift_5'
                        ? { type: 'gift', count: Math.max(1, Math.round(rawVal || 5)), user: 'TestViewer' }
                        : { type: 'raid', viewers: Math.max(1, Math.round(rawVal || 25)), user: 'TestViewer' };
        try {
            const res = await api('/api/subathon/test', jsonBody('POST', payload));
            const r = res.result || {};
            if (r.applied && r.target === 'poll') {
                toast(`Poll vote recorded: ${r.evaluation?.label || 'Applied'}`);
            } else if (r.applied) {
                toast(`Applied ${window.SubathonMath.formatDurationSeconds(r.record.deltaSeconds, { signed: true })} (${r.record.label})`);
            } else if (r.queuedToInbox) {
                toast(`Unmatched (${r.reason}) — sent to Operator Unassigned Inbox`);
            } else {
                toast(`Not applied: ${r.reason || 'disabled'}`, 'error');
            }
            onSaved?.();
        } catch (err) {
            toast(err.message, 'error');
        }
    });
}
