#!/usr/bin/env node
// StreamPulse Lightweight Music Bridge (Zero Dependencies — Node.js 18+)
// Polls local Apple Music (macOS) or VLC HTTP and pushes track/state/artwork
// changes to a remote or embedded StreamPulse instance.
//
// Usage:
//   node streampulse-music-bridge.mjs
//   node streampulse-music-bridge.mjs --url http://192.168.1.10:3000 --source apple_music
//   node streampulse-music-bridge.mjs --url https://host:3000 --token SECRET --source vlc --vlc-password pass --insecure

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

// __STREAMPULSE_DEFAULTS_START__
const DEFAULTS = {
    url: 'http://127.0.0.1:3000',
    token: '',
    source: 'apple_music',
    pollSeconds: 3,
    heartbeatSeconds: 12,
    vlcHost: 'localhost',
    vlcPort: 8080,
    vlcPassword: '',
    insecure: false
};
// __STREAMPULSE_DEFAULTS_END__

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') out.help = true;
        else if (arg === '--insecure' || arg === '-k') out.insecure = true;
        else if (arg.startsWith('--')) {
            const eq = arg.indexOf('=');
            const key = (eq >= 0 ? arg.slice(2, eq) : arg.slice(2)).trim();
            const val = eq >= 0 ? arg.slice(eq + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true');
            out[key] = val;
        }
    }
    return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
    console.log(`StreamPulse Lightweight Music Bridge

Options:
  --url <url>             StreamPulse base URL (default: ${DEFAULTS.url})
  --token <secret>        Optional push token matching music.push.token
  --source <mode>         apple_music (macOS) or vlc (default: ${DEFAULTS.source})
  --poll <seconds>        Local poll interval in seconds, 1-15 (default: ${DEFAULTS.pollSeconds})
  --heartbeat <seconds>   Steady-state heartbeat interval while playing (default: ${DEFAULTS.heartbeatSeconds})
  --vlc-host <host>       VLC HTTP host (default: ${DEFAULTS.vlcHost})
  --vlc-port <port>       VLC HTTP port (default: ${DEFAULTS.vlcPort})
  --vlc-password <pass>   VLC HTTP interface password
  --insecure, -k          Allow self-signed HTTPS certificates on embedded hosts

Environment variables:
  STREAMPULSE_URL, STREAMPULSE_MUSIC_TOKEN, MUSIC_SOURCE, MUSIC_POLL_SECONDS,
  VLC_HOST, VLC_PORT, VLC_PASSWORD, STREAMPULSE_INSECURE=1`);
    process.exit(0);
}

const baseUrl = String(args.url || process.env.STREAMPULSE_URL || DEFAULTS.url).replace(/\/+$/, '');
const token = String(args.token ?? process.env.STREAMPULSE_MUSIC_TOKEN ?? DEFAULTS.token);
const source = String(args.source || process.env.MUSIC_SOURCE || DEFAULTS.source).toLowerCase() === 'vlc' ? 'vlc' : 'apple_music';
const pollSeconds = Math.max(1, Math.min(15, Number(args.poll || process.env.MUSIC_POLL_SECONDS || DEFAULTS.pollSeconds) || 3));
const heartbeatSeconds = Math.max(pollSeconds, Math.min(60, Number(args.heartbeat || DEFAULTS.heartbeatSeconds) || 12));
const vlcHost = String(args['vlc-host'] || process.env.VLC_HOST || DEFAULTS.vlcHost);
const vlcPort = Math.max(1, Math.min(65535, Number(args['vlc-port'] || process.env.VLC_PORT || DEFAULTS.vlcPort) || 8080));
const vlcPassword = String(args['vlc-password'] ?? process.env.VLC_PASSWORD ?? DEFAULTS.vlcPassword);
const insecure = Boolean(args.insecure || process.env.STREAMPULSE_INSECURE === '1' || DEFAULTS.insecure);
const hostLabel = os.hostname();
const tempArtFile = path.join(os.tmpdir(), `streampulse-bridge-art-${process.pid}.bin`);

let lastTrackKey = '';
let lastState = '';
let lastArtworkBase64 = '';
let lastPushAt = 0;
let pollInFlight = false;
let shuttingDown = false;
let connectedOnce = false;

