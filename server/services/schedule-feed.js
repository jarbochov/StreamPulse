'use strict';

/**
 * Provider-agnostic Live Schedule Feed for StreamPulse.
 *
 * Any schedule provider (Ontime, external HTTP push, embedded NodeCG/custom host,
 * or future schedulers) publishes normalized schedule snapshots here.
 * Display Library (timeline), Twitch Category Sync, and overlay placeholders
 * consume this feed without coupling to any specific provider.
 */

function formatRelativeTime(diffMs, {
    prefix = false,
    soonLabel = 'SOON',
    soonThresholdMin = 0,
    relativePrefix = 'in '
} = {}) {
    const ms = Number(diffMs);
    const soonText = cleanStr(soonLabel, 32) || 'SOON';
    const thresh = Math.max(0, Number(soonThresholdMin) || 0);
    if (!Number.isFinite(ms) || ms <= 0) return soonText;
    const totalMins = Math.ceil(ms / 60000);
    if (totalMins <= thresh) return soonText;
    let body = '';
    if (totalMins <= 90) {
        body = `${totalMins} min`;
    } else {
        const days = Math.floor(totalMins / 1440);
        const hours = Math.floor((totalMins % 1440) / 60);
        const mins = totalMins % 60;
        const parts = [];
        if (days > 0) parts.push(`${days} d`);
        if (hours > 0) parts.push(`${hours} h`);
        if (mins > 0 || parts.length === 0) parts.push(`${mins} m`);
        body = parts.join(' ');
    }
    if (!prefix) return body;
    const pre = String(relativePrefix ?? 'in ');
    return pre ? (/\s$/.test(pre) ? `${pre}${body}` : `${pre} ${body}`) : body;
}

function cleanStr(val, max = 200) {
    return String(val ?? '').trim().slice(0, max);
}

function normalizeCatalogMeta(meta) {
    if (!meta || typeof meta !== 'object') return null;
    const entryId = cleanStr(meta.entryId, 80);
    const label = cleanStr(meta.label, 160);
    const icon = cleanStr(meta.icon || meta.coverArt, 500);
    const iconType = meta.iconType === 'icon' ? 'icon' : (icon ? 'image' : '');
    const color = cleanStr(meta.color, 40);
    if (!entryId && !label && !icon && !color) return null;
    return {
        entryId,
        label,
        icon,
        iconType,
        color,
        ...(meta.coverArt ? { coverArt: cleanStr(meta.coverArt, 500) } : {})
    };
}

function normalizeScheduleItem(raw = {}, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanStr(raw.title || raw.name, 160);
    const id = cleanStr(raw.id, 80) || `sched_${idx + 1}`;
    const expectedStartMs = Number.isFinite(Number(raw.expectedStartMs)) ? Number(raw.expectedStartMs) : null;
    const expectedEndMs = Number.isFinite(Number(raw.expectedEndMs)) ? Number(raw.expectedEndMs) : null;
    const durationMs = Number.isFinite(Number(raw.durationMs)) ? Math.max(0, Number(raw.durationMs)) : 0;
    const players = Array.isArray(raw.players)
        ? raw.players.map(p => cleanStr(p, 80)).filter(Boolean).slice(0, 12)
        : (typeof raw.players === 'string' && raw.players.trim() ? raw.players.split(',').map(s => cleanStr(s, 80)).filter(Boolean).slice(0, 12) : []);
    const commentators = Array.isArray(raw.commentators)
        ? raw.commentators.map(p => cleanStr(p, 80)).filter(Boolean).slice(0, 8)
        : [];
    const hosts = Array.isArray(raw.hosts)
        ? raw.hosts.map(p => cleanStr(p, 80)).filter(Boolean).slice(0, 8)
        : [];
    const tags = Array.isArray(raw.tags)
        ? raw.tags.map(t => cleanStr(t, 80)).filter(Boolean).slice(0, 24)
        : [];
    const tagsMeta = Array.isArray(raw.tagsMeta)
        ? raw.tagsMeta.map(normalizeCatalogMeta).filter(Boolean).slice(0, 24)
        : [];
    let resolvedRoles = null;
    if (raw.resolvedRoles && typeof raw.resolvedRoles === 'object') {
        const cleanRoles = {};
        for (const [rk, rv] of Object.entries(raw.resolvedRoles)) {
            const k = cleanStr(rk, 60);
            if (!k || !rv || typeof rv !== 'object') continue;
            cleanRoles[k] = {
                raw: cleanStr(rv.raw, 120),
                entryId: cleanStr(rv.entryId, 80),
                label: cleanStr(rv.label, 120),
                status: cleanStr(rv.status, 24)
            };
        }
        if (Object.keys(cleanRoles).length) resolvedRoles = cleanRoles;
    }
    const systemMeta = normalizeCatalogMeta(raw.systemMeta);
    const systemTechMeta = normalizeCatalogMeta(raw.systemTechMeta);
    const gameMeta = normalizeCatalogMeta(raw.gameMeta);
    const coverArt = cleanStr(raw.coverArt || gameMeta?.coverArt || raw.boxArt || raw.image, 500);
    return {
        id,
        title,
        subtitle: cleanStr(raw.subtitle || raw.category, 160),
        category: cleanStr(raw.category, 120),
        system: cleanStr(raw.system || raw.systemOriginal, 80),
        systemTech: cleanStr(raw.systemTech, 80),
        year: cleanStr(raw.year || raw.releaseYear, 20),
        tags,
        ...(tagsMeta.length ? { tagsMeta } : {}),
        players,
        commentators,
        hosts,
        coverArt,
        ...(systemMeta ? { systemMeta } : {}),
        ...(systemTechMeta ? { systemTechMeta } : {}),
        ...(gameMeta ? { gameMeta } : {}),
        ...(raw.resolvedCatalogs && typeof raw.resolvedCatalogs === 'object' ? { resolvedCatalogs: raw.resolvedCatalogs } : {}),
        ...(resolvedRoles ? { resolvedRoles } : {}),
        durationMs,
        expectedStartMs,
        expectedEndMs,
        timeIso: expectedStartMs ? new Date(expectedStartMs).toISOString() : cleanStr(raw.timeIso, 60),
        isBreak: Boolean(raw.isBreak),
        isUpNext: Boolean(raw.isUpNext),
        custom: raw.custom && typeof raw.custom === 'object' ? { ...raw.custom } : {}
    };
}

