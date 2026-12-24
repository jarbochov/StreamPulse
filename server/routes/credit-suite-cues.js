'use strict';

const engine = require('../../shared/credit-suite-engine.cjs');
const { sendJson, sendError } = require('./helpers');

function createCreditCueRoutes({ service, parseJson }) {
    const actions = new Set(['next', 'previous', 'take', 'restart', 'update', 'clear', 'pause', 'resume', 'record-start', 'record-stop']);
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
        if (path === 'program' && req.method === 'GET') {
            const program = service.getCueProgram();
            const requested = url.searchParams.get('project');
            sendJson(res, { ok: true, ...(program && (!requested || program.project.id === requested) ? program : { project: null, outgoingProject: null, programRevision: 0 }) });
            return true;
        }
        if ((path === 'status' || path === '') && req.method === 'GET') {
            sendJson(res, { ok: true, transport: service.getTransportSnapshot() });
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
            const transport = service.controlCue(action, {
                projectId: url.searchParams.get('project') || body.projectId,
                cueId: url.searchParams.get('cue') || body.cueId || body.cue
            });
            sendJson(res, { ok: true, action, transport });
            return true;
        }
        sendError(res, 'Unknown presentation endpoint or unsupported method', 404);
        return true;
    };
}

module.exports = { createCreditCueRoutes };
