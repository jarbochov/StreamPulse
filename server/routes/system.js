const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { readRequestBody, sendJson, sendText, sendError } = require('./helpers');
const { normalizeSsnSessionId } = require('../ssn-config');
const { normalizeObsConfig } = require('../services/obs');
const { normalizeSecurityConfig } = require('../services/admin-auth');
const { variableKey } = require('../../shared/variable-paths.cjs');

const EXT_LIMITS = { array: 50, string: 500, keys: 100, depth: 8 };
function limitExternalValue(value, depth, flag) {
    if (typeof value === 'string') {
        if (value.length <= EXT_LIMITS.string) return value;
        flag.truncated = true;
        return value.slice(0, EXT_LIMITS.string);
    }
    if (!value || typeof value !== 'object') return value;
    if (depth >= EXT_LIMITS.depth) { flag.truncated = true; return null; }
    if (Array.isArray(value)) {
        if (value.length > EXT_LIMITS.array) flag.truncated = true;
        return value.slice(0, EXT_LIMITS.array).map(v => limitExternalValue(v, depth + 1, flag));
    }
    const keys = Object.keys(value);
    if (keys.length > EXT_LIMITS.keys) flag.truncated = true;
    const out = {};
    for (const k of keys.slice(0, EXT_LIMITS.keys)) out[k] = limitExternalValue(value[k], depth + 1, flag);
    return out;
}

