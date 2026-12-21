const { sendJson, sendText, readRequestBody } = require('./helpers');
const { renderMusicBridgeScript } = require('../services/music-bridge-template');

function extractPushToken(req, url) {
    const auth = String(req.headers.authorization || '').trim();
    if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, '').trim();
    if (req.headers['x-streampulse-token']) return String(req.headers['x-streampulse-token']).trim();
    return url.searchParams.get('token') || '';
}

function createMusicRoutes({
    musicService,
    getConfig = () => ({}),
    getOverlayVisible = () => true,
    setOverlayVisibility = () => {}
}) {
    return async function handleMusicRoutes(req, res, pathname) {
        if (!pathname.startsWith('/api/music/')) {
            return false;
        }

        // Music now-playing API
        if (pathname === '/api/music/now-playing') {
            sendJson(res, {
                ...musicService.getState(),
                bridge: musicService.getBridgeInfo ? musicService.getBridgeInfo() : undefined
            });
            return true;
        }

        // Remote / embedded music push ingest: POST /api/music/update (alias: /api/music/push)
        if ((pathname === '/api/music/update' || pathname === '/api/music/push') && req.method === 'POST') {
            const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            if (musicService.verifyPushToken && !musicService.verifyPushToken(extractPushToken(req, url))) {
                sendJson(res, { error: 'Unauthorized: invalid or missing music push token' }, 401);
                return true;
            }
            try {
                const raw = await readRequestBody(req, 3 * 1024 * 1024);
                const payload = raw ? JSON.parse(raw) : {};
                if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                    sendJson(res, { error: 'JSON object payload required' }, 400);
                    return true;
                }
                const music = musicService.updateState(payload);
                sendJson(res, { ok: true, music, bridge: musicService.getBridgeInfo?.() });
            } catch (err) {
                const status = err?.statusCode === 413 ? 413 : 400;
                sendJson(res, { error: err?.message || 'Invalid music update payload' }, status);
            }
            return true;
        }

        // Downloadable zero-dependency local music bridge script (Apple Music + VLC)
        if (pathname === '/api/music/bridge.mjs' && req.method === 'GET') {
            const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            const musicCfg = (typeof getConfig === 'function' ? getConfig()?.music : null) || {};
            const proto = String(req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http')).split(',')[0].trim();
            const host = String(req.headers.host || '127.0.0.1:3000').trim();
            const serverUrl = url.searchParams.get('url') || `${proto}://${host}`;
            const source = url.searchParams.get('source') || (musicCfg.source === 'vlc' ? 'vlc' : 'apple_music');
            const pollSeconds = Number(url.searchParams.get('poll')) || musicCfg.poll_seconds || 3;
            const vlcCfg = musicCfg.vlc || {};
            const script = renderMusicBridgeScript({
                url: serverUrl,
                token: musicCfg.push?.token || '',
                source,
                pollSeconds,
                vlcHost: url.searchParams.get('vlcHost') || vlcCfg.host || 'localhost',
                vlcPort: Number(url.searchParams.get('vlcPort')) || vlcCfg.port || 8080,
                vlcPassword: url.searchParams.get('vlcPassword') ?? vlcCfg.password ?? '',
                insecure: url.searchParams.get('insecure') === '1' || proto === 'https'
            });
            const headers = {
                'Content-Type': 'text/javascript; charset=utf-8',
                'Cache-Control': 'no-store'
            };
            if (url.searchParams.get('inline') !== '1') {
                headers['Content-Disposition'] = 'attachment; filename="streampulse-music-bridge.mjs"';
            }
            res.writeHead(200, headers);
            res.end(script);
            return true;
        }

        // Individual music field endpoints — plain text for easy integration
        if (pathname.startsWith('/api/music/field/')) {
            const field = pathname.split('/api/music/field/')[1];
            const val = musicService.getField(field);
            if (val !== null) {
                sendText(res, val, 200, 'text/plain');
            } else {
                sendText(res, `Unknown field: ${field}. Available: state, track, artist, album, year, duration, position, artwork`, 404, 'text/plain');
            }
            return true;
        }

        // Overlay visibility control: POST or GET /api/music/overlay?action=on|off|toggle
        if (pathname === '/api/music/overlay') {
            if (req.method === 'POST') {
                let body = '';
                req.on('data', c => { body += c; });
                req.on('end', () => {
                    let action = 'toggle';
                    try { action = JSON.parse(body).action || 'toggle'; } catch {}
                    const qAction = new URL(req.url, `http://${req.headers.host}`).searchParams.get('action');
                    if (qAction) action = qAction;

                    setOverlayVisibility('music', action);
                    sendJson(res, { visible: getOverlayVisible() });
                });
                return true;
            }
            if (req.method === 'GET') {
                const qAction = new URL(req.url, `http://${req.headers.host}`).searchParams.get('action');
                if (qAction) {
                    setOverlayVisibility('music', qAction);
                }
                sendJson(res, { visible: getOverlayVisible() });
                return true;
            }
        }

        if (pathname === '/api/music/vlc-test') {
            const params = new URL(req.url, `http://${req.headers.host}`).searchParams;
            const host = params.get('host') || 'localhost';
            const port = parseInt(params.get('port'), 10) || 8080;
            const password = params.get('password') || '';
            const result = await musicService.testVLC(host, port, password);
            sendJson(res, result);
            return true;
        }

        if (pathname === '/api/music/artwork') {
            if (req.method === 'POST') {
                const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
                if (musicService.verifyPushToken && !musicService.verifyPushToken(extractPushToken(req, url))) {
                    sendJson(res, { error: 'Unauthorized: invalid or missing music push token' }, 401);
                    return true;
                }
                const chunks = [];
                let total = 0;
                let tooLarge = false;
                req.on('data', c => {
                    total += c.length;
                    if (total > 2 * 1024 * 1024) { tooLarge = true; return; }
                    chunks.push(c);
                });
                req.on('end', () => {
                    if (tooLarge) {
                        sendJson(res, { error: 'Artwork too large (max 2MB)' }, 413);
                        return;
                    }
                    const buf = Buffer.concat(chunks);
                    if (!buf.length || !musicService.saveArtwork?.(buf)) {
                        sendJson(res, { error: 'Empty or invalid artwork upload' }, 400);
                        return;
                    }
                    sendJson(res, { ok: true, artworkUrl: musicService.getState().artworkUrl });
                });
                return true;
            }
            try {
                const art = musicService.getArtwork();
                if (art) {
                    res.writeHead(200, {
                        'Content-Type': 'image/png',
                        'Cache-Control': 'no-store',
                        'Content-Length': art.length
                    });
                    res.end(art);
                } else {
                    res.writeHead(404);
                    res.end('No artwork');
                }
            } catch {
                res.writeHead(500);
                res.end('Artwork read error');
            }
            return true;
        }

        if (pathname === '/api/music/fallback-art') {
            if (req.method === 'GET' || req.method === 'HEAD') {
                const art = musicService.getFallbackArt();
                if (art) {
                    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': art.length });
                    res.end(req.method === 'HEAD' ? undefined : art);
                } else {
                    res.writeHead(404);
                    res.end(req.method === 'HEAD' ? undefined : 'No fallback art');
                }
                return true;
            }
            if (req.method === 'POST') {
                const chunks = [];
                req.on('data', c => chunks.push(c));
                req.on('end', () => {
                    const buf = Buffer.concat(chunks);
                    if (buf.length > 2 * 1024 * 1024) {
                        sendJson(res, { error: 'File too large (max 2MB)' }, 413);
                        return;
                    }
                    musicService.saveFallbackArt(buf);
                    sendJson(res, { ok: true });
                });
                return true;
            }
            if (req.method === 'DELETE') {
                musicService.deleteFallbackArt();
                sendJson(res, { ok: true });
                return true;
            }
        }

        return false;
    };
}

module.exports = {
    createMusicRoutes
};
