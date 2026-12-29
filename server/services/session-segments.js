'use strict';

const { getSessionStreamInfo, getStreamInfoChangedAt } = require('./stream-info');

function parseTimestampMs(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (!raw) return NaN;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 1e11) return n;
    const parsed = Date.parse(String(raw));
    return Number.isFinite(parsed) ? parsed : NaN;
}

function parseNumericAmount(item, fallbackKey = 'amount') {
    if (item && typeof item.amountValue === 'number' && Number.isFinite(item.amountValue)) {
        return item.amountValue;
    }
    const raw = item?.[fallbackKey];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
        const cleaned = raw.replace(/[^0-9.-]/g, '');
        const parsed = parseFloat(cleaned);
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
}

function computeSessionSegments(data, logEntries = [], { isCurrent = false, nowMs = Date.now() } = {}) {
    const rawStreamInfo = getSessionStreamInfo(data, { current: isCurrent });
    const ordered = rawStreamInfo
        .map(entry => ({ ...entry, changedAt: getStreamInfoChangedAt(entry) }))
        .filter(entry => Number.isFinite(Date.parse(entry.changedAt || '')))
        .sort((a, b) => Date.parse(a.changedAt) - Date.parse(b.changedAt));

    if (!ordered.length) {
        return { segments: [], categorySegments: [] };
    }

    const samples = Array.isArray(data?.viewerStats?.samples) ? data.viewerStats.samples : [];
    const candidateEnds = [
        isCurrent ? nowMs : NaN,
        parseTimestampMs(data?.viewerStats?.streamEndedAt),
        parseTimestampMs(data?.lastUpdated),
        ...samples.map(s => parseTimestampMs(s?.ts)),
        ...logEntries.map(e => parseTimestampMs(e?.ts)),
        ...(data?.donations || []).map(d => parseTimestampMs(d?.timestamp ?? d?.time ?? d?.at)),
        ...(data?.bits || []).map(b => parseTimestampMs(b?.timestamp ?? b?.time ?? b?.at)),
        ...(data?.subscribers || []).map(s => parseTimestampMs(s?.timestamp ?? s?.time ?? s?.at)),
        ...(data?.giftSubs || []).map(g => parseTimestampMs(g?.timestamp ?? g?.time ?? g?.at)),
        ...(data?.followers || []).map(f => parseTimestampMs(f?.timestamp ?? f?.time ?? f?.at)),
        ...(data?.raids || []).map(r => parseTimestampMs(r?.timestamp ?? r?.time ?? r?.at)),
        Date.parse(ordered[ordered.length - 1].changedAt)
    ].filter(Number.isFinite);
    const sessionEndMs = candidateEnds.length ? Math.max(...candidateEnds) : nowMs;

    const MERGE_GAP_MS = 15 * 60 * 1000;
    const BLIP_MS = 30 * 1000;

    const rawSegments = ordered.map((entry, idx) => {
        const startTs = Date.parse(entry.changedAt);
        const nextStart = idx + 1 < ordered.length ? Date.parse(ordered[idx + 1].changedAt) : sessionEndMs;
        const closedAt = parseTimestampMs(entry.endedAt);
        let endTs = Number.isFinite(nextStart) ? nextStart : sessionEndMs;
        if (Number.isFinite(closedAt) && closedAt >= startTs && closedAt < endTs) {
            endTs = closedAt;
        }
        if (!Number.isFinite(endTs) || endTs < startTs) endTs = startTs;
        return {
            category: entry.category || '(No Category)',
            title: entry.title || '',
            startTs,
            endTs,
            durationMs: Math.max(0, endTs - startTs)
        };
    });

    // Drop fleeting <30s "(No Category)" blips sandwiched between identical categories (Twitch reconnect hiccups).
    const filteredSegments = rawSegments.filter((seg, idx) => {
        if (seg.category !== '(No Category)' || seg.durationMs >= BLIP_MS) return true;
        const prev = rawSegments[idx - 1];
        const next = rawSegments[idx + 1];
        return !(prev && next && prev.category.toLowerCase() === next.category.toLowerCase());
    });

    // Coalesce consecutive same-category segments separated by a short reconnect/crash gap (<= 15 min) or title edit.
    const mergedRaw = [];
    for (const seg of filteredSegments) {
        const prev = mergedRaw[mergedRaw.length - 1];
        if (prev
            && prev.category.toLowerCase() === seg.category.toLowerCase()
            && (seg.startTs - prev.endTs) <= MERGE_GAP_MS) {
            prev.endTs = Math.max(prev.endTs, seg.endTs);
            prev.durationMs += seg.durationMs;
            if (seg.title) prev.title = seg.title;
        } else {
            mergedRaw.push({ ...seg });
        }
    }

    const segments = mergedRaw.map((entry, idx) => ({
        index: idx,
        category: entry.category,
        title: entry.title,
        startTs: entry.startTs,
        endTs: entry.endTs,
        durationMs: entry.durationMs,
        messages: 0,
        uniqueChatters: 0,
        _chatters: new Set(),
        donationsCount: 0,
        donationsTotal: 0,
        cheersCount: 0,
        bitsTotal: 0,
        subsCount: 0,
        giftSubsCount: 0,
        followersCount: 0,
        raidsCount: 0,
        raidViewers: 0,
        peakViewers: null,
        avgViewers: null,
        _viewerSum: 0,
        _viewerSamples: 0
    }));

    const findSegment = ts => {
        if (!Number.isFinite(ts)) return null;
        for (let i = 0; i < segments.length; i++) {
            const seg = segments[i];
            const isLast = i === segments.length - 1;
            if (ts >= seg.startTs && (isLast ? ts <= seg.endTs : ts < seg.endTs)) {
                return seg;
            }
        }
        return null;
    };

    for (const entry of logEntries) {
        const ts = parseTimestampMs(entry?.ts);
        const seg = findSegment(ts);
        if (!seg) continue;
        if (!entry.event && !entry.donation) {
            seg.messages += 1;
            const user = String(entry.user || '').trim().toLowerCase();
            if (user) seg._chatters.add(user);
        }
    }

    for (const d of (data?.donations || [])) {
        const seg = findSegment(parseTimestampMs(d?.timestamp ?? d?.time ?? d?.at));
        if (!seg) continue;
        seg.donationsCount += 1;
        seg.donationsTotal += parseNumericAmount(d, 'amount');
    }

    for (const b of (data?.bits || [])) {
        const seg = findSegment(parseTimestampMs(b?.timestamp ?? b?.time ?? b?.at));
        if (!seg) continue;
        seg.cheersCount += 1;
        seg.bitsTotal += Math.round(parseNumericAmount(b, 'amount'));
    }

    for (const s of (data?.subscribers || [])) {
        const seg = findSegment(parseTimestampMs(s?.timestamp ?? s?.time ?? s?.at));
        if (!seg) continue;
        seg.subsCount += 1;
    }

    for (const g of (data?.giftSubs || [])) {
        const seg = findSegment(parseTimestampMs(g?.timestamp ?? g?.time ?? g?.at));
        if (!seg) continue;
        seg.giftSubsCount += Math.max(1, Number(g?.count) || 1);
    }

    for (const f of (data?.followers || [])) {
        const seg = findSegment(parseTimestampMs(f?.timestamp ?? f?.time ?? f?.at));
        if (!seg) continue;
        seg.followersCount += 1;
    }

    for (const r of (data?.raids || [])) {
        const seg = findSegment(parseTimestampMs(r?.timestamp ?? r?.time ?? r?.at));
        if (!seg) continue;
        seg.raidsCount += 1;
        seg.raidViewers += Math.max(0, Number(r?.viewers) || 0);
    }

    for (const sample of samples) {
        if (sample?.live === false) continue;
        const seg = findSegment(parseTimestampMs(sample?.ts));
        if (!seg) continue;
        const count = Number(sample?.count);
        if (!Number.isFinite(count)) continue;
        seg.peakViewers = seg.peakViewers === null ? count : Math.max(seg.peakViewers, count);
        seg._viewerSum += count;
        seg._viewerSamples += 1;
    }

    const byCategory = new Map();
    const cleanSegments = segments.map(seg => {
        const durationMin = seg.durationMs / 60000;
        const messagesPerMin = durationMin >= 0.5 ? Math.round((seg.messages / durationMin) * 10) / 10 : seg.messages;
        const avgViewers = seg._viewerSamples > 0 ? Math.round(seg._viewerSum / seg._viewerSamples) : null;
        const donationsTotal = Math.round(seg.donationsTotal * 100) / 100;

        const key = seg.category.toLowerCase();
        let group = byCategory.get(key);
        if (!group) {
            group = {
                category: seg.category,
                segmentCount: 0,
                ranges: [],
                durationMs: 0,
                messages: 0,
                _chatters: new Set(),
                donationsCount: 0,
                donationsTotal: 0,
                cheersCount: 0,
                bitsTotal: 0,
                subsCount: 0,
                giftSubsCount: 0,
                followersCount: 0,
                raidsCount: 0,
                raidViewers: 0,
                peakViewers: null,
                _viewerSum: 0,
                _viewerSamples: 0
            };
            byCategory.set(key, group);
        }
        group.segmentCount += 1;
        group.ranges.push({ startTs: seg.startTs, endTs: seg.endTs });
        group.durationMs += seg.durationMs;
        group.messages += seg.messages;
        for (const u of seg._chatters) group._chatters.add(u);
        group.donationsCount += seg.donationsCount;
        group.donationsTotal += donationsTotal;
        group.cheersCount += seg.cheersCount;
        group.bitsTotal += seg.bitsTotal;
        group.subsCount += seg.subsCount;
        group.giftSubsCount += seg.giftSubsCount;
        group.followersCount += seg.followersCount;
        group.raidsCount += seg.raidsCount;
        group.raidViewers += seg.raidViewers;
        if (seg.peakViewers !== null) {
            group.peakViewers = group.peakViewers === null ? seg.peakViewers : Math.max(group.peakViewers, seg.peakViewers);
        }
        group._viewerSum += seg._viewerSum;
        group._viewerSamples += seg._viewerSamples;

        return {
            index: seg.index,
            category: seg.category,
            title: seg.title,
            startTs: seg.startTs,
            endTs: seg.endTs,
            durationMs: seg.durationMs,
            messages: seg.messages,
            messagesPerMin,
            uniqueChatters: seg._chatters.size,
            donationsCount: seg.donationsCount,
            donationsTotal,
            cheersCount: seg.cheersCount,
            bitsTotal: seg.bitsTotal,
            subsCount: seg.subsCount,
            giftSubsCount: seg.giftSubsCount,
            followersCount: seg.followersCount,
            raidsCount: seg.raidsCount,
            raidViewers: seg.raidViewers,
            peakViewers: seg.peakViewers,
            avgViewers
        };
    });

    const categorySegments = [...byCategory.values()].map(group => {
        const durationMin = group.durationMs / 60000;
        return {
            category: group.category,
            segmentCount: group.segmentCount,
            ranges: group.ranges,
            durationMs: group.durationMs,
            messages: group.messages,
            messagesPerMin: durationMin >= 0.5 ? Math.round((group.messages / durationMin) * 10) / 10 : group.messages,
            uniqueChatters: group._chatters.size,
            donationsCount: group.donationsCount,
            donationsTotal: Math.round(group.donationsTotal * 100) / 100,
            cheersCount: group.cheersCount,
            bitsTotal: group.bitsTotal,
            subsCount: group.subsCount,
            giftSubsCount: group.giftSubsCount,
            followersCount: group.followersCount,
            raidsCount: group.raidsCount,
            raidViewers: group.raidViewers,
            peakViewers: group.peakViewers,
            avgViewers: group._viewerSamples > 0 ? Math.round(group._viewerSum / group._viewerSamples) : null
        };
    });

    return { segments: cleanSegments, categorySegments };
}

module.exports = { computeSessionSegments };
