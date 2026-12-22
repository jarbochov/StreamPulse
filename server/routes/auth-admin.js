'use strict';

const { readRequestBody, sendJson, sendError } = require('./helpers');
const {
    normalizeSecurityConfig,
    timingSafeEqualStr,
    getAdminAuthMethod,
    isAuthorizedAdminRequest,
    isAuthorizedObsControlRequest,
    buildSessionCookie,
    normalizeRemoteIp
} = require('../services/admin-auth');

const MAX_FAILED_ATTEMPTS = 10;
const FAILURE_WINDOW_MS = 60 * 1000;

function createAdminAuthRoutes({ getConfig = () => ({}) } = {}) {
    const failedAttempts = new Map();

    function checkRateLimit(ip) {
        const now = Date.now();
        const entry = failedAttempts.get(ip);
        if (!entry || now - entry.windowStart > FAILURE_WINDOW_MS) {
            return true;
        }
        return entry.count < MAX_FAILED_ATTEMPTS;
    }

    function recordFailure(ip) {
        const now = Date.now();
        const entry = failedAttempts.get(ip);
        if (!entry || now - entry.windowStart > FAILURE_WINDOW_MS) {
            failedAttempts.set(ip, { count: 1, windowStart: now });
        } else {
            entry.count += 1;
        }
        if (failedAttempts.size > 500) {
            for (const [k, v] of failedAttempts) {
                if (now - v.windowStart > FAILURE_WINDOW_MS) failedAttempts.delete(k);
            }
        }
    }

    function clearFailures(ip) {
        failedAttempts.delete(ip);
    }

    return async function handleAdminAuthRoutes(req, res, pathname) {
        if (!pathname.startsWith('/api/auth/admin')) return false;

        if (pathname === '/api/auth/admin/status' && req.method === 'GET') {
            const cfg = getConfig();
            const sec = normalizeSecurityConfig(cfg);
            const method = getAdminAuthMethod(req, cfg);
            sendJson(res, {
                configured: Boolean(sec.admin_token),
                envManaged: sec.envManaged,
                allowPrivateLanObsControl: sec.allow_private_lan_obs_control,
                authorized: isAuthorizedAdminRequest(req, cfg),
                obsAuthorized: isAuthorizedObsControlRequest(req, cfg),
                method
            });
            return true;
        }

        if ((pathname === '/api/auth/admin/logout' && req.method === 'POST') || (pathname === '/api/auth/admin' && req.method === 'DELETE')) {
            res.setHeader('Set-Cookie', buildSessionCookie(req, '', { clear: true }));
            sendJson(res, { ok: true });
            return true;
        }

        if (pathname === '/api/auth/admin' && req.method === 'POST') {
            const cfg = getConfig();
            const sec = normalizeSecurityConfig(cfg);
            if (!sec.admin_token) {
                sendError(res, 'Admin token authentication is not configured. Set security.admin_token in config.json (or STREAMPULSE_ADMIN_TOKEN) first.', 400);
                return true;
            }
            const peerKey = normalizeRemoteIp(req.headers['x-forwarded-for']?.split(',')[0] || req.socket?.remoteAddress || 'unknown');
            if (!checkRateLimit(peerKey)) {
                sendError(res, 'Too many failed admin token attempts. Please wait a minute and try again.', 429);
                return true;
            }
            try {
                const raw = await readRequestBody(req, 8 * 1024);
                const body = raw ? JSON.parse(raw) : {};
                const candidate = String(body.token || '').trim();
                if (!candidate || !timingSafeEqualStr(candidate, sec.admin_token)) {
                    recordFailure(peerKey);
                    sendError(res, 'Invalid admin token.', 401);
                    return true;
                }
                clearFailures(peerKey);
                res.setHeader('Set-Cookie', buildSessionCookie(req, sec.admin_token));
                sendJson(res, {
                    ok: true,
                    authorized: true,
                    obsAuthorized: true,
                    method: 'cookie'
                });
            } catch (err) {
                sendError(res, err?.message || 'Invalid login payload', 400);
            }
            return true;
        }

        return false;
    };
}

module.exports = {
    createAdminAuthRoutes
};
