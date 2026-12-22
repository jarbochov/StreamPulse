'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
    COOKIE_NAME,
    normalizeRemoteIp,
    isLoopbackIp,
    isPrivateLanIp,
    isStrictLoopbackRequest,
    normalizeSecurityConfig,
    deriveSessionToken,
    isAuthorizedAdminRequest,
    isAuthorizedObsControlRequest,
    buildSessionCookie
} = require('../server/services/admin-auth');
const { createAdminAuthRoutes } = require('../server/routes/auth-admin');

function mockReq({ ip = '127.0.0.1', headers = {}, encrypted = false } = {}) {
    return {
        socket: { remoteAddress: ip, encrypted },
        headers
    };
}

test('admin-auth IP normalization and default loopback-only behavior', () => {
    assert.equal(normalizeRemoteIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeRemoteIp('::ffff:172.18.0.1'), '172.18.0.1');
    assert.equal(isLoopbackIp('127.0.0.1'), true);
    assert.equal(isLoopbackIp('::1'), true);
    assert.equal(isLoopbackIp('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackIp('192.168.1.4'), false);

    assert.equal(isPrivateLanIp('10.0.0.5'), true);
    assert.equal(isPrivateLanIp('172.16.0.1'), true);
    assert.equal(isPrivateLanIp('::ffff:172.31.255.1'), true);
    assert.equal(isPrivateLanIp('172.32.0.1'), false);
    assert.equal(isPrivateLanIp('192.168.1.4'), true);
    assert.equal(isPrivateLanIp('fd12:3456::1'), true);
    assert.equal(isPrivateLanIp('8.8.8.8'), false);

    // Default empty config: only unforwarded loopback is authorized
    const emptyCfg = {};
    assert.equal(isStrictLoopbackRequest(mockReq({ ip: '127.0.0.1' })), true);
    assert.equal(isAuthorizedAdminRequest(mockReq({ ip: '127.0.0.1' }), emptyCfg, {}), true);
    assert.equal(isAuthorizedObsControlRequest(mockReq({ ip: '::ffff:127.0.0.1' }), emptyCfg, {}), true);

    // Forwarded loopback (reverse proxy on localhost) MUST NOT pass loopback check
    assert.equal(isStrictLoopbackRequest(mockReq({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '203.0.113.5' } })), false);
    assert.equal(isAuthorizedObsControlRequest(mockReq({ ip: '127.0.0.1', headers: { 'x-forwarded-for': '203.0.113.5' } }), emptyCfg, {}), false);

    // Docker bridge and LAN IPs are blocked by default
    assert.equal(isAuthorizedObsControlRequest(mockReq({ ip: '::ffff:172.18.0.1' }), emptyCfg, {}), false);
    assert.equal(isAuthorizedObsControlRequest(mockReq({ ip: '192.168.1.50' }), emptyCfg, {}), false);
});

test('admin-auth Bearer token, header token, cookie auth, and env fallback', () => {
    const cfg = { security: { admin_token: 'super-secret-marathon-token' } };
    const env = {};
    const remoteForwarded = { ip: '::ffff:172.18.0.1', headers: { 'x-forwarded-for': '192.168.1.10', 'x-forwarded-proto': 'https' } };

    // Rejected without token
    assert.equal(isAuthorizedAdminRequest(mockReq(remoteForwarded), cfg, env), false);
    assert.equal(isAuthorizedObsControlRequest(mockReq(remoteForwarded), cfg, env), false);

    // Rejected with wrong token
    assert.equal(isAuthorizedAdminRequest(mockReq({ ...remoteForwarded, headers: { ...remoteForwarded.headers, authorization: 'Bearer wrong' } }), cfg, env), false);

    // Authorized with valid Bearer token
    assert.equal(isAuthorizedAdminRequest(mockReq({ ...remoteForwarded, headers: { ...remoteForwarded.headers, authorization: 'Bearer super-secret-marathon-token' } }), cfg, env), true);
    assert.equal(isAuthorizedObsControlRequest(mockReq({ ...remoteForwarded, headers: { ...remoteForwarded.headers, 'x-streampulse-admin-token': 'super-secret-marathon-token' } }), cfg, env), true);

    // Authorized with derived HttpOnly session cookie
    const sessionVal = deriveSessionToken('super-secret-marathon-token');
    assert.notEqual(sessionVal, 'super-secret-marathon-token');
    const cookieReq = mockReq({ ...remoteForwarded, headers: { ...remoteForwarded.headers, cookie: `${COOKIE_NAME}=${sessionVal}` } });
    assert.equal(isAuthorizedAdminRequest(cookieReq, cfg, env), true);
    assert.equal(isAuthorizedObsControlRequest(cookieReq, cfg, env), true);

    // Changing admin_token immediately invalidates old session cookie
    const rotatedCfg = { security: { admin_token: 'new-rotated-token' } };
    assert.equal(isAuthorizedAdminRequest(cookieReq, rotatedCfg, env), false);

    // Cookie attributes: HttpOnly; SameSite=Strict (+ Secure only on HTTPS)
    const httpsCookie = buildSessionCookie(mockReq({ headers: { 'x-forwarded-proto': 'https' } }), 'super-secret-marathon-token');
    assert.ok(httpsCookie.includes('HttpOnly') && httpsCookie.includes('SameSite=Strict') && httpsCookie.includes('Secure'));
    const httpCookie = buildSessionCookie(mockReq({ ip: '192.168.1.4' }), 'super-secret-marathon-token');
    assert.ok(httpCookie.includes('HttpOnly') && httpCookie.includes('SameSite=Strict') && !httpCookie.includes('Secure'));

    // Env var fallback takes precedence and top-level config keys work
    assert.equal(normalizeSecurityConfig({ admin_token: 'top-secret', allow_private_lan_obs_control: true }, {}).admin_token, 'top-secret');
    assert.equal(normalizeSecurityConfig({}, { STREAMPULSE_ADMIN_TOKEN: 'env-secret' }).admin_token, 'env-secret');
});

test('allow_private_lan_obs_control permits direct unforwarded RFC1918 LAN for OBS only, rejects forwarded & public IPs', () => {
    const cfg = { security: { admin_token: 'tok', allow_private_lan_obs_control: true } };
    const env = {};

    // Direct Docker bridge / LAN IP without forwarded headers -> OBS allowed, strict admin (restart/files) still requires token
    const dockerDirect = mockReq({ ip: '::ffff:172.18.0.1' });
    assert.equal(isAuthorizedObsControlRequest(dockerDirect, cfg, env), true);
    assert.equal(isAuthorizedAdminRequest(dockerDirect, cfg, env), false);

    const lanDirect = mockReq({ ip: '192.168.1.42' });
    assert.equal(isAuthorizedObsControlRequest(lanDirect, cfg, env), true);
    assert.equal(isAuthorizedAdminRequest(lanDirect, cfg, env), false);

    // Forwarded reverse-proxy request -> REJECTED without token even when allow_private_lan_obs_control is true
    const proxied = mockReq({ ip: '::ffff:172.18.0.1', headers: { 'x-forwarded-for': '192.168.1.42' } });
    assert.equal(isAuthorizedObsControlRequest(proxied, cfg, env), false);

    const forwardedHdr = mockReq({ ip: '192.168.1.42', headers: { forwarded: 'for=192.168.1.42;proto=https' } });
    assert.equal(isAuthorizedObsControlRequest(forwardedHdr, cfg, env), false);

    // Public IP -> REJECTED without token
    assert.equal(isAuthorizedObsControlRequest(mockReq({ ip: '203.0.113.10' }), cfg, env), false);
});

test('POST /api/auth/admin login, status, cookie persistence, and logout end-to-end', async () => {
    const cfg = { security: { admin_token: 'marathon-admin-2026', allow_private_lan_obs_control: false } };
    const handleAdminAuth = createAdminAuthRoutes({ getConfig: () => cfg });

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        // Simulate reverse-proxied request so loopback alone does not authorize
        if (await handleAdminAuth(req, res, url.pathname)) return;
        if (url.pathname === '/api/test-obs-action' && req.method === 'POST') {
            if (!isAuthorizedObsControlRequest(req, cfg)) {
                res.writeHead(403, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Admin token required', code: 'ADMIN_AUTH_REQUIRED' }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            return;
        }
        res.writeHead(404);
        res.end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const proxyHeaders = { 'X-Forwarded-For': '192.168.1.25', 'X-Forwarded-Proto': 'https' };

    try {
        // 1. Unauthorized forwarded request is blocked with 403 ADMIN_AUTH_REQUIRED
        const blocked = await fetch(`${base}/api/test-obs-action`, { method: 'POST', headers: proxyHeaders });
        assert.equal(blocked.status, 403);
        assert.equal((await blocked.json()).code, 'ADMIN_AUTH_REQUIRED');

        // 2. Wrong token rejected with 401
        const badLogin = await fetch(`${base}/api/auth/admin`, {
            method: 'POST',
            headers: { ...proxyHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: 'wrong-pass' })
        });
        assert.equal(badLogin.status, 401);

        // 3. Valid token returns 200 and sets HttpOnly; SameSite=Strict; Secure cookie
        const goodLogin = await fetch(`${base}/api/auth/admin`, {
            method: 'POST',
            headers: { ...proxyHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: 'marathon-admin-2026' })
        });
        assert.equal(goodLogin.status, 200);
        const setCookie = goodLogin.headers.get('set-cookie') || '';
        assert.ok(setCookie.startsWith(`${COOKIE_NAME}=`), `unexpected set-cookie: ${setCookie}`);
        assert.ok(setCookie.includes('HttpOnly') && setCookie.includes('SameSite=Strict') && setCookie.includes('Secure'));
        const cookiePair = setCookie.split(';')[0];

        // 4. Status and guarded OBS endpoint succeed with the cookie
        const stRes = await fetch(`${base}/api/auth/admin/status`, { headers: { ...proxyHeaders, Cookie: cookiePair } });
        const st = await stRes.json();
        assert.equal(st.authorized, true);
        assert.equal(st.obsAuthorized, true);
        assert.equal(st.method, 'cookie');

        const allowed = await fetch(`${base}/api/test-obs-action`, {
            method: 'POST',
            headers: { ...proxyHeaders, Cookie: cookiePair }
        });
        assert.equal(allowed.status, 200);

        // 5. Logout clears cookie
        const logoutRes = await fetch(`${base}/api/auth/admin/logout`, { method: 'POST', headers: proxyHeaders });
        assert.equal(logoutRes.status, 200);
        assert.ok((logoutRes.headers.get('set-cookie') || '').includes('Max-Age=0'));
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});
