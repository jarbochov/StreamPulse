const fs = require('fs');
const path = require('path');
const {
    buildDateRange,
    normalizeChatSearchFilters,
    filterChatMessages,
    buildChatPdfHtml,
    parseNumericAmount
} = require('../services/ssn');
const { getSessionStreamTimes, getSessionCategorySegments, getStreamInfoChangedAt } = require('../services/session');
const { getSessionStreamInfo, getCurrentChannelInfo } = require('../services/stream-info');
const { computeSessionSegments } = require('../services/session-segments');
const {
    buildSessionSummary,
    buildSessionSummaryMarkdown,
    buildSessionSummaryCsv,
    buildSessionSummaryHtml
} = require('../services/session-export');
const { createAnalyticsInsights } = require('../services/analytics-insights');
const {
    DEFAULT_COMMUNITY_LIST_SPECS,
    parseCommunitySpec,
    buildCommunityList
} = require('../../shared/community-lists.cjs');
const { readRequestBody, sendJson: sendResponseJson, sendText, sendError } = require('./helpers');

function createSessionRoutes({
    sessionService,
    ssnService,
    filterData = data => data,
    filterRecords = records => records,
    getChatData = () => ({}),
    getStatsData = () => ({}),
    setStatsData = () => {},
    getViewerSummary = () => ({}),
    buildGoalsSnapshot = () => ({}),
    broadcastToOverlays = () => {},
    resetChatData = () => {},
    saveChatData = () => {},
    saveStats = () => {},
    saveChatLog = () => {},
    bannedHashtags = new Set(),
    saveBannedHashtags = () => {},
    getTagOriginators = () => ({}),
    getPeopleHashtagUsage = () => null,
    sessionsDir = '',
    generatePdf = () => Promise.reject(new Error('PDF generation not available'))
}) {
    const sendJson = (res, data, ...args) => sendResponseJson(res, filterData(data), ...args);
    const rawSsnService = ssnService;
    ssnService = {
        ...rawSsnService,
        readChatLogFile: file => filterRecords(rawSsnService.readChatLogFile(file)),
        getCurrentChatLogEntries: () => filterRecords(rawSsnService.getCurrentChatLogEntries())
    };
    const insights = createAnalyticsInsights({
        sessionsDir, getChatData, filterRecords, getArchivedSessions: () => sessionService.getArchivedSessions(),
        readChatLogFile: file => rawSsnService.readChatLogFile(file),
        getCurrentChatLogEntries: () => rawSsnService.getCurrentChatLogEntries()
    });
    const communityListCache = new Map();
    return async function handleSessionRoutes(req, res, url, pathname) {
        // --- 0. Community Lists (session & arbitrary rolling windows) ---
        if (pathname === '/api/community/lists' && req.method === 'GET') {
            const rawSpecs = (url.searchParams.get('specs') || '').trim();
            const singleKind = (url.searchParams.get('kind') || '').trim();
            const singleWindow = (url.searchParams.get('window') || 'session').trim();
            const limit = Math.max(1, Math.min(500, parseInt(url.searchParams.get('limit') || '250', 10) || 250));
            const requested = rawSpecs
                ? rawSpecs.split(',').map(s => s.trim()).filter(Boolean).slice(0, 40)
                : (singleKind ? [`${singleKind}.${singleWindow}`] : DEFAULT_COMMUNITY_LIST_SPECS);
            const parsedSpecs = [];
            const seen = new Set();
            for (const item of requested) {
                const parsed = parseCommunitySpec(item);
                if (parsed && !seen.has(parsed.key)) {
                    seen.add(parsed.key);
                    parsedSpecs.push(parsed);
                }
            }
            const chatData = getChatData();
            const statsData = getStatsData();
            const now = Date.now();
            const stamp = `${chatData.lastUpdated || ''}|${chatData.messageCount || 0}|${(chatData.donations || []).length}|${(chatData.bits || []).length}|${(chatData.giftSubs || []).length}|${(chatData.subscribers || []).length}|${(chatData.followers || []).length}|${(chatData.raids || []).length}`;
            let chatLogEntries = null;
            const lists = {};
            for (const parsed of parsedSpecs) {
                const cacheKey = `${parsed.key}|${limit}|${stamp}`;
                const cached = communityListCache.get(cacheKey);
                if (cached && now - cached.at < 3000) {
                    lists[parsed.key] = cached.value;
                    continue;
                }
                const needsLog = parsed.kind === 'chatters' && parsed.window.type === 'duration' && (parsed.window.unit === 'm' || parsed.window.unit === 'h');
                if (needsLog && chatLogEntries === null) {
                    chatLogEntries = typeof ssnService.getCurrentChatLogEntries === 'function'
                        ? ssnService.getCurrentChatLogEntries()
                        : [];
                }
                const built = buildCommunityList(parsed, {
                    chatData,
                    statsData,
                    chatLogEntries: needsLog ? chatLogEntries : [],
                    now,
                    maxItems: limit
                });
                if (built) {
                    lists[parsed.key] = built;
                    if (communityListCache.size >= 64) {
                        const firstKey = communityListCache.keys().next().value;
                        communityListCache.delete(firstKey);
                    }
                    communityListCache.set(cacheKey, { at: now, value: built });
                }
            }
            sendJson(res, { lists, generatedAt: new Date(now).toISOString() });
            return true;
        }

        // --- 1. Viewers ---
        if (pathname === '/api/viewers' && req.method === 'GET') {
            const summary = getViewerSummary();
            const includeSamples = url.searchParams.get('samples') !== 'false';
            sendJson(res, includeSamples ? summary : { ...summary, samples: undefined });
            return true;
        }

        // --- 2. Session control ---
        if (pathname === '/api/reset') {
            await sessionService.waitForPendingEnd();
            resetChatData();
            const chatData = getChatData();
            broadcastToOverlays('update', chatData);
            broadcastToOverlays('viewer-update', getViewerSummary());
            broadcastToOverlays('goals-update', buildGoalsSnapshot());
            sendJson(res, { status: 'reset', message: 'Chat data cleared' });
            console.log('[API] Chat data reset');
            return true;
        }

        if (pathname === '/api/end-session') {
            const { archiveName, streamEndedAt } = await sessionService.endSessionNow();
            if (sessionService.lifecycle.liveStreak > 0) sessionService.lifecycle.suppressed = true;
            sessionService.lifecycle.liveId = null;
            sessionService.lifecycle.lastLiveAt = 0;
            sendJson(res, { status: 'ended', archived: archiveName, streamEndedAt, message: 'Session archived and reset. Server still running.' });
            console.log('[API] Session ended — ready for next stream');
            return true;
        }

        if (pathname === '/api/start-session') {
            await sessionService.waitForPendingEnd();
            sessionService.startSessionNow();
            sessionService.lifecycle.suppressed = false;
            sendJson(res, { status: 'started', startedAt: getChatData().startedAt, message: 'New session started.' });
            console.log('[API] New session started');
            return true;
        }

        // --- 3. Stats & Analytics ---
        if (pathname === '/api/gift-subs/correct') {
            if (req.method !== 'POST') {
                sendError(res, 'Gift attribution correction requires POST', 405);
                return true;
            }
            try {
                const request = JSON.parse(await readRequestBody(req) || '{}');
                sendJson(res, ssnService.correctGiftAttribution(request));
            } catch (err) {
                sendError(res, err, err.status || (err instanceof SyntaxError ? 400 : 500));
            }
            return true;
        }

        if (pathname === '/api/stats') {
            const chatData = getChatData();
            const isSession = url.searchParams.get('scope') === 'session' || url.searchParams.get('session') === '1' || url.searchParams.get('session') === 'true' || url.searchParams.get('range') === 'session';
            if (isSession) {
                const sessionHashtags = {};
                for (const [tag, entry] of Object.entries(chatData.hashtags || {})) {
                    sessionHashtags[tag] = { count: entry.count || 0, firstUsed: entry.firstUsed, lastUsed: entry.lastUsed };
                }
                const sessionChatters = {};
                for (const [user, entry] of Object.entries(chatData.chatters || {})) {
                    sessionChatters[user] = { chatname: entry.chatname || user, count: entry.messageCount || 0, chatimg: entry.chatimg || '' };
                }
                const sessionEmotes = {};
                for (const [emote, entry] of Object.entries(chatData.emotes || {})) {
                    sessionEmotes[emote] = { count: typeof entry === 'number' ? entry : (entry.count || 0) };
                }
                sendJson(res, {
                    hashtags: sessionHashtags,
                    chatters: sessionChatters,
                    emotes: sessionEmotes,
                    sessionActive: true,
                    startedAt: chatData.startedAt
                });
                return true;
            }
            sendJson(res, {
                ...getStatsData(),
                sessionHashtags: chatData.hashtags || {},
                sessionChatters: chatData.chatters || {},
                sessionEmotes: chatData.emotes || {}
            });
            return true;
        }

        if (pathname === '/api/stats/reset') {
            setStatsData({
                totalMessages: {}, chatters: {}, emotes: {}, hashtags: {},
                subscribers: {}, followers: {}, giftSubs: {}, bits: {},
                donations: {}, raids: {},
                createdAt: new Date().toISOString()
            });
            saveStats();
            sendJson(res, { status: 'reset', message: 'Stats data cleared' });
            console.log('[API] Stats data reset');
            return true;
        }

        if (pathname === '/api/hashtags/stats' && req.method === 'GET') {
            const range = buildDateRange(url.searchParams);
            const stats = ssnService.collectHashtagStats(range, getTagOriginators(), getPeopleHashtagUsage(range));
            sendJson(res, {
                ...stats,
                range
            });
            return true;
        }

        if (pathname === '/api/hashtags/stats.csv' && req.method === 'GET') {
            const range = buildDateRange(url.searchParams);
            const stats = ssnService.collectHashtagStats(range, getTagOriginators(), getPeopleHashtagUsage(range));
            const view = (url.searchParams.get('view') || 'hashtags').trim().toLowerCase() === 'people' ? 'people' : 'hashtags';
            const csvCell = (val) => {
                const s = String(val ?? '');
                return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
            };
            const lines = [];
            if (view === 'people') {
                lines.push(['Person', 'Hashtags Created', 'Created Mentions', 'Unique Hashtags Used', 'Total Hashtag Uses', 'Top Created Tag', 'Top Used Tag', 'Created Hashtags'].map(csvCell).join(','));
                for (const p of (stats.people || [])) {
                    lines.push([
                        p.user,
                        p.createdCount || 0,
                        p.createdMentions || 0,
                        p.uniqueUsed || 0,
                        p.usedMentions || 0,
                        p.topCreatedTag || '',
                        p.topUsedTag || '',
                        (p.createdTags || []).map(t => `${t.tag} (${t.count})`).join(' | ')
                    ].map(csvCell).join(','));
                }
            } else {
                lines.push(['Hashtag', 'Originator', 'Count', 'Session Count', 'Unique Days', 'First Seen', 'Last Seen', 'Status'].map(csvCell).join(','));
                for (const row of (stats.hashtags || [])) {
                    const statusLabel = row.banned ? 'Banned' : (row.sessionCount > 0 ? 'Live' : 'Tracked');
                    lines.push([
                        row.tag,
                        row.originator || '',
                        row.count || 0,
                        row.sessionCount || 0,
                        row.uniqueDays || 0,
                        row.firstUsed || '',
                        row.lastUsed || '',
                        statusLabel
                    ].map(csvCell).join(','));
                }
            }
            const dateTag = range ? `${range.from}_to_${range.to}` : 'all-time';
            const filename = `streampulse-hashtags-${view}-${dateTag}.csv`;
            const body = lines.join('\r\n') + '\r\n';
            res.writeHead(200, {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': `attachment; filename="${filename}"`,
                'Cache-Control': 'no-store'
            });
            res.end(body);
            return true;
        }

        if (pathname === '/api/analytics/activity-heatmap' && req.method === 'GET') {
            sendJson(res, insights.heatmap(buildDateRange(url.searchParams)));
            return true;
        }

        if (pathname === '/api/analytics' && req.method === 'GET') {
            const range = buildDateRange(url.searchParams);
            const sessions = [];
            const chatData = getChatData();
            if (chatData.startedAt && (!range || chatData.startedAt.slice(0, 10) >= range.from && chatData.startedAt.slice(0, 10) <= range.to)) {
                sessions.push({ file: '__current__', ...chatData });
            }
            if (fs.existsSync(sessionsDir)) {
                for (const file of fs.readdirSync(sessionsDir).filter(f => f.startsWith('chat-') && f.endsWith('.json'))) {
                    try {
                        const data = filterData(JSON.parse(fs.readFileSync(path.join(sessionsDir, file), 'utf8')));
                        const date = String(data.startedAt || file).slice(0, 10);
                        if (!range || (date >= range.from && date <= range.to)) sessions.push({ file, ...data });
                    } catch {}
                }
            }
            const uniqueChatters = new Set();
            const rows = sessions.map(filterData).map(data => {
                Object.keys(data.chatters || {}).forEach(name => uniqueChatters.add(name.trim().toLowerCase()));
                const viewers = data.viewerStats || {};
                const isCurrent = data.file === '__current__';
                let streamTimes = getSessionStreamTimes(data);
                if (!streamTimes.streamStopAt && streamTimes.streamStartAt) {
                    const chatEntries = isCurrent
                        ? ssnService.getCurrentChatLogEntries()
                        : ssnService.readChatLogFile(path.join(sessionsDir, data.file.replace('chat-', 'chatlog-').replace('.json', '.jsonl')));
                    streamTimes = getSessionStreamTimes(data, chatEntries);
                }
                const categories = getSessionCategorySegments(data, streamTimes.streamStartAt, streamTimes.streamStopAt, isCurrent);
                const streamStartMs = streamTimes.streamStartAt ? Date.parse(streamTimes.streamStartAt) : NaN;
                const streamStopMs = streamTimes.streamStopAt ? Date.parse(streamTimes.streamStopAt) : NaN;
                const durationMinutes = Number.isFinite(streamStartMs) && Number.isFinite(streamStopMs) && streamStopMs > streamStartMs
                    ? Math.round((streamStopMs - streamStartMs) / 60000)
                    : null;
                return {
                    file: data.file,
                    date: data.startedAt || null,
                    streamStartAt: streamTimes.streamStartAt,
                    streamStopAt: streamTimes.streamStopAt,
                    durationMinutes,
                    title: getSessionStreamInfo(data, { current: isCurrent })[0]?.title || '',
                    categories,
                    categorySummary: categories.map(entry => `${entry.category} (${entry.durationMinutes ?? 'in progress'} min)`).join(' | '),
                    messages: data.messageCount || 0,
                    chatters: Object.keys(data.chatters || {}).length,
                    uniqueChatters: Object.keys(data.chatters || {}).length,
                    chatterNames: Object.keys(data.chatters || {}).sort().join(' | '),
                    emotes: Object.keys(data.emotes || {}).length,
                    hashtags: Object.keys(data.hashtags || {}).length,
                    subscribers: (data.subscribers || []).length,
                    followers: (data.followers || []).length,
                    giftSubs: (data.giftSubs || []).reduce((sum, item) => sum + Math.max(1, Number(item.count) || 1), 0),
                    bits: (data.bits || []).reduce((sum, item) => sum + (Number(item.bits) || parseNumericAmount(item.amount)), 0),
                    donations: (data.donations || []).reduce((sum, item) => sum + parseNumericAmount(item.amountValue ?? item.amount), 0),
                    raids: (data.raids || []).length,
                    currentViewers: viewers.current || 0,
                    peakViewers: viewers.peak || 0,
                    averageViewers: viewers.average || 0
                };
            }).sort((a, b) => String(a.date).localeCompare(String(b.date)));
            const totals = rows.reduce((sum, row) => {
                for (const key of Object.keys(sum)) sum[key] += Number(row[key]) || 0;
                return sum;
            }, { messages: 0, chatters: 0, uniqueChatters: 0, emotes: 0, hashtags: 0, subscribers: 0, followers: 0, giftSubs: 0, bits: 0, donations: 0, raids: 0, peakViewers: 0, averageViewers: 0, durationMinutes: 0 });
            totals.peakViewers = rows.reduce((max, row) => Math.max(max, Number(row.peakViewers) || 0), 0);
            totals.averageViewers = rows.length
                ? Number((rows.reduce((sum, row) => sum + (Number(row.averageViewers) || 0), 0) / rows.length).toFixed(1))
                : 0;
            totals.uniqueChatters = uniqueChatters.size;
            totals.streamedSessions = rows.filter(row => row.durationMinutes !== null).length;
            sendJson(res, { range, sessions: rows, totals });
            return true;
        }

        if (pathname === '/api/milestones' && req.method === 'GET') {
            sendJson(res, sessionService.computeMilestones());
            return true;
        }

        // --- 4. Hashtags moderation ---
        if (pathname === '/api/hashtags/banned') {
            const chatData = getChatData();
            const statsData = getStatsData();
            if (req.method === 'GET') {
                const sessionHashtags = Object.entries(chatData.hashtags || {})
                    .map(([tag, d]) => ({ tag, count: d.count || 0, source: 'session' }))
                    .sort((a, b) => b.count - a.count);
                const statsHashtags = Object.entries(statsData.hashtags || {})
                    .map(([tag, d]) => {
                        const total = d.days ? Object.values(d.days).reduce((s, c) => s + c, 0) : 0;
                        return { tag, count: total, source: 'stats' };
                    })
                    .sort((a, b) => b.count - a.count);
                sendJson(res, { banned: [...bannedHashtags], session: sessionHashtags, stats: statsHashtags });
                return true;
            }

            if (req.method === 'POST') {
                let body = '';
                req.on('data', chunk => { body += chunk; });
                req.on('end', () => {
                    try {
                        const { tag } = JSON.parse(body);
                        if (!tag) throw new Error('Missing tag');
                        const normalized = tag.toLowerCase().startsWith('#') ? tag.toLowerCase() : `#${tag.toLowerCase()}`;

                        bannedHashtags.add(normalized);
                        saveBannedHashtags();

                        if (chatData.hashtags) delete chatData.hashtags[normalized];
                        saveChatData();

                        if (statsData.hashtags) delete statsData.hashtags[normalized];
                        saveStats();

                        broadcastToOverlays('update', chatData);
                        console.log(`[Moderation] Banned hashtag: ${normalized}`);
                        sendJson(res, { status: 'banned', tag: normalized });
                    } catch (err) {
                        sendError(res, err, 400);
                    }
                });
                return true;
            }

            if (req.method === 'DELETE') {
                let body = '';
                req.on('data', chunk => { body += chunk; });
                req.on('end', () => {
                    try {
                        const { tag } = JSON.parse(body);
                        if (!tag) throw new Error('Missing tag');
                        const normalized = tag.toLowerCase().startsWith('#') ? tag.toLowerCase() : `#${tag.toLowerCase()}`;

                        bannedHashtags.delete(normalized);
                        saveBannedHashtags();

                        console.log(`[Moderation] Unbanned hashtag: ${normalized}`);
                        sendJson(res, { status: 'unbanned', tag: normalized });
                    } catch (err) {
                        sendError(res, err, 400);
                    }
                });
                return true;
            }
        }

        if (pathname === '/api/hashtags' && req.method === 'DELETE') {
            const queryTag = url.searchParams.get('tag');
            const processDelete = (rawTag) => {
                if (!rawTag) {
                    sendError(res, 'Missing tag', 400);
                    return;
                }
                const normalized = rawTag.toLowerCase().startsWith('#') ? rawTag.toLowerCase() : `#${rawTag.toLowerCase()}`;
                const chatData = getChatData();
                const statsData = getStatsData();
                let modified = false;

                if (chatData?.hashtags && chatData.hashtags[normalized]) {
                    delete chatData.hashtags[normalized];
                    saveChatData();
                    modified = true;
                }

                if (statsData?.hashtags && statsData.hashtags[normalized]) {
                    delete statsData.hashtags[normalized];
                    saveStats();
                    modified = true;
                }

                if (bannedHashtags.has(normalized)) {
                    bannedHashtags.delete(normalized);
                    saveBannedHashtags();
                    modified = true;
                }

                if (modified) {
                    broadcastToOverlays('update', chatData);
                }

                console.log(`[Hashtags] Deleted hashtag: ${normalized}`);
                sendJson(res, { status: 'deleted', tag: normalized });
            };

            if (queryTag) {
                processDelete(queryTag);
                return true;
            }

            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                try {
                    const parsed = body ? JSON.parse(body) : {};
                    processDelete(parsed.tag);
                } catch (err) {
                    sendError(res, err, 400);
                }
            });
            return true;
        }

        // --- 5. Sessions ---
        if (pathname === '/api/sessions') {
            if (req.method === 'DELETE') {
                const sessionName = new URL(req.url, 'http://localhost').searchParams.get('session') || '';
                if (!/^chat-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}\.json$/.test(sessionName)) {
                    sendError(res, 'Invalid archived session name', 400);
                    return true;
                }
                const sessionFile = path.join(sessionsDir, sessionName);
                const logName = sessionName.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
                const logFile = path.join(sessionsDir, logName);
                try {
                    if (!fs.existsSync(sessionFile)) {
                        sendError(res, 'Session not found', 404);
                        return true;
                    }
                    fs.unlinkSync(sessionFile);
                    if (fs.existsSync(logFile)) fs.unlinkSync(logFile);
                    sessionService.invalidateArchives(sessionName);
                    console.log(`[Session] Deleted archived session: ${sessionName}`);
                    sendJson(res, { status: 'deleted', session: sessionName });
                } catch (err) {
                    sendError(res, `Could not delete session: ${err.message}`, 500);
                }
                return true;
            }
            try {
                if (!fs.existsSync(sessionsDir)) {
                    sendJson(res, []);
                    return true;
                }
                const files = fs.readdirSync(sessionsDir)
                    .filter(f => f.startsWith('chat-') && f.endsWith('.json'))
                    .sort()
                    .reverse();

                const params = new URL(req.url, 'http://localhost').searchParams;
                if (params.get('detail') === '1') {
                    const detailed = files.map(f => {
                        const entry = { file: f };
                        try {
                            const raw = fs.readFileSync(path.join(sessionsDir, f), 'utf8');
                            const d = filterData(JSON.parse(raw));
                            let streamTimes = getSessionStreamTimes(d);
                            if (!streamTimes.streamStopAt && streamTimes.streamStartAt) {
                                const logName = f.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
                                streamTimes = getSessionStreamTimes(d, ssnService.readChatLogFile(path.join(sessionsDir, logName)));
                            }
                            const info = getSessionStreamInfo(d);
                            if (info.length > 0) {
                                entry.title = info[0].title;
                                entry.category = info[0].category;
                                const allCats = [...new Set(info.map(i => i.category).filter(Boolean))];
                                const allTitles = [...new Set(info.map(i => i.title).filter(Boolean))];
                                if (allCats.length > 1) entry.categories = allCats;
                                if (allTitles.length > 1) entry.titles = allTitles;
                            }
                            entry.streamStartAt = streamTimes.streamStartAt;
                            entry.streamStopAt = streamTimes.streamStopAt;
                            entry.messageCount = d.messageCount || 0;
                        } catch {}
                        return entry;
                    });
                    sendJson(res, detailed);
                } else {
                    sendJson(res, files);
                }
            } catch (err) {
                sendError(res, err, 500);
            }
            return true;
        }

        const chatLogMatch = pathname.match(/^\/api\/sessions\/(.+\.json)\/chat-log$/);
        if (chatLogMatch) {
            const sessionName = chatLogMatch[1];
            const logName = sessionName.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
            const logFile = path.join(sessionsDir, logName);
            if (!logFile.startsWith(sessionsDir)) {
                sendError(res, 'Forbidden', 403);
                return true;
            }
            const messages = ssnService.readChatLogFile(logFile);
            sendJson(res, { session: sessionName, count: messages.length, messages });
            return true;
        }

        const summaryExportMatch = pathname.match(/^\/api\/sessions\/(.+\.json)\/export$/);
        if (summaryExportMatch && req.method === 'GET') {
            const sessionName = summaryExportMatch[1];
            const format = String(url.searchParams.get('format') || 'md').trim().toLowerCase();
            const isCurrent = sessionName === '__current__.json';
            const sessionFile = path.join(sessionsDir, sessionName);
            if (!isCurrent && (!sessionFile.startsWith(sessionsDir) || !fs.existsSync(sessionFile))) {
                sendError(res, 'Session not found', 404);
                return true;
            }
            try {
                const data = isCurrent ? getChatData() : JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
                const logName = sessionName.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
                const logEntries = isCurrent ? ssnService.getCurrentChatLogEntries() : ssnService.readChatLogFile(path.join(sessionsDir, logName));
                const summary = buildSessionSummary(data, logEntries, { sessionName, isCurrent });
                const cleanFilename = `session-summary-${summary.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'session'}`;

                if (format === 'json') {
                    res.writeHead(200, {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Content-Disposition': `attachment; filename="${cleanFilename}.json"`
                    });
                    res.end(JSON.stringify(summary, null, 2));
                    return true;
                }
                if (format === 'csv') {
                    res.writeHead(200, {
                        'Content-Type': 'text/csv; charset=utf-8',
                        'Content-Disposition': `attachment; filename="${cleanFilename}.csv"`
                    });
                    res.end(buildSessionSummaryCsv(summary));
                    return true;
                }
                if (format === 'pdf') {
                    const pdfBuffer = await generatePdf(buildSessionSummaryHtml(summary));
                    res.writeHead(200, {
                        'Content-Type': 'application/pdf',
                        'Content-Disposition': `attachment; filename="${cleanFilename}.pdf"`,
                        'Content-Length': pdfBuffer.length
                    });
                    res.end(pdfBuffer);
                    return true;
                }
                res.writeHead(200, {
                    'Content-Type': 'text/markdown; charset=utf-8',
                    'Content-Disposition': `attachment; filename="${cleanFilename}.md"`
                });
                res.end(buildSessionSummaryMarkdown(summary));
                return true;
            } catch (err) {
                sendError(res, err, 500);
                return true;
            }
        }

        const timelineMatch = pathname.match(/^\/api\/sessions\/(.+\.json)\/timeline$/);
        if (timelineMatch && req.method === 'GET') {
            const sessionName = timelineMatch[1];
            const isCurrent = sessionName === '__current__.json';
            const sessionFile = path.join(sessionsDir, sessionName);
            if (!isCurrent && (!sessionFile.startsWith(sessionsDir) || !fs.existsSync(sessionFile))) {
                sendError(res, 'Session not found', 404);
                return true;
            }
            try {
                const data = isCurrent ? getChatData() : JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
                const logName = sessionName.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
                const logEntries = isCurrent ? ssnService.getCurrentChatLogEntries() : ssnService.readChatLogFile(path.join(sessionsDir, logName));
                const events = logEntries
                    .filter(entry => entry.event || entry.donation)
                    .map(entry => ({
                        ts: entry.ts,
                        type: entry.event || 'donation',
                        user: entry.user,
                        message: entry.message,
                        detail: entry.donation || null
                    }));
                const parseEventTs = raw => {
                    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
                    if (!raw) return NaN;
                    const n = Number(raw);
                    if (Number.isFinite(n) && n > 1e11) return n;
                    return Date.parse(String(raw));
                };
                const hasNearby = (types, user, ts, windowMs = 15000) => {
                    const u = String(user || '').trim().toLowerCase();
                    return events.some(e => {
                        if (!types.includes(e.type) || Math.abs((e.ts || 0) - ts) > windowMs) return false;
                        if (!u) return true;
                        const eu = String(e.user || '').trim().toLowerCase();
                        if (!eu || eu === u) return true;
                        const msg = String(e.message || '').toLowerCase();
                        return msg.includes(u);
                    });
                };
                // Deduplicate duplicate raid notices that may already exist in chatlog-*.jsonl
                for (let i = events.length - 1; i >= 0; i--) {
                    const ev = events[i];
                    if (ev.type !== 'raid') continue;
                    const u = String(ev.user || '').trim().toLowerCase();
                    const earlier = events.slice(0, i).some(other =>
                        other.type === 'raid'
                        && Math.abs((other.ts || 0) - (ev.ts || 0)) <= 90000
                        && (!u || !String(other.user || '').trim() || String(other.user || '').trim().toLowerCase() === u || String(other.message || '').toLowerCase().includes(u))
                    );
                    if (earlier) events.splice(i, 1);
                }
                // Each logged donation or cheer accounts for one session record, so repeat gifts are all kept.
                const unmatched = events.filter(e => e.type === 'donation' || e.type === 'cheer');
                const takeLogged = (type, user, ts, amount) => {
                    const u = String(user || '').trim().toLowerCase();
                    let best = -1;
                    unmatched.forEach((e, i) => {
                        const gap = Math.abs((e.ts || 0) - ts);
                        if (e.type !== type || gap > 15000) return;
                        const eu = String(e.user || '').trim().toLowerCase();
                        if (u && eu && eu !== u && !String(e.message || '').toLowerCase().includes(u)) return;
                        const logged = parseNumericAmount(e.detail);
                        if (amount && logged && Math.abs(amount - logged) > 0.005) return;
                        if (best < 0 || gap < Math.abs((unmatched[best].ts || 0) - ts)) best = i;
                    });
                    return best >= 0 && Boolean(unmatched.splice(best, 1));
                };
                for (const d of (data?.donations || [])) {
                    const ts = parseEventTs(d?.timestamp ?? d?.time ?? d?.at);
                    if (!Number.isFinite(ts)) continue;
                    const user = d?.chatname || d?.user || 'Anonymous';
                    if (takeLogged('donation', user, ts, parseNumericAmount(d?.amount || d?.amountValue))) continue;
                    const amt = d?.amount || (typeof d?.amountValue === 'number' ? `$${d.amountValue.toFixed(2)}` : null);
                    events.push({ ts, type: 'donation', user, message: d?.source || null, detail: amt });
                }
                for (const b of (data?.bits || [])) {
                    const ts = parseEventTs(b?.timestamp ?? b?.time ?? b?.at);
                    if (!Number.isFinite(ts)) continue;
                    const user = b?.chatname || b?.user || '';
                    if (takeLogged('cheer', user, ts, Number(b?.bits) || parseNumericAmount(b?.amount))) continue;
                    events.push({ ts, type: 'cheer', user, message: null, detail: b?.amount ? String(b.amount) : null });
                }
                for (const s of (data?.subscribers || [])) {
                    const ts = parseEventTs(s?.timestamp ?? s?.time ?? s?.at);
                    if (!Number.isFinite(ts)) continue;
                    const user = s?.chatname || s?.user || '';
                    if (hasNearby(['subscription', 'resub'], user, ts)) continue;
                    const isResub = Number(s?.months) > 1 || s?.event === 'resub';
                    const detail = [s?.tier, Number(s?.months) > 1 ? `${s.months} months` : ''].filter(Boolean).join(' · ') || null;
                    events.push({ ts, type: isResub ? 'resub' : 'subscription', user, message: null, detail });
                }
                for (const g of (data?.giftSubs || [])) {
                    const ts = parseEventTs(g?.timestamp ?? g?.time ?? g?.at);
                    if (!Number.isFinite(ts)) continue;
                    const user = g?.gifter || g?.chatname || '';
                    if (hasNearby(['subscription_gift'], user, ts)) continue;
                    const count = Math.max(1, Number(g?.count) || 1);
                    const detail = g?.recipient ? `Gifted to ${g.recipient}` : `${count} gift ${count === 1 ? 'sub' : 'subs'}`;
                    events.push({ ts, type: 'subscription_gift', user, message: null, detail });
                }
                for (const f of (data?.followers || [])) {
                    const ts = parseEventTs(f?.timestamp ?? f?.time ?? f?.at);
                    if (!Number.isFinite(ts)) continue;
                    const user = f?.chatname || f?.user || '';
                    if (hasNearby(['new_follower'], user, ts)) continue;
                    events.push({ ts, type: 'new_follower', user, message: null, detail: null });
                }
                for (const r of (data?.raids || [])) {
                    const ts = parseEventTs(r?.timestamp ?? r?.time ?? r?.at);
                    if (!Number.isFinite(ts)) continue;
                    const user = r?.chatname || r?.user || '';
                    if (hasNearby(['raid'], user, ts, 90000)) continue;
                    events.push({ ts, type: 'raid', user, message: null, detail: r?.viewers ? `${r.viewers} viewers` : null });
                }
                for (const info of getSessionStreamInfo(data, { current: isCurrent })) {
                    const changedAt = getStreamInfoChangedAt(info);
                    if (changedAt) events.push({ ts: Date.parse(changedAt), type: 'stream-info', message: info.title, detail: info.category || null });
                }
                events.sort((a, b) => a.ts - b.ts);
                const stamps = logEntries.map(e => e.ts).filter(Number.isFinite);
                const bucketMs = 5 * 60 * 1000;
                const buckets = {};
                for (const ts of stamps) {
                    const key = Math.floor(ts / bucketMs) * bucketMs;
                    buckets[key] = (buckets[key] || 0) + 1;
                }
                const chat = Object.keys(buckets).map(Number).sort((a, b) => a - b).map(ts => ({ ts, count: buckets[ts] }));
                const startTs = stamps.length ? Math.min(...stamps) : null;
                const endTs = stamps.length ? Math.max(...stamps) : null;
                const donationsList = Array.isArray(data?.donations) ? data.donations : [];
                const donationsCount = donationsList.length;
                const donationsTotal = Math.round(donationsList.reduce((sum, d) => {
                    if (typeof d?.amountValue === 'number' && Number.isFinite(d.amountValue)) return sum + d.amountValue;
                    return sum + (parseNumericAmount(d?.amount) || 0);
                }, 0) * 100) / 100;
                const { segments, categorySegments } = computeSessionSegments(data, logEntries, { isCurrent });
                sendJson(res, { session: sessionName, events, chat, chatBucketMs: bucketMs, messageCount: stamps.length, startTs, endTs, donationsCount, donationsTotal, segments, categorySegments });
            } catch (err) {
                sendError(res, err, 500);
            }
            return true;
        }

        const sessionMatch = pathname.match(/^\/api\/sessions\/(.+\.json)$/);
        if (sessionMatch) {
            const sessionName = sessionMatch[1];
            const sessionFile = path.join(sessionsDir, sessionName);
            if (!sessionFile.startsWith(sessionsDir) || !fs.existsSync(sessionFile)) {
                sendError(res, 'Session not found', 404);
                return true;
            }
            const data = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
            const logName = sessionName.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
            const streamTimes = getSessionStreamTimes(data, ssnService.readChatLogFile(path.join(sessionsDir, logName)));
            if (streamTimes.streamStopAt && !data.viewerStats?.streamEndedAt) {
                data.viewerStats = {
                    ...(data.viewerStats || {}),
                    streamEndedAt: streamTimes.streamStopAt
                };
            }
            sendJson(res, { ...data, streamInfo: getSessionStreamInfo(data) });
            return true;
        }

        // --- 6. Export ---
        if (pathname === '/api/export') {
            const params = new URL(req.url, `http://localhost`).searchParams;
            const type = params.get('type') || 'all';
            const days = parseInt(params.get('days'), 10) || 0;
            const date = params.get('date') || '';
            const from = params.get('from') || '';
            const to = params.get('to') || '';

            let range = null;
            if (date) {
                range = { from: date, to: date };
            } else if (from || to) {
                range = { from: from || '1970-01-01', to: to || '9999-12-31' };
            } else if (days) {
                const fromDate = new Date(Date.now() - days * 86400000);
                range = { from: `${fromDate.getFullYear()}-${String(fromDate.getMonth() + 1).padStart(2, '0')}-${String(fromDate.getDate()).padStart(2, '0')}`, to: '9999-12-31' };
            }

            function sumBuckets(dMap, r) {
                if (!dMap) return 0;
                let total = 0;
                for (const [d, count] of Object.entries(dMap)) {
                    if (!r || (d >= r.from && d <= r.to)) total += count;
                }
                return total;
            }

            let csv = '';
            const types = type === 'all' ? ['chatters', 'emotes', 'hashtags', 'subscribers', 'followers', 'bits', 'donations', 'raids'] : [type];
            const statsData = filterData(getStatsData());

            for (const t of types) {
                const data = statsData[t];
                if (!data || typeof data !== 'object') continue;

                if (t === 'chatters') {
                    csv += 'type,name,count,first_seen,last_seen\n';
                    Object.entries(data).forEach(([name, d]) => {
                        const count = sumBuckets(d.days, range);
                        if (count > 0) csv += `chatter,"${name}",${count},${d.firstSeen || ''},${d.lastSeen || ''}\n`;
                    });
                } else if (t === 'emotes') {
                    csv += 'type,name,count,first_used,last_used\n';
                    Object.entries(data).forEach(([name, d]) => {
                        const count = sumBuckets(d.days, range);
                        if (count > 0) csv += `emote,"${name}",${count},${d.firstUsed || ''},${d.lastUsed || ''}\n`;
                    });
                } else if (t === 'hashtags') {
                    csv += 'type,name,count,first_used,last_used\n';
                    Object.entries(data).forEach(([tag, d]) => {
                        const count = sumBuckets(d.days, range);
                        if (count > 0) csv += `hashtag,"${tag}",${count},${d.firstUsed || ''},${d.lastUsed || ''}\n`;
                    });
                } else if (t === 'bits') {
                    csv += 'type,name,amount,first_seen,last_seen\n';
                    Object.entries(data).forEach(([name, d]) => {
                        const amount = sumBuckets(d.days, range);
                        if (amount > 0) csv += `bits,"${name}",${amount},${d.firstSeen || ''},${d.lastSeen || ''}\n`;
                    });
                } else {
                    csv += `type,name,count,first_seen,last_seen\n`;
                    Object.entries(data).forEach(([name, d]) => {
                        const count = sumBuckets(d.days, range);
                        if (count > 0) csv += `${t},"${name}",${count},${d.firstSeen || ''},${d.lastSeen || ''}\n`;
                    });
                }
                csv += '\n';
            }

            const filename = `stats-export-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
            res.writeHead(200, {
                'Content-Type': 'text/csv',
                'Content-Disposition': `attachment; filename="${filename}"`
            });
            res.end(csv);
            return true;
        }

        // --- 7. Chat and Chat Log ---
        if (pathname === '/api/chat') {
            const data = getChatData();
            sendJson(res, { ...data, channelInfo: getCurrentChannelInfo(data), streamInfo: getSessionStreamInfo(data, { current: true }) });
            return true;
        }

        if (pathname === '/api/chat-log') {
            const rawLimit = Number(url.searchParams.get('limit'));
            const allMessages = ssnService.getCurrentChatLogEntries();
            const messages = Number.isFinite(rawLimit) && rawLimit > 0
                ? allMessages.slice(-Math.min(500, Math.floor(rawLimit)))
                : allMessages;
            sendJson(res, { session: 'current', count: messages.length, total: allMessages.length, messages });
            return true;
        }

        if (pathname === '/api/chat-log/search') {
            const params = new URL(req.url, `http://localhost`).searchParams;
            const session = params.get('session') || 'all';
            const filters = normalizeChatSearchFilters({
                q: params.get('q') || '',
                user: params.get('user') || '',
                type: params.get('type') || ''
            });
            const limit = parseInt(params.get('limit'), 10) || 200;
            const offset = parseInt(params.get('offset'), 10) || 0;
            const sort = params.get('sort') === 'asc' ? 'asc' : 'desc';

            const allResults = [];
            function searchMessages(messages, sessionName) {
                return filterChatMessages(filterRecords(messages), filters, sessionName);
            }

            if (session === 'all' || session === 'current') {
                allResults.push(...searchMessages(ssnService.getCurrentChatLogEntries(), 'current'));
            }

            if (session === 'all') {
                if (fs.existsSync(sessionsDir)) {
                    const logFiles = fs.readdirSync(sessionsDir)
                        .filter(f => f.startsWith('chatlog-') && f.endsWith('.jsonl'))
                        .sort()
                        .reverse();
                    for (const logFile of logFiles) {
                        const messages = ssnService.readChatLogFile(path.join(sessionsDir, logFile));
                        const sessionName = logFile.replace('chatlog-', 'chat-').replace('.jsonl', '.json');
                        allResults.push(...searchMessages(messages, sessionName));
                    }
                }
            } else if (session !== 'current') {
                const logName = session.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
                const logFile = path.join(sessionsDir, logName);
                if (logFile.startsWith(sessionsDir) && fs.existsSync(logFile)) {
                    const messages = ssnService.readChatLogFile(logFile);
                    allResults.push(...searchMessages(messages, session));
                }
            }

            allResults.sort((a, b) => sort === 'asc' ? (a.ts - b.ts) : (b.ts - a.ts));
            const total = allResults.length;
            const paged = allResults.slice(offset, offset + limit);
            sendJson(res, { total, offset, limit, count: paged.length, results: paged });
            return true;
        }

        if (pathname === '/api/chat-log/export') {
            const params = new URL(req.url, `http://localhost`).searchParams;
            const format = params.get('format') || 'tsv';
            const session = params.get('session') || 'current';
            const filters = normalizeChatSearchFilters({
                q: params.get('q') || '',
                user: params.get('user') || '',
                type: params.get('type') || ''
            });

            let messages = [];
            let sessionLabel = session;
            let streamInfo = [];
            const addSessionMessages = (entries, sourceSession) => {
                messages.push(...entries.map(entry => ({ ...entry, session: sourceSession })));
            };

            const chatData = getChatData();
            if (session === 'all') {
                addSessionMessages(ssnService.getCurrentChatLogEntries(), 'current');
                sessionLabel = 'all-sessions';
                streamInfo = getSessionStreamInfo(chatData, { current: true });
                if (fs.existsSync(sessionsDir)) {
                    const logFiles = fs.readdirSync(sessionsDir)
                        .filter(f => f.startsWith('chatlog-') && f.endsWith('.jsonl'))
                        .sort();
                    for (const logFile of logFiles) {
                        const sourceSession = logFile.replace('chatlog-', 'chat-').replace('.jsonl', '.json');
                        addSessionMessages(ssnService.readChatLogFile(path.join(sessionsDir, logFile)), sourceSession);
                    }
                }
            } else if (session === 'current') {
                addSessionMessages(ssnService.getCurrentChatLogEntries(), 'current');
                sessionLabel = 'current-session';
                streamInfo = getSessionStreamInfo(chatData, { current: true });
            } else {
                const logName = session.replace('chat-', 'chatlog-').replace('.json', '.jsonl');
                const logFile = path.join(sessionsDir, logName);
                if (logFile.startsWith(sessionsDir) && fs.existsSync(logFile)) {
                    addSessionMessages(ssnService.readChatLogFile(logFile), session);
                }
                const sessionFile = path.join(sessionsDir, session);
                if (sessionFile.startsWith(sessionsDir) && fs.existsSync(sessionFile)) {
                    try {
                        const sData = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
                        streamInfo = getSessionStreamInfo(sData);
                    } catch {}
                }
            }

            messages = filterChatMessages(filterRecords(messages), filters);

            const formatTime = (ts) => {
                if (!ts) return '';
                const d = new Date(ts);
                return d.toLocaleString();
            };

            let friendlyLabel = sessionLabel;
            const dateMatch = sessionLabel.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})/);
            if (dateMatch) {
                const d = new Date(`${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T${dateMatch[4]}:${dateMatch[5]}:00`);
                friendlyLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                    + ' - ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', ' ');
            }
            const cleanFilename = `chatlog-${friendlyLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

            let streamInfoText = '';
            if (streamInfo && streamInfo.length > 0) {
                streamInfoText = streamInfo.map(si => {
                    const parts = [];
                    if (si.title) parts.push(`"${si.title}"`);
                    if (si.category) parts.push(`Category: ${si.category}`);
                    if (si.changedAt) parts.push(`at ${new Date(si.changedAt).toLocaleTimeString()}`);
                    return parts.join(' — ');
                }).join('\n');
            }

            if (format === 'tsv') {
                const lines = messages.map(m => {
                    let msg = (m.message || '').replace(/[\t\r\n]/g, ' ');
                    const replyMatch = msg.match(/^(.+?):\s\s@(\S+)\s(.+)$/s);
                    if (replyMatch) {
                        msg = `↩ ${replyMatch[1].substring(0, 80)} | ${replyMatch[3]}`;
                    }
                    return `${formatTime(m.ts)}\t${m.user}\t${msg}\t${m.event || ''}\t${m.donation || ''}\t${m.membership || ''}`;
                });
                const header = `Chat Log — ${friendlyLabel}\n${'='.repeat(40)}`;
                const infoBlock = streamInfoText ? `\n${streamInfoText}\n` : '';
                const content = `${header}${infoBlock}\n${messages.length} messages\n\nTimestamp\tUser\tMessage\tEvent\tDonation\tMembership\n` + lines.join('\n');
                res.writeHead(200, {
                    'Content-Type': 'text/tab-separated-values',
                    'Content-Disposition': `attachment; filename="${cleanFilename}.tsv"`
                });
                res.end(content);
                return true;
            }

            if (format === 'txt') {
                const lines = messages.map(m => {
                    let msg = m.message || '';
                    const replyMatch = msg.match(/^(.+?):\s\s@(\S+)\s(.+)$/s);
                    if (replyMatch) {
                        msg = `↩ ${replyMatch[1].substring(0, 80)} | ${replyMatch[3]}`;
                    }
                    let line = `[${formatTime(m.ts)}] ${m.user}: ${msg}`;
                    if (m.event) line += ` [${m.event}]`;
                    if (m.donation) line += ` [${m.donation}]`;
                    return line;
                });
                const header = `Chat Log — ${friendlyLabel}\n${'='.repeat(40)}`;
                const infoBlock = streamInfoText ? `\n${streamInfoText}\n` : '';
                const content = `${header}${infoBlock}\n${messages.length} messages\n\n` + lines.join('\n');
                res.writeHead(200, {
                    'Content-Type': 'text/plain',
                    'Content-Disposition': `attachment; filename="${cleanFilename}.txt"`
                });
                res.end(content);
                return true;
            }

            if (format === 'pdf') {
                try {
                    const subtitle = streamInfoText
                        ? streamInfoText.replace(/\n/g, ' • ') + ` — ${messages.length} messages`
                        : `${messages.length} messages`;
                    const htmlContent = buildChatPdfHtml(`Chat Log — ${friendlyLabel}`, subtitle, messages);
                    const pdfBuffer = await generatePdf(htmlContent);
                    res.writeHead(200, {
                        'Content-Type': 'application/pdf',
                        'Content-Disposition': `attachment; filename="${cleanFilename}.pdf"`,
                        'Content-Length': pdfBuffer.length
                    });
                    res.end(pdfBuffer);
                } catch (err) {
                    console.error('[PDF] Export failed:', err.message);
                    sendError(res, 'PDF generation failed: ' + err.message, 500);
                }
                return true;
            }

            sendError(res, 'Invalid format. Use: tsv, txt, or pdf', 400);
            return true;
        }

        return false;
    };
}

module.exports = {
    createSessionRoutes
};