function runOsascript(lines) {
    return new Promise((resolve, reject) => {
        const scriptArgs = [];
        for (const line of lines) scriptArgs.push('-e', line);
        execFile('osascript', scriptArgs, { timeout: 4500 }, (err, stdout) => {
            if (err) reject(err);
            else resolve(String(stdout || ''));
        });
    });
}

async function readAppleMusic() {
    if (process.platform !== 'darwin') {
        throw new Error('Apple Music polling requires macOS. Use --source vlc on Windows/Linux.');
    }
    const stdout = await runOsascript([
        'if application "Music" is running then',
        '  tell application "Music"',
        '    set pState to player state as string',
        '    if pState is "playing" or pState is "paused" then',
        '      set tName to name of current track',
        '      set tArtist to artist of current track',
        '      set tAlbum to album of current track',
        '      set tYear to year of current track',
        '      set tDur to duration of current track',
        '      set tPos to player position',
        '      return pState & "|||" & tName & "|||" & tArtist & "|||" & tAlbum & "|||" & tYear & "|||" & tDur & "|||" & tPos',
        '    else',
        '      return "stopped|||||||||||"',
        '    end if',
        '  end tell',
        'else',
        '  return "stopped|||||||||||"',
        'end if'
    ]);
    const parts = stdout.trim().split('|||');
    const state = parts[0] === 'playing' || parts[0] === 'paused' ? parts[0] : 'stopped';
    return {
        state,
        track: parts[1] || '',
        artist: parts[2] || '',
        album: parts[3] || '',
        year: parts[4] && parts[4] !== '0' ? parts[4] : '',
        duration: Number.parseFloat(parts[5]) || 0,
        position: Number.parseFloat(parts[6]) || 0
    };
}

async function readAppleArtwork() {
    try {
        const escapedPath = tempArtFile.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        await runOsascript([
            'tell application "Music"',
            '  set artData to raw data of artwork 1 of current track',
            'end tell',
            `set fRef to open for access (POSIX file "${escapedPath}") with write permission`,
            'set eof fRef to 0',
            'write artData to fRef',
            'close access fRef'
        ]);
        const buf = fs.readFileSync(tempArtFile);
        return buf.length > 0 && buf.length <= 2 * 1024 * 1024 ? buf : null;
    } catch {
        return null;
    } finally {
        try { fs.unlinkSync(tempArtFile); } catch { /* ignore */ }
    }
}

function vlcRequest(urlPath) {
    return new Promise((resolve, reject) => {
        const auth = Buffer.from(`:${vlcPassword}`).toString('base64');
        const req = http.request({
            hostname: vlcHost,
            port: vlcPort,
            path: urlPath,
            method: 'GET',
            headers: { Authorization: `Basic ${auth}` },
            timeout: 3500,
            insecureHTTPParser: true
        }, (res) => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({ statusCode: res.statusCode || 0, body: Buffer.concat(chunks) }));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(new Error('VLC request timed out')); });
        req.end();
    });
}

async function readVlc() {
    try {
        const res = await vlcRequest('/requests/status.json');
        if (res.statusCode !== 200) return { state: 'stopped', track: '', artist: '', album: '', year: '', duration: 0, position: 0 };
        const data = JSON.parse(res.body.toString('utf8'));
        const state = data.state === 'playing' ? 'playing' : data.state === 'paused' ? 'paused' : 'stopped';
        if (state === 'stopped') return { state: 'stopped', track: '', artist: '', album: '', year: '', duration: 0, position: 0 };
        const meta = data.information?.category?.meta || {};
        let track = meta.title || meta.filename || '';
        if (!meta.title && meta.filename) {
            track = String(meta.filename).replace(/\.[^.]+$/, '').replace(/_/g, ' ');
        }
        return {
            state,
            track,
            artist: meta.artist || '',
            album: meta.album || '',
            year: meta.date || '',
            duration: Number(data.length) || 0,
            position: Math.round((Number(data.position) || 0) * (Number(data.length) || 0))
        };
    } catch {
        return { state: 'stopped', track: '', artist: '', album: '', year: '', duration: 0, position: 0 };
    }
}