function createSystemRoutes({
    getExternalData = () => ({}),
    getVariableSetsEnabled = null,
    rootDir,
    configPath,
    getConfig = () => ({}),
    safeWriteFileSync = () => {},
    applyRuntimeConfig = () => {},
    getRestartRequiredConfigChanges = () => [],
    normalizeViewerTrackingConfig = (cfg) => cfg,
    normalizeWeatherConfig = (cfg) => cfg,
    normalizeGoalsConfig = (cfg) => cfg,
    normalizeClipCandidateConfig = (cfg) => cfg,
    defaultGoalsConfig = {},
    getBroadcasterName = () => '',
    port = 3000,
    getTwitchClientId = () => '',
    getTwitchClientSecret = () => '',
    refreshMinutes = 10,
    streamInfoPollSeconds = 30,
    isLoopbackRequest = () => false,
    isObsControlAuthorized = null,
    getStatus = () => ({}),
    onShutdown = async () => ({}),
    onRestart = () => ({}),
    getUpdateInfo = async () => ({}),
    getUpdateStatus = async () => ({}),
    applyUpdate = async () => ({}),
    getWsSummary = () => ({ total: 0, overlaySourceCount: 0, sources: [] }),
    broadcastToOverlays = () => {}
} = {}) {
    const checkObsAuth = typeof isObsControlAuthorized === 'function' ? isObsControlAuthorized : isLoopbackRequest;
    return async function handleSystemRoutes(req, res, url, pathname) {
        if (pathname === '/api/system/choose-file' && req.method === 'POST') {
            if (!isLoopbackRequest(req)) {
                sendError(res, 'The file chooser only opens on the StreamPulse computer', 403);
                return true;
            }
            if (process.platform !== 'darwin') {
                sendError(res, 'The file chooser is only available on macOS. Paste the full path instead.', 501);
                return true;
            }
            let wanted = 'text';
            try {
                const kind = JSON.parse(await readRequestBody(req) || '{}').kind;
                wanted = ['media', 'csv'].includes(kind) ? kind : 'text';
            } catch {
                /* default to text */
            }
            const chooser = wanted === 'csv'
                ? { prompt: 'Choose a CSV file', types: '"public.comma-separated-values-text", "csv"' }
                : wanted === 'media'
                ? { prompt: 'Choose an image or video', types: '"public.image", "public.movie", "png", "jpg", "jpeg", "gif", "webp", "svg", "mp4", "webm", "ogg"' }
                : { prompt: 'Choose a text or Markdown file', types: '"public.plain-text", "net.daringfireball.markdown", "txt", "md", "markdown"' };
            const script = `tell application "System Events"\n activate\n set chosen to choose file with prompt "${chooser.prompt}" of type {${chooser.types}}\n return POSIX path of chosen\nend tell`;

            return new Promise(resolve => {
                execFile('osascript', ['-e', script], { timeout: 5 * 60 * 1000 }, (error, stdout, stderr) => {
                    if (error) {
                        if (/-128|User canceled/i.test(`${stderr} ${error.message}`)) {
                            sendJson(res, { cancelled: true });
                        } else {
                            sendError(res, 'Could not open the file chooser', 500);
                        }
                    } else {
                        sendJson(res, { path: stdout.trim() });
                    }
                    resolve(true);
                });
            });
        }

        if (pathname === '/api/config') {
            if (req.method === 'PUT') {
                try {
                    const body = await readRequestBody(req);
                    const updates = JSON.parse(body || '{}');
                    const current = JSON.parse(fs.readFileSync(configPath, 'utf8'));
                    const previous = JSON.parse(JSON.stringify(current));

                    if (typeof updates.ssn_session_id === 'string') {
                        const id = updates.ssn_session_id.trim();
                        if (id) {
                            if (!/^[\w-]{1,100}$/.test(id)) throw new Error('SocialStream session ID can only contain letters, numbers, - and _');
                            if (!normalizeSsnSessionId(id)) throw new Error('Replace the example SocialStream session ID with your own, or leave it blank to disable chat collection');
                        }
                        current.ssn = { ...(current.ssn || {}), session_id: id };
                    }
                    const setInterval_ = (key, min, max, fallback) => {
                        if (updates[key] === undefined) return;
                        const value = Math.max(min, Math.min(max, Math.round(Number(updates[key])) || fallback));
                        if (value !== (previous[key] || fallback)) current[key] = value;
                    };
                    setInterval_('twitch_refresh_minutes', 1, 1440, 10);
                    setInterval_('twitch_stream_info_seconds', 10, 3600, 30);

                    const safeFields = ['days_filter', 'active_subs_only', 'exclude_users', 'banned_users', 'twitch_ban_sync', 'message_deletion_sync', 'hashtags_enabled', 'hashtag_max_length', 'chat_log_enabled', 'community_insights_enabled', 'chatbot_enabled', 'subathon_enabled', 'speaker_badges_enabled', 'obs_scene_sync_enabled', 'obs_borders_enabled', 'obs_patterns_enabled', 'obs_layout_enabled', 'credit_suite_enabled', 'ontime_enabled', 'polls_enabled', 'versus_enabled', 'trivia_enabled', 'variable_sets_enabled', 'variable_settings_enabled', 'multiplayer_bingo_enabled', 'promo_creator_enabled', 'credits', 'auto_backup_on_session_end', 'rate_limit', 'theme', 'music', 'viewer_tracking', 'weather', 'goals', 'clip_candidates', 'session_lifecycle', 'obs', 'security'];
                    for (const key of safeFields) {
                        if (updates[key] !== undefined) {
                            if (key === 'twitch_ban_sync' || key === 'message_deletion_sync') {
                                current[key] = { enabled: key === 'twitch_ban_sync' ? updates[key]?.enabled === true : updates[key]?.enabled !== false };
                            } else if (key === 'speaker_badges_enabled' || key === 'obs_scene_sync_enabled' || key === 'obs_borders_enabled' || key === 'obs_patterns_enabled' || key === 'obs_layout_enabled' || key === 'credit_suite_enabled' || key === 'ontime_enabled' || key === 'trivia_enabled' || key === 'subathon_enabled' || key === 'community_insights_enabled' || key === 'variable_sets_enabled' || key === 'variable_settings_enabled' || key === 'multiplayer_bingo_enabled' || key === 'promo_creator_enabled') {
                                current[key] = updates[key] === true;
                            } else if (key === 'hashtag_max_length') {
                                current[key] = Math.max(10, Math.min(100, Math.round(Number(updates[key])) || 50));
                            } else if (key === 'clip_candidates') {
                                current[key] = normalizeClipCandidateConfig({ ...(current.clip_candidates || {}), ...(updates[key] || {}) });
                            } else if (key === 'music' && updates[key] && typeof updates[key] === 'object') {
                                current[key] = { ...(current.music || {}), ...updates[key] };
                            } else if (key === 'session_lifecycle' && updates[key] && typeof updates[key] === 'object') {
                                current[key] = { ...(current.session_lifecycle || {}), ...updates[key] };
                            } else if (key === 'obs') {
                                const obsUpdates = updates[key] && typeof updates[key] === 'object' && !Array.isArray(updates[key])
                                    ? updates[key]
                                    : {};
                                const nextObs = normalizeObsConfig({ ...(current.obs || {}), ...obsUpdates });
                                if (JSON.stringify(nextObs) !== JSON.stringify(normalizeObsConfig(current.obs)) && !checkObsAuth(req)) {
                                    sendJson(res, { error: 'OBS WebSocket configuration requires a local loopback connection or admin token.', code: 'ADMIN_AUTH_REQUIRED' }, 403);
                                    return true;
                                }
                                current[key] = nextObs;
                            } else if (key === 'security') {
                                const secUpdates = updates[key] && typeof updates[key] === 'object' && !Array.isArray(updates[key])
                                    ? updates[key]
                                    : {};
                                const curSec = current.security && typeof current.security === 'object' ? current.security : {};
                                const nextSec = {
                                    admin_token: curSec.admin_token || current.admin_token || '',
                                    allow_private_lan_obs_control: Boolean(curSec.allow_private_lan_obs_control ?? current.allow_private_lan_obs_control)
                                };
                                if (secUpdates.clearAdminToken === true) nextSec.admin_token = '';
                                else if (typeof secUpdates.admin_token === 'string') nextSec.admin_token = secUpdates.admin_token.trim();
                                if (secUpdates.allow_private_lan_obs_control !== undefined) {
                                    nextSec.allow_private_lan_obs_control = secUpdates.allow_private_lan_obs_control === true;
                                }
                                const prevNorm = {
                                    admin_token: curSec.admin_token || current.admin_token || '',
                                    allow_private_lan_obs_control: Boolean(curSec.allow_private_lan_obs_control ?? current.allow_private_lan_obs_control)
                                };
                                if (JSON.stringify(nextSec) !== JSON.stringify(prevNorm) && !isLoopbackRequest(req)) {
                                    sendJson(res, { error: 'Security settings require a local loopback connection or admin token.', code: 'ADMIN_AUTH_REQUIRED' }, 403);
                                    return true;
                                }
                                current.security = nextSec;
                                delete current.admin_token;
                                delete current.allow_private_lan_obs_control;
                            } else {
                                current[key] = updates[key];
                            }
                        }
                    }

                    safeWriteFileSync(configPath, JSON.stringify(current, null, 2));
                    applyRuntimeConfig(current);

                    console.log('[Config] Updated and hot-reloaded');
                    const restartFields = getRestartRequiredConfigChanges(previous, current);
                    sendJson(res, { status: 'saved', message: 'Config updated and applied', restartRequired: restartFields.length > 0, restartFields });
                } catch (err) {
                    sendError(res, err, 400);
                }
                return true;
            }

            if (req.method === 'GET') {
                const config = getConfig();
                const broadcasterName = typeof getBroadcasterName === 'function' ? getBroadcasterName() : getBroadcasterName;
                const clientId = typeof getTwitchClientId === 'function' ? getTwitchClientId() : getTwitchClientId;
                const clientSecret = typeof getTwitchClientSecret === 'function' ? getTwitchClientSecret() : getTwitchClientSecret;
                const { password: obsPassword, ...publicObs } = normalizeObsConfig(config.obs);
                const publicSec = normalizeSecurityConfig(config);

                sendJson(res, {
                    active_subs_only: config.active_subs_only || false,
                    speaker_badges_enabled: config.speaker_badges_enabled === true,
                    obs_scene_sync_enabled: config.obs_scene_sync_enabled !== false,
                    obs_borders_enabled: config.obs_borders_enabled !== false,
                    obs_patterns_enabled: config.obs_patterns_enabled !== false,
                    obs_layout_enabled: config.obs_layout_enabled === true,
                    credit_suite_enabled: config.credit_suite_enabled === true,
                    ontime_enabled: config.ontime_enabled === true,
                    multiplayer_bingo_enabled: config.multiplayer_bingo_enabled === true,
                    promo_creator_enabled: config.promo_creator_enabled === true,
                    hashtags_enabled: config.hashtags_enabled !== false,
                    hashtag_max_length: Number(config.hashtag_max_length) || 50,
                    chatbot_enabled: config.chatbot_enabled !== false,
                    subathon_enabled: config.subathon_enabled === true,
                    polls_enabled: config.polls_enabled !== false,
                    versus_enabled: config.versus_enabled !== false,
                    trivia_enabled: config.trivia_enabled === true,
                    variable_sets_enabled: typeof config.variable_sets_enabled === 'boolean'
                        ? config.variable_sets_enabled
                        : (typeof getVariableSetsEnabled === 'function' ? Boolean(getVariableSetsEnabled()) : false),
                    variable_settings_enabled: config.variable_settings_enabled !== false,
                    chat_log_enabled: config.chat_log_enabled !== false,
                    community_insights_enabled: config.community_insights_enabled === true,
                    broadcaster_name: broadcasterName,
                    connection: {
                        port,
                        broadcaster_name: broadcasterName,
                        broadcaster_id: config.broadcaster_id || null,
                        ssn_server: config.ssn?.server || null,
                        ssn_session_configured: !!normalizeSsnSessionId(config.ssn?.session_id),
                        ssn_session_id: normalizeSsnSessionId(config.ssn?.session_id),
                        twitch_client_configured: !!clientId,
                        twitch_auth_mode: clientSecret ? 'own_app' : 'shared_device',
                        subs_source: config.subs_source || 'twitch',
                        twitch_refresh_minutes: refreshMinutes,
                        twitch_stream_info_seconds: streamInfoPollSeconds
                    },
                    exclude_users: config.exclude_users || [],
                    banned_users: config.banned_users || [],
                    twitch_ban_sync: { enabled: config.twitch_ban_sync?.enabled === true },
                    message_deletion_sync: { enabled: config.message_deletion_sync?.enabled !== false },
                    days_filter: config.days_filter || 30,
                    credits: config.credits || {},
                    auto_backup_on_session_end: config.auto_backup_on_session_end || false,
                    rate_limit: config.rate_limit || { enabled: false, requests_per_minute: 120, mutation_per_minute: 30 },
                    theme: config.theme || {},
                    music: config.music || { enabled: false, source: 'apple_music', poll_seconds: 5 },
                    viewer_tracking: normalizeViewerTrackingConfig(config.viewer_tracking),
                    weather: normalizeWeatherConfig(config.weather),
                    goals: normalizeGoalsConfig(config.goals || defaultGoalsConfig),
                    clip_candidates: normalizeClipCandidateConfig(config.clip_candidates),
                    session_lifecycle: config.session_lifecycle || {},
                    obs: { ...publicObs, hasPassword: Boolean(obsPassword) },
                    security: {
                        hasAdminToken: Boolean(publicSec.admin_token),
                        allow_private_lan_obs_control: publicSec.allow_private_lan_obs_control,
                        envManaged: publicSec.envManaged
                    }
                });
                return true;
            }
        }

        if (pathname === '/favicon.ico' && req.method === 'GET') {
            try {
                const favPath = fs.existsSync(path.join(rootDir, 'public', 'favicon.svg'))
                    ? path.join(rootDir, 'public', 'favicon.svg')
                    : path.join(rootDir, 'favicon.svg');
                const icon = fs.readFileSync(favPath);
                res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
                res.end(icon);
            } catch {
                res.writeHead(404);
                res.end();
            }
            return true;
        }

        if (pathname === '/api/external-data' && req.method === 'GET') {
            const flag = { truncated: false };
            const data = limitExternalValue(getExternalData() || {}, 0, flag);
            sendJson(res, { data, count: Object.keys(data).length, truncated: flag.truncated });
            return true;
        }

        if (pathname === '/api/status' && req.method === 'GET') {
            const status = await getStatus();
            sendJson(res, status);
            return true;
        }

        if (pathname.startsWith('/api/status/field/') && req.method === 'GET') {
            const field = pathname.replace('/api/status/field/', '').toLowerCase();
            const status = await getStatus();
            let val = '';
            if (field === 'uptime') val = status.stream?.streamUptime || String(Math.floor(status.uptime || 0));
            else if (field === 'viewers') val = String(status.viewers?.current ?? 0);
            else if (field === 'viewers_peak') val = String(status.viewers?.peak ?? 0);
            else if (field === 'track') val = status.music?.track || '';
            else if (field === 'artist') val = status.music?.artist || '';
            else if (field === 'music_state') val = status.music?.state || '';
            else if (field === 'latest_follow' || field === 'latest_follower') val = status.stream?.latestFollower || '';
            else if (field === 'latest_sub' || field === 'latest_subscriber') val = status.stream?.latestSubscriber || '';
            else if (field === 'session_active') val = status.sessionActive ? 'true' : 'false';
            else if (field === 'game_plan_active' || field === 'game') val = status.gamePlan?.playingNow?.name || status.stream?.game?.name || '';
            else if (field.startsWith('matchup_') && status.matchup) {
                const sub = field.replace('matchup_', '');
                if (sub === 'c1_score') val = String(status.matchup.competitors?.[0]?.score ?? 0);
                else if (sub === 'c2_score') val = String(status.matchup.competitors?.[1]?.score ?? 0);
                else if (sub === 'c1_name') val = status.matchup.competitors?.[0]?.name || '';
                else if (sub === 'c2_name') val = status.matchup.competitors?.[1]?.name || '';
                else if (sub === 'clock') val = status.matchup.clock?.formatted || '';
                else if (sub === 'winner') val = status.matchup.winner || '';
            } else if (field.startsWith('tournament_') && (status.tournament || status.pollTournament)) {
                const tourney = status.tournament || status.pollTournament;
                const sub = field.replace('tournament_', '');
                if (sub === 'focus') val = tourney.viewSettings?.focus ? '1' : '0';
                else if (sub === 'bracket' || sub === 'section') val = tourney.viewSettings?.bracket || 'all';
                else if (sub === 'round' || sub === 'target_round') val = String(tourney.viewSettings?.targetRound ?? '');
                else if (sub === 'title') val = tourney.title || '';
                else if (sub === 'active_match') val = tourney.activeMatchId || '';
                else if (sub === 'champion') val = tourney.champion || '';
            } else if (field.startsWith('tierlist_') || field.startsWith('tier_')) {
                const sub = field.replace(/^tier(?:list)?_/, '');
                const tl = status.tierList;
                if (tl) {
                    if (sub === 'voting' || sub === 'active') val = tl.activeVote ? '1' : '0';
                    else if (sub === 'item' || sub === 'item_name') val = tl.activeVote?.itemName || '';
                    else if (sub === 'votes' || sub === 'total_votes') val = String(tl.activeVote?.consensus?.totalVotes ?? 0);
                    else if (sub === 'consensus' || sub === 'winning_tier') val = tl.activeVote?.consensus?.consensusTier?.label || '';
                    else if (sub === 'time' || sub === 'remaining') {
                        if (!tl.activeVote) val = '0';
                        else if (!tl.activeVote.endsAt) val = 'open';
                        else val = String(Math.max(0, Math.round((tl.activeVote.endsAt - Date.now()) / 1000)));
                    } else if (sub === 'agreement') val = `${tl.activeVote?.consensus?.agreementPercent ?? 0}%`;
                    else if (sub === 'title') val = tl.title || '';
                }
            } else if (field.startsWith('trivia_')) {
                const sub = field.replace('trivia_', '');
                const tr = status.trivia;
                if (tr) {
                    if (sub === 'state' || sub === 'status') val = tr.status || 'idle';
                    else if (sub === 'question') val = tr.activeQuestionText || '';
                    else if (sub === 'category') val = tr.activeCategory || '';
                    else if (sub === 'votes' || sub === 'total_votes') val = String(tr.totalVotes || 0);
                    else if (sub === 'time' || sub === 'remaining') val = String(tr.remainingSeconds || 0);
                    else if (sub === 'index') val = String(tr.currentIndex ?? 0);
                    else if (sub === 'total') val = String(tr.totalQuestions ?? 0);
                }
            } else if (field.startsWith('counter_') || field.startsWith('var_')) {
                const varName = field.replace(/^(counter|var)_/, '');
                const item = (status.customVars || []).find(v => variableKey(v).toLowerCase() === varName);
                val = item ? String(item.value ?? '') : '';
            } else if (status[field] !== undefined && typeof status[field] !== 'object') {
                val = String(status[field]);
            }
            sendText(res, val, 200, 'text/plain; charset=utf-8');
            return true;
        }

        if (pathname === '/api/shutdown') {
            const result = await onShutdown();
            sendJson(res, result);
            return true;
        }

        if (pathname === '/api/restart') {
            const result = await onRestart();
            sendJson(res, result);
            return true;
        }

        if (pathname === '/api/dev/diagnostics' && req.method === 'GET') {
            let pkgVersion = '';
            try {
                pkgVersion = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version || '';
            } catch {}
            const mem = process.memoryUsage();
            const cfg = getConfig() || {};
            const moduleFlags = Object.entries(cfg)
                .filter(([k, v]) => k.endsWith('_enabled') && v === true)
                .map(([k]) => k.replace(/_enabled$/, ''));
            sendJson(res, {
                version: pkgVersion,
                nodeVersion: process.version,
                platform: process.platform,
                arch: process.arch,
                pid: process.pid,
                port,
                uptimeSec: Math.floor(process.uptime()),
                memory: {
                    rssMB: Math.round((mem.rss / 1048576) * 10) / 10,
                    heapUsedMB: Math.round((mem.heapUsed / 1048576) * 10) / 10,
                    heapTotalMB: Math.round((mem.heapTotal / 1048576) * 10) / 10
                },
                ws: getWsSummary(),
                enabledModules: moduleFlags,
                serverTimeMs: Date.now()
            });
            return true;
        }

        if (pathname === '/api/dev/reload-overlays' && (req.method === 'POST' || req.method === 'GET')) {
            let key = url.searchParams.get('key') || '';
            if (req.method === 'POST') {
                try {
                    const body = JSON.parse(await readRequestBody(req) || '{}');
                    if (typeof body.key === 'string') key = body.key;
                } catch {}
            }
            const cleanKey = String(key || '').trim().slice(0, 100);
            broadcastToOverlays('dev-overlay-reload', { key: cleanKey, at: Date.now() });
            const ws = getWsSummary();
            sendJson(res, {
                ok: true,
                target: cleanKey || 'all',
                overlaySourceCount: ws.overlaySourceCount,
                totalClients: ws.total
            });
            return true;
        }

        if (pathname === '/api/update/info' && req.method === 'GET') {
            try {
                sendJson(res, await getUpdateInfo());
            } catch (err) {
                sendError(res, err, 500);
            }
            return true;
        }

        if (pathname === '/api/update/check' && req.method === 'GET') {
            try {
                const mode = url.searchParams.get('mode') === 'nightly' ? 'nightly' : 'release';
                const update = await getUpdateStatus(mode);
                sendJson(res, update);
            } catch (err) {
                sendError(res, err, 502);
            }
            return true;
        }

        if (pathname === '/api/update/apply' && req.method === 'POST') {
            try {
                const body = JSON.parse(await readRequestBody(req) || '{}');
                const result = await applyUpdate(body.mode === 'nightly' ? 'nightly' : 'release');
                sendJson(res, result);
            } catch (err) {
                sendError(res, err, 409);
            }
            return true;
        }

        return false;
    };
}

module.exports = {
    createSystemRoutes
};
