'use strict';

/**
 * Shared Twitch Category Mapping & Channel Auto-Updater Service.
 *
 * Provider-agnostic: works standalone via API/UI, alongside Game Plan,
 * or subscribed to Schedule Feed current-item changes (Ontime or any scheduler).
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_STATE = Object.freeze({
    autoUpdateCategory: false,
    autoUpdateTitle: false,
    titleTemplate: '{{title}}',
    createMarkers: false,
    skipBreaks: true,
    fallbackCategory: '',
    mappings: []
});

function cleanStr(val, max = 200) {
    return String(val ?? '').trim().slice(0, max);
}

function normalizeMapping(raw = {}, idx = 0) {
    const match = cleanStr(raw.match || raw.game || raw.pattern, 160);
    if (!match) return null;
    const matchType = ['exact', 'contains', 'regex'].includes(String(raw.matchType || '').toLowerCase())
        ? String(raw.matchType).toLowerCase()
        : 'exact';
    return {
        id: cleanStr(raw.id, 64) || `tcm_${Date.now().toString(36)}_${idx}`,
        match,
        matchType,
        categoryName: cleanStr(raw.categoryName || raw.category, 120),
        categoryId: cleanStr(raw.categoryId || raw.gameId, 40),
        titleOverride: cleanStr(raw.titleOverride, 140)
    };
}

function normalizeState(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    const mappings = Array.isArray(src.mappings)
        ? src.mappings.map((m, i) => normalizeMapping(m, i)).filter(Boolean).slice(0, 500)
        : [];
    return {
        autoUpdateCategory: Boolean(src.autoUpdateCategory),
        autoUpdateTitle: Boolean(src.autoUpdateTitle),
        titleTemplate: cleanStr(src.titleTemplate, 140) || '{{title}}',
        createMarkers: Boolean(src.createMarkers),
        skipBreaks: src.skipBreaks !== false,
        fallbackCategory: cleanStr(src.fallbackCategory, 120),
        mappings
    };
}

function formatTitleTemplate(template, item = {}) {
    const tpl = String(template || '{{title}}');
    const players = Array.isArray(item.players) ? item.players.join(', ') : String(item.players || '');
    const map = {
        title: String(item.title || '').trim(),
        subtitle: String(item.subtitle || '').trim(),
        category: String(item.category || '').trim(),
        system: String(item.system || '').trim(),
        system_tech: String(item.systemTech || '').trim(),
        year: String(item.year || '').trim(),
        players
    };
    const rendered = tpl.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, key) => map[key.toLowerCase()] ?? '');
    return rendered.replace(/\s{2,}/g, ' ').trim().slice(0, 140);
}

function createTwitchChannelService({
    dataDir,
    twitchService = null,
    safeWriteFileSync = (p, c) => fs.writeFileSync(p, c, 'utf8'),
    broadcastToOverlays = () => {},
    log = console.log,
    warn = console.warn
} = {}) {
    const filePath = dataDir ? path.join(dataDir, 'twitch-category-mappings.json') : null;
    let state = { ...DEFAULT_STATE, mappings: [] };
    let lastAppliedKey = '';
    let lastResult = null;

    function load() {
        if (!filePath) return;
        try {
            if (fs.existsSync(filePath)) {
                const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                state = normalizeState(parsed);
            }
        } catch (err) {
            warn('[TwitchChannel] Error reading mappings file:', err.message);
            state = { ...DEFAULT_STATE, mappings: [] };
        }
    }

    function save() {
        if (!filePath) return;
        try {
            safeWriteFileSync(filePath, JSON.stringify(state, null, 2));
        } catch (err) {
            warn('[TwitchChannel] Error saving mappings file:', err.message);
        }
    }

    function getState() {
        return {
            ...state,
            mappings: state.mappings.map(m => ({ ...m })),
            lastResult
        };
    }

    function updateConfig(patch = {}) {
        state = normalizeState({ ...state, ...patch });
        save();
        broadcastToOverlays('twitch-channel-sync-update', getState());
        return getState();
    }

    function upsertMapping(raw = {}) {
        const entry = normalizeMapping(raw, state.mappings.length);
        if (!entry) throw new Error('Match text is required');
        if (!entry.categoryName && !entry.categoryId && !entry.titleOverride) {
            throw new Error('Specify a Twitch category or title override');
        }
        const existingIdx = state.mappings.findIndex(m =>
            m.id === entry.id || (m.matchType === entry.matchType && m.match.toLowerCase() === entry.match.toLowerCase())
        );
        if (existingIdx >= 0) {
            state.mappings[existingIdx] = { ...state.mappings[existingIdx], ...entry, id: state.mappings[existingIdx].id };
        } else {
            state.mappings.push(entry);
        }
        save();
        broadcastToOverlays('twitch-channel-sync-update', getState());
        return getState();
    }

    function deleteMapping(id) {
        const cleanId = cleanStr(id, 64);
        state.mappings = state.mappings.filter(m => m.id !== cleanId);
        save();
        broadcastToOverlays('twitch-channel-sync-update', getState());
        return getState();
    }

    function resolveForTitle(rawTitle, item = null) {
        const title = cleanStr(rawTitle || item?.title, 160);
        const lower = title.toLowerCase();
        if (!title) {
            return {
                matched: false,
                source: 'empty',
                mapping: null,
                categoryName: state.fallbackCategory || '',
                categoryId: '',
                title: ''
            };
        }

        // Priority 1: exact case-insensitive match
        let hit = state.mappings.find(m => m.matchType === 'exact' && m.match.toLowerCase() === lower);
        // Priority 2: contains match (longest first for specificity)
        if (!hit) {
            const containsHits = state.mappings
                .filter(m => m.matchType === 'contains' && lower.includes(m.match.toLowerCase()))
                .sort((a, b) => b.match.length - a.match.length);
            hit = containsHits[0] || null;
        }
        // Priority 3: regex match
        if (!hit) {
            for (const m of state.mappings) {
                if (m.matchType !== 'regex') continue;
                try {
                    if (new RegExp(m.match, 'i').test(title)) {
                        hit = m;
                        break;
                    }
                } catch { /* ignore invalid user regex */ }
            }
        }

        const resolvedTitle = hit?.titleOverride
            ? formatTitleTemplate(hit.titleOverride, { ...(item || {}), title })
            : formatTitleTemplate(state.titleTemplate, { ...(item || {}), title });

        if (hit) {
            return {
                matched: true,
                source: 'mapping',
                mapping: { ...hit },
                categoryName: hit.categoryName || title,
                categoryId: hit.categoryId || '',
                title: resolvedTitle
            };
        }

        return {
            matched: false,
            source: 'direct',
            mapping: null,
            categoryName: title,
            categoryId: '',
            fallbackCategory: state.fallbackCategory || '',
            title: resolvedTitle
        };
    }

    async function applyForItem(item, { force = false, dryRun = false, updateCategory = null, updateTitle = null, createMarker = null } = {}) {
        if (!item || !cleanStr(item.title, 160)) {
            return { ok: false, skipped: true, reason: 'No active item title' };
        }
        if (!force && state.skipBreaks && item.isBreak) {
            return { ok: true, skipped: true, reason: 'Skipped break cue' };
        }

        const doCat = updateCategory !== null ? Boolean(updateCategory) : Boolean(state.autoUpdateCategory);
        const doTitle = updateTitle !== null ? Boolean(updateTitle) : Boolean(state.autoUpdateTitle);
        const doMarker = createMarker !== null ? Boolean(createMarker) : Boolean(state.createMarkers);

        if (!force && !doCat && !doTitle) {
            return { ok: true, skipped: true, reason: 'Auto-update disabled' };
        }

        const resolved = resolveForTitle(item.title, item);
        let categoryName = resolved.categoryName;
        let gameId = resolved.categoryId;

        if (doCat && !gameId && categoryName && twitchService?.getGameCategoryByName) {
            const found = await twitchService.getGameCategoryByName(categoryName);
            if (found?.id) {
                gameId = found.id;
                categoryName = found.name || categoryName;
            } else if (state.fallbackCategory) {
                const fb = await twitchService.getGameCategoryByName(state.fallbackCategory);
                if (fb?.id) {
                    gameId = fb.id;
                    categoryName = fb.name || state.fallbackCategory;
                }
            }
        }

        const nextTitle = doTitle ? resolved.title : '';
        const dedupeKey = `${item.id || ''}|${doCat ? (gameId || categoryName) : ''}|${nextTitle}`;
        if (!force && !dryRun && dedupeKey === lastAppliedKey) {
            return { ok: true, skipped: true, unchanged: true, categoryName, gameId, title: nextTitle };
        }

        if (dryRun) {
            return {
                ok: true,
                dryRun: true,
                matchedByMapping: resolved.matched,
                categoryName: doCat ? categoryName : '',
                gameId: doCat ? gameId : '',
                title: nextTitle
            };
        }

        if (!twitchService?.updateChannelInfo) {
            return { ok: false, error: 'Twitch service is not available' };
        }

        const payload = {};
        if (doCat && (gameId || categoryName)) {
            payload.categoryName = categoryName;
            if (gameId) payload.gameId = gameId;
        }
        if (doTitle && nextTitle) {
            payload.title = nextTitle;
        }
        if (!Object.keys(payload).length) {
            return { ok: false, error: `Could not resolve a Twitch category for "${item.title}"` };
        }

        const res = await twitchService.updateChannelInfo(payload);
        let markerResult = null;
        if (res.ok && doMarker && typeof twitchService.createStreamMarker === 'function') {
            markerResult = await twitchService.createStreamMarker(`${item.title}`.slice(0, 140));
        }

        lastResult = {
            at: Date.now(),
            itemId: item.id || '',
            itemTitle: item.title,
            ok: Boolean(res.ok),
            categoryName: res.categoryName || categoryName || '',
            gameId: res.gameId || gameId || '',
            title: res.title || nextTitle || '',
            markerCreated: Boolean(markerResult?.ok),
            error: res.error || ''
        };
        if (res.ok) {
            lastAppliedKey = dedupeKey;
            log(`[TwitchChannel] Applied channel update for "${item.title}" -> category="${lastResult.categoryName || '(unchanged)'}"`);
        }
        broadcastToOverlays('twitch-channel-sync-update', getState());
        return { ...res, markerResult, lastResult };
    }

    async function validateItems(items = [], { lookupTwitch = false } = {}) {
        const results = [];
        const lookupCache = new Map();
        for (const item of (Array.isArray(items) ? items : [])) {
            const title = cleanStr(item?.title || item, 160);
            if (!title) continue;
            if (state.skipBreaks && item?.isBreak) continue;
            const resolved = resolveForTitle(title, typeof item === 'object' ? item : { title });
            let twitchFound = Boolean(resolved.categoryId);
            let twitchCategoryName = resolved.categoryName;
            let twitchCategoryId = resolved.categoryId;
            let usedFallback = false;

            if (lookupTwitch && !twitchFound && twitchService?.getGameCategoryByName) {
                const cacheKey = resolved.categoryName.toLowerCase();
                if (!lookupCache.has(cacheKey)) {
                    lookupCache.set(cacheKey, await twitchService.getGameCategoryByName(resolved.categoryName));
                }
                const hit = lookupCache.get(cacheKey);
                if (hit?.id) {
                    twitchFound = true;
                    twitchCategoryId = hit.id;
                    twitchCategoryName = hit.name || resolved.categoryName;
                } else if (state.fallbackCategory) {
                    usedFallback = true;
                    twitchCategoryName = state.fallbackCategory;
                }
            }

            results.push({
                id: item?.id || '',
                title,
                matchedByMapping: resolved.matched,
                categoryName: twitchCategoryName,
                categoryId: twitchCategoryId,
                twitchVerified: lookupTwitch ? twitchFound : null,
                usedFallback,
                resolvedTitle: resolved.title
            });
        }
        return {
            total: results.length,
            mappedCount: results.filter(r => r.matchedByMapping).length,
            unverifiedCount: lookupTwitch ? results.filter(r => !r.twitchVerified).length : 0,
            items: results
        };
    }

    load();

    return {
        getState,
        updateConfig,
        upsertMapping,
        deleteMapping,
        resolveForTitle,
        applyForItem,
        validateItems,
        reload: () => {
            load();
            return getState();
        }
    };
}

module.exports = {
    createTwitchChannelService,
    formatTitleTemplate,
    normalizeState,
    normalizeMapping
};
