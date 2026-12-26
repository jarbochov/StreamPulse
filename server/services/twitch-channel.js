'use strict';

/**
 * Shared Twitch Category Mapping & Channel Auto-Updater Service.
 *
 * Provider-agnostic: works standalone via API/UI, alongside Game Plan,
 * or subscribed to Schedule Feed current-item changes (Ontime or any scheduler).
 */

const fs = require('fs');
const path = require('path');
const { normalizeScheduleMetadata } = require('./schedule-metadata');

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

const MARATHON_QUALIFIER_RE = /\b(any%|100%|low%|glitchless|randomizer|rando|race|co-?op|coop|speedrun|relay|tournament|showdown|showcase|marathon|blind|ng\+|all\s+bosses|all\s+stages|\d+\s*exit|1v1|2v2|3v3|4v4|\d+p|hard\s+mode|expert|demo)\b/gi;

function normalizeForCompare(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function swapRomanArabic(str) {
    const pairs = [
        [/\bviii\b/gi, '8'], [/\bvii\b/gi, '7'], [/\bvi\b/gi, '6'],
        [/\biv\b/gi, '4'], [/\biii\b/gi, '3'], [/\bii\b/gi, '2'], [/\bix\b/gi, '9'], [/\bx\b/gi, '10']
    ];
    let out = str;
    for (const [re, rep] of pairs) out = out.replace(re, rep);
    return out;
}

function buildSearchCandidates(rawTitle) {
    const raw = cleanStr(rawTitle, 160);
    if (!raw) return [];
    const out = [];
    const push = s => {
        const c = cleanStr(String(s || '').replace(/\s{2,}/g, ' '), 120);
        if (c && !out.some(x => x.toLowerCase() === c.toLowerCase())) out.push(c);
    };

    push(raw);
    // Strip parentheticals & bracket tags: "Super Mario World (96 Exit) [SNES]" -> "Super Mario World"
    const noParens = raw.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, ' ').trim();
    push(noParens);
    // Strip trailing dash/pipe segments: "SMW - 96 Exit Race" -> "SMW"
    const beforeDash = noParens.split(/\s+(?:[-–—|]|vs\.?)\s+/i)[0].trim();
    push(beforeDash);
    // Strip common marathon/speedrun qualifiers
    const noQual = beforeDash.replace(MARATHON_QUALIFIER_RE, ' ').replace(/[:\-–—|]+$/, '').trim();
    push(noQual);
    // Roman -> Arabic numeral variant (e.g. "Final Fantasy VI" -> "Final Fantasy 6")
    push(swapRomanArabic(noQual));
    // Prefix before colon if long subtitle exists
    if (noQual.includes(':')) {
        const preColon = noQual.split(':')[0].trim();
        if (preColon.length >= 4) push(preColon);
    }
    return out.slice(0, 5);
}

