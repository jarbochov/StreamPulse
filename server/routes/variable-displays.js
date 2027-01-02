const { readRequestBody, sendJson, sendError } = require('./helpers');
const { readDisplayCsv } = require('../services/display-csv');

module.exports = function createVariableDisplayRoutes(service, { assetsDir = '', isLoopbackRequest = () => false } = {}) {
    return async (req, res, url) => {
        if (url.pathname === '/api/variable-displays/csv-source' && req.method === 'GET') {
            const mode = url.searchParams.get('mode');
            const sourcePath = String(url.searchParams.get('path') || '').trim();
            if (mode === 'file' && !isLoopbackRequest(req) && !service.getState().displays.some(display =>
                display.kind === 'table' && display.table?.sourceMode === 'csv'
                && display.table.csv?.mode === 'file' && display.table.csv.path === sourcePath)) {
                sendError(res, 'File is not used by a saved table', 403);
                return true;
            }
            try {
                const result = await readDisplayCsv({ mode, sourcePath, headers: url.searchParams.get('headers') !== '0', assetsDir, ifNoneMatch: req.headers['if-none-match'] });
                if (result.notModified) { res.writeHead(304, { ETag: result.etag, 'Cache-Control': 'no-store' }); res.end(); }
                else {
                    const { etag, ...data } = result;
                    sendJson(res, data, 200, { ETag: etag, 'Cache-Control': 'no-store' });
                }
            } catch (error) {
                sendError(res, error.code === 'ENOENT' ? 'CSV file not found' : error.message, error.code === 'ENOENT' ? 404 : 400);
            }
            return true;
        }
        if (url.pathname === '/api/variable-displays/themes/default' && req.method === 'POST') {
            try {
                const body = JSON.parse(await readRequestBody(req, 16 * 1024) || '{}');
                sendJson(res, service.setDefaultTheme(body.themeId || ''));
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const themeMatch = url.pathname.match(/^\/api\/variable-displays\/themes(?:\/([a-z0-9_-]{1,60}))?$/i);
        if (themeMatch) {
            const themeId = themeMatch[1];
            try {
                if (req.method === 'GET') {
                    if (themeId) {
                        const found = service.getTheme(themeId);
                        if (!found) sendError(res, 'Theme not found', 404);
                        else sendJson(res, found);
                    } else {
                        sendJson(res, service.listThemes());
                    }
                } else if (['POST', 'PUT'].includes(req.method)) {
                    const body = JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
                    sendJson(res, service.saveTheme(body, themeId || body.id || undefined));
                } else if (req.method === 'DELETE' && themeId) {
                    sendJson(res, service.deleteTheme(themeId));
                } else {
                    sendError(res, 'Method not allowed', 405);
                }
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const speakerMatch = url.pathname.match(/^\/api\/variable-displays\/([a-z0-9_-]{1,60})\/speaker$/i);
        const tableRowMatch = url.pathname.match(/^\/api\/variable-displays\/([a-z0-9_-]{1,60})\/table\/row$/i);
        if (tableRowMatch) {
            try {
                if (req.method !== 'GET' && req.method !== 'POST') {
                    sendError(res, 'Method not allowed', 405);
                } else {
                    const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 16 * 1024) || '{}') : {};
                    const row = url.searchParams.get('row') ?? body.row;
                    const field = url.searchParams.get('field') ?? body.field;
                    const value = url.searchParams.get('value') ?? body.value;
                    const enabled = url.searchParams.get('enabled') ?? body.enabled;
                    sendJson(res, { ok: true, display: service.updateManualTableRow(tableRowMatch[1], row, { field, value, enabled }) });
                }
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        if (speakerMatch) {
            const id = speakerMatch[1];
            try {
                if (req.method === 'GET' && !url.searchParams.size) {
                    const found = service.get(id);
                    if (!found || found.kind !== 'speaker-badge') sendError(res, 'Speaker badge display not found', 404);
                    else sendJson(res, found);
                    return true;
                }
                if (req.method === 'GET' || req.method === 'POST' || req.method === 'PUT') {
                    const body = req.method === 'GET' ? {} : JSON.parse(await readRequestBody(req, 64 * 1024) || '{}');
                    const patch = { ...body };
                    const parseBool = v => (v === '1' || v === 'true' || v === true ? true : (v === '0' || v === 'false' || v === false ? false : undefined));
                    for (const f of ['name', 'handle', 'pronouns', 'location', 'statusTag', 'avatar', 'inputName', 'layout']) {
                        if (url.searchParams.has(f)) patch[f] = url.searchParams.get(f);
                    }
                    for (const f of ['showAvatar', 'showHandle', 'showPronouns', 'showLocation', 'showStatus', 'showEq']) {
                        if (url.searchParams.has(f)) patch[f] = parseBool(url.searchParams.get(f));
                    }
                    if (url.searchParams.has('thresholdDb')) patch.thresholdDb = Number(url.searchParams.get('thresholdDb'));
                    if (url.searchParams.has('holdMs')) patch.holdMs = Number(url.searchParams.get('holdMs'));
                    sendJson(res, { ok: true, display: service.updateSpeakerBadge(id, patch) });
                    return true;
                }
                sendError(res, 'Method not allowed', 405);
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const bingoMatch = url.pathname.match(/^\/api\/variable-displays\/([a-z0-9_-]{1,60})\/bingo(?:\/(toggle|shuffle|reset))?$/i);
        if (bingoMatch) {
            const id = bingoMatch[1];
            const action = bingoMatch[2];
            try {
                if (!action && req.method === 'GET') {
                    sendJson(res, { id, state: service.getBingoState(id) });
                    return true;
                }
                if (action && (req.method === 'GET' || req.method === 'POST')) {
                    const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 64 * 1024) || '{}') : {};
                    if (action === 'toggle') {
                        const cell = url.searchParams.has('cell') ? Number(url.searchParams.get('cell')) : Number(body.cell);
                        const stateParam = url.searchParams.has('stamped') ? url.searchParams.get('stamped') === '1' || url.searchParams.get('stamped') === 'true' : body.stamped;
                        sendJson(res, { id, state: service.toggleBingoCell(id, cell, stateParam) });
                    } else if (action === 'shuffle') {
                        const poolLen = Number(url.searchParams.get('count') ?? body.count ?? 0) || 0;
                        sendJson(res, { id, state: service.shuffleBingo(id, poolLen) });
                    } else if (action === 'reset') {
                        sendJson(res, { id, state: service.resetBingo(id) });
                    }
                    return true;
                }
                sendError(res, 'Method not allowed', 405);
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const checklistMatch = url.pathname.match(/^\/api\/variable-displays\/([a-z0-9_-]{1,60})\/checklist(?:\/(toggle|next|reset))?$/i);
        if (checklistMatch) {
            const id = checklistMatch[1];
            const action = checklistMatch[2];
            try {
                if (!action && req.method === 'GET') {
                    sendJson(res, { id, state: service.getChecklistState(id) });
                    return true;
                }
                if (action && (req.method === 'GET' || req.method === 'POST')) {
                    const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 64 * 1024) || '{}') : {};
                    if (action === 'toggle') {
                        const idx = url.searchParams.has('index') ? Number(url.searchParams.get('index')) : Number(body.index);
                        const doneParam = url.searchParams.has('done')
                            ? (url.searchParams.get('done') === '1' || url.searchParams.get('done') === 'true')
                            : body.done;
                        sendJson(res, { id, state: service.toggleChecklistItem(id, idx, doneParam) });
                    } else if (action === 'next') {
                        const count = Number(url.searchParams.get('count') ?? body.count ?? 0) || 0;
                        sendJson(res, { id, state: service.checkNextChecklistItem(id, count) });
                    } else if (action === 'reset') {
                        sendJson(res, { id, state: service.resetChecklist(id) });
                    }
                    return true;
                }
                sendError(res, 'Method not allowed', 405);
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const carouselMatch = url.pathname.match(/^\/api\/variable-displays\/([a-z0-9_-]{1,60})\/carousel(?:\/(next|prev|goto|pause))?$/i);
        if (carouselMatch) {
            const id = carouselMatch[1];
            const action = carouselMatch[2];
            try {
                if (!action && req.method === 'GET') {
                    sendJson(res, { id, state: service.getCarouselState(id) });
                    return true;
                }
                if (action && (req.method === 'GET' || req.method === 'POST')) {
                    const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 64 * 1024) || '{}') : {};
                    if (action === 'next' || action === 'prev') {
                        const count = Number(url.searchParams.get('count') ?? body.count ?? 0) || 0;
                        sendJson(res, { id, state: service.stepCarousel(id, action === 'prev' ? -1 : 1, count) });
                    } else if (action === 'goto') {
                        const idx = url.searchParams.has('index') ? Number(url.searchParams.get('index')) : Number(body.index);
                        sendJson(res, { id, state: service.gotoCarousel(id, idx) });
                    } else if (action === 'pause') {
                        const pausedParam = url.searchParams.has('paused')
                            ? (url.searchParams.get('paused') === '1' || url.searchParams.get('paused') === 'true')
                            : body.paused;
                        sendJson(res, { id, state: service.setCarouselPaused(id, pausedParam) });
                    }
                    return true;
                }
                sendError(res, 'Method not allowed', 405);
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const liveMatch = url.pathname.match(/^\/api\/variable-displays\/([a-z0-9_-]{1,60})\/live(?:\/([a-z0-9_-]{1,32}))?$/i);
        if (liveMatch) {
            const id = liveMatch[1];
            const action = liveMatch[2];
            try {
                if (!action && req.method === 'GET') {
                    const disp = service.get(id);
                    if (!disp) sendError(res, 'Display not found', 404);
                    else sendJson(res, { id, kind: disp.kind, state: service.getLiveState(id, Object.fromEntries(url.searchParams)) });
                    return true;
                }
                if (action && (req.method === 'GET' || req.method === 'POST')) {
                    const body = req.method === 'POST' ? JSON.parse(await readRequestBody(req, 64 * 1024) || '{}') : {};
                    const payload = { ...body };
                    for (const [k, v] of url.searchParams.entries()) payload[k] = v;
                    sendJson(res, { ok: true, id, state: service.applyLiveAction(id, action, payload) });
                    return true;
                }
                sendError(res, 'Method not allowed', 405);
            } catch (error) {
                sendError(res, error);
            }
            return true;
        }
        const match = url.pathname.match(/^\/api\/variable-displays(?:\/([a-z0-9_-]{1,60})(\/dependencies)?)?$/i);
        if (!match) return false;
        const id = match[1];
        try {
            if (match[2]) {
                if (req.method !== 'GET') sendError(res, 'Method not allowed', 405);
                else sendJson(res, { dependencies: service.dependencies(id) });
                return true;
            }
            if (req.method === 'GET') {
                if (id) {
                    const data = service.get(id);
                    if (!data) sendError(res, 'Display not found', 404);
                    else sendJson(res, data);
                } else {
                    const data = service.getState();
                    const usageCounts = {};
                    for (const d of data.displays || []) {
                        try { usageCounts[d.id] = service.dependencies(d.id).length; } catch { usageCounts[d.id] = 0; }
                    }
                    sendJson(res, { ...data, usageCounts });
                }
            } else if (['POST', 'PUT'].includes(req.method)) {
                sendJson(res, service.save(JSON.parse(await readRequestBody(req, 256 * 1024) || '{}'), id));
            } else if (req.method === 'DELETE' && id) {
                service.remove(id);
                sendJson(res, { ok: true });
            } else sendError(res, 'Method not allowed', 405);
        } catch (error) {
            if (error.dependencies) sendJson(res, { error: error.message, dependencies: error.dependencies }, 409);
            else sendError(res, error);
        }
        return true;
    };
};