function emptySnapshot() {
    return {
        provider: '',
        connected: false,
        playback: '',
        countdownActive: false,
        countdownReference: 0,
        delayMs: 0,
        timeRemainingMs: 0,
        soonLabel: 'SOON',
        soonThresholdMin: 0,
        current: null,
        next: null,
        upcoming: [],
        updatedAt: 0
    };
}

function computeBroadcastSig(snap) {
    return JSON.stringify({
        provider: snap.provider,
        connected: snap.connected,
        playback: snap.playback,
        countdownActive: snap.countdownActive,
        countdownReference: snap.countdownActive ? 0 : Math.floor((snap.countdownReference || 0) / 60000),
        delayMs: Math.round((snap.delayMs || 0) / 1000),
        soonLabel: snap.soonLabel || 'SOON',
        soonThresholdMin: Number(snap.soonThresholdMin) || 0,
        current: snap.current ? {
            id: snap.current.id,
            title: snap.current.title,
            subtitle: snap.current.subtitle,
            system: snap.current.system,
            systemTech: snap.current.systemTech,
            year: snap.current.year,
            players: snap.current.players,
            hosts: snap.current.hosts,
            commentators: snap.current.commentators,
            tags: snap.current.tags || [],
            resolvedCatalogs: snap.current.resolvedCatalogs || null,
            resolvedRoles: snap.current.resolvedRoles || null,
            coverArt: snap.current.coverArt || '',
            systemIcon: snap.current.systemMeta?.icon || '',
            systemColor: snap.current.systemMeta?.color || '',
            systemTechIcon: snap.current.systemTechMeta?.icon || '',
            isBreak: snap.current.isBreak,
            isUpNext: snap.current.isUpNext,
            expectedEndMs: snap.current.expectedEndMs ? Math.floor(snap.current.expectedEndMs / 60000) : null
        } : null,
        upcoming: (snap.upcoming || []).slice(0, 20).map(u => ({
            id: u.id,
            title: u.title,
            subtitle: u.subtitle,
            system: u.system,
            systemTech: u.systemTech,
            year: u.year,
            players: u.players,
            hosts: u.hosts,
            commentators: u.commentators,
            tags: u.tags || [],
            resolvedCatalogs: u.resolvedCatalogs || null,
            resolvedRoles: u.resolvedRoles || null,
            coverArt: u.coverArt || '',
            systemIcon: u.systemMeta?.icon || '',
            systemColor: u.systemMeta?.color || '',
            expectedStartMs: u.expectedStartMs ? Math.floor(u.expectedStartMs / 60000) : null
        }))
    });
}

