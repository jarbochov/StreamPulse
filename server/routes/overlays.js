const fs = require('fs');
const path = require('path');
const os = require('os');
const { sanitizeOverlayId } = require('../services/game-plan');
const { TWITCH_CHEERMOTES, TWITCH_CHEERMOTE_FAMILIES } = require('../services/alerts');
const { readRequestBody, sendJson, sendText, sendError, parseJsonOrQuery } = require('./helpers');

const ASSET_KIND_BY_EXT = {
    '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.avif': 'image', '.svg': 'image',
    '.mp4': 'video', '.webm': 'video', '.ogg': 'video',
    '.ttf': 'font', '.otf': 'font', '.woff': 'font', '.woff2': 'font',
    '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.aac': 'audio', '.oga': 'audio',
    '.txt': 'text', '.md': 'text', '.markdown': 'text', '.text': 'text', '.csv': 'text'
};
const assetKind = name => ASSET_KIND_BY_EXT[path.extname(name).toLowerCase()] || 'other';
const assetLabel = name => name.replace(/^[a-z0-9]{6,}-/, '').replace(/\.[A-Za-z0-9]+$/, '').replace(/^[-_.]+|[-_.]+$/g, '');
const assetFontFamily = name => assetLabel(name).replace(/[^a-zA-Z0-9 _-]+/g, '').replace(/[-_]+/g, ' ').trim() || 'Uploaded Font';
const assetNameBoundary = '(?![A-Za-z0-9._%-])';
const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function assetReferencedIn(text, name, family) {
    if (new RegExp(`/custom-overlay-assets/${escapeRegExp(encodeURIComponent(name))}${assetNameBoundary}`).test(text) || new RegExp(`/custom-overlay-assets/${escapeRegExp(name)}${assetNameBoundary}`).test(text)) return true;
    return !!family && text.includes(`'${family}'`);
}

function rewriteAssetReferences(text, oldName, newName, oldFamily, newFamily) {
    let result = text;
    for (const [from, to] of [[encodeURIComponent(oldName), encodeURIComponent(newName)], [oldName, newName]]) {
        result = result.replace(new RegExp(`/custom-overlay-assets/${escapeRegExp(from)}${assetNameBoundary}`, 'g'), `/custom-overlay-assets/${to}`);
    }
    if (oldFamily && newFamily && oldFamily !== newFamily) result = result.split(`'${oldFamily}'`).join(`'${newFamily}'`);
    return result;
}


const RANDOMIZER_HISTORY_LIMITS = [25, 50, 100, 250];

function randomizerRecordHistory(preset, entry) {
    preset.spinHistory = [...(Array.isArray(preset.spinHistory) ? preset.spinHistory : []), { at: Date.now(), ...entry }]
        .slice(-(RANDOMIZER_HISTORY_LIMITS.includes(Number(preset.historyLimit)) ? Number(preset.historyLimit) : 100));
}

function randomizerStatePayload(preset, effective) {
    return {
        preset: preset.id,
        choices: preset.choices || [],
        weights: effective.weights,
        baseWeights: preset.weights || {},
        totalWeight: effective.totalWeight,
        weightMode: effective.mode,
        choiceStats: preset.choiceStats || {},
        eliminationMode: !!preset.eliminationMode,
        eliminated: preset.eliminated || [],
        historyLimit: preset.historyLimit || 100,
        spinHistory: preset.spinHistory || []
    };
}

const historyFile = (historyDir, id) => path.join(historyDir, `${sanitizeOverlayId(id)}.json`);

