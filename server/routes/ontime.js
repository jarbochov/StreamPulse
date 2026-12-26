'use strict';

/**
 * Routes for:
 *  - Generic Live Schedule Feed (/api/schedule/feed) — always available, provider-agnostic
 *  - Shared Twitch Category Sync (/api/twitch/category-mappings/*) — always available
 *  - Opt-in Ontime Integration (/api/ontime/*) — gated on ontime_enabled
 */

const { readRequestBody, sendJson, sendError, parseJsonOrQuery } = require('./helpers');

function isTruthyFlag(v) {
    return v === true || v === 1 || v === '1' || String(v ?? '').toLowerCase() === 'true';
}

function createOntimeAndScheduleRoutes({
    scheduleFeed = null,
    twitchChannelService = null,
    twitchService = null,
    ontimeService = null,
    isOntimeEnabled = () => false
} = {}) {
    return async function handleOntimeAndScheduleRoutes(req, res, url, pathname) {
        // --- 1. Provider-Agnostic Live Schedule Feed ---
        if (pathname === '/api/schedule/feed') {
            if (!scheduleFeed) {
                sendError(res, 501, 'Schedule feed service not available');
                return true;
            }
            if (req.method === 'GET') {
                sendJson(res, { status: 'ok', schedule: scheduleFeed.getSnapshot() });
                return true;
            }
            if (req.method === 'POST' || req.method === 'PUT') {
                try {
                    const raw = await readRequestBody(req);
                    const body = raw ? JSON.parse(raw) : {};
                    const provider = String(body.provider || 'external').trim() || 'external';
                    const snapshot = scheduleFeed.setSnapshot(provider, body);
                    sendJson(res, { status: 'ok', schedule: snapshot });
                } catch (err) {
                    sendError(res, 400, err.message);
                }
                return true;
            }
            if (req.method === 'DELETE') {
                const snapshot = scheduleFeed.clear(url.searchParams.get('provider') || '');
                sendJson(res, { status: 'ok', schedule: snapshot });
                return true;
            }
        }

        // --- 2. Shared Twitch Category Mappings & Channel Auto-Sync ---
        if (pathname === '/api/twitch/category-mappings' && req.method === 'GET') {
            if (!twitchChannelService) {
                sendError(res, 501, 'Twitch channel sync service not available');
                return true;
            }
            sendJson(res, { status: 'ok', ...twitchChannelService.getState() });
            return true;
        }

        if (pathname === '/api/twitch/category-mappings' && (req.method === 'POST' || req.method === 'PUT')) {
            if (!twitchChannelService) {
                sendError(res, 501, 'Twitch channel sync service not available');
                return true;
            }
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                const next = twitchChannelService.updateConfig(body);
                sendJson(res, { status: 'ok', ...next });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/twitch/category-mappings/entry' && (req.method === 'POST' || req.method === 'GET')) {
            if (!twitchChannelService) {
                sendError(res, 501, 'Twitch channel sync service not available');
                return true;
            }
            try {
                const raw = req.method === 'POST' ? await readRequestBody(req) : '';
                const body = raw ? JSON.parse(raw) : Object.fromEntries(url.searchParams);
                if (typeof body.metadata === 'string') body.metadata = JSON.parse(body.metadata);
                const next = twitchChannelService.upsertMapping(body);
                sendJson(res, { status: 'ok', ...next });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname.startsWith('/api/twitch/category-mappings/entry/') && req.method === 'DELETE') {
            if (!twitchChannelService) {
                sendError(res, 501, 'Twitch channel sync service not available');
                return true;
            }
            const id = decodeURIComponent(pathname.replace('/api/twitch/category-mappings/entry/', ''));
            const next = twitchChannelService.deleteMapping(id);
            sendJson(res, { status: 'ok', ...next });
            return true;
        }

        if (pathname === '/api/twitch/category-mappings/search' && req.method === 'GET') {
            const q = String(url.searchParams.get('q') || '').trim();
            if (!q) {
                sendJson(res, { status: 'ok', categories: [] });
                return true;
            }
            const categories = twitchService?.searchCategories ? await twitchService.searchCategories(q, 10) : [];
            sendJson(res, { status: 'ok', categories });
            return true;
        }

        if (pathname === '/api/twitch/category-mappings/validate' && (req.method === 'GET' || req.method === 'POST')) {
            if (!twitchChannelService) {
                sendError(res, 501, 'Twitch channel sync service not available');
                return true;
            }
            try {
                const body = await parseJsonOrQuery(req, url);
                const lookupTwitch = isTruthyFlag(body.lookup);
                let items = Array.isArray(body.items) ? body.items : null;
                if (!items && ontimeService && isOntimeEnabled()) {
                    const st = ontimeService.getState();
                    const all = (st?.schedule?.allEvents || []).filter(e => e && !e.isBreak && e.title);
                    if (all.length) items = all;
                }
                if (!items && scheduleFeed) {
                    const snap = scheduleFeed.getSnapshot();
                    items = [snap.current, ...(snap.upcoming || [])].filter(Boolean);
                }
                // Deduplicate by case-insensitive title so each scheduled game appears once
                const seen = new Set();
                const unique = [];
                for (const item of (items || [])) {
                    const title = String(item?.title || item || '').trim();
                    const key = title.toLowerCase();
                    if (!title || seen.has(key)) continue;
                    seen.add(key);
                    unique.push(typeof item === 'object' ? item : { title });
                }
                const report = await twitchChannelService.validateItems(unique, { lookupTwitch });
                sendJson(res, { status: 'ok', report });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/twitch/category-mappings/apply' && (req.method === 'GET' || req.method === 'POST')) {
            if (!twitchChannelService) {
                sendError(res, 501, 'Twitch channel sync service not available');
                return true;
            }
            try {
                const body = await parseJsonOrQuery(req, url);
                const item = body.title
                    ? { id: body.id || 'manual', title: body.title, system: body.system || '', players: body.players || [] }
                    : (scheduleFeed?.getSnapshot()?.current || null);
                const dryRun = isTruthyFlag(body.dryRun);
                const result = await twitchChannelService.applyForItem(item, {
                    force: true,
                    dryRun,
                    updateCategory: body.updateCategory !== undefined ? isTruthyFlag(body.updateCategory) : true,
                    updateTitle: body.updateTitle !== undefined ? isTruthyFlag(body.updateTitle) : undefined,
                    createMarker: body.createMarker !== undefined ? isTruthyFlag(body.createMarker) : undefined
                });
                sendJson(res, { status: result.ok ? 'ok' : 'error', ...result });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        // --- 3. Opt-In Ontime Integration Endpoints ---
        if (!pathname.startsWith('/api/ontime')) return false;

        if (!ontimeService) {
            sendError(res, 501, 'Ontime service not available');
            return true;
        }

        if (pathname === '/api/ontime/status' && req.method === 'GET') {
            sendJson(res, { status: 'ok', ...ontimeService.getStatus() });
            return true;
        }

        if (!isOntimeEnabled()) {
            sendError(res, 403, 'Ontime integration is disabled. Enable ontime_enabled in Config Editor.');
            return true;
        }

        if (pathname === '/api/ontime' && req.method === 'GET') {
            sendJson(res, { status: 'ok', ...ontimeService.getState() });
            return true;
        }

        if (pathname === '/api/ontime/rundown' && req.method === 'GET') {
            sendJson(res, { status: 'ok', rundown: ontimeService.getRundown() });
            return true;
        }

        if (pathname === '/api/ontime/config' && (req.method === 'POST' || req.method === 'PUT')) {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                sendJson(res, { status: 'ok', ...ontimeService.updateConfig(body) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/mappings' && (req.method === 'POST' || req.method === 'PUT')) {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                const mappings = Array.isArray(body) ? body : body.mappings;
                sendJson(res, { status: 'ok', ...ontimeService.setMappings(mappings) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname.startsWith('/api/ontime/overrides/')) {
            const cueId = decodeURIComponent(pathname.replace('/api/ontime/overrides/', ''));
            if (req.method === 'GET' && url.searchParams.has('metadata')) {
                try {
                    const metadata = JSON.parse(url.searchParams.get('metadata'));
                    sendJson(res, { status: 'ok', ...ontimeService.setCueOverride(cueId, { metadata }) });
                } catch (err) {
                    sendError(res, 400, err.message);
                }
                return true;
            }
            if (req.method === 'POST' || req.method === 'PUT') {
                try {
                    const raw = await readRequestBody(req);
                    const body = raw ? JSON.parse(raw) : {};
                    sendJson(res, { status: 'ok', ...ontimeService.setCueOverride(cueId, body) });
                } catch (err) {
                    sendError(res, 400, err.message);
                }
                return true;
            }
            if (req.method === 'DELETE') {
                sendJson(res, { status: 'ok', ...ontimeService.deleteCueOverride(cueId) });
                return true;
            }
        }

        if (pathname === '/api/ontime/catalog-links' && (req.method === 'POST' || req.method === 'PUT')) {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                const input = Array.isArray(body) ? body : (body.catalogLinks || (body.link ? { link: body.link } : body));
                sendJson(res, { status: 'ok', ...ontimeService.setCatalogLinks(input) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname.startsWith('/api/ontime/catalog-links/') && req.method === 'DELETE') {
            const linkId = decodeURIComponent(pathname.replace('/api/ontime/catalog-links/', ''));
            try {
                sendJson(res, { status: 'ok', ...ontimeService.deleteCatalogLink(linkId) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/catalog-aliases' && (req.method === 'POST' || req.method === 'PUT')) {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                sendJson(res, {
                    status: 'ok',
                    ...ontimeService.setCatalogAlias(body.linkId || 'people', body.rawValue || body.rawName || body.name, body.entryId || '')
                });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname.startsWith('/api/ontime/catalog-aliases/') && req.method === 'DELETE') {
            const rest = pathname.replace('/api/ontime/catalog-aliases/', '');
            const slash = rest.indexOf('/');
            const linkId = slash >= 0 ? decodeURIComponent(rest.slice(0, slash)) : 'people';
            const rawVal = slash >= 0 ? decodeURIComponent(rest.slice(slash + 1)) : decodeURIComponent(rest);
            try {
                sendJson(res, { status: 'ok', ...ontimeService.deleteCatalogAlias(linkId, rawVal) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/catalog-entries' && req.method === 'POST') {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                const created = ontimeService.createCatalogEntry(body);
                sendJson(res, { status: 'ok', ...created });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/people-aliases' && (req.method === 'POST' || req.method === 'PUT')) {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                sendJson(res, { status: 'ok', ...ontimeService.setPersonAlias(body.rawName || body.name, body.entryId || '') });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname.startsWith('/api/ontime/people-aliases/') && req.method === 'DELETE') {
            const rawName = decodeURIComponent(pathname.replace('/api/ontime/people-aliases/', ''));
            try {
                sendJson(res, { status: 'ok', ...ontimeService.deletePersonAlias(rawName) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/create-starter-set' && req.method === 'POST') {
            try {
                const raw = await readRequestBody(req);
                const body = raw ? JSON.parse(raw) : {};
                const created = ontimeService.createStarterLineupSet(body);
                sendJson(res, { status: 'ok', ...created });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/resync' && (req.method === 'GET' || req.method === 'POST')) {
            try {
                sendJson(res, { status: 'ok', ...ontimeService.resyncActiveCue() });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/refresh' && (req.method === 'GET' || req.method === 'POST')) {
            try {
                sendJson(res, { status: 'ok', ...(await ontimeService.refreshNow()) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/auto-assign' && (req.method === 'GET' || req.method === 'POST')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                const cur = ontimeService.getStatus().autoAssignEnabled;
                const raw = body.enabled;
                let nextVal;
                if (raw === undefined || String(raw).toLowerCase() === 'toggle') {
                    nextVal = !cur;
                } else {
                    nextVal = raw === true || raw === 1 || String(raw).toLowerCase() === 'true' || String(raw) === '1';
                }
                sendJson(res, { status: 'ok', ...ontimeService.updateConfig({ autoAssignEnabled: nextVal }) });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        if (pathname === '/api/ontime/validate' && req.method === 'GET') {
            try {
                const lookupTwitch = url.searchParams.get('lookupTwitch') === '1' || url.searchParams.get('lookupTwitch') === 'true';
                const report = await ontimeService.validateRundown({ lookupTwitch });
                sendJson(res, { status: 'ok', report });
            } catch (err) {
                sendError(res, 400, err.message);
            }
            return true;
        }

        return false;
    };
}

module.exports = { createOntimeAndScheduleRoutes };