function createScheduleFeedService({
    onChange = () => {},
    onCurrentChange = () => {},
    resolveItemArt = null
} = {}) {
    let snapshot = emptySnapshot();
    let lastBroadcastSig = '';
    let lastCurrentKey = '';

    function attachArt(item) {
        if (!item || item.coverArt || typeof resolveItemArt !== 'function') return item;
        try {
            const art = resolveItemArt(item, () => {
                // Background art lookup completed — re-broadcast if this item is still in snapshot
                const refreshed = getSnapshot();
                const sig = computeBroadcastSig(refreshed);
                if (sig !== lastBroadcastSig) {
                    lastBroadcastSig = sig;
                    try { onChange(refreshed); } catch { /* ignore */ }
                }
            });
            if (art) return { ...item, coverArt: cleanStr(art, 500) };
        } catch { /* best-effort */ }
        return item;
    }

    function getSnapshot() {
        const nowRef = snapshot.countdownActive ? Date.now() : (snapshot.countdownReference || Date.now());
        const soonOpts = {
            soonLabel: snapshot.soonLabel || 'SOON',
            soonThresholdMin: Number(snapshot.soonThresholdMin) || 0
        };
        const enrichItem = item => {
            if (!item) return null;
            const withArt = attachArt(item);
            const inMs = withArt.expectedStartMs ? Math.max(0, withArt.expectedStartMs - nowRef) : null;
            return {
                ...withArt,
                inMs,
                inText: inMs !== null ? formatRelativeTime(inMs, soonOpts) : '',
                inPrefixText: inMs !== null ? formatRelativeTime(inMs, { ...soonOpts, prefix: true }) : ''
            };
        };
        const upcoming = (snapshot.upcoming || []).map(enrichItem);
        const current = enrichItem(snapshot.current);
        const next = upcoming[0] || enrichItem(snapshot.next) || null;
        return {
            ...snapshot,
            current,
            next,
            upcoming
        };
    }

    function setSnapshot(provider, payload = {}) {
        const prov = cleanStr(provider, 40) || 'external';
        const upcoming = Array.isArray(payload.upcoming)
            ? payload.upcoming.map((item, i) => normalizeScheduleItem(item, i)).filter(Boolean).slice(0, 40)
            : [];
        const current = payload.current ? normalizeScheduleItem(payload.current, 0) : null;
        const next = payload.next ? normalizeScheduleItem(payload.next, 1) : (upcoming[0] || null);
        const nextSnap = {
            provider: prov,
            connected: payload.connected !== false,
            playback: cleanStr(payload.playback, 24).toLowerCase(),
            countdownActive: Boolean(payload.countdownActive),
            countdownReference: Number.isFinite(Number(payload.countdownReference))
                ? Number(payload.countdownReference)
                : Date.now(),
            delayMs: Number.isFinite(Number(payload.delayMs)) ? Number(payload.delayMs) : 0,
            timeRemainingMs: Number.isFinite(Number(payload.timeRemainingMs)) ? Math.max(0, Number(payload.timeRemainingMs)) : 0,
            soonLabel: cleanStr(payload.soonLabel, 32) || 'SOON',
            soonThresholdMin: Number.isFinite(Number(payload.soonThresholdMin)) ? Math.max(0, Math.min(120, Math.round(Number(payload.soonThresholdMin)))) : 0,
            current,
            next,
            upcoming,
            updatedAt: Date.now()
        };

        snapshot = nextSnap;
        const enriched = getSnapshot();
        const sig = computeBroadcastSig(enriched);
        if (sig !== lastBroadcastSig) {
            lastBroadcastSig = sig;
            try { onChange(enriched); } catch { /* ignore listener errors */ }
        }

        const currentKey = current ? `${prov}:${current.id}:${current.title}` : '';
        if (currentKey && currentKey !== lastCurrentKey) {
            lastCurrentKey = currentKey;
            try { onCurrentChange(enriched.current, enriched); } catch { /* ignore listener errors */ }
        } else if (!currentKey && lastCurrentKey) {
            lastCurrentKey = '';
        }

        return enriched;
    }

    function clear(provider = '') {
        if (provider && snapshot.provider && snapshot.provider !== provider) return getSnapshot();
        snapshot = emptySnapshot();
        lastCurrentKey = '';
        const sig = computeBroadcastSig(snapshot);
        if (sig !== lastBroadcastSig) {
            lastBroadcastSig = sig;
            try { onChange(getSnapshot()); } catch { /* ignore */ }
        }
        return getSnapshot();
    }

    return {
        getSnapshot,
        setSnapshot,
        clear,
        formatRelativeTime
    };
}

module.exports = {
    createScheduleFeedService,
    formatRelativeTime,
    normalizeScheduleItem
};
