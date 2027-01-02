'use strict';

const { readRequestBody, sendJson, sendText, sendError } = require('./helpers');

function createSubathonRoutes({ subathonService }) {
    async function readOptionalJson(req) {
        if (req.method !== 'POST' && req.method !== 'PUT') return {};
        const body = await readRequestBody(req);
        if (!body || !body.trim()) return {};
        return JSON.parse(body);
    }

    return async function handleSubathonRoutes(req, res, pathname) {
        if (!pathname.startsWith('/api/subathon')) {
            return false;
        }

        // Strict modular gate: when subathon_enabled is false, all subathon endpoints return 404.
        if (!subathonService.isModuleEnabled()) {
            sendJson(res, { ok: false, error: 'Subathon module is disabled in System Configuration', isModuleEnabled: false }, 404);
            return true;
        }

        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

        if (pathname === '/api/subathon' && req.method === 'GET') {
            sendJson(res, {
                ok: true,
                config: subathonService.getConfigSnapshot(),
                state: subathonService.getStateSnapshot(),
                rulesSummary: subathonService.getRuleSummary(),
                dynamicRules: subathonService.getDynamicRules({
                    mode: urlObj.searchParams.get('mode') || 'auto',
                    timerSlot: urlObj.searchParams.get('timer') || 'primary'
                })
            });
            return true;
        }

        if (pathname === '/api/subathon' && (req.method === 'PUT' || req.method === 'POST')) {
            try {
                const payload = await readOptionalJson(req);
                const config = subathonService.updateConfig(payload);
                sendJson(res, {
                    ok: true,
                    config,
                    rulesSummary: subathonService.getRuleSummary(),
                    dynamicRules: subathonService.getDynamicRules()
                });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/rules' && req.method === 'GET') {
            const mode = urlObj.searchParams.get('mode') || 'auto';
            const timerSlot = urlObj.searchParams.get('timer') || 'primary';
            sendJson(res, {
                ok: true,
                rules: subathonService.getRuleSummary(),
                dynamicRules: subathonService.getDynamicRules({ mode, timerSlot })
            });
            return true;
        }

        if (pathname === '/api/subathon/mode' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await readOptionalJson(req);
                const mode = body.mode || urlObj.searchParams.get('mode') || 'toggle';
                const config = subathonService.setMode(mode);
                sendJson(res, { ok: true, mode: config.mode, config });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/decay/stage' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const body = await readOptionalJson(req);
                const timerSlot = body.timer || urlObj.searchParams.get('timer') || 'primary';
                const rawStage = body.stage !== undefined ? body.stage : urlObj.searchParams.get('stage');
                const decay = subathonService.setDecayStage(timerSlot, rawStage);
                sendJson(res, { ok: true, timer: timerSlot, decay });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/toggle' && (req.method === 'POST' || req.method === 'GET')) {
            const current = subathonService.getConfigSnapshot();
            const queryMode = urlObj.searchParams.get('mode') || urlObj.searchParams.get('action');
            let nextState;
            if (queryMode === 'on' || queryMode === 'true') nextState = true;
            else if (queryMode === 'off' || queryMode === 'false') nextState = false;
            else nextState = !current.enabled;

            const config = subathonService.updateConfig({ enabled: nextState });
            sendJson(res, { ok: true, enabled: config.enabled });
            return true;
        }

        if ((pathname === '/api/subathon/multiplier' || pathname === '/api/subathon/boost') && (req.method === 'POST' || req.method === 'GET')) {
            try {
                let factor = parseFloat(urlObj.searchParams.get('factor') || urlObj.searchParams.get('multiplier') || '2');
                let minutes = parseInt(urlObj.searchParams.get('minutes') || urlObj.searchParams.get('duration') || '60', 10);

                if (req.method === 'POST') {
                    const parsed = await readOptionalJson(req);
                    if (parsed.factor !== undefined) factor = parseFloat(parsed.factor);
                    if (parsed.minutes !== undefined) minutes = parseInt(parsed.minutes, 10);
                }

                const mult = subathonService.setMultiplier(factor, minutes);
                sendJson(res, { ok: true, multiplier: mult, rulesSummary: subathonService.getRuleSummary() });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if ((pathname === '/api/subathon/clear_multiplier' || pathname === '/api/subathon/clear_boost') && (req.method === 'POST' || req.method === 'GET')) {
            const mult = subathonService.clearMultiplier();
            sendJson(res, { ok: true, multiplier: mult, rulesSummary: subathonService.getRuleSummary() });
            return true;
        }

        if (pathname === '/api/subathon/undo' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const result = subathonService.undoLast();
                sendJson(res, result);
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/reset_stats' && (req.method === 'POST' || req.method === 'GET')) {
            const state = subathonService.resetStats();
            sendJson(res, { ok: true, state });
            return true;
        }

        if (pathname === '/api/subathon/test' && req.method === 'POST') {
            try {
                const payload = await readOptionalJson(req);
                const result = subathonService.processEvent(payload);
                sendJson(res, { ok: true, result });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/simulate' && req.method === 'POST') {
            try {
                const payload = await readOptionalJson(req);
                const simulation = subathonService.simulateEvent(payload.event || payload, {
                    mode: payload.mode || null,
                    timerSlot: payload.timerSlot || 'all'
                });
                sendJson(res, { ok: true, simulation });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        // --- Subathon Poll Endpoints ---
        if (pathname === '/api/subathon/poll' && req.method === 'GET') {
            const st = subathonService.getStateSnapshot();
            sendJson(res, {
                ok: true,
                poll: subathonService.getPollSnapshot(),
                widget: subathonService.getPollWidgetSnapshot(),
                ledger: st.pollLedger || [],
                unassignedInbox: st.unassignedInbox || [],
                presets: subathonService.getConfigSnapshot().pollPresets || []
            });
            return true;
        }

        if (pathname === '/api/subathon/poll' && (req.method === 'PUT' || req.method === 'POST')) {
            try {
                const payload = await readOptionalJson(req);
                const poll = subathonService.updatePoll(payload);
                sendJson(res, { ok: true, poll, widget: subathonService.getPollWidgetSnapshot() });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/open' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const payload = await readOptionalJson(req);
                const switchMode = payload.switchMode ?? (urlObj.searchParams.get('switchMode') !== '0');
                const poll = subathonService.openPoll(payload);
                if (switchMode) subathonService.setMode('poll');
                sendJson(res, { ok: true, poll, mode: subathonService.getConfigSnapshot().mode });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/close' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const poll = subathonService.closePoll();
                sendJson(res, { ok: true, poll });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/reset' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const poll = subathonService.resetPoll();
                sendJson(res, { ok: true, poll });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/vote' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const payload = await readOptionalJson(req);
                const optionId = payload.optionId || urlObj.searchParams.get('optionId');
                const votes = Number(payload.votes ?? urlObj.searchParams.get('votes') ?? 1);
                const amount = Number(payload.amount ?? urlObj.searchParams.get('amount') ?? 0);
                const bits = Number(payload.bits ?? urlObj.searchParams.get('bits') ?? 0);
                const user = payload.user || urlObj.searchParams.get('user') || 'Operator';
                const resVote = subathonService.castPollVote({ optionId, votes, amount, bits, user, type: 'manual' });
                sendJson(res, resVote);
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/undo' && (req.method === 'POST' || req.method === 'GET')) {
            try {
                const payload = await readOptionalJson(req);
                const entryId = payload.entryId || urlObj.searchParams.get('entryId') || null;
                const result = subathonService.undoPollVote(entryId);
                sendJson(res, result);
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/assign' && req.method === 'POST') {
            try {
                const payload = await readOptionalJson(req);
                const result = subathonService.assignUnassigned(payload.inboxId, payload.optionId, { votes: payload.votes });
                sendJson(res, result);
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/assign-timer' && req.method === 'POST') {
            try {
                const payload = await readOptionalJson(req);
                const result = subathonService.routeUnassignedToTimer(payload.inboxId, payload.timerSlot || 'primary');
                sendJson(res, { ok: true, result });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/dismiss' && req.method === 'POST') {
            try {
                const payload = await readOptionalJson(req);
                const result = subathonService.dismissUnassigned(payload.inboxId);
                sendJson(res, result);
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname === '/api/subathon/poll/presets' && req.method === 'POST') {
            try {
                const payload = await readOptionalJson(req);
                const preset = subathonService.savePollPreset(payload);
                sendJson(res, { ok: true, preset, presets: subathonService.getConfigSnapshot().pollPresets });
            } catch (err) {
                sendError(res, err, 400);
            }
            return true;
        }

        if (pathname.startsWith('/api/subathon/poll/presets/') && req.method === 'DELETE') {
            const id = decodeURIComponent(pathname.slice('/api/subathon/poll/presets/'.length));
            subathonService.deletePollPreset(id);
            sendJson(res, { ok: true, presets: subathonService.getConfigSnapshot().pollPresets });
            return true;
        }

        if (pathname === '/api/subathon/poll/history' && req.method === 'GET') {
            sendJson(res, { ok: true, history: subathonService.getStateSnapshot().pollHistory || [] });
            return true;
        }

        if (pathname === '/api/subathon/poll/history/export' && req.method === 'GET') {
            const format = (urlObj.searchParams.get('format') || 'json').toLowerCase();
            const historyId = urlObj.searchParams.get('id') || null;
            if (format === 'csv') {
                const csv = subathonService.exportPollHistoryCsv(historyId);
                if (csv === null) {
                    sendJson(res, { ok: false, error: 'Poll history entry not found' }, 404);
                    return true;
                }
                res.writeHead(200, {
                    'Content-Type': 'text/csv; charset=utf-8',
                    'Content-Disposition': `attachment; filename="subathon-poll-${historyId || 'history'}.csv"`
                });
                res.end(csv);
                return true;
            }
            const history = subathonService.getStateSnapshot().pollHistory || [];
            const data = historyId ? history.find(h => h.id === historyId) : history;
            if (historyId && !data) {
                sendJson(res, { ok: false, error: 'Poll history entry not found' }, 404);
                return true;
            }
            res.writeHead(200, {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="subathon-poll-${historyId || 'history'}.json"`
            });
            res.end(JSON.stringify(data, null, 2));
            return true;
        }

        if (pathname.startsWith('/api/subathon/field/') && req.method === 'GET') {
            const field = pathname.slice('/api/subathon/field/'.length).trim().toLowerCase();
            const cfg = subathonService.getConfigSnapshot();
            const state = subathonService.getStateSnapshot();
            const summary = subathonService.getRuleSummary();
            const poll = cfg.poll || {};
            const opts = Array.isArray(poll.options) ? poll.options : [];
            const totalVotes = opts.reduce((s, o) => s + (Number(o.votes) || 0), 0);
            const totalPollDollars = opts.reduce((s, o) => s + (Number(o.dollars) || 0), 0);
            const sortedOpts = [...opts].sort((a, b) => (b.votes || 0) - (a.votes || 0));
            const leader = sortedOpts[0] && sortedOpts[0].votes > 0 ? sortedOpts[0].title : 'None';

            const fieldMap = {
                status: cfg.isActive ? 'active' : 'disabled',
                enabled: String(cfg.enabled),
                mode: cfg.mode || 'timer',
                target_timer: cfg.targetTimerId,
                secondary_timer: cfg.timers?.secondary?.enabled ? (cfg.timers.secondary.targetTimerId || '') : '',
                multiplier: summary.multiplier || '1x',
                boost: String(summary.boostActive || summary.happyHourActive),
                boost_active: String(summary.boostActive || summary.happyHourActive),
                is_boost: String(summary.boostActive || summary.happyHourActive),
                happy_hour: String(summary.happyHourActive),
                decay_stage: summary.decayActive ? summary.decayStage.label : 'Off',
                decay_multiplier: summary.decayActive ? `${Math.round(summary.decayStage.multiplier * 100)}%` : '100%',
                total_added_seconds: String(state.totalTimeAddedSeconds),
                total_added: summary.formattedTotal || `${Math.round(state.totalTimeAddedSeconds / 60)}m`,
                subs_count: String(state.totalSubs),
                bits_total: String(state.totalBits),
                donations_total: `$${state.totalDonations.toFixed(2)}`,
                follows_total: String(state.totalFollows),
                raids_total: String(state.totalRaids),
                poll_status: poll.status || 'draft',
                poll_title: poll.title || '',
                poll_leader: leader,
                poll_total_votes: String(totalVotes),
                poll_total_dollars: `$${totalPollDollars.toFixed(2)}`,
                unassigned_count: String((state.unassignedInbox || []).length),
                summary: summary.summary
            };

            if (!(field in fieldMap)) {
                sendText(res, `Unknown subathon field: ${field}`, 404, 'text/plain');
                return true;
            }

            sendText(res, fieldMap[field], 200, 'text/plain');
            return true;
        }

        return false;
    };
}

module.exports = {
    createSubathonRoutes
};