function scoreCategoryMatch(rawTitle, candidateName) {
    const normCand = normalizeForCompare(candidateName);
    if (!normCand) return 0;
    const forms = buildSearchCandidates(rawTitle).map(normalizeForCompare).filter(Boolean);
    let best = 0;

    for (let i = 0; i < forms.length; i++) {
        const a = forms[i];
        const aAlt = normalizeForCompare(swapRomanArabic(a));
        const cAlt = normalizeForCompare(swapRomanArabic(normCand));
        const penalty = i === 0 ? 0 : Math.min(4, i);

        if (a === normCand || aAlt === cAlt) return Math.max(best, 100 - penalty);

        const aTokens = a.split(' ').filter(Boolean);
        const cTokens = normCand.split(' ').filter(Boolean);
        const aSet = new Set(aTokens);
        const cSet = new Set(cTokens);
        let overlap = 0;
        for (const t of aSet) if (cSet.has(t)) overlap += 1;

        if (normCand.startsWith(a) || a.startsWith(normCand)) {
            const ratio = Math.min(a.length, normCand.length) / Math.max(a.length, normCand.length);
            best = Math.max(best, Math.round(74 + (ratio * 20)) - penalty);
        }
        if (aSet.size && cSet.size && overlap > 0) {
            const precision = overlap / cSet.size;
            const recall = overlap / aSet.size;
            const f1 = (2 * precision * recall) / (precision + recall);
            // Boost when every token of the shorter title appears in the candidate
            const allIn = overlap === Math.min(aSet.size, cSet.size) ? 10 : 0;
            best = Math.max(best, Math.min(93, Math.round(f1 * 82) + allIn) - penalty);
        }
        // Bigram Dice similarity for typos / slight spelling variations
        if (a.length >= 3 && normCand.length >= 3) {
            const bigrams = s => {
                const m = new Map();
                for (let j = 0; j < s.length - 1; j++) {
                    const bg = s.slice(j, j + 2);
                    m.set(bg, (m.get(bg) || 0) + 1);
                }
                return m;
            };
            const ba = bigrams(a);
            const bc = bigrams(normCand);
            let inter = 0;
            for (const [bg, cnt] of ba.entries()) {
                if (bc.has(bg)) inter += Math.min(cnt, bc.get(bg));
            }
            const dice = (2 * inter) / ((a.length - 1) + (normCand.length - 1));
            best = Math.max(best, Math.round(dice * 85) - penalty);
        }
    }
    return Math.max(0, Math.min(100, best));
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
        titleOverride: cleanStr(raw.titleOverride, 140),
        metadata: normalizeScheduleMetadata(raw.metadata)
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

function formatTitleTemplate(template, item = {}, resolvePlaceholders = null) {
    const tpl = String(template || '{{title}}');
    const players = Array.isArray(item.players) ? item.players.join(', ') : String(item.players || '');
    const hosts = Array.isArray(item.hosts) ? item.hosts.join(', ') : String(item.hosts || '');
    const commentators = Array.isArray(item.commentators) ? item.commentators.join(', ') : String(item.commentators || '');
    const map = {
        title: String(item.title || '').trim(),
        subtitle: String(item.subtitle || '').trim(),
        category: String(item.category || '').trim(),
        system: String(item.system || '').trim(),
        system_tech: String(item.systemTech || '').trim(),
        systemtech: String(item.systemTech || '').trim(),
        year: String(item.year || '').trim(),
        players,
        hosts,
        commentators
    };
    let rendered = tpl.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (full, key) => {
        const lower = key.toLowerCase();
        return Object.prototype.hasOwnProperty.call(map, lower) ? map[lower] : full;
    });
    if (typeof resolvePlaceholders === 'function' && rendered.includes('{{')) {
        try { rendered = String(resolvePlaceholders(rendered, item) ?? rendered); } catch { /* ignore */ }
    }
    return rendered.replace(/\s{2,}/g, ' ').trim().slice(0, 140);
}

