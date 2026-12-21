const fs = require('fs');
const path = require('path');

const TEMPLATE_PATH = path.resolve(__dirname, '../../scripts/music-bridge.mjs');

function renderMusicBridgeScript(options = {}) {
    const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
    const defaults = {
        url: String(options.url || 'http://127.0.0.1:3000').replace(/\/+$/, ''),
        token: String(options.token || ''),
        source: String(options.source || 'apple_music').toLowerCase() === 'vlc' ? 'vlc' : 'apple_music',
        pollSeconds: Math.max(1, Math.min(15, Number(options.pollSeconds) || 3)),
        heartbeatSeconds: Math.max(3, Math.min(60, Number(options.heartbeatSeconds) || 12)),
        vlcHost: String(options.vlcHost || 'localhost'),
        vlcPort: Math.max(1, Math.min(65535, Number(options.vlcPort) || 8080)),
        vlcPassword: String(options.vlcPassword || ''),
        insecure: Boolean(options.insecure)
    };
    const replacement = `// __STREAMPULSE_DEFAULTS_START__\nconst DEFAULTS = ${JSON.stringify(defaults, null, 4)};\n// __STREAMPULSE_DEFAULTS_END__`;
    return template.replace(
        /\/\/ __STREAMPULSE_DEFAULTS_START__[\s\S]*?\/\/ __STREAMPULSE_DEFAULTS_END__/,
        replacement
    );
}

module.exports = {
    renderMusicBridgeScript
};
