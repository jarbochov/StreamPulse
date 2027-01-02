'use strict';

const engine = require('../../shared/credit-suite-engine.cjs');
const { sendJson, sendError } = require('./helpers');

function createCreditCueRoutes({ service, parseJson, broadcastToOverlays = () => {} }) {
    const actions = new Set(['next', 'previous', 'take', 'restart', 'update', 'clear', 'pause', 'resume', 'record-start', 'record-stop', 'arm', 'disarm', 'toggle-arm']);
    const mediaActions = new Set(['play', 'pause', 'toggle', 'restart', 'stop', 'mute', 'unmute', 'toggle-mute', 'seek']);
    return async function handleCueRoutes(req, res, url, pathname) {
        const conversion = pathname.match(/^\/api\/credit-suite\/projects\/([^/]+)\/presentation-copy$/);
        if (conversion) {
            const id = decodeURIComponent(conversion[1]);
            const project = service.getProject(id);
            if (!project) { sendError(res, 'Credit project not found', 404); return true; }
            if (req.method === 'GET') sendJson(res, { ok: true, issues: engine.conversionIssues(project), cues: project.blocks.filter(block => block.enabled && block.type !== 'spacer').map(block => ({ id: block.id, name: block.title || block.id })) });
            else if (req.method === 'POST') {
                const body = await parseJson(req);
                const result = service.convertToPresentation(id, body.choices || {});
                sendJson(res, { ok: true, project: result, state: service.getState() }, 201);
            } else sendError(res, 'Use GET to preview or POST to create a Presentation Copy', 405);
            return true;
        }
        if (!pathname.startsWith('/api/credit-suite/cues')) return false;
        const path = pathname.slice('/api/credit-suite/cues'.length).replace(/^\//, '');
        if (path === 'layers' && req.method === 'GET') {
            sendJson(res, { ok: true, ...service.getGraphicLayers() });
            return true;
        }
        if (path === 'layers/program' && req.method === 'GET') {
            const program = service.getGraphicLayerProgram(url.searchParams.get('layer'));
            sendJson(res, { ok: true, ...(program || { project: null, outgoingProject: null, programRevision: 0 }) });
            return true;
        }
        if (path === 'layers/clear-all' && (req.method === 'GET' || req.method === 'POST')) {
            service.clearGraphicLayers();
            sendJson(res, { ok: true, ...service.getGraphicLayers() });
            return true;
        }
        if (path === 'clear-all' && (req.method === 'GET' || req.method === 'POST')) {
            const body = await parseJson(req);
            const requireLive = url.searchParams.get('requireLive') === '1' || body.requireLive === true;
            const projectId = url.searchParams.get('project') || body.projectId;
            if (requireLive && !projectId) { sendError(res, 'A project is required for guarded controls.', 400); return true; }
            sendJson(res, { ok: true, transport: service.clearCueOutput({ requireLiveProjectId: requireLive ? projectId : '' }) });
            return true;
        }
        const layerAction = path.match(/^layers\/(take|clear|placement|next|previous|pause|resume|restart|update|build-next|build-previous)$/);
        if (layerAction && (req.method === 'GET' || req.method === 'POST')) {
            const body = await parseJson(req);
            const result = service.controlGraphicLayer(layerAction[1], {
                layer: url.searchParams.get('layer') || body.layer,
                projectId: url.searchParams.get('project') || body.projectId,
                cueId: url.searchParams.get('cue') || body.cueId,
                placement: url.searchParams.get('placement') || body.placement,
                background: url.searchParams.get('background') || body.background,
                includeBed: url.searchParams.get('includeBed') ?? body.includeBed
            });
            sendJson(res, { ok: true, ...result });
            return true;
        }
        if (path === 'program' && req.method === 'GET') {
            const program = service.getCueProgram();
            const requested = url.searchParams.get('project');
            sendJson(res, { ok: true, ...(program && (!requested || program.project.id === requested) ? program : { project: null, outgoingProject: null, programRevision: 0 }) });
            return true;
        }
        if (path === 'media-ended' && req.method === 'POST') {
            const body = await parseJson(req);
            sendJson(res, { ok: true, transport: service.completeCueMedia(body) });
            return true;
        }
        if (path === 'media' && (req.method === 'GET' || req.method === 'POST')) {
            const body = await parseJson(req);
            let mediaAction = String(url.searchParams.get('action') || body.action || '').toLowerCase();
            if (mediaAction === 'toggle_mute') mediaAction = 'toggle-mute';
            if (!mediaActions.has(mediaAction)) {
                sendError(res, `action must be one of: ${[...mediaActions].join(', ')}`, 400);
                return true;
            }
            const transport = service.getTransportSnapshot();
            if (!transport.cueId || !transport.projectId) {
                sendError(res, 'No presentation slide is currently live.', 409);
                return true;
            }
            const rawElement = String(url.searchParams.get('element') || body.element || 'all');
            const element = rawElement.startsWith('native:') ? rawElement.slice(7) : rawElement;
            const rawTime = url.searchParams.get('timeSec') ?? url.searchParams.get('t') ?? body.timeSec ?? body.t;
            const timeSec = rawTime !== undefined && rawTime !== null && rawTime !== '' ? Number(rawTime) : null;
            if (mediaAction === 'seek' && !Number.isFinite(timeSec)) {
                sendError(res, 'timeSec is required for seek.', 400);
                return true;
            }
            broadcastToOverlays('custom-overlay-video', {
                id: `${transport.projectId}-${transport.cueId}`,
                action: mediaAction,
                element: element || 'all',
                timeSec
            });
            sendJson(res, { ok: true, action: mediaAction, element: element || 'all', timeSec, cueId: transport.cueId });
            return true;
        }
        if ((path === 'status' || path === '') && req.method === 'GET') {
            sendJson(res, { ok: true, transport: service.getTransportSnapshot() });
            return true;
        }
        if (path === 'actions/test' && req.method === 'POST') {
            const body = await parseJson(req);
            const actionDef = body.action && typeof body.action === 'object' ? body.action : body;
            const result = await service.testPresentationAction(actionDef);
            sendJson(res, { ok: Boolean(result?.ok), result }, result?.ok ? 200 : 502);
            return true;
        }
        if (path === 'actions/logs' && req.method === 'GET') {
            sendJson(res, { ok: true, logs: service.getPresentationActionLogs() });
            return true;
        }
        if (path === 'rehearsal' && req.method === 'GET') {
            sendJson(res, { ok: true, events: service.getCueRehearsal() });
            return true;
        }
        if (path === 'rehearsal/save' && req.method === 'POST') {
            const body = await parseJson(req);
            const project = service.getProject(body.projectId || service.getTransportSnapshot().projectId);
            if (!project || project.mode !== 'presentation') { sendError(res, 'Presentation project not found', 404); return true; }
            const events = service.getCueRehearsal();
            if (!events.length || service.getTransportSnapshot().recording) {
                sendError(res, 'Finish a rehearsal before saving its timing take', 409); return true;
            }
            const saved = service.upsertProject({ ...project, presentation: { ...project.presentation, useRecordedTake: true, recordedTake: events } });
            sendJson(res, { ok: true, project: saved, state: service.getState() });
            return true;
        }
        const action = path === 'builds/next' ? 'build-next' : path === 'builds/previous' ? 'build-previous' : path;
        if ((actions.has(action) || action === 'build-next' || action === 'build-previous') && (req.method === 'GET' || req.method === 'POST')) {
            const body = await parseJson(req);
            const requireLive = url.searchParams.get('requireLive') === '1' || body.requireLive === true;
            const projectId = url.searchParams.get('project') || body.projectId;
            if (requireLive && !projectId) { sendError(res, 'A project is required for guarded controls.', 400); return true; }
            const transport = service.controlCue(action, {
                projectId,
                cueId: url.searchParams.get('cue') || body.cueId || body.cue,
                requireLive
            });
            sendJson(res, { ok: true, action, transport });
            return true;
        }
        sendError(res, 'Unknown presentation endpoint or unsupported method', 404);
        return true;
    };
}

module.exports = { createCreditCueRoutes };