function createTwitchChannelService({
    dataDir,
    twitchService = null,
    gameInfoService = null,
    resolvePlaceholders = null,
    safeWriteFileSync = (p, c) => fs.writeFileSync(p, c, 'utf8'),
    broadcastToOverlays = () => {},
    onMappingsChanged = () => {},
    log = console.log,
    warn = console.warn
} = {}) {
    const filePath = dataDir ? path.join(dataDir, 'twitch-category-mappings.json') : null;
    let state = { ...DEFAULT_STATE, mappings: [] };
    let lastAppliedKey = '';
    let lastResult = null;
    const verifiedLookupCache = new Map();
    const regexCache = new Map();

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
        const previousMappings = JSON.stringify(state.mappings);
        state = normalizeState({ ...state, ...patch });
        regexCache.clear();
        save();
        broadcastToOverlays('twitch-channel-sync-update', getState());
        if (previousMappings !== JSON.stringify(state.mappings)) onMappingsChanged({});
        return getState();
    }

    function upsertMapping(raw = {}) {
        if (raw.metadata !== undefined && (!raw.metadata || typeof raw.metadata !== 'object' || Array.isArray(raw.metadata))) throw new Error('Metadata must be an object');
        let entry = normalizeMapping(raw, state.mappings.length);
        if (!entry) throw new Error('Match text is required');
        const existingIdx = state.mappings.findIndex(m =>
            m.id === entry.id || (m.matchType === entry.matchType && m.match.toLowerCase() === entry.match.toLowerCase())
        );
        const previous = existingIdx >= 0 ? state.mappings[existingIdx] : null;
        const previousMetadata = previous?.metadata || {};
        if (existingIdx >= 0) {
            const categoryChanged = raw.categoryName !== undefined && raw.categoryName !== previous.categoryName;
            entry = normalizeMapping({ ...previous, ...(categoryChanged && raw.categoryId === undefined ? { categoryId: '' } : {}), ...raw, id: previous.id }, existingIdx);
        }
        if (!entry.categoryName && !entry.categoryId && !entry.titleOverride && !Object.keys(entry.metadata).length) {
            if (existingIdx >= 0) return deleteMapping(state.mappings[existingIdx].id);
            if (raw.metadata !== undefined) return getState();
            throw new Error('Specify a Twitch category, title override, or game metadata');
        }
        if (existingIdx >= 0) {
            state.mappings[existingIdx] = entry;
        } else {
            state.mappings.push(entry);
        }
        regexCache.clear();
        save();
        broadcastToOverlays('twitch-channel-sync-update', getState());
        const matchChanged = previous && (previous.match !== entry.match || previous.matchType !== entry.matchType);
        if (matchChanged && Object.keys(previousMetadata).length) onMappingsChanged(previous);
        if (matchChanged || JSON.stringify(previousMetadata) !== JSON.stringify(entry.metadata)) onMappingsChanged(entry);
        return getState();
    }

    function deleteMapping(id) {
        const cleanId = cleanStr(id, 64);
        const removed = state.mappings.find(m => m.id === cleanId);
        state.mappings = state.mappings.filter(m => m.id !== cleanId);
        regexCache.clear();
        save();
        broadcastToOverlays('twitch-channel-sync-update', getState());
        if (Object.keys(removed?.metadata || {}).length) onMappingsChanged(removed);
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

        const exact = state.mappings.filter(m => m.matchType === 'exact' && m.match.toLowerCase() === lower);
        const contains = state.mappings.filter(m => m.matchType === 'contains' && lower.includes(m.match.toLowerCase()))
            .sort((a, b) => b.match.length - a.match.length);
        const matches = [...exact, ...contains];
        for (const m of state.mappings) {
            if (m.matchType !== 'regex') continue;
            if (!regexCache.has(m.match)) {
                try { regexCache.set(m.match, new RegExp(m.match, 'i')); } catch { regexCache.set(m.match, null); }
            }
            if (regexCache.get(m.match)?.test(title)) matches.push(m);
        }
        const hit = matches.find(m => m.categoryName || m.categoryId || m.titleOverride) || matches[0] || null;
        const metadata = Object.assign({}, ...matches.slice().reverse().map(m => m.metadata || {}));

        const resolvedTitle = hit?.titleOverride
            ? formatTitleTemplate(hit.titleOverride, { ...(item || {}), title }, resolvePlaceholders)
            : formatTitleTemplate(state.titleTemplate, { ...(item || {}), title }, resolvePlaceholders);

        if (hit) {
            return {
                matched: true,
                source: 'mapping',
                mapping: { ...hit, metadata },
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

    async function resolveBestTwitchCategory(queryTitle, cache = null) {
        const candidates = buildSearchCandidates(queryTitle);
        if (!candidates.length) return { exact: null, bestGuess: null, suggestions: [] };

        const pool = new Map();
        const addHit = hit => {
            if (!hit || !hit.id) return;
            const id = String(hit.id);
            const name = String(hit.name || '').trim();
            if (!name) return;
            const score = scoreCategoryMatch(queryTitle, name);
            const prev = pool.get(id);
            if (!prev || score > prev.score) {
                pool.set(id, { id, name, boxArtUrl: hit.boxArtUrl || hit.box_art_url || '', score });
            }
        };

        // 1. Try direct lookup on primary + stripped title first
        if (twitchService?.getGameCategoryByName) {
            for (const q of candidates.slice(0, 2)) {
                const ck = `exact:${q.toLowerCase()}`;
                let hit;
                if (cache && cache.has(ck)) {
                    hit = cache.get(ck);
                } else {
                    hit = await twitchService.getGameCategoryByName(q);
                    if (cache) cache.set(ck, hit);
                }
                if (hit?.id) {
                    addHit(hit);
                    if (scoreCategoryMatch(queryTitle, hit.name || q) >= 92) break;
                }
            }
        }

        // 2. If not already a strong match, search Twitch categories across cleaned candidates
        const topSoFar = [...pool.values()].sort((a, b) => b.score - a.score)[0];
        if ((!topSoFar || topSoFar.score < 92) && twitchService?.searchCategories) {
            for (const q of candidates.slice(0, 3)) {
                const ck = `search:${q.toLowerCase()}`;
                let hits;
                if (cache && cache.has(ck)) {
                    hits = cache.get(ck);
                } else {
                    hits = await twitchService.searchCategories(q, 10);
                    if (cache) cache.set(ck, hits);
                }
                for (const h of (Array.isArray(hits) ? hits : [])) addHit(h);
                const bestNow = [...pool.values()].sort((a, b) => b.score - a.score)[0];
                if (bestNow && bestNow.score >= 92) break;
            }
        }

        const ranked = [...pool.values()].sort((a, b) => b.score - a.score || a.name.length - b.name.length);
        const top = ranked[0] || null;
        if (top && top.score >= 92) {
            return { exact: top, bestGuess: null, suggestions: ranked.slice(0, 6) };
        }
        if (top && top.score >= 52) {
            return { exact: null, bestGuess: top, suggestions: ranked.slice(0, 6) };
        }
        return { exact: null, bestGuess: null, suggestions: ranked.slice(0, 6) };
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

        if (doCat && !gameId && categoryName) {
            const lookup = await resolveBestTwitchCategory(categoryName);
            const picked = lookup.exact || lookup.bestGuess;
            if (picked?.id) {
                gameId = picked.id;
                categoryName = picked.name || categoryName;
            } else if (state.fallbackCategory && twitchService?.getGameCategoryByName) {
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
        const normalizeBoxArt = url => String(url || '').replace('{width}', '96').replace('{height}', '128');

        for (const item of (Array.isArray(items) ? items : [])) {
            const title = cleanStr(item?.title || item, 160);
            if (!title) continue;
            if (state.skipBreaks && item?.isBreak) continue;
            const resolved = resolveForTitle(title, typeof item === 'object' ? item : { title });
            const hasCategoryMapping = Boolean(resolved.mapping?.categoryName || resolved.mapping?.categoryId);
            let twitchFound = Boolean(resolved.categoryId);
            let twitchCategoryName = resolved.categoryName;
            let twitchCategoryId = resolved.categoryId;
            let boxArtUrl = '';
            let bestGuess = null;
            let suggestions = [];
            let usedFallback = false;
            let checkedAgainstTwitch = Boolean(lookupTwitch);

            const memKey = resolved.categoryName.toLowerCase();
            if (!twitchFound && !lookupTwitch && verifiedLookupCache.has(memKey)) {
                const cached = verifiedLookupCache.get(memKey);
                checkedAgainstTwitch = true;
                suggestions = cached.suggestions || [];
                if (cached.exact?.id) {
                    twitchFound = true;
                    twitchCategoryId = cached.exact.id;
                    twitchCategoryName = cached.exact.name || resolved.categoryName;
                    boxArtUrl = cached.exact.boxArtUrl || '';
                } else if (cached.bestGuess?.id) {
                    bestGuess = cached.bestGuess;
                    twitchCategoryId = cached.bestGuess.id;
                    twitchCategoryName = cached.bestGuess.name;
                    boxArtUrl = cached.bestGuess.boxArtUrl || '';
                } else if (state.fallbackCategory) {
                    usedFallback = true;
                    twitchCategoryName = state.fallbackCategory;
                }
            }

            if (lookupTwitch && !twitchFound && (twitchService?.getGameCategoryByName || twitchService?.searchCategories)) {
                const lookup = await resolveBestTwitchCategory(resolved.categoryName, lookupCache);
                suggestions = (lookup.suggestions || []).map(s => ({ ...s, boxArtUrl: normalizeBoxArt(s.boxArtUrl) }));
                const normalizedExact = lookup.exact?.id ? { ...lookup.exact, boxArtUrl: normalizeBoxArt(lookup.exact.boxArtUrl) } : null;
                const normalizedGuess = lookup.bestGuess?.id ? { ...lookup.bestGuess, boxArtUrl: normalizeBoxArt(lookup.bestGuess.boxArtUrl) } : null;
                verifiedLookupCache.set(memKey, { exact: normalizedExact, bestGuess: normalizedGuess, suggestions });
                if (normalizedExact) {
                    twitchFound = true;
                    twitchCategoryId = normalizedExact.id;
                    twitchCategoryName = normalizedExact.name || resolved.categoryName;
                    boxArtUrl = normalizedExact.boxArtUrl;
                } else if (normalizedGuess) {
                    bestGuess = normalizedGuess;
                    twitchCategoryId = normalizedGuess.id;
                    twitchCategoryName = normalizedGuess.name;
                    boxArtUrl = normalizedGuess.boxArtUrl;
                } else if (state.fallbackCategory) {
                    usedFallback = true;
                    twitchCategoryName = state.fallbackCategory;
                }
            }

            // Reuse StreamPulse's shared IGDB / Game Info cache (game-info.js) — zero duplicate IGDB calls!
            let gameInfo = null;
            if (gameInfoService && title) {
                if (lookupTwitch && typeof gameInfoService.refreshGameInfo === 'function') {
                    try { await gameInfoService.refreshGameInfo(title); } catch { /* best-effort */ }
                }
                if (typeof gameInfoService.publicGameInfo === 'function') {
                    const pub = gameInfoService.publicGameInfo(title);
                    if (pub?.twitchId && !hasCategoryMapping && !twitchFound && !bestGuess) {
                        twitchFound = true;
                        checkedAgainstTwitch = true;
                        twitchCategoryId = String(pub.twitchId);
                    }
                    if (pub && (pub.cover || pub.boxArt || pub.releaseYear || pub.platforms?.length || pub.developers?.length || pub.igdbUrl)) {
                        gameInfo = {
                            cover: pub.cover || pub.boxArt || '',
                            releaseYear: pub.releaseYear || '',
                            platforms: (pub.platforms || []).slice(0, 5),
                            developers: (pub.developers || []).slice(0, 2),
                            genres: (pub.genres || []).slice(0, 2),
                            igdbUrl: pub.igdbUrl || ''
                        };
                        if (!boxArtUrl) boxArtUrl = gameInfo.cover;
                    }
                }
            }

            let matchReason = '';
            if (hasCategoryMapping && resolved.mapping) {
                matchReason = `Rule (${resolved.mapping.matchType}): "${resolved.mapping.match}"`;
            } else if (usedFallback) {
                matchReason = `Fallback category`;
            } else if (twitchFound) {
                matchReason = twitchCategoryName.toLowerCase() === title.toLowerCase()
                    ? 'Exact Twitch category match'
                    : 'Auto-matched after stripping run tags';
            } else if (bestGuess) {
                matchReason = `Closest Twitch match (${bestGuess.score || 0}% similarity)`;
            } else if (checkedAgainstTwitch) {
                matchReason = 'No confident Twitch category found';
            } else {
                matchReason = 'Not yet checked against Twitch';
            }

            results.push({
                id: item?.id || '',
                title,
                system: item?.system || '',
                year: item?.year || '',
                matchedByMapping: hasCategoryMapping,
                mapping: resolved.mapping || null,
                matchReason,
                categoryName: twitchCategoryName,
                categoryId: twitchCategoryId,
                boxArtUrl,
                gameInfo,
                twitchVerified: checkedAgainstTwitch ? twitchFound : null,
                bestGuess,
                suggestions,
                usedFallback,
                resolvedTitle: resolved.title
            });
        }
        return {
            total: results.length,
            mappedCount: results.filter(r => r.matchedByMapping).length,
            verifiedCount: results.filter(r => !r.matchedByMapping && r.twitchVerified === true).length,
            guessCount: results.filter(r => !r.matchedByMapping && r.twitchVerified !== true && Boolean(r.bestGuess)).length,
            unverifiedCount: results.filter(r => !r.matchedByMapping && r.twitchVerified === false).length,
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
    buildSearchCandidates,
    scoreCategoryMatch,
    normalizeState,
    normalizeMapping
};
