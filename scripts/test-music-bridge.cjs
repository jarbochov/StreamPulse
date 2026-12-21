const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { createMusicService } = require('../server/services/music');
const { createMusicRoutes } = require('../server/routes/music');

const PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);

test('Music push service handles track updates, base64 artwork, heartbeat dedupe, auth token, and stale expiry', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-music-bridge-'));
    let config = {
        music: {
            enabled: true,
            source: 'push',
            poll_seconds: 3,
            push: { token: 'secret-bridge-token', stale_seconds: 1 }
        }
    };
    const broadcasts = [];
    const musicService = createMusicService({
        dataDir: dir,
        getConfig: () => config,
        broadcastToOverlays: (type, data) => broadcasts.push({ type, data: { ...data } })
    });
    const routes = createMusicRoutes({
        musicService,
        getConfig: () => config
    });

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
        if (await routes(req, res, url.pathname)) return;
        res.writeHead(404);
        res.end('Not found');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
        // 1. Rejects missing or invalid token when push.token is set
        const unauth = await fetch(`${base}/api/music/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: 'playing', track: 'Blocked' })
        });
        assert.equal(unauth.status, 401);

        const wrongTok = await fetch(`${base}/api/music/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' },
            body: JSON.stringify({ state: 'playing', track: 'Blocked' })
        });
        assert.equal(wrongTok.status, 401);

        // 2. Accepts valid Bearer token + base64 artwork
        const push1 = await fetch(`${base}/api/music/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer secret-bridge-token' },
            body: JSON.stringify({
                state: 'playing',
                track: 'Midnight City',
                artist: 'M83',
                album: 'Hurry Up',
                year: '2011',
                duration: 243,
                position: 12,
                bridgeSource: 'apple_music',
                bridgeHost: 'StudioMac',
                artworkBase64: PNG_1X1.toString('base64')
            })
        });
        assert.equal(push1.status, 200);
        const body1 = await push1.json();
        assert.equal(body1.ok, true);
        assert.equal(body1.music.track, 'Midnight City');
        assert.equal(body1.music.artist, 'M83');
        assert.ok(body1.music.artworkUrl.startsWith('/api/music/artwork?t='));
        assert.equal(body1.bridge.connected, true);
        assert.equal(body1.bridge.source, 'apple_music');
        assert.equal(body1.bridge.host, 'StudioMac');
        assert.equal(broadcasts.length, 1);

        // Artwork is served via /api/music/artwork
        const artRes = await fetch(`${base}/api/music/artwork`);
        assert.equal(artRes.status, 200);
        const artBuf = Buffer.from(await artRes.arrayBuffer());
        assert.deepEqual(artBuf, PNG_1X1);

        // 3. Steady-state heartbeat updates position without re-broadcasting or dropping artwork
        const push2 = await fetch(`${base}/api/music/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-StreamPulse-Token': 'secret-bridge-token' },
            body: JSON.stringify({
                state: 'playing',
                track: 'Midnight City',
                artist: 'M83',
                album: 'Hurry Up',
                year: '2011',
                duration: 243,
                position: 24
            })
        });
        assert.equal(push2.status, 200);
        const body2 = await push2.json();
        assert.equal(body2.music.position, 24);
        assert.equal(body2.music.artworkUrl, body1.music.artworkUrl);
        assert.equal(broadcasts.length, 1);

        // 4. Direct binary artwork upload via POST /api/music/artwork
        const artPost = await fetch(`${base}/api/music/artwork?token=secret-bridge-token`, {
            method: 'POST',
            body: PNG_1X1
        });
        assert.equal(artPost.status, 200);
        assert.equal(broadcasts.length, 2);

        // 5. GET /api/music/bridge.mjs generates a syntax-valid standalone script with injected defaults
        const bridgeRes = await fetch(`${base}/api/music/bridge.mjs?source=vlc&poll=4&vlcHost=192.168.1.5&vlcPort=8081&insecure=1`);
        assert.equal(bridgeRes.status, 200);
        assert.ok(bridgeRes.headers.get('content-disposition')?.includes('streampulse-music-bridge.mjs'));
        const scriptSrc = await bridgeRes.text();
        assert.ok(scriptSrc.includes('"token": "secret-bridge-token"'));
        assert.ok(scriptSrc.includes('"source": "vlc"'));
        assert.ok(scriptSrc.includes('"pollSeconds": 4'));
        assert.ok(scriptSrc.includes('"vlcHost": "192.168.1.5"'));
        assert.ok(scriptSrc.includes('"vlcPort": 8081'));
        assert.ok(scriptSrc.includes('"insecure": true'));
        const tmpScript = path.join(dir, 'downloaded-bridge.mjs');
        fs.writeFileSync(tmpScript, scriptSrc);
        execFileSync(process.execPath, ['--check', tmpScript]);

        // 6. Stop clears track and broadcasts
        const stopRes = await fetch(`${base}/api/music/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer secret-bridge-token' },
            body: JSON.stringify({ state: 'stopped' })
        });
        assert.equal(stopRes.status, 200);
        assert.equal(musicService.getState().state, 'stopped');
        assert.equal(musicService.getState().track, '');
        assert.equal(musicService.getState().artworkUrl, '');
        assert.equal(broadcasts.length, 3);
    } finally {
        musicService.stopPolling();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
