'use strict';

const crypto = require('crypto');

const COOKIE_NAME = 'sp_admin_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days
const SESSION_CONTEXT = 'streampulse-admin-session-v1';

function normalizeRemoteIp(rawIp) {
    let ip = String(rawIp || '').trim();
    if (!ip) return '';
    if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
    const zoneIdx = ip.indexOf('%');
    if (zoneIdx >= 0) ip = ip.slice(0, zoneIdx);
    if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) {
        ip = ip.slice(7);
    }
    return ip.toLowerCase();
}

function isLoopbackIp(rawIp) {
    const ip = normalizeRemoteIp(rawIp);
    return ip === '127.0.0.1' || ip === '::1';
}

function isPrivateLanIp(rawIp) {
    const ip = normalizeRemoteIp(rawIp);
    if (!ip) return false;
    const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (v4) {
        const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
        if (octets.some(o => o < 0 || o > 255)) return false;
        const [a, b] = octets;
        if (a === 10) return true; // 10.0.0.0/8
        if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (Docker bridge / LAN)
        if (a === 192 && b === 168) return true; // 192.168.0.0/16
        return false;
    }
    // IPv6 Unique Local Address fc00::/7 (fc00:: - fdff::)
    if (ip.includes(':') && (ip.startsWith('fc') || ip.startsWith('fd'))) {
        return true;
    }
    return false;
}

function hasForwardedHeaders(req) {
    const headers = req?.headers || {};
    return Boolean(
        headers['x-forwarded-for']
        || headers.forwarded
        || headers['x-real-ip']
        || headers['cf-connecting-ip']
    );
}

function isStrictLoopbackRequest(req) {
    if (!req) return false;
    if (hasForwardedHeaders(req)) return false;
    return isLoopbackIp(req.socket?.remoteAddress || req.connection?.remoteAddress || '');
}

function normalizeSecurityConfig(rawConfig = {}, env = process.env) {
    const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
    const sec = cfg.security && typeof cfg.security === 'object' ? cfg.security : {};
    const envToken = String(env?.STREAMPULSE_ADMIN_TOKEN || '').trim();
    const configToken = String(sec.admin_token ?? cfg.admin_token ?? '').trim();
    const adminToken = envToken || configToken;
    const allowLanRaw = sec.allow_private_lan_obs_control !== undefined
        ? sec.allow_private_lan_obs_control
        : cfg.allow_private_lan_obs_control;
    return {
        admin_token: adminToken,
        allow_private_lan_obs_control: allowLanRaw === true,
        envManaged: Boolean(envToken)
    };
}

function timingSafeEqualStr(a, b) {
    const sa = String(a || '');
    const sb = String(b || '');
    if (!sa || !sb) return false;
    const ba = Buffer.from(sa, 'utf8');
    const bb = Buffer.from(sb, 'utf8');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
}

function deriveSessionToken(adminToken) {
    const secret = String(adminToken || '').trim();
    if (!secret) return '';
    return crypto.createHmac('sha256', secret).update(SESSION_CONTEXT).digest('hex');
}

function parseCookies(cookieHeader) {
    const out = {};
    const raw = String(cookieHeader || '');
    if (!raw) return out;
    for (const part of raw.split(';')) {
        const eq = part.indexOf('=');
        if (eq <= 0) continue;
        const key = part.slice(0, eq).trim();
        const val = part.slice(eq + 1).trim();
        if (key && !(key in out)) {
            try { out[key] = decodeURIComponent(val); } catch { out[key] = val; }
        }
    }
    return out;
}

function extractBearerToken(req) {
    const headers = req?.headers || {};
    const auth = String(headers.authorization || '').trim();
    if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, '').trim();
    if (headers['x-streampulse-admin-token']) return String(headers['x-streampulse-admin-token']).trim();
    return '';
}

function getAdminAuthMethod(req, config = {}, env = process.env) {
    const sec = normalizeSecurityConfig(config, env);
    if (sec.admin_token) {
        const bearer = extractBearerToken(req);
        if (bearer && timingSafeEqualStr(bearer, sec.admin_token)) {
            return 'token';
        }
        const cookies = parseCookies(req?.headers?.cookie);
        const sessionVal = cookies[COOKIE_NAME];
        if (sessionVal && timingSafeEqualStr(sessionVal, deriveSessionToken(sec.admin_token))) {
            return 'cookie';
        }
    }
    if (isStrictLoopbackRequest(req)) {
        return 'loopback';
    }
    if (sec.allow_private_lan_obs_control && !hasForwardedHeaders(req)) {
        const peer = req?.socket?.remoteAddress || req?.connection?.remoteAddress || '';
        if (isPrivateLanIp(peer)) return 'private-lan';
    }
    return 'none';
}

function isAuthorizedAdminRequest(req, config = {}, env = process.env) {
    const method = getAdminAuthMethod(req, config, env);
    return method === 'loopback' || method === 'token' || method === 'cookie';
}

function isAuthorizedObsControlRequest(req, config = {}, env = process.env) {
    const method = getAdminAuthMethod(req, config, env);
    return method === 'loopback' || method === 'token' || method === 'cookie' || method === 'private-lan';
}

function isHttpsRequest(req) {
    if (req?.socket?.encrypted) return true;
    const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    return proto === 'https';
}

function buildSessionCookie(req, adminToken, { clear = false } = {}) {
    const secure = isHttpsRequest(req) ? '; Secure' : '';
    if (clear) {
        return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=0`;
    }
    const val = deriveSessionToken(adminToken);
    return `${COOKIE_NAME}=${val}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=${SESSION_MAX_AGE_SEC}`;
}

module.exports = {
    COOKIE_NAME,
    normalizeRemoteIp,
    isLoopbackIp,
    isPrivateLanIp,
    hasForwardedHeaders,
    isStrictLoopbackRequest,
    normalizeSecurityConfig,
    timingSafeEqualStr,
    deriveSessionToken,
    parseCookies,
    extractBearerToken,
    getAdminAuthMethod,
    isAuthorizedAdminRequest,
    isAuthorizedObsControlRequest,
    buildSessionCookie
};