async function readVlcArtwork() {
    try {
        const res = await vlcRequest('/art');
        if (res.statusCode === 200 && res.body.length > 0 && res.body.length <= 2 * 1024 * 1024) {
            return res.body;
        }
        return null;
    } catch {
        return null;
    }
}

function pushUpdate(payload) {
    return new Promise((resolve, reject) => {
        const target = new URL('/api/music/update', `${baseUrl}/`);
        const body = JSON.stringify(payload);
        const isHttps = target.protocol === 'https:';
        const transport = isHttps ? https : http;
        const headers = {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body)
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const req = transport.request({
            hostname: target.hostname,
            port: target.port || (isHttps ? 443 : 80),
            path: target.pathname + target.search,
            method: 'POST',
            headers,
            timeout: 5000,
            ...(isHttps && insecure ? { rejectUnauthorized: false } : {})
        }, (res) => {
            let resBody = '';
            res.on('data', chunk => { resBody += chunk; });
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try { resolve(JSON.parse(resBody)); } catch { resolve(null); }
                }
                else reject(new Error(`HTTP ${res.statusCode}: ${resBody.slice(0, 160)}`));
            });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(new Error('Push request timed out')); });
        req.end(body);
    });
}

async function tick() {
    if (pollInFlight || shuttingDown) return;
    pollInFlight = true;
    try {
        const current = source === 'vlc' ? await readVlc() : await readAppleMusic();
        const trackKey = `${current.track}|||${current.artist}|||${current.album}`;
        const trackChanged = current.state !== 'stopped' && trackKey !== lastTrackKey;
        const stateChanged = current.state !== lastState;
        const heartbeatDue = current.state !== 'stopped' && (Date.now() - lastPushAt >= heartbeatSeconds * 1000);

        if (!trackChanged && !stateChanged && !heartbeatDue && connectedOnce) {
            return;
        }

        const payload = {
            ...current,
            bridgeSource: source,
            bridgeHost: hostLabel
        };

        let nextArtworkBase64 = lastArtworkBase64;
        if (trackChanged) {
            const artBuf = source === 'vlc' ? await readVlcArtwork() : await readAppleArtwork();
            if (artBuf) {
                nextArtworkBase64 = artBuf.toString('base64');
                payload.artworkBase64 = nextArtworkBase64;
            } else {
                payload.clearArtwork = true;
                nextArtworkBase64 = '';
            }
        } else if (current.state === 'stopped') {
            lastTrackKey = '';
            nextArtworkBase64 = '';
        }

        const response = await pushUpdate(payload);
        if (current.state !== 'stopped' && !payload.artworkBase64 && nextArtworkBase64 && response?.music?.artworkUrl === '') {
            await pushUpdate({ ...payload, artworkBase64: nextArtworkBase64 });
        }
        lastArtworkBase64 = nextArtworkBase64;
        connectedOnce = true;
        lastPushAt = Date.now();
        if (trackChanged) {
            lastTrackKey = trackKey;
            console.log(`[MusicBridge] Now playing: ${current.track || '(Untitled)'}${current.artist ? ` — ${current.artist}` : ''}`);
        } else if (stateChanged) {
            console.log(`[MusicBridge] State: ${current.state}`);
        }
        lastState = current.state;
    } catch (err) {
        console.error(`[MusicBridge] ${err.message}`);
    } finally {
        pollInFlight = false;
    }
}

async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(timer);
    if (connectedOnce && lastState && lastState !== 'stopped') {
        try {
            await pushUpdate({ state: 'stopped', track: '', artist: '', album: '', year: '', duration: 0, position: 0, bridgeSource: source, bridgeHost: hostLabel });
        } catch { /* best-effort clear on exit */ }
    }
    try { fs.unlinkSync(tempArtFile); } catch { /* ignore */ }
    process.exit(0);
}

console.log(`[MusicBridge] Watching ${source === 'vlc' ? `VLC (${vlcHost}:${vlcPort})` : 'Apple Music (macOS)'} every ${pollSeconds}s -> ${baseUrl}/api/music/update`);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

tick();
const timer = setInterval(tick, pollSeconds * 1000);