function readOverlayHistory(historyDir, id) {
    try {
        const list = JSON.parse(fs.readFileSync(historyFile(historyDir, id), 'utf8'));
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

function recordOverlayRevision(historyDir, previous, limit = 50) {
    if (!previous) return;
    try {
        fs.mkdirSync(historyDir, { recursive: true });
        const list = readOverlayHistory(historyDir, previous.id).filter(entry => entry.revision !== previous.revision);
        list.push({
            revision: previous.revision,
            updatedAt: previous.updatedAt || '',
            name: previous.name,
            canvas: previous.canvas,
            pages: previous.pages,
            elements: previous.elements
        });
        fs.writeFileSync(historyFile(historyDir, previous.id), JSON.stringify(list.slice(-limit)));
    } catch (err) {
        console.warn('[Overlays] Could not record revision history:', err.message);
    }
}

function normalizeAssetTagList(input) {
    const list = Array.isArray(input) ? input : String(input || '').split(/[,\n]/);
    const seen = new Set();
    const result = [];
    for (const raw of list) {
        const clean = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 30);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(clean);
    }
    return result.slice(0, 20);
}

function assetMatchesTags(name, tags, mode, assetTags = {}) {
    if (!tags || !tags.length) return true;
    const have = new Set((assetTags[name] || []).map(t => t.toLowerCase()));
    return mode === 'all' ? tags.every(t => have.has(t.toLowerCase())) : tags.some(t => have.has(t.toLowerCase()));
}

function normalizeOverlayPresets(presets = []) {
    return (Array.isArray(presets) ? presets : []).map(preset => {
        if (!preset || typeof preset !== 'object') return null;
        const id = sanitizeOverlayId(preset.id);
        const name = String(preset.name || id).trim().slice(0, 100);
        const elements = Array.isArray(preset.elements) ? preset.elements : [];
        if (!id || !elements.length) return null;
        return {
            id,
            name: name || id,
            category: String(preset.category || 'General').trim().slice(0, 50),
            description: String(preset.description || '').trim().slice(0, 200),
            canvas: preset.canvas && typeof preset.canvas === 'object'
                ? { width: Number(preset.canvas.width) || 1920, height: Number(preset.canvas.height) || 1080 }
                : { width: 1920, height: 1080 },
            elements
        };
    }).filter(Boolean);
}

function createOverlayRoutes({
    overlayService,
    alertEngine,
    ALERT_TRIGGERS = [],
    ALERT_ANIM_IN = [],
    ALERT_ANIM_OUT = [],
    chatbot,
    getCustomOverlays = overlayService ? overlayService.getCustomOverlays : () => ({}),
    getAssetTags = overlayService ? overlayService.getAssetTags : () => ({}),
    getAssetCaptions = overlayService ? overlayService.getAssetCaptions : () => ({}),
    saveAssetTags = overlayService ? overlayService.saveAssetTags : () => {},
    saveAssetCaptions = overlayService ? overlayService.saveAssetCaptions : () => {},
    getOverlayPresets = overlayService ? overlayService.getOverlayPresets : () => [],
    setOverlayPresets = overlayService ? overlayService.setOverlayPresets : () => {},
    saveOverlayPresets = overlayService ? overlayService.saveOverlayPresets : () => {},
    getStylePresets = overlayService ? overlayService.getStylePresets : () => [],
    setStylePresets = overlayService ? overlayService.setStylePresets : () => {},
    saveStylePresets = overlayService ? overlayService.saveStylePresets : () => {},
    normalizeStylePresets = overlayService ? overlayService.normalizeStylePresets : (l => l),
    normalizeOverlayPresets: normalizePresets = overlayService ? overlayService.normalizeOverlayPresets : normalizeOverlayPresets,
    slideshowStates = new Map(),
    getOverlayClients = () => new Set(),
    isLoopbackRequest = () => true,
    customOverlayAssetsDir = overlayService?.customOverlayAssetsDir || '',
    customOverlayHistoryDir = overlayService?.customOverlayHistoryDir || '',
    customOverlayHistoryLimit = overlayService?.customOverlayHistoryLimit || 50,
    textSourceExts = overlayService?.TEXT_SOURCE_EXTS || new Set(['.txt', '.md', '.markdown', '.text']),
    textSourceMaxBytes = overlayService?.TEXT_SOURCE_MAX_BYTES || 512 * 1024,
    timerSoundUsers = () => [],
    creditsAssetUsers = () => [],
    creditSuiteAssetUsers = () => [],
    gamePlanAssetUsers = () => [],
    promoAssetUsers = () => [],
    alertAssetUsers = (name) => (alertEngine?.alertAssetUsers ? alertEngine.alertAssetUsers(name, assetReferencedIn) : []),
    tierListAssetUsers = () => [],
    displayAssetUsers = () => [],
    randomizerAssetUsers = (name) => (overlayService?.randomizerAssetUsers ? overlayService.randomizerAssetUsers(name, assetReferencedIn) : []),
    rewriteTimerSoundReferences = () => false,
    rewriteGamePlanReferences = () => false,
    rewritePromoReferences = () => false,
    rewriteCreditsReferences = () => false,
    rewriteCreditSuiteReferences = () => false,
    rewriteAlertReferences = (oldName, newName) => (alertEngine?.rewriteAlertReferences ? alertEngine.rewriteAlertReferences(oldName, newName, rewriteAssetReferences) : false),
    rewriteTierListReferences = () => false,
    rewriteDisplayAssetReferences = () => false,
    rewriteRandomizerReferences = (oldName, newName) => (overlayService?.rewriteRandomizerReferences ? overlayService.rewriteRandomizerReferences(oldName, newName, rewriteAssetReferences) : false),
    normalizeCustomOverlay = overlayService ? overlayService.normalizeCustomOverlay : (o) => o,
    saveCustomOverlays = overlayService ? overlayService.saveCustomOverlays : () => {},
    syncOverlayPages = overlayService ? overlayService.syncOverlayPages : () => {},
    variantSnapshot = overlayService ? overlayService.variantSnapshot : () => ({}),
    syncOverlayVariants = overlayService ? overlayService.syncOverlayVariants : () => {},
    setOverlayVariant = overlayService ? overlayService.setOverlayVariant : () => null,
    dropOverlayPages = overlayService ? overlayService.dropOverlayPages : () => {},
    setPageAuto = overlayService ? overlayService.setPageAuto : () => {},
    movePage = overlayService ? overlayService.movePage : () => {},
    takeoverPages = overlayService ? overlayService.takeoverPages : () => {},
    broadcastPage = overlayService ? overlayService.broadcastPage : () => {},
    pageSnapshot = overlayService ? overlayService.pageSnapshot : () => ({}),
    getOverlayThumbnailPath = overlayService ? overlayService.getOverlayThumbnailPath : () => null,
    generateSvgThumbnail = overlayService ? overlayService.generateSvgThumbnail : () => '<svg></svg>',
    saveOverlayThumbnail = overlayService ? overlayService.saveOverlayThumbnail : () => false,
    deleteOverlayThumbnail = overlayService ? overlayService.deleteOverlayThumbnail : () => {},
    renameOverlayThumbnail = overlayService ? overlayService.renameOverlayThumbnail : () => {},
    broadcastToOverlays = () => {},
    loadRandomizerPresets = overlayService?.loadRandomizerPresets || (() => []),
    saveRandomizerPresets = overlayService?.saveRandomizerPresets || (() => true),
    normalizeRandomizerPreset = overlayService?.normalizeRandomizerPreset || ((p) => p),
    getEffectiveWeights = overlayService?.getEffectiveWeights || (() => ({ weights: {}, totalWeight: 0, mode: 'equal' })),
    pickWeightedWinner = overlayService?.pickWeightedWinner || ((c) => ({ winner: c[0] || 'Winner', winnerIndex: 0 })),
    updatePresetWeightsAfterSpin = overlayService?.updatePresetWeightsAfterSpin || ((p) => p),
    resetPresetWeights = overlayService?.resetPresetWeights || ((p) => p),
    duplicateRandomizerPreset = overlayService?.duplicateRandomizerPreset || (() => null),
    loadRandomizerButtonPresets = overlayService?.loadRandomizerButtonPresets || (() => []),
    saveRandomizerButtonPresets = overlayService?.saveRandomizerButtonPresets || (() => true),
    loadRandomizerQuotePresets = overlayService?.loadRandomizerQuotePresets || (() => []),
    saveRandomizerQuotePresets = overlayService?.saveRandomizerQuotePresets || (() => true),
    getChatData = () => ({}),
    getStatsData = () => ({}),
    twitchService = null,
    ssnService = null,
    listOverlayVisibility = () => [],
    setOverlayVisibility = () => null
} = {}) {
    let lastStudioRandomizerSettings = null;
    return async function handleOverlayRoutes(req, res, url, pathname) {
        // --- 1. Alerts endpoints ---
        if (pathname === '/api/alerts' && req.method === 'GET') {
            sendJson(res, {
                ...alertEngine.getConfig(),
                queue: alertEngine.getQueueState(),
                meta: { triggers: ALERT_TRIGGERS, animIn: ALERT_ANIM_IN, animOut: ALERT_ANIM_OUT }
            });
            return true;
        }

        if (pathname === '/api/alerts' && req.method === 'PUT') {
            try {
                const body = await readRequestBody(req);
                const saved = alertEngine.setConfig(JSON.parse(body || '{}'));
                sendJson(res, saved);
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/alerts/rules' && req.method === 'GET') {
            const rules = alertEngine.getConfig().rules.map(r => ({
                id: r.id, name: r.name, trigger: r.trigger, enabled: r.enabled, priority: r.priority,
                text: r.variants[0]?.message || r.variants[0]?.title || '',
                duration: r.variants[0]?.duration || 0
            }));
            const q = alertEngine.getQueueState();
            sendJson(res, { rules, pending: q.pending, current: q.current ? { ruleId: q.current.ruleId, title: q.current.title, message: q.current.message } : null, paused: q.paused, muted: q.muted });
            return true;
        }

        if (pathname === '/api/alerts/trigger' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                const result = alertEngine.trigger(body.rule ?? body.ruleId, { ...body, test: body.test === true || body.test === 'true' });
                sendJson(res, { ok: true, ...result });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/alerts/test' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                const payload = alertEngine.fireRule(String(body.ruleId || ''), String(body.variantId || ''), body);
                sendJson(res, { ok: true, alert: payload });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/alerts/test-event' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                const payload = alertEngine.handleEvent({ ...body, user: body.user || 'TestViewer', dedupeMs: 0 }, { test: true, runActionsForTest: true });
                if (body.type === 'raid' && body.triggerChatbot && chatbot) {
                    chatbot.handleRaid({ user: body.user || 'TestViewer', viewers: body.amount || body.viewers || 10, isTest: true }).catch(() => {});
                }
                sendJson(res, { ok: true, alert: payload });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/alerts/test-companion' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                const result = await alertEngine.pressCompanion({ page: Number(body.page) || 0, row: Number(body.row) || 0, column: Number(body.column) || 0, location: String(body.location || '') }, alertEngine.getConfig().settings.companionUrl);
                sendJson(res, result);
            } catch (err) {
                sendJson(res, { ok: false, error: err.message });
            }
            return true;
        }

        if (pathname === '/api/alerts/test-webhook' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                const targetUrl = String(body.url || '').trim();
                const method = String(body.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST';
                if (!/^https?:\/\//i.test(targetUrl)) {
                    throw new Error('Please enter a valid HTTP or HTTPS URL (e.g. http://192.168.1.4:8000/api/location/23/0/3/press/)');
                }
                const testPayload = {
                    rule: body.ruleId || 'test-rule',
                    trigger: body.trigger || 'test',
                    user: 'TestViewer',
                    amount: 100,
                    message: 'StreamPulse webhook test',
                    at: new Date().toISOString(),
                    isTest: true
                };
                let reqUrl = targetUrl;
                const fetchOptions = {
                    method,
                    signal: AbortSignal.timeout(5000)
                };
                if (method === 'GET') {
                    const u = new URL(targetUrl);
                    Object.entries(testPayload).forEach(([k, v]) => u.searchParams.set(k, String(v)));
                    reqUrl = u.href;
                } else {
                    fetchOptions.headers = { 'Content-Type': 'application/json' };
                    fetchOptions.body = JSON.stringify(testPayload);
                }
                const resp = await fetch(reqUrl, fetchOptions);
                const respText = await resp.text().catch(() => '');
                let note = '';
                if (!resp.ok && resp.status === 404 && /api\/location\//i.test(targetUrl) && method === 'GET') {
                    note = 'Bitfocus Companion /press endpoints require HTTP POST method.';
                }
                sendJson(res, {
                    ok: resp.ok,
                    status: resp.status,
                    statusText: resp.statusText,
                    response: respText.slice(0, 500),
                    note
                });
            } catch (err) {
                sendJson(res, {
                    ok: false,
                    error: err.name === 'TimeoutError' ? 'Request timed out after 5 seconds' : err.message
                });
            }
            return true;
        }

        if (pathname === '/api/alerts/history/correct') {
            if (req.method !== 'POST') {
                sendJson(res, { error: 'History correction requires POST' }, 405);
                return true;
            }
            try {
                const body = JSON.parse(await readRequestBody(req) || '{}');
                sendJson(res, alertEngine.correctEvents(body));
            } catch (err) {
                sendError(res, err, err.status || (err instanceof SyntaxError ? 400 : 500));
            }
            return true;
        }

        if (pathname === '/api/alerts/replay' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                if (body.alertId) {
                    const payload = alertEngine.replayAlert(String(body.alertId));
                    sendJson(res, { ok: true, alert: payload, alerts: [payload], count: 1 });
                } else if (body.eventId) {
                    const payload = alertEngine.replayEvent(String(body.eventId));
                    sendJson(res, { ok: true, alert: payload, alerts: [payload], count: 1 });
                } else {
                    const alerts = alertEngine.replayLast(body.count ?? 1);
                    sendJson(res, { ok: true, alert: alerts[0] || null, alerts, count: alerts.length });
                }
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/alerts/queue' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                if (body.action) alertEngine.control(String(body.action));
                sendJson(res, { ok: true, queue: alertEngine.getQueueState() });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/alerts/mute' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                if (body.muted !== undefined) alertEngine.setMuted(body.muted === true || body.muted === 'true' || body.muted === '1' || body.muted === 1);
                sendJson(res, { ok: true, muted: alertEngine.getQueueState().muted, queue: alertEngine.getQueueState() });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        const mAlertQueueAction = pathname.match(/^\/api\/alerts\/queue\/(pause|resume|clear|skip)$/);
        if (mAlertQueueAction && (req.method === 'POST' || req.method === 'GET')) {
            try {
                alertEngine.control(mAlertQueueAction[1]);
                sendJson(res, { ok: true, action: mAlertQueueAction[1], queue: alertEngine.getQueueState() });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if ((pathname === '/api/channel-emotes' || pathname === '/api/emotes') && req.method === 'GET') {
            try {
                const emotesMap = new Map();
                if (twitchService && typeof twitchService.getChannelEmotes === 'function') {
                    const twitchEmotes = await twitchService.getChannelEmotes();
                    for (const e of twitchEmotes) {
                        emotesMap.set(e.name, { name: e.name, url: e.url, source: 'twitch', tier: e.tier });
                    }
                }
                const chat = getChatData?.() || {};
                for (const [name, entry] of Object.entries(chat.emotes || {})) {
                    if (!emotesMap.has(name) && entry.imageUrl) {
                        emotesMap.set(name, { name, url: entry.imageUrl, source: 'chat' });
                    }
                }
                const stats = getStatsData?.() || {};
                for (const [name, entry] of Object.entries(stats.emotes || {})) {
                    if (!emotesMap.has(name) && entry.imageUrl) {
                        emotesMap.set(name, { name, url: entry.imageUrl, source: 'stats' });
                    }
                }
                if (ssnService && typeof ssnService.getEmoteCache === 'function') {
                    const cache = ssnService.getEmoteCache();
                    for (const [name] of cache) {
                        if (!emotesMap.has(name)) {
                            emotesMap.set(name, { name, url: `/emote-cache/${encodeURIComponent(name)}`, source: 'cache' });
                        }
                    }
                }
                const emotes = Array.from(emotesMap.values());
                let customCheermotes = [];
                if (twitchService && typeof twitchService.getCheermotes === 'function') {
                    try {
                        const twitchList = await twitchService.getCheermotes();
                        customCheermotes = twitchList.filter(item => item.type === 'channel_custom' || !TWITCH_CHEERMOTE_FAMILIES[item.prefix.toLowerCase()]);
                    } catch { /* ignore */ }
                }
                sendJson(res, { emotes, cheermotes: TWITCH_CHEERMOTES, families: TWITCH_CHEERMOTE_FAMILIES, customCheermotes });
            } catch (err) {
                sendError(res, err, 500);
            }
            return true;
        }

        if (pathname === '/api/cheermotes' && req.method === 'GET') {
            let customCheermotes = [];
            if (twitchService && typeof twitchService.getCheermotes === 'function') {
                try {
                    const twitchList = await twitchService.getCheermotes();
                    customCheermotes = twitchList.filter(item => item.type === 'channel_custom' || !TWITCH_CHEERMOTE_FAMILIES[item.prefix.toLowerCase()]);
                } catch { /* ignore */ }
            }
            sendJson(res, { cheermotes: TWITCH_CHEERMOTES, families: TWITCH_CHEERMOTE_FAMILIES, customCheermotes });
            return true;
        }

        // --- 2. Custom Overlays: Text Source ---
        if (pathname === '/api/custom-overlays/text-source' && req.method === 'GET') {
            const customOverlays = getCustomOverlays();
            const mode = url.searchParams.get('mode');
            const requested = String(url.searchParams.get('path') || '').trim();
            let target;
            if (mode === 'library') {
                let name;
                try {
                    name = decodeURIComponent(requested.replace(/^\/custom-overlay-assets\//, ''));
                } catch {
                    sendError(res, 'Invalid library file', 400);
                    return true;
                }
                target = path.join(customOverlayAssetsDir, name);
                if (!name || name.includes('/') || name.includes('\\') || path.dirname(target) !== customOverlayAssetsDir) {
                    sendError(res, 'Invalid library file', 400);
                    return true;
                }
            } else if (mode === 'file') {
                target = requested.startsWith('~/') ? path.join(os.homedir(), requested.slice(2)) : requested;
                if (!path.isAbsolute(target)) {
                    sendError(res, 'Use a full path starting with /', 400);
                    return true;
                }
                const remote = !isLoopbackRequest(req);
                if (remote && !Object.values(customOverlays).some(o => (o.elements || []).some(el => el.source?.mode === 'file' && el.source.path === requested))) {
                    sendError(res, 'File is not used by any overlay', 403);
                    return true;
                }
            } else {
                sendError(res, 'Unknown source mode', 400);
                return true;
            }

            if (!textSourceExts.has(path.extname(target).toLowerCase())) {
                sendError(res, 'Only .txt and .md files can be used', 400);
                return true;
            }
            try {
                const stat = fs.statSync(target);
                if (!stat.isFile()) {
                    sendError(res, 'That is not a file', 404);
                    return true;
                }
                if (stat.size > textSourceMaxBytes) {
                    sendError(res, 'File is larger than 512 KB', 413);
                    return true;
                }
                sendJson(res, {
                    text: fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, ''),
                    mtimeMs: Math.floor(stat.mtimeMs),
                    name: path.basename(target)
                });
            } catch (err) {
                sendError(res, err.code === 'ENOENT' ? 'File not found' : `Could not read file: ${err.message}`, 404);
            }
            return true;
        }

        // --- 3. Custom Overlays: Assets list & management ---
        if (pathname === '/api/custom-overlays/assets' && req.method === 'GET') {
            const customOverlays = getCustomOverlays();
            const assetTags = getAssetTags();
            const assetCaptions = getAssetCaptions();
            let files = [];
            try {
                files = fs.readdirSync(customOverlayAssetsDir).filter(name => !name.startsWith('.'));
            } catch {}
            const serialized = Object.values(customOverlays).map(overlay => ({ id: overlay.id, name: overlay.name, text: JSON.stringify(overlay) }));
            const assets = files.map(name => {
                let stat;
                try {
                    stat = fs.statSync(path.join(customOverlayAssetsDir, name));
                } catch {
                    return null;
                }
                if (!stat.isFile()) return null;
                const kind = assetKind(name);
                const family = kind === 'font' ? assetFontFamily(name) : null;
                const usedBy = [
                    ...serialized.filter(o => assetReferencedIn(o.text, name, family)).map(({ id, name: overlayName }) => ({ id, name: overlayName })),
                    ...timerSoundUsers(name),
                    ...creditsAssetUsers(name),
                    ...creditSuiteAssetUsers(name, family),
                    ...gamePlanAssetUsers(name),
                    ...promoAssetUsers(name),
                    ...alertAssetUsers(name),
                    ...tierListAssetUsers(name),
                    ...displayAssetUsers(name, family),
                    ...randomizerAssetUsers(name)
                ];
                return {
                    name,
                    kind,
                    family,
                    label: assetLabel(name),
                    url: `/custom-overlay-assets/${encodeURIComponent(name)}`,
                    size: stat.size,
                    modifiedAt: stat.mtime.toISOString(),
                    usedBy,
                    tags: assetTags[name] || [],
                    caption: assetCaptions[name] || ''
                };
            }).filter(Boolean).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
            sendJson(res, assets);
            return true;
        }

        const assetItemMatch = pathname.match(/^\/api\/custom-overlays\/assets\/([^/]+?)(\/rename)?$/);
        if (assetItemMatch && (req.method === 'DELETE' || (req.method === 'POST' && assetItemMatch[2]))) {
            let name;
            try {
                name = decodeURIComponent(assetItemMatch[1]);
            } catch {
                sendError(res, 'Invalid asset name', 400);
                return true;
            }
            const target = path.join(customOverlayAssetsDir, name);
            if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.') || path.dirname(target) !== customOverlayAssetsDir) {
                sendError(res, 'Invalid asset name', 400);
                return true;
            }
            if (!fs.existsSync(target)) {
                sendError(res, 'Asset not found', 404);
                return true;
            }
            const family = assetKind(name) === 'font' ? assetFontFamily(name) : null;
            const customOverlays = getCustomOverlays();
            const assetTags = getAssetTags();
            const assetCaptions = getAssetCaptions();

            if (req.method === 'DELETE') {
                const usedBy = [
                    ...Object.values(customOverlays).filter(o => assetReferencedIn(JSON.stringify(o), name, family)).map(o => o.id),
                    ...timerSoundUsers(name).map(u => u.id),
                    ...creditsAssetUsers(name).map(u => u.id),
                    ...creditSuiteAssetUsers(name, family).map(u => u.id),
                    ...gamePlanAssetUsers(name).map(u => u.id),
                    ...promoAssetUsers(name).map(u => u.id),
                    ...alertAssetUsers(name).map(u => u.id),
                    ...tierListAssetUsers(name).map(u => u.id),
                    ...displayAssetUsers(name, family).map(u => u.id),
                    ...randomizerAssetUsers(name).map(u => u.id)
                ];
                if (usedBy.length && url.searchParams.get('force') !== '1') {
                    res.writeHead(409, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Asset is in use', usedBy }));
                    return true;
                }
                try {
                    fs.unlinkSync(target);
                    if (assetTags[name]) {
                        delete assetTags[name];
                        saveAssetTags();
                    }
                    if (assetCaptions[name] !== undefined) {
                        delete assetCaptions[name];
                        saveAssetCaptions();
                    }
                    sendJson(res, { deleted: name });
                } catch (err) {
                    sendError(res, err.message, 500);
                }
                return true;
            }

            let payload;
            try {
                payload = JSON.parse(await readRequestBody(req) || '{}');
            } catch {
                sendError(res, 'Invalid JSON', 400);
                return true;
            }
            const ext = path.extname(name);
            const prefix = (name.match(/^([a-z0-9]{6,})-/) || [])[1];
            const label = String(payload.name || '').trim().replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/[^a-zA-Z0-9._ ()-]+/g, '').replace(/\s+/g, '-').replace(/^[.-]+/, '').slice(0, 100);
            if (!label) {
                sendError(res, 'Enter a name using letters, numbers, dashes or underscores', 400);
                return true;
            }
            const newName = `${prefix ? `${prefix}-` : ''}${label}${ext}`;
            if (newName === name) {
                sendJson(res, { name, renamed: false, updated: [] });
                return true;
            }
            const newTarget = path.join(customOverlayAssetsDir, newName);
            if (fs.existsSync(newTarget)) {
                sendError(res, 'An asset with that name already exists', 409);
                return true;
            }
            try {
                fs.renameSync(target, newTarget);
            } catch (err) {
                sendError(res, err.message, 500);
                return true;
            }
            if (assetTags[name]) {
                assetTags[newName] = assetTags[name];
                delete assetTags[name];
                saveAssetTags();
            }
            if (assetCaptions[name] !== undefined) {
                assetCaptions[newName] = assetCaptions[name];
                delete assetCaptions[name];
                saveAssetCaptions();
            }

            const newFamily = family ? assetFontFamily(newName) : null;
            const updated = [];
            for (const [id, overlay] of Object.entries(customOverlays)) {
                const text = JSON.stringify(overlay);
                const rewritten = rewriteAssetReferences(text, name, newName, family, newFamily);
                if (rewritten === text) continue;
                try {
                    const next = normalizeCustomOverlay({ ...JSON.parse(rewritten), id, revision: overlay.revision, createdAt: overlay.createdAt });
                    customOverlays[id] = next;
                    updated.push(id);
                } catch {}
            }
            if (rewriteTimerSoundReferences(name, newName)) updated.push('timers');
            if (rewriteGamePlanReferences(name, newName)) updated.push('game-plan');
            if (rewritePromoReferences(name, newName)) updated.push('promos');
            if (rewriteCreditsReferences(name, newName)) updated.push('credits');
            if (rewriteCreditSuiteReferences(name, newName, family, newFamily)) updated.push('credit-suite');
            if (rewriteAlertReferences(name, newName)) updated.push('alerts');
            if (rewriteTierListReferences(name, newName)) updated.push('tier-list');
            if (rewriteDisplayAssetReferences(name, newName, family, newFamily)) updated.push('display-library');
            if (rewriteRandomizerReferences(name, newName)) updated.push('randomizer');
            if (updated.some(id => customOverlays[id])) {
                saveCustomOverlays();
                for (const id of updated.filter(id => customOverlays[id])) {
                    broadcastToOverlays('custom-overlay-update', { id, overlay: customOverlays[id] });
                }
            }
            sendJson(res, { name: newName, url: `/custom-overlay-assets/${encodeURIComponent(newName)}`, renamed: true, updated });
            return true;
        }

        const MAX_STANDARD_ASSET_BYTES = 100 * 1024 * 1024; // 100 MB
        const MAX_VIDEO_ASSET_BYTES = 1024 * 1024 * 1024;   // 1 GB

        const streamAssetUpload = (req, res, { target, maxBytes, limitLabel, onComplete }) => {
            const declaredLen = Number(req.headers['content-length'] || 0);
            if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
                res.setHeader('Connection', 'close');
                sendError(res, `Asset exceeds the ${limitLabel} limit`, 413);
                req.resume();
                return;
            }
            const tmpName = `.upload-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.tmp`;
            const tmpPath = path.join(path.dirname(target), tmpName);
            const ws = fs.createWriteStream(tmpPath);
            let total = 0;
            let aborted = false;
            let responded = false;

            const cleanupTmp = () => {
                try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
            };
            const fail = (message, statusCode) => {
                if (aborted) return;
                aborted = true;
                try { req.pause(); } catch {}
                try { ws.destroy(); } catch {}
                cleanupTmp();
                if (!responded && !res.writableEnded) {
                    responded = true;
                    if (statusCode === 413) res.setHeader('Connection', 'close');
                    sendError(res, message, statusCode);
                }
            };

            ws.on('error', err => fail(err.message || 'Write failed', 500));

            req.on('data', chunk => {
                if (aborted) return;
                total += chunk.length;
                if (total > maxBytes) {
                    fail(`Asset exceeds the ${limitLabel} limit`, 413);
                    return;
                }
                if (!ws.write(chunk)) {
                    req.pause();
                    ws.once('drain', () => {
                        if (!aborted) req.resume();
                    });
                }
            });

            req.on('aborted', () => {
                if (!aborted && !responded) {
                    aborted = true;
                    try { ws.destroy(); } catch {}
                    cleanupTmp();
                }
            });

            req.on('error', err => fail(err.message || 'Upload stream error', 400));

            req.on('end', () => {
                if (aborted) return;
                ws.end();
            });

            ws.on('finish', () => {
                if (aborted || responded) return;
                try {
                    fs.renameSync(tmpPath, target);
                    responded = true;
                    onComplete(total);
                } catch (err) {
                    cleanupTmp();
                    if (!responded && !res.writableEnded) {
                        responded = true;
                        sendError(res, err.message, 500);
                    }
                }
            });
        };

        // --- 4. Custom Overlays: Asset Upload ---
        if (pathname === '/api/custom-overlays/assets' && req.method === 'POST') {
            const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
            const allowedTypes = new Set([
                'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml',
                'video/mp4', 'video/webm', 'video/ogg',
                'font/ttf', 'font/otf', 'font/woff', 'font/woff2',
                'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg',
                'text/plain', 'text/markdown', 'text/csv'
            ]);
            const declaredName = String(req.headers['x-asset-name'] || 'asset').trim();
            const safeBase = path.basename(declaredName).replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 120) || 'asset';
            const audioExts = {
                'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav',
                'audio/wave': '.wav', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/ogg': '.oga'
            };
            const typeExt = { 'text/plain': '.txt', 'text/markdown': '.md', 'text/csv': '.csv' }[contentType] || audioExts[contentType] || (contentType.split('/')[1] === 'jpeg' ? '.jpg' : `.${contentType.split('/')[1] || ''}`);
            const namedBase = contentType === 'audio/ogg' ? safeBase.replace(/\.ogg$/i, '') : safeBase;
            const filename = `${Date.now().toString(36)}-${contentType === 'text/csv' && !/\.csv$/i.test(namedBase) ? `${namedBase}.csv` : namedBase.includes('.') ? namedBase : `${namedBase}${typeExt}`}`;
            const target = path.join(customOverlayAssetsDir, filename);

            if (!allowedTypes.has(contentType)) {
                sendError(res, 'Only common image, video, audio, font and text (TXT, MD, CSV) asset types are supported', 415);
                return true;
            }
            const isVideo = contentType.startsWith('video/');
            streamAssetUpload(req, res, {
                target,
                maxBytes: contentType === 'text/csv' ? 512 * 1024 : isVideo ? MAX_VIDEO_ASSET_BYTES : MAX_STANDARD_ASSET_BYTES,
                limitLabel: contentType === 'text/csv' ? '512 KB' : isVideo ? '1 GB' : '100 MB',
                onComplete: total => {
                    const uploadTags = normalizeAssetTagList(decodeURIComponent(String(req.headers['x-asset-tags'] || '')));
                    if (uploadTags.length) {
                        const assetTags = getAssetTags();
                        assetTags[filename] = uploadTags;
                        saveAssetTags();
                    }
                    res.writeHead(201, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ url: `/custom-overlay-assets/${encodeURIComponent(filename)}`, name: filename, type: contentType, size: total }));
                }
            });
            return true;
        }

        // --- 4b. Custom Overlays: Asset Overwrite / Update ---
        const assetOverwriteMatch = pathname.match(/^\/api\/custom-overlays\/assets\/([^/]+)$/);
        if (assetOverwriteMatch && req.method === 'PUT') {
            const rawName = decodeURIComponent(assetOverwriteMatch[1]);
            const target = path.join(customOverlayAssetsDir, rawName);
            if (!rawName || rawName.includes('/') || rawName.includes('\\') || rawName.startsWith('.') || path.dirname(target) !== customOverlayAssetsDir) {
                sendError(res, 'Invalid asset name', 400);
                return true;
            }
            const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
            const isVideo = contentType.startsWith('video/') || /\.(mp4|webm|ogg|ogv|mov)$/i.test(rawName);
            streamAssetUpload(req, res, {
                target,
                maxBytes: isVideo ? MAX_VIDEO_ASSET_BYTES : MAX_STANDARD_ASSET_BYTES,
                limitLabel: isVideo ? '1 GB' : '100 MB',
                onComplete: total => {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ url: `/custom-overlay-assets/${encodeURIComponent(rawName)}?t=${Date.now()}`, name: rawName, updated: true, size: total }));
                }
            });
            return true;
        }

        // --- 4b. Custom Overlays: Element Style Presets ---
        if (pathname === '/api/custom-overlays/style-presets' && req.method === 'GET') {
            sendJson(res, getStylePresets());
            return true;
        }

        if (pathname === '/api/custom-overlays/style-presets' && req.method === 'POST') {
            try {
                const list = getStylePresets();
                const body = JSON.parse(await readRequestBody(req) || '{}');
                const [preset] = normalizeStylePresets([body]);
                if (!preset) throw new Error('Style preset requires a valid name');
                const idx = list.findIndex(item => item.id === preset.id);
                if (idx >= 0) list[idx] = preset;
                else if (list.length >= 100) throw new Error('Style preset limit reached (100). Delete some first.');
                else list.push(preset);
                setStylePresets(list);
                saveStylePresets();
                sendJson(res, preset);
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        const stylePresetMatch = pathname.match(/^\/api\/custom-overlays\/style-presets\/([^/]+)$/);
        if (stylePresetMatch && req.method === 'DELETE') {
            const id = sanitizeOverlayId(decodeURIComponent(stylePresetMatch[1]));
            let list = getStylePresets();
            const before = list.length;
            list = list.filter(item => item.id !== id);
            setStylePresets(list);
            if (list.length !== before) {
                saveStylePresets();
                sendJson(res, { ok: true });
            } else {
                sendError(res, 'Style preset not found', 404);
            }
            return true;
        }

        // --- 5. Custom Overlays: History ---
        const historyMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/history(?:\/(\d+))?$/);
        if (historyMatch && req.method === 'GET') {
            const id = sanitizeOverlayId(decodeURIComponent(historyMatch[1]));
            const list = readOverlayHistory(customOverlayHistoryDir, id);
            const customOverlays = getCustomOverlays();
            if (historyMatch[2]) {
                const entry = list.find(item => item.revision === Number(historyMatch[2]));
                if (!entry) {
                    sendError(res, 'Revision not found', 404);
                    return true;
                }
                sendJson(res, entry);
            } else {
                sendJson(res, {
                    current: customOverlays[id]?.revision || 0,
                    revisions: list.map(({ revision, updatedAt, name, elements }) => ({
                        revision, updatedAt, name, elementCount: (elements || []).length
                    })).reverse()
                });
            }
            return true;
        }

        // --- 6. Custom Overlays: CRUD & List ---
        if (pathname === '/api/custom-overlays' && req.method === 'GET') {
            const customOverlays = getCustomOverlays();
            sendJson(res, Object.values(customOverlays).map(o => {
                const { id, name, revision, updatedAt, createdAt, canvas, elements, pages, variants } = o;
                let currentPage = '';
                let currentPageName = '';
                if (pages?.enabled) {
                    const snap = pageSnapshot(o);
                    currentPage = snap.page || '';
                    currentPageName = snap.name || snap.page || '';
                }
                const variantSnap = variants?.enabled ? variantSnapshot(o) : null;
                const varRefs = new Set();
                for (const el of (elements || [])) {
                    const hay = `${el.content || ''} ${(el.items || []).join(' ')} ${el.src || ''} ${el.embedUrl || ''} ${el.qrText || ''} ${el.progress?.label || ''}`;
                    for (const m of hay.matchAll(/\{\{\s*var\.([a-z0-9_.]+)/gi)) {
                        varRefs.add(m[1].toLowerCase());
                    }
                }
                return {
                    id, name, revision, updatedAt, createdAt, canvas,
                    elementCount: (elements || []).length,
                    alertLooks: [...new Set((elements || []).filter(e => e.type === 'alert').flatMap(e => (e.alert?.looks || []).map(l => ({ name: l.name, ruleIds: l.ruleIds || [] }))))],
                    pageCount: pages?.enabled ? pages.items.length : 0,
                    currentPage,
                    currentPageName,
                    variants: variants?.enabled ? {
                        enabled: true,
                        current: variantSnap?.variant || variants.items[0]?.id || 'default',
                        currentName: variantSnap?.name || variants.items[0]?.name || 'Default',
                        transitionMs: variants.transitionMs ?? 380,
                        transitionEasing: variants.transitionEasing || 'smooth',
                        items: (variants.items || []).map(({ id: vid, name: vname }) => ({ id: vid, name: vname }))
                    } : { enabled: false, items: [] },
                    hasControls: !!(pages?.enabled || variants?.enabled || (elements || []).some(e => ['slideshow', 'video', 'cutout', 'speaker-badge'].includes(e.type) || (e.type === 'embed' && /youtube\.com|youtu\.be/i.test(e.src || '')))),
                    variableSetFollow: o.variableSetFollow || {},
                    varRefs: [...varRefs]
                };
            }));
            return true;
        }

        if (pathname === '/api/custom-overlays' && req.method === 'POST') {
            try {
                const payload = JSON.parse(await readRequestBody(req) || '{}');
                const overlay = normalizeCustomOverlay(payload);
                const customOverlays = getCustomOverlays();
                if (customOverlays[overlay.id]) {
                    sendError(res, 'An overlay with that id already exists', 409);
                    return true;
                }
                customOverlays[overlay.id] = overlay;
                saveCustomOverlays();
                syncOverlayPages(overlay);
                syncOverlayVariants(overlay);
                broadcastToOverlays('custom-overlay-update', { id: overlay.id, overlay });
                res.writeHead(201, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(overlay));
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        // --- 7. Custom Overlays: Pages & Slideshows ---
        const speakersMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/speakers$/);
        if (speakersMatch && ['GET', 'PATCH'].includes(req.method)) {
            try {
                const id = sanitizeOverlayId(decodeURIComponent(speakersMatch[1]));
                const body = req.method === 'PATCH' ? JSON.parse(await readRequestBody(req) || '{}') : null;
                const customOverlays = getCustomOverlays();
                const previous = customOverlays[id];
                if (!previous) { sendError(res, 'Overlay not found', 404); return true; }
                const snapshot = overlay => ({
                    id, name: overlay.name, revision: overlay.revision,
                    speakers: (overlay.elements || []).filter(element => element.type === 'speaker-badge')
                        .map(element => ({ id: element.id, name: element.name || 'Speaker Badge', page: element.page, speakerBadge: element.speakerBadge }))
                });
                if (req.method === 'GET') { sendJson(res, snapshot(previous)); return true; }
                const element = previous.elements.find(item => item.id === body.element && item.type === 'speaker-badge');
                if (!element) { sendError(res, 'Speaker badge not found', 404); return true; }
                const badge = element.speakerBadge || {};
                const speaker = { ...badge.speaker };
                const audio = { ...badge.audio };
                const copyStrings = (source, target, fields) => {
                    if (source === undefined) return;
                    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('Invalid speaker fields');
                    for (const key of fields) if (source[key] !== undefined) {
                        if (typeof source[key] !== 'string') throw new Error(`${key} must be text`);
                        target[key] = source[key];
                    }
                };
                const copyBooleans = (source, target, fields) => {
                    for (const key of fields) if (source?.[key] !== undefined) {
                        if (typeof source[key] !== 'boolean') throw new Error(`${key} must be a boolean`);
                        target[key] = source[key];
                    }
                };
                copyStrings(body.speaker, speaker, ['name', 'handle', 'pronouns', 'avatarSrc']);
                copyBooleans(body.speaker, speaker, ['showAvatar', 'showHandle', 'showPronouns']);
                if (body.speaker?.callIn !== undefined) {
                    speaker.callIn = { ...speaker.callIn };
                    copyStrings(body.speaker.callIn, speaker.callIn, ['statusText', 'location']);
                    copyBooleans(body.speaker.callIn, speaker.callIn, ['enabled', 'showLocation']);
                }
                copyStrings(body.audio, audio, ['inputName']);
                const overlay = normalizeCustomOverlay({
                    ...previous, revision: previous.revision + 1, updatedAt: new Date().toISOString(),
                    elements: previous.elements.map(item => item.id === element.id ? { ...item, speakerBadge: { ...badge, speaker, audio } } : item)
                }, id);
                recordOverlayRevision(customOverlayHistoryDir, previous, customOverlayHistoryLimit);
                customOverlays[id] = overlay;
                saveCustomOverlays();
                deleteOverlayThumbnail(id);
                syncOverlayPages(overlay, previous);
                syncOverlayVariants(overlay);
                broadcastToOverlays('custom-overlay-update', { id, overlay });
                broadcastPage(overlay);
                sendJson(res, snapshot(overlay));
            } catch (err) { sendError(res, err.message, 400); }
            return true;
        }

        const overlayPageMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/page$/);
        if (overlayPageMatch && (req.method === 'GET' || req.method === 'POST')) {
            const customOverlays = getCustomOverlays();
            const overlay = customOverlays[sanitizeOverlayId(decodeURIComponent(overlayPageMatch[1]))];
            if (!overlay) {
                sendError(res, 'Overlay not found', 404);
                return true;
            }
            if (req.method === 'POST' || (req.method === 'GET' && url.searchParams.has('action'))) {
                try {
                    const body = await parseJsonOrQuery(req, url);
                    const action = String(body.action || '');
                    if (!overlay.pages?.enabled) {
                        sendError(res, 'Pages are not enabled for this overlay', 400);
                        return true;
                    }
                    if (action === 'auto') {
                        setPageAuto(overlay, typeof body.auto === 'boolean' ? body.auto : undefined);
                    } else if (['enable', 'disable', 'toggle'].includes(action)) {
                        const targets = (Array.isArray(body.page) ? body.page : [body.page]).map(value => String(value ?? '').trim().toLowerCase());
                        const items = overlay.pages.items;
                        const found = targets.map(key => items.find((item, i) => item.id === key || item.name.toLowerCase() === key || (/^\d+$/.test(key) && i === Number(key) - 1)));
                        if (!targets.length || found.some(item => !item)) {
                            sendError(res, 'Page not found', 404);
                            return true;
                        }
                        const wanted = found.map(item => action === 'toggle' ? !item.enabled : action === 'enable');
                        const after = items.map(item => { const at = found.indexOf(item); return at >= 0 ? wanted[at] : item.enabled; });
                        if (!after.some(Boolean)) {
                            sendError(res, 'At least one page must stay enabled', 400);
                            return true;
                        }
                        found.forEach((item, at) => { item.enabled = wanted[at]; });
                        saveCustomOverlays();
                        syncOverlayPages(overlay, overlay);
                        broadcastToOverlays('custom-overlay-update', { id: overlay.id, overlay });
                        broadcastPage(overlay);
                    } else if (['next', 'prev', 'first', 'last', 'goto'].includes(action)) {
                        if (!movePage(overlay, action, { target: body.page }) && action === 'goto') {
                            sendError(res, 'Page not found', 404);
                            return true;
                        }
                    } else if (action === 'trigger' || action === 'takeover') {
                        const kind = String(body.kind || body.trigger || 'featured').trim().toLowerCase();
                        const name = String(body.name || body.triggerName || body.goalId || body.goal?.id || '').trim();
                        const seconds = Number(body.seconds || body.duration || 0);
                        const ms = seconds > 0 ? seconds * 1000 : undefined;
                        let meta;
                        if (kind === 'goal-reached') {
                            const src = (body.goal && typeof body.goal === 'object') ? body.goal : body;
                            meta = {
                                id: src.id || src.goalId || name,
                                title: src.title || (body.goal?.name) || body.title || name || 'Goal Reached',
                                target: src.target ?? src.amount,
                                amount: src.amount ?? src.current ?? src.progress ?? src.target,
                                unit: src.unit,
                                target_text: src.target_text,
                                amount_text: src.amount_text ?? src.current_text
                            };
                        }
                        takeoverPages(kind, name, ms, meta);
                        sendJson(res, pageSnapshot(overlay));
                        return true;
                    } else {
                        sendError(res, 'action must be next, prev, first, last, goto, auto, enable, disable, toggle, or trigger', 400);
                        return true;
                    }
                } catch (err) {
                    sendError(res, err.message, 400);
                    return true;
                }
            }
            sendJson(res, pageSnapshot(overlay));
            return true;
        }

        const overlayVariantMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/variant$/);
        if (overlayVariantMatch && (req.method === 'GET' || req.method === 'POST')) {
            const customOverlays = getCustomOverlays();
            const overlay = customOverlays[sanitizeOverlayId(decodeURIComponent(overlayVariantMatch[1]))];
            if (!overlay) {
                sendError(res, 'Overlay not found', 404);
                return true;
            }
            if (req.method === 'POST' || (req.method === 'GET' && (url.searchParams.has('variant') || url.searchParams.has('action')))) {
                try {
                    const body = await parseJsonOrQuery(req, url);
                    if (!overlay.variants?.enabled) {
                        sendError(res, 'Variants are not enabled for this overlay', 400);
                        return true;
                    }
                    const target = body.variant ?? body.action ?? 'toggle';
                    const transitionMs = body.transitionMs !== undefined && body.transitionMs !== '' ? Number(body.transitionMs) : undefined;
                    const easing = body.easing !== undefined ? String(body.easing) : undefined;
                    const startAt = body.startAt !== undefined && body.startAt !== '' ? Number(body.startAt) : undefined;
                    const result = setOverlayVariant(overlay, target, {
                        transitionMs,
                        easing,
                        startAt,
                        serverNow: startAt !== undefined ? Date.now() : undefined
                    });
                    if (!result) {
                        sendError(res, 'Variant not found', 404);
                        return true;
                    }
                    sendJson(res, result);
                    return true;
                } catch (err) {
                    sendError(res, err.message, 400);
                    return true;
                }
            }
            sendJson(res, variantSnapshot(overlay));
            return true;
        }

        if (pathname === '/api/slideshows' && req.method === 'GET') {
            const customOverlays = getCustomOverlays();
            const slideshows = [];
            for (const overlay of Object.values(customOverlays)) {
                for (const element of overlay.elements || []) {
                    if (element.type !== 'slideshow') continue;
                    const live = slideshowStates.get(`${overlay.id}::${element.id}`);
                    slideshows.push({
                        overlayId: overlay.id,
                        overlayName: overlay.name,
                        elementId: element.id,
                        name: element.name || element.id,
                        live: !!live,
                        paused: live ? live.paused : null,
                        position: live ? live.position : 0,
                        count: live ? live.count : 0
                    });
                }
            }
            sendJson(res, { slideshows });
            return true;
        }

        const slideshowControlMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/slideshow$/);
        if (slideshowControlMatch && (req.method === 'POST' || req.method === 'GET')) {
            const customOverlays = getCustomOverlays();
            const overlay = customOverlays[sanitizeOverlayId(decodeURIComponent(slideshowControlMatch[1]))];
            if (!overlay) {
                sendError(res, 'Overlay not found', 404);
                return true;
            }
            try {
                const body = await parseJsonOrQuery(req, url);
                const action = String(body.action || '');
                if (!['next', 'prev', 'pause', 'play', 'toggle'].includes(action)) {
                    sendError(res, 'action must be next, prev, pause, play or toggle', 400);
                    return true;
                }
                const element = body.element ? String(body.element) : '';
                broadcastToOverlays('custom-overlay-slideshow', { id: overlay.id, action, element });
                sendJson(res, { ok: true, action, element: element || 'all', listeners: getOverlayClients().size });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/videos' && req.method === 'GET') {
            const customOverlays = getCustomOverlays();
            const videos = [];
            const isYtUrl = str => Boolean(str && (/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?v=|shorts\/|live\/|embed\/))([a-zA-Z0-9_-]{11})/i.test(str) || (/[?&]list=([a-zA-Z0-9_-]+)/i.test(str) && /youtube/i.test(str))));
            for (const overlay of Object.values(customOverlays)) {
                for (const element of overlay.elements || []) {
                    const isVideo = element.type === 'video';
                    const isYtEmbed = element.type === 'embed' && isYtUrl(element.src);
                    if (!isVideo && !isYtEmbed) continue;
                    videos.push({
                        overlayId: overlay.id,
                        overlayName: overlay.name,
                        elementId: element.id,
                        name: element.name || (isYtEmbed ? `YouTube (${element.id})` : element.id),
                        kind: isYtEmbed ? 'youtube' : 'video',
                        src: element.src || '',
                        autoplay: element.video?.autoplay !== false,
                        loop: element.video?.loop !== false,
                        sound: element.video?.sound === true || element.video?.muted === false,
                        volume: element.video?.volume ?? 100
                    });
                }
            }
            sendJson(res, { videos });
            return true;
        }

        if (pathname === '/api/videos/control' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await parseJsonOrQuery(req, url);
                let action = String(body.action || '').toLowerCase();
                if (action === 'toggle_mute') action = 'toggle-mute';
                const allowed = ['play', 'pause', 'toggle', 'restart', 'stop', 'mute', 'unmute', 'toggle-mute'];
                if (!allowed.includes(action)) {
                    sendError(res, `action must be one of: ${allowed.join(', ')}`, 400);
                    return true;
                }
                const customOverlays = getCustomOverlays();
                const overlayId = body.overlayId ? sanitizeOverlayId(String(body.overlayId)) : null;
                const element = body.element ? String(body.element) : '';
                if (overlayId && customOverlays[overlayId]) {
                    broadcastToOverlays('custom-overlay-video', { id: overlayId, action, element });
                } else {
                    for (const ov of Object.values(customOverlays)) {
                        broadcastToOverlays('custom-overlay-video', { id: ov.id, action, element });
                    }
                }
                sendJson(res, { ok: true, action, target: overlayId || 'all', element: element || 'all', listeners: getOverlayClients().size });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        const videoControlMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/video$/);
        if (videoControlMatch && (req.method === 'POST' || req.method === 'GET')) {
            const customOverlays = getCustomOverlays();
            const overlay = customOverlays[sanitizeOverlayId(decodeURIComponent(videoControlMatch[1]))];
            if (!overlay) {
                sendError(res, 'Overlay not found', 404);
                return true;
            }
            try {
                const body = await parseJsonOrQuery(req, url);
                let action = String(body.action || '').toLowerCase();
                if (action === 'toggle_mute') action = 'toggle-mute';
                const allowed = ['play', 'pause', 'toggle', 'restart', 'stop', 'mute', 'unmute', 'toggle-mute'];
                if (!allowed.includes(action)) {
                    sendError(res, `action must be one of: ${allowed.join(', ')}`, 400);
                    return true;
                }
                const element = body.element ? String(body.element) : '';
                broadcastToOverlays('custom-overlay-video', { id: overlay.id, action, element });
                sendJson(res, { ok: true, action, element: element || 'all', listeners: getOverlayClients().size });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/cutouts' && req.method === 'GET') {
            const customOverlays = getCustomOverlays();
            const cutouts = [];
            for (const overlay of Object.values(customOverlays)) {
                for (const element of overlay.elements || []) {
                    if (element.type !== 'cutout') continue;
                    cutouts.push({
                        overlayId: overlay.id,
                        overlayName: overlay.name,
                        elementId: element.id,
                        name: element.name || element.id,
                        shape: element.cutout?.shape || 'rectangle',
                        feather: element.cutout?.feather || 0,
                        x: element.x,
                        y: element.y,
                        width: element.width,
                        height: element.height
                    });
                }
            }
            sendJson(res, { cutouts });
            return true;
        }

        const cutoutControlMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/cutout$/);
        if (cutoutControlMatch && (req.method === 'POST' || req.method === 'GET')) {
            const customOverlays = getCustomOverlays();
            const overlay = customOverlays[sanitizeOverlayId(decodeURIComponent(cutoutControlMatch[1]))];
            if (!overlay) {
                sendError(res, 'Overlay not found', 404);
                return true;
            }
            try {
                const body = await parseJsonOrQuery(req, url);
                const action = String(body.action || '').toLowerCase();
                if (!['toggle', 'show', 'hide'].includes(action)) {
                    sendError(res, 'action must be toggle, show or hide', 400);
                    return true;
                }
                const element = body.element ? String(body.element) : '';
                broadcastToOverlays('custom-overlay-cutout', { id: overlay.id, action, element });
                sendJson(res, { ok: true, action, element: element || 'all', listeners: getOverlayClients().size });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        const overlayIdRenameMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/rename-id$/);
        if (overlayIdRenameMatch && req.method === 'POST') {
            try {
                const oldId = sanitizeOverlayId(decodeURIComponent(overlayIdRenameMatch[1]));
                const { newId: requested } = JSON.parse(await readRequestBody(req) || '{}');
                const newId = sanitizeOverlayId(requested);
                const customOverlays = getCustomOverlays();
                if (!customOverlays[oldId]) {
                    sendError(res, 'Overlay not found', 404);
                    return true;
                }
                if (!newId) {
                    sendError(res, 'Enter an id using letters, numbers, - or _', 400);
                    return true;
                }
                if (newId === oldId) {
                    sendJson(res, customOverlays[oldId]);
                    return true;
                }
                if (customOverlays[newId]) {
                    sendError(res, 'An overlay with that id already exists', 409);
                    return true;
                }
                const overlay = { ...customOverlays[oldId], id: newId, updatedAt: new Date().toISOString() };
                delete customOverlays[oldId];
                customOverlays[newId] = overlay;
                saveCustomOverlays();
                try {
                    const oldHist = historyFile(customOverlayHistoryDir, oldId);
                    const newHist = historyFile(customOverlayHistoryDir, newId);
                    if (fs.existsSync(oldHist)) fs.renameSync(oldHist, newHist);
                } catch {}
                renameOverlayThumbnail(oldId, newId);
                broadcastToOverlays('custom-overlay-update', { id: oldId, overlay: null });
                broadcastToOverlays('custom-overlay-update', { id: newId, overlay });
                sendJson(res, overlay);
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        const overlayThumbnailMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)\/thumbnail$/);
        if (overlayThumbnailMatch) {
            const id = sanitizeOverlayId(decodeURIComponent(overlayThumbnailMatch[1]));
            const customOverlays = getCustomOverlays();
            const overlay = customOverlays[id];
            if (!overlay) {
                sendError(res, 'Overlay not found', 404);
                return true;
            }

            if (req.method === 'GET') {
                const wantsSvg = url.searchParams.get('format') === 'svg';
                const requestedPage = url.searchParams.get('page') || undefined;
                const cached = getOverlayThumbnailPath(id);

                if (cached && !wantsSvg && cached.mime !== 'image/svg+xml; charset=utf-8' && !overlay.pages?.enabled) {
                    try {
                        const data = fs.readFileSync(cached.path);
                        res.writeHead(200, {
                            'Content-Type': cached.mime,
                            'Cache-Control': 'public, max-age=60',
                            'ETag': `"${overlay.revision || 1}-${id}"`
                        });
                        res.end(data);
                        return true;
                    } catch {}
                }

                const svg = generateSvgThumbnail(overlay, { page: requestedPage });
                if (!overlay.pages?.enabled) {
                    try {
                        saveOverlayThumbnail(id, svg);
                    } catch {}
                }

                const currentP = requestedPage || (overlay.pages?.enabled ? pageSnapshot(overlay)?.page : '');
                res.writeHead(200, {
                    'Content-Type': 'image/svg+xml; charset=utf-8',
                    'Cache-Control': overlay.pages?.enabled ? 'no-cache' : 'public, max-age=30',
                    'ETag': `"${overlay.revision || 1}-${id}${currentP ? `-${currentP}` : ''}"`
                });
                res.end(svg);
                return true;
            }

            if (req.method === 'PUT') {
                try {
                    const raw = await readRequestBody(req) || '';
                    let saved = false;
                    try {
                        const parsed = JSON.parse(raw);
                        if (parsed.thumbnail) {
                            saved = saveOverlayThumbnail(id, parsed.thumbnail);
                        }
                    } catch {
                        if (raw.trim().startsWith('<svg')) {
                            saved = saveOverlayThumbnail(id, raw);
                        }
                    }
                    if (!saved) {
                        sendError(res, 'Invalid thumbnail payload. Expected data URL or SVG.', 400);
                        return true;
                    }
                    sendJson(res, { ok: true, id });
                } catch (err) {
                    sendError(res, err.message, 400);
                }
                return true;
            }

            sendError(res, 'Method not allowed', 405);
            return true;
        }

        const customOverlayMatch = pathname.match(/^\/api\/custom-overlays\/([^/]+)$/);
        if (customOverlayMatch) {
            const id = sanitizeOverlayId(decodeURIComponent(customOverlayMatch[1]));
            const customOverlays = getCustomOverlays();

            if (req.method === 'GET') {
                const overlay = customOverlays[id];
                if (!overlay) {
                    sendError(res, 'Overlay not found', 404);
                    return true;
                }
                sendJson(res, overlay);
                return true;
            }

            if (req.method === 'PUT') {
                try {
                    if (!customOverlays[id]) {
                        sendError(res, 'Overlay not found', 404);
                        return true;
                    }
                    const payload = JSON.parse(await readRequestBody(req) || '{}');
                    const overlay = normalizeCustomOverlay({
                        ...payload,
                        id,
                        revision: customOverlays[id].revision + 1,
                        updatedAt: new Date().toISOString()
                    }, id);
                    recordOverlayRevision(customOverlayHistoryDir, customOverlays[id], customOverlayHistoryLimit);
                    const previous = customOverlays[id];
                    customOverlays[id] = overlay;
                    saveCustomOverlays();
                    deleteOverlayThumbnail(id);
                    syncOverlayPages(overlay, previous);
                syncOverlayVariants(overlay);
                    broadcastToOverlays('custom-overlay-update', { id, overlay });
                    broadcastPage(overlay);
                    sendJson(res, overlay);
                } catch (err) {
                    sendError(res, err.message, 400);
                }
                return true;
            }

            if (req.method === 'DELETE') {
                if (!customOverlays[id]) {
                    sendError(res, 'Overlay not found', 404);
                    return true;
                }
                delete customOverlays[id];
                dropOverlayPages(id);
                saveCustomOverlays();
                deleteOverlayThumbnail(id);
                try {
                    fs.unlinkSync(historyFile(customOverlayHistoryDir, id));
                } catch {}
                broadcastToOverlays('custom-overlay-update', { id, overlay: null });
                res.writeHead(204);
                res.end();
                return true;
            }
        }

        // --- 8. Asset Tags & Captions ---
        if (pathname === '/api/asset-tags' && req.method === 'POST') {
            try {
                const body = JSON.parse(await readRequestBody(req) || '{}');
                const names = (Array.isArray(body.names) ? body.names : []).map(String).filter(name => name && !/[\\/]/.test(name) && fs.existsSync(path.join(customOverlayAssetsDir, name)));
                if (!names.length) throw new Error('No matching assets');
                const add = normalizeAssetTagList(body.add);
                const remove = new Set(normalizeAssetTagList(body.remove).map(tag => tag.toLowerCase()));
                const assetTags = getAssetTags();
                for (const name of names) {
                    const current = (assetTags[name] || []).filter(tag => !remove.has(tag.toLowerCase()));
                    assetTags[name] = body.set ? normalizeAssetTagList(body.set) : [...current, ...add];
                }
                saveAssetTags();
                sendJson(res, { ok: true, updated: names.length });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/asset-captions' && req.method === 'POST') {
            try {
                const body = JSON.parse(await readRequestBody(req) || '{}');
                const name = String(body.name || '');
                if (!name || /[\\/]/.test(name) || !fs.existsSync(path.join(customOverlayAssetsDir, name))) throw new Error('Unknown asset');
                const caption = String(body.caption || '').trim().slice(0, 300);
                const assetCaptions = getAssetCaptions();
                if (caption) assetCaptions[name] = caption; else delete assetCaptions[name];
                saveAssetCaptions();
                sendJson(res, { ok: true });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/asset-tags/manage' && req.method === 'POST') {
            try {
                const body = JSON.parse(await readRequestBody(req) || '{}');
                const tag = normalizeAssetTagList([body.tag])[0];
                if (!tag) throw new Error('Missing tag');
                const key = tag.toLowerCase();
                const to = body.action === 'rename' ? normalizeAssetTagList([body.to])[0] : null;
                if (body.action === 'rename' && !to) throw new Error('Missing new name');
                if (body.action !== 'rename' && body.action !== 'delete') throw new Error('Unknown action');
                const assetTags = getAssetTags();
                let touched = 0;
                for (const name of Object.keys(assetTags)) {
                    if (!assetTags[name].some(item => item.toLowerCase() === key)) continue;
                    assetTags[name] = normalizeAssetTagList(assetTags[name].flatMap(item => item.toLowerCase() === key ? (to ? [to] : []) : [item]));
                    touched++;
                }
                saveAssetTags();
                const updated = [];
                const customOverlays = getCustomOverlays();
                for (const [id, overlay] of Object.entries(customOverlays)) {
                    let changed = false;
                    for (const element of overlay.elements || []) {
                        if (element.type !== 'slideshow' || !(element.slideshow?.tags || []).some(item => item.toLowerCase() === key)) continue;
                        element.slideshow.tags = normalizeAssetTagList(element.slideshow.tags.flatMap(item => item.toLowerCase() === key ? (to ? [to] : []) : [item]));
                        changed = true;
                    }
                    if (changed) updated.push(id);
                }
                if (updated.length) {
                    saveCustomOverlays();
                    for (const id of updated) broadcastToOverlays('custom-overlay-update', { id, overlay: customOverlays[id] });
                }
                sendJson(res, { ok: true, assets: touched, overlays: updated });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/asset-library' && req.method === 'GET') {
            const tags = normalizeAssetTagList(url.searchParams.get('tags'));
            const mode = url.searchParams.get('mode') === 'all' ? 'all' : 'any';
            const kinds = url.searchParams.get('kinds') === 'both' ? ['image', 'video'] : [url.searchParams.get('kinds') === 'video' ? 'video' : 'image'];
            let files = [];
            try { files = fs.readdirSync(customOverlayAssetsDir).filter(name => !name.startsWith('.')); } catch {}
            const wantedNames = url.searchParams.get('names');
            const pick = wantedNames !== null ? new Set(wantedNames.split('\n').filter(Boolean)) : null;
            const assetCaptions = getAssetCaptions();
            const assetTags = getAssetTags();
            const describe = name => ({
                name,
                kind: assetKind(name),
                label: assetLabel(name),
                caption: assetCaptions[name] || '',
                url: `/custom-overlay-assets/${encodeURIComponent(name)}`
            });
            const out = pick
                ? [...pick].filter(name => files.includes(name) && kinds.includes(assetKind(name))).map(describe)
                : files.filter(name => kinds.includes(assetKind(name)) && assetMatchesTags(name, tags, mode, assetTags)).sort().reverse().map(describe);
            sendJson(res, out);
            return true;
        }

        // --- 9. Overlay Presets ---
        if (pathname === '/api/overlay-presets' && req.method === 'GET') {
            sendJson(res, getOverlayPresets());
            return true;
        }

        if (pathname === '/api/overlay-presets' && req.method === 'POST') {
            try {
                const overlayPresets = getOverlayPresets();
                const [preset] = normalizePresets([JSON.parse(await readRequestBody(req) || '{}')]);
                if (!preset) throw new Error('A preset needs an id and at least one element');
                const index = overlayPresets.findIndex(item => item.id === preset.id);
                if (index >= 0) overlayPresets[index] = preset;
                else if (overlayPresets.length >= 100) throw new Error('Preset limit reached (100). Delete some first.');
                else overlayPresets.push(preset);
                saveOverlayPresets();
                sendJson(res, preset);
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        const presetMatch = pathname.match(/^\/api\/overlay-presets\/([^/]+)$/);
        if (presetMatch && req.method === 'DELETE') {
            const id = sanitizeOverlayId(decodeURIComponent(presetMatch[1]));
            let overlayPresets = getOverlayPresets();
            const before = overlayPresets.length;
            overlayPresets = overlayPresets.filter(item => item.id !== id);
            setOverlayPresets(overlayPresets);
            if (overlayPresets.length !== before) saveOverlayPresets();
            if (overlayPresets.length !== before) {
                sendJson(res, { ok: true });
            } else {
                sendError(res, 'Preset not found', 404);
            }
            return true;
        }

        // --- 10. Randomizer endpoints ---
        if (pathname === '/api/randomizer/presets' && req.method === 'GET') {
            sendJson(res, { ok: true, presets: loadRandomizerPresets() });
            return true;
        }

        if (pathname === '/api/randomizer/presets' && req.method === 'POST') {
            try {
                const raw = await readRequestBody(req);
                const body = JSON.parse(raw || '{}');
                const name = String(body.name || '').trim();
                if (!name) {
                    sendError(res, 'Preset name is required', 400);
                    return true;
                }
                const choices = Array.isArray(body.choices)
                    ? body.choices.map(c => String(c).trim()).filter(Boolean)
                    : String(body.choices || '').split('\n').map(c => c.trim()).filter(Boolean);
                if (!choices.length) {
                    sendError(res, 'Preset choices cannot be empty', 400);
                    return true;
                }

                const presets = loadRandomizerPresets();
                let presetId = body.id ? String(body.id).trim() : null;
                const winnerHeader = body.winnerHeader !== undefined ? String(body.winnerHeader).trim() : undefined;
                const winnerSub = body.winnerSub !== undefined ? String(body.winnerSub).trim() : undefined;
                const buttonPreset = body.buttonPreset !== undefined ? String(body.buttonPreset).trim() : undefined;
                const buttonPhrases = Array.isArray(body.buttonPhrases)
                    ? body.buttonPhrases.map(s => String(s).trim()).filter(Boolean)
                    : (typeof body.buttonPhrases === 'string' ? body.buttonPhrases.split('\n').map(s => s.trim()).filter(Boolean) : undefined);
                const weightMode = body.weightMode !== undefined ? String(body.weightMode).trim() : undefined;
                const weightSettings = body.weightSettings && typeof body.weightSettings === 'object' ? body.weightSettings : undefined;
                const weights = body.weights && typeof body.weights === 'object' ? body.weights : undefined;
                const choiceStats = body.choiceStats && typeof body.choiceStats === 'object' ? body.choiceStats : undefined;
                const deckLogo = body.deckLogo !== undefined ? String(body.deckLogo).trim() : undefined;
                const deckWatermark = body.deckWatermark !== undefined ? String(body.deckWatermark).trim() : undefined;
                const eliminationMode = body.eliminationMode !== undefined ? !!body.eliminationMode : undefined;
                const eliminated = Array.isArray(body.eliminated) ? body.eliminated : undefined;
                const historyLimit = body.historyLimit !== undefined ? Number(body.historyLimit) : undefined;

                let updatedPreset;
                if (presetId) {
                    const idx = presets.findIndex(p => p.id === presetId);
                    if (idx !== -1) {
                        presets[idx] = normalizeRandomizerPreset({
                            ...presets[idx],
                            name,
                            choices,
                            ...(winnerHeader !== undefined ? { winnerHeader } : {}),
                            ...(winnerSub !== undefined ? { winnerSub } : {}),
                            ...(buttonPreset !== undefined ? { buttonPreset } : {}),
                            ...(buttonPhrases !== undefined ? { buttonPhrases } : {}),
                            ...(weightMode !== undefined ? { weightMode } : {}),
                            ...(weightSettings !== undefined ? { weightSettings } : {}),
                            ...(weights !== undefined ? { weights } : {}),
                            ...(choiceStats !== undefined ? { choiceStats } : {}),
                            ...(deckLogo !== undefined ? { deckLogo } : {}),
                            ...(deckWatermark !== undefined ? { deckWatermark } : {}),
                            ...(eliminationMode !== undefined ? { eliminationMode } : {}),
                            ...(eliminated !== undefined ? { eliminated } : {}),
                            ...(historyLimit !== undefined ? { historyLimit } : {}),
                            updatedAt: Date.now()
                        });
                        updatedPreset = presets[idx];
                    }
                }
                if (!updatedPreset) {
                    presetId = presetId || 'preset_' + Date.now();
                    updatedPreset = normalizeRandomizerPreset({
                        id: presetId,
                        name,
                        choices,
                        winnerHeader: winnerHeader || '',
                        winnerSub: winnerSub || '',
                        buttonPreset: buttonPreset || 'chaos',
                        buttonPhrases: buttonPhrases || [],
                        weightMode: weightMode || 'equal',
                        weightSettings: weightSettings || { step: 1, max: 20, base: 1 },
                        weights: weights || {},
                        choiceStats: choiceStats || {},
                        deckLogo: deckLogo || '',
                        deckWatermark: deckWatermark !== undefined ? deckWatermark : 'STREAMPULSE',
                        eliminationMode: !!eliminationMode,
                        eliminated: eliminated || [],
                        historyLimit: historyLimit !== undefined ? historyLimit : 100,
                        createdAt: Date.now()
                    });
                    presets.push(updatedPreset);
                }
                saveRandomizerPresets(presets);
                broadcastToOverlays('randomizer-state', randomizerStatePayload(updatedPreset, getEffectiveWeights(updatedPreset)));
                sendJson(res, { ok: true, preset: updatedPreset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname.startsWith('/api/randomizer/presets/') && pathname.endsWith('/eliminated') && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const idToEdit = decodeURIComponent(pathname.replace('/api/randomizer/presets/', '').replace('/eliminated', ''));
                let body = {};
                if (req.method === 'POST') {
                    body = JSON.parse((await readRequestBody(req)) || '{}');
                }
                const queryChoice = url.searchParams.get('choice');
                const queryOut = url.searchParams.get('out');
                const targetChoiceRaw = String(body.choice !== undefined ? body.choice : (queryChoice || '')).trim();
                const markOut = body.out !== undefined ? Boolean(body.out) : (queryOut !== null ? !['0', 'false', 'no'].includes(queryOut) : true);
                const presets = loadRandomizerPresets();
                const preset = presets.find(p => p.id === idToEdit);
                if (!preset) {
                    sendError(res, 'Preset not found', 404);
                    return true;
                }
                const choice = (preset.choices || []).find(c => c.toLowerCase() === targetChoiceRaw.toLowerCase());
                if (!choice) {
                    sendError(res, 'Choice not found in preset', 404);
                    return true;
                }
                const current = (preset.eliminated || []).filter(c => c.toLowerCase() !== choice.toLowerCase());
                preset.eliminated = markOut ? [...current, choice] : current;
                randomizerRecordHistory(preset, { type: 'manual', winner: choice, eliminated: markOut });
                saveRandomizerPresets(presets);
                broadcastToOverlays('randomizer-state', randomizerStatePayload(preset, getEffectiveWeights(preset)));
                sendJson(res, { ok: true, preset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname.startsWith('/api/randomizer/presets/') && pathname.endsWith('/clear-history') && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const idToClear = decodeURIComponent(pathname.replace('/api/randomizer/presets/', '').replace('/clear-history', ''));
                const presets = loadRandomizerPresets();
                const preset = presets.find(p => p.id === idToClear);
                if (!preset) {
                    sendError(res, 'Preset not found', 404);
                    return true;
                }
                preset.spinHistory = [];
                saveRandomizerPresets(presets);
                broadcastToOverlays('randomizer-state', randomizerStatePayload(preset, getEffectiveWeights(preset)));
                sendJson(res, { ok: true, preset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname.startsWith('/api/randomizer/presets/') && pathname.endsWith('/duplicate') && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const idToCopy = decodeURIComponent(pathname.slice('/api/randomizer/presets/'.length, -'/duplicate'.length));
                const presets = loadRandomizerPresets();
                const preset = duplicateRandomizerPreset(presets, idToCopy);
                if (!preset) {
                    sendError(res, 'Preset not found', 404);
                    return true;
                }
                if (!saveRandomizerPresets(presets)) {
                    sendError(res, 'Could not save the duplicated preset', 500);
                    return true;
                }
                sendJson(res, { ok: true, preset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if ((pathname.startsWith('/api/randomizer/presets/') && pathname.endsWith('/reset-eliminated') && (req.method === 'POST' || req.method === 'GET')) ||
            (pathname === '/api/randomizer/presets/reset-eliminated' && (req.method === 'POST' || req.method === 'GET'))) {
            try {
                const body = await parseJsonOrQuery(req, url);
                let idToReset = '';
                if (pathname === '/api/randomizer/presets/reset-eliminated') {
                    idToReset = body.id || url.searchParams.get('id') || lastStudioRandomizerSettings?.preset || '';
                } else {
                    idToReset = decodeURIComponent(pathname.replace('/api/randomizer/presets/', '').replace('/reset-eliminated', ''));
                }
                const presets = loadRandomizerPresets();
                const preset = (idToReset ? presets.find(p => p.id === idToReset) : null) || presets[0];
                if (!preset) {
                    sendError(res, 'Preset not found', 404);
                    return true;
                }
                const restored = (preset.eliminated || []).length;
                preset.eliminated = [];
                if (restored) randomizerRecordHistory(preset, { type: 'reset', winner: '', eliminated: false });
                saveRandomizerPresets(presets);
                broadcastToOverlays('randomizer-state', randomizerStatePayload(preset, getEffectiveWeights(preset)));
                sendJson(res, { ok: true, preset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if ((pathname.startsWith('/api/randomizer/presets/') && pathname.endsWith('/reset-weights') && (req.method === 'POST' || req.method === 'GET')) ||
            (pathname === '/api/randomizer/presets/reset-weights' && (req.method === 'POST' || req.method === 'GET'))) {
            try {
                const body = await parseJsonOrQuery(req, url);
                let idToReset = '';
                let resetMode = url.searchParams.get('mode') || '';
                if (body.mode) resetMode = body.mode;
                if (pathname === '/api/randomizer/presets/reset-weights') {
                    idToReset = body.id || url.searchParams.get('id');
                } else {
                    idToReset = decodeURIComponent(pathname.replace('/api/randomizer/presets/', '').replace('/reset-weights', ''));
                }
                const presets = loadRandomizerPresets();
                const preset = presets.find(p => p.id === idToReset);
                if (!preset) {
                    sendError(res, 'Preset not found', 404);
                    return true;
                }
                resetPresetWeights(preset, resetMode);
                saveRandomizerPresets(presets);
                broadcastToOverlays('randomizer-state', randomizerStatePayload(preset, getEffectiveWeights(preset)));
                sendJson(res, { ok: true, preset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if ((pathname.startsWith('/api/randomizer/presets/') && req.method === 'DELETE') ||
            (pathname === '/api/randomizer/presets/delete' && req.method === 'POST')) {
            try {
                let idToDelete = '';
                if (req.method === 'DELETE') {
                    idToDelete = decodeURIComponent(pathname.slice('/api/randomizer/presets/'.length));
                } else {
                    const raw = await readRequestBody(req);
                    const body = JSON.parse(raw || '{}');
                    idToDelete = body.id;
                }
                let presets = loadRandomizerPresets();
                presets = presets.filter(p => p.id !== idToDelete);
                saveRandomizerPresets(presets);
                sendJson(res, { ok: true, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/randomizer/button-presets' && req.method === 'GET') {
            sendJson(res, { ok: true, presets: loadRandomizerButtonPresets() });
            return true;
        }

        if (pathname === '/api/randomizer/button-presets' && req.method === 'POST') {
            try {
                const raw = await readRequestBody(req);
                const body = JSON.parse(raw || '{}');
                const name = String(body.name || '').trim();
                if (!name) {
                    sendError(res, 'Preset name is required', 400);
                    return true;
                }
                const phrases = Array.isArray(body.phrases)
                    ? body.phrases.map(s => String(s).trim()).filter(Boolean)
                    : String(body.phrases || '').split('\n').map(s => s.trim()).filter(Boolean);
                if (!phrases.length) {
                    sendError(res, 'Button phrases cannot be empty', 400);
                    return true;
                }

                const presets = loadRandomizerButtonPresets();
                let presetId = body.id ? String(body.id).trim() : null;
                let updatedPreset;
                if (presetId) {
                    const idx = presets.findIndex(p => p.id === presetId);
                    if (idx !== -1) {
                        presets[idx] = {
                            ...presets[idx],
                            name,
                            phrases,
                            updatedAt: Date.now()
                        };
                        updatedPreset = presets[idx];
                    }
                }
                if (!updatedPreset) {
                    presetId = presetId || 'btn_' + Date.now();
                    updatedPreset = {
                        id: presetId,
                        name,
                        phrases,
                        createdAt: Date.now()
                    };
                    presets.push(updatedPreset);
                }
                saveRandomizerButtonPresets(presets);
                sendJson(res, { ok: true, preset: updatedPreset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if ((pathname.startsWith('/api/randomizer/button-presets/') && req.method === 'DELETE') ||
            (pathname === '/api/randomizer/button-presets/delete' && req.method === 'POST')) {
            try {
                let idToDelete = '';
                if (req.method === 'DELETE') {
                    idToDelete = decodeURIComponent(pathname.slice('/api/randomizer/button-presets/'.length));
                } else {
                    const raw = await readRequestBody(req);
                    const body = JSON.parse(raw || '{}');
                    idToDelete = body.id;
                }
                let presets = loadRandomizerButtonPresets();
                presets = presets.filter(p => p.id !== idToDelete);
                saveRandomizerButtonPresets(presets);
                sendJson(res, { ok: true, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/randomizer/quote-presets' && req.method === 'GET') {
            sendJson(res, { ok: true, presets: loadRandomizerQuotePresets() });
            return true;
        }

        if (pathname === '/api/randomizer/quote-presets' && req.method === 'POST') {
            try {
                const raw = await readRequestBody(req);
                const body = JSON.parse(raw || '{}');
                const name = String(body.name || '').trim();
                if (!name) {
                    sendError(res, 'Preset name is required', 400);
                    return true;
                }
                const quotes = Array.isArray(body.quotes)
                    ? body.quotes.map(s => String(s).trim()).filter(Boolean)
                    : String(body.quotes || '').split('\n').map(s => s.trim()).filter(Boolean);
                if (!quotes.length) {
                    sendError(res, 'Quotes cannot be empty', 400);
                    return true;
                }

                const presets = loadRandomizerQuotePresets();
                let presetId = body.id ? String(body.id).trim() : null;
                let updatedPreset;
                if (presetId) {
                    const idx = presets.findIndex(p => p.id === presetId);
                    if (idx !== -1) {
                        presets[idx] = {
                            ...presets[idx],
                            name,
                            quotes,
                            updatedAt: Date.now()
                        };
                        updatedPreset = presets[idx];
                    }
                }
                if (!updatedPreset) {
                    presetId = presetId || 'quote_' + Date.now();
                    updatedPreset = {
                        id: presetId,
                        name,
                        quotes,
                        createdAt: Date.now()
                    };
                    presets.push(updatedPreset);
                }
                saveRandomizerQuotePresets(presets);
                sendJson(res, { ok: true, preset: updatedPreset, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if ((pathname.startsWith('/api/randomizer/quote-presets/') && req.method === 'DELETE') ||
            (pathname === '/api/randomizer/quote-presets/delete' && req.method === 'POST')) {
            try {
                let idToDelete = '';
                if (req.method === 'DELETE') {
                    idToDelete = decodeURIComponent(pathname.slice('/api/randomizer/quote-presets/'.length));
                } else {
                    const raw = await readRequestBody(req);
                    const body = JSON.parse(raw || '{}');
                    idToDelete = body.id;
                }
                let presets = loadRandomizerQuotePresets();
                presets = presets.filter(p => p.id !== idToDelete);
                saveRandomizerQuotePresets(presets);
                sendJson(res, { ok: true, presets });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/randomizer/state' && req.method === 'POST') {
            try {
                const raw = await readRequestBody(req);
                const body = JSON.parse(raw || '{}');
                if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.choices)) {
                    throw new Error('Randomizer state must include a choices array');
                }
                const choices = body.choices.map(choice => String(choice).trim()).filter(Boolean);
                if (!choices.length) throw new Error('Randomizer state must include at least one choice');
                lastStudioRandomizerSettings = { ...body, choices };
                sendJson(res, { ok: true });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/randomizer/status' && req.method === 'GET') {
            const status = overlayService?.getRandomizerStatus ? overlayService.getRandomizerStatus() : null;
            const presets = loadRandomizerPresets();
            sendJson(res, {
                ...(status || {
                    lastMode: 'roller',
                    lastDuration: 6,
                    lastWinner: '',
                    lastPreset: null,
                    remaining: 0,
                    removed: 0,
                    elimination: false,
                    at: null
                }),
                presetCount: presets.length,
                hasStudioState: Boolean(lastStudioRandomizerSettings),
                studioPreset: lastStudioRandomizerSettings?.preset || null
            });
            return true;
        }

        if ((pathname === '/api/randomizer/spin' || pathname === '/api/randomizer/trigger') && (req.method === 'POST' || req.method === 'GET')) {
            try {
                let body = {};
                if (req.method === 'POST') {
                    const raw = await readRequestBody(req);
                    body = JSON.parse(raw || '{}');
                }
                const query = Object.fromEntries(url.searchParams.entries());
                const inheritStudio = body.inheritStudioSettings !== undefined
                    ? Boolean(body.inheritStudioSettings)
                    : (query.inheritStudioSettings === '1' || query.inheritStudioSettings === 'true');
                if (inheritStudio) body.inheritStudioSettings = true;
                const inheritedCompanionOverrides = inheritStudio && !body.preset && !query.preset ? { ...body } : null;
                if (inheritStudio && !body.preset && !query.preset && lastStudioRandomizerSettings) {
                    body = { ...lastStudioRandomizerSettings, ...body };
                    if (inheritedCompanionOverrides.buttonPreset && !inheritedCompanionOverrides.buttonPhrases) {
                        body.buttonPhrases = undefined;
                    }
                } else if (!inheritStudio && Array.isArray(body.choices) && body.choices.length) {
                    lastStudioRandomizerSettings = { ...body };
                }
                const presetId = body.preset || query.preset || null;
                let choices = Array.isArray(body.choices) ? body.choices.map(c => String(c).trim()).filter(Boolean) : [];
                let winnerHeader = body.winnerHeader !== undefined ? String(body.winnerHeader) : (query.winHeader || query.winnerHeader || undefined);
                let winnerSub = body.winnerSub !== undefined ? String(body.winnerSub) : (query.winSub || query.winnerSub || undefined);
                let buttonPhrases = Array.isArray(body.buttonPhrases)
                    ? body.buttonPhrases.map(phrase => String(phrase).trim()).filter(Boolean)
                    : undefined;
                const buttonPreset = body.buttonPreset || query.btnPreset || undefined;

                let presets = [];
                let matched = null;
                if (!choices.length) {
                    if (presetId === 'chatters') {
                        const chatData = getChatData();
                        const sessionChatters = Object.keys(chatData?.chatters || {}).map(c => c.trim()).filter(Boolean);
                        const statsData = getStatsData();
                        const lifetimeChatters = Object.keys(statsData?.chatters || {}).map(c => c.trim()).filter(Boolean);
                        choices = sessionChatters.length ? [...new Set(sessionChatters)] : [...new Set(lifetimeChatters)];
                        if (!winnerHeader) winnerHeader = 'LUCKY CHATTER CHOSEN';
                        if (!winnerSub) winnerSub = 'The universe has selected you from chat!';
                    } else {
                        presets = loadRandomizerPresets();
                        matched = (presetId ? presets.find(p => p.id === presetId) : null) || presets[0];
                        if (matched) {
                            choices = matched.choices || [];
                            if (winnerHeader === undefined && matched.winnerHeader) winnerHeader = matched.winnerHeader;
                            if (winnerSub === undefined && matched.winnerSub) winnerSub = matched.winnerSub;
                            if (buttonPhrases === undefined && !body.inheritStudioSettings && matched.buttonPhrases) {
                                buttonPhrases = matched.buttonPhrases;
                            }
                        }
                    }
                } else if (presetId && presetId !== 'chatters') {
                    presets = loadRandomizerPresets();
                    matched = presets.find(p => p.id === presetId) || null;
                }

                const activePreset = matched ? { ...matched } : {
                    id: presetId || 'custom',
                    choices,
                    weightMode: body.weightMode || 'equal',
                    weightSettings: body.weightSettings || { step: 1, max: 20, base: 1 },
                    weights: body.weights || {},
                    choiceStats: body.choiceStats || {}
                };
                if (body.weightMode) activePreset.weightMode = body.weightMode;
                if (body.weightSettings) activePreset.weightSettings = { ...activePreset.weightSettings, ...body.weightSettings };
                if (body.weights && typeof body.weights === 'object') activePreset.weights = { ...activePreset.weights, ...body.weights };

                const eliminationRequested = body.eliminationMode !== undefined
                    ? !!body.eliminationMode
                    : (query.elimination !== undefined ? (query.elimination === '1' || query.elimination === 'true') : !!activePreset.eliminationMode);
                const eliminatedBefore = matched
                    ? (Array.isArray(matched.eliminated) ? matched.eliminated : [])
                    : (Array.isArray(body.eliminated) ? body.eliminated.map(c => String(c).trim()) : (Array.isArray(lastStudioRandomizerSettings?.eliminated) ? lastStudioRandomizerSettings.eliminated : []));
                if (eliminatedBefore.length) {
                    const gone = new Set(eliminatedBefore.map(c => c.toLowerCase()));
                    choices = choices.filter(c => !gone.has(c.toLowerCase()));
                    if (!choices.length) throw new Error('Every choice has been removed. Restore them to spin again.');
                }

                const { weights, totalWeight, mode: effectiveWeightMode } = getEffectiveWeights(activePreset, choices);
                const picked = choices.length ? pickWeightedWinner(choices, weights) : { winner: 'Winner', winnerIndex: -1 };
                const winner = body.winner || query.winner || picked.winner;

                let eliminatedAfter = eliminatedBefore;
                if (eliminationRequested) {
                    const canonical = choices.find(c => c.toLowerCase() === String(winner).toLowerCase()) || String(winner);
                    eliminatedAfter = [...eliminatedBefore.filter(c => c.toLowerCase() !== canonical.toLowerCase()), canonical];
                }
                if (matched) {
                    if (matched.weightMode === 'growth' || matched.weightMode === 'momentum') {
                        updatePresetWeightsAfterSpin(matched, winner);
                    }
                    if (body.eliminationMode !== undefined) matched.eliminationMode = !!body.eliminationMode;
                    matched.eliminated = eliminatedAfter;
                    randomizerRecordHistory(matched, { type: 'spin', winner: String(winner), eliminated: eliminationRequested });
                    saveRandomizerPresets(presets);
                } else if (activePreset.weightMode === 'growth' || activePreset.weightMode === 'momentum') {
                    updatePresetWeightsAfterSpin(activePreset, winner);
                }

                const mode = body.mode || query.mode || undefined;
                const suspense = body.suspense || query.suspense || undefined;
                const duration = body.duration !== undefined ? Number(body.duration) : (query.duration !== undefined ? Number(query.duration) : undefined);
                const autohide = body.autohide !== undefined ? Number(body.autohide) : (query.autohide !== undefined ? Number(query.autohide) : undefined);
                const theme = body.theme || query.theme || undefined;
                const accent = body.accent || query.accent || '';
                const font = body.font || query.font || '';
                if (buttonPhrases === undefined && buttonPreset && buttonPreset !== 'static' && buttonPreset !== 'custom') {
                    const selectedButtonPreset = loadRandomizerButtonPresets().find(preset => preset.id === buttonPreset);
                    if (!selectedButtonPreset) throw new Error('Unknown randomizer button phrase preset');
                    buttonPhrases = selectedButtonPreset.phrases || [];
                }

                const payload = {
                    preset: presetId,
                    choices,
                    weights,
                    totalWeight,
                    weightMode: effectiveWeightMode,
                    choiceStats: matched?.choiceStats || activePreset.choiceStats || {},
                    eliminationMode: eliminationRequested,
                    eliminated: eliminatedAfter,
                    winnerEliminated: eliminationRequested,
                    spinHistory: matched ? (matched.spinHistory || []) : undefined,
                    winner,
                    ...(winnerHeader !== undefined ? { winnerHeader } : {}),
                    ...(winnerSub !== undefined ? { winnerSub } : {}),
                    ...(mode !== undefined ? { mode } : {}),
                    ...(suspense !== undefined ? { suspense } : {}),
                    ...(theme !== undefined ? { theme } : {}),
                    ...(duration !== undefined ? { duration } : {}),
                    ...(autohide !== undefined ? { autohide } : {}),
                    accent,
                    font,
                    weight: body.weight || query.weight || '',
                    text: body.text || query.text || '',
                    outline: body.outline || query.outline || '',
                    bg: body.bg || query.bg || '',
                    scale: query.scale || '',
                    ...(buttonPreset !== undefined ? { buttonPreset } : {}),
                    ...(buttonPhrases !== undefined ? { buttonPhrases } : {}),
                    ...(body.showButton !== undefined
                        ? { showButton: !!body.showButton }
                        : (query.button !== undefined ? { showButton: query.button === '1' || query.button === 'true' } : {})),
                    ...(body.buttonText !== undefined
                        ? { buttonText: String(body.buttonText) }
                        : (query.buttonText !== undefined ? { buttonText: String(query.buttonText) } : {})),
                    deckLogo: body.deckLogo !== undefined ? String(body.deckLogo).trim() : (query.deckLogo !== undefined ? String(query.deckLogo).trim() : (matched?.deckLogo || '')),
                    deckWatermark: body.deckWatermark !== undefined ? String(body.deckWatermark).trim() : (query.deckWatermark !== undefined ? String(query.deckWatermark).trim() : (matched?.deckWatermark !== undefined ? String(matched.deckWatermark).trim() : 'STREAMPULSE')),
                    at: Date.now()
                };
                broadcastToOverlays('randomizer-spin', payload);
                if (overlayService?.setRandomizerStatus) {
                    overlayService.setRandomizerStatus({
                        lastMode: mode || activePreset.mode || 'roller',
                        lastDuration: duration !== undefined ? duration : (activePreset.duration || 6),
                        lastWinner: String(winner || ''),
                        lastPreset: presetId || activePreset.id || null,
                        remaining: choices.length,
                        removed: (eliminatedAfter || []).length,
                        elimination: Boolean(eliminationRequested),
                        at: Date.now()
                    });
                }
                sendJson(res, {
                    ok: true,
                    winner,
                    preset: presetId,
                    mode,
                    theme,
                    weights,
                    totalWeight,
                    weightMode: effectiveWeightMode,
                    choiceStats: matched?.choiceStats || activePreset.choiceStats || {},
                    eliminationMode: eliminationRequested,
                    eliminated: eliminatedAfter,
                    spinHistory: payload.spinHistory,
                    payload
                });
            } catch (err) {
                sendError(res, err.message, 400);
            }
            return true;
        }

        if (pathname === '/api/randomizer/chatters' && req.method === 'GET') {
            const chatData = getChatData();
            const sessionChatters = Object.keys(chatData?.chatters || {}).map(c => c.trim()).filter(Boolean);
            const statsData = getStatsData();
            const lifetimeChatters = Object.keys(statsData?.chatters || {}).map(c => c.trim()).filter(Boolean);
            const unique = sessionChatters.length ? [...new Set(sessionChatters)] : [...new Set(lifetimeChatters)];
            sendJson(res, { chatters: unique, sessionCount: sessionChatters.length, totalCount: lifetimeChatters.length });
            return true;
        }

        // --- 11. Overlay Visibility ---
        if (pathname === '/api/overlay-visibility' && req.method === 'GET') {
            sendJson(res, { overlays: listOverlayVisibility() });
            return true;
        }

        const visibilityMatch = pathname.match(/^\/api\/overlay-visibility\/(.+)$/);
        if (visibilityMatch && (req.method === 'POST' || req.method === 'GET')) {
            let key = '';
            try { key = decodeURIComponent(visibilityMatch[1]); } catch { key = visibilityMatch[1]; }
            let action = url.searchParams.get('action') || '';
            if (!action && req.method === 'POST') {
                try { action = JSON.parse(await readRequestBody(req) || '{}').action || ''; } catch {}
            }
            if (req.method === 'GET' && !url.searchParams.has('action')) {
                const item = listOverlayVisibility().find(o => o.key === key);
                if (item) {
                    sendJson(res, item);
                    return true;
                }
                sendError(res, `Unknown overlay "${key}"`, 404);
                return true;
            }
            action = ['on', 'off', 'toggle'].includes(action) ? action : 'toggle';
            const result = setOverlayVisibility(key, action);
            if (result) {
                sendJson(res, result);
            } else {
                sendError(res, `Unknown overlay "${key}"`, 404);
            }
            return true;
        }

        // --- 12. QR Code ---
        if (pathname === '/api/qr') {
            const text = (url.searchParams.get('text') || '').slice(0, 1000);
            const color = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
            if (!text) {
                sendText(res, 'Missing text', 400);
                return true;
            }
            try {
                const qrcode = require('qrcode');
                const svg = await qrcode.toString(text, {
                    type: 'svg',
                    errorCorrectionLevel: ['L', 'M', 'Q', 'H'].includes(url.searchParams.get('ecc')) ? url.searchParams.get('ecc') : 'M',
                    margin: Math.max(0, Math.min(8, Math.round(Number(url.searchParams.get('margin') ?? 2)))),
                    color: {
                        dark: color(url.searchParams.get('fg'), '#000000'),
                        light: url.searchParams.get('bg') === 'transparent' ? '#00000000' : color(url.searchParams.get('bg'), '#ffffff')
                    }
                });
                res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' });
                res.end(svg);
            } catch (err) {
                sendText(res, err.message, 400);
            }
            return true;
        }

        return false;
    };
}

module.exports = {
    createOverlayRoutes,
    assetKind,
    assetLabel,
    assetFontFamily,
    assetReferencedIn,
    rewriteAssetReferences,
    historyFile,
    readOverlayHistory,
    recordOverlayRevision,
    normalizeAssetTagList,
    assetMatchesTags,
    normalizeOverlayPresets
};
