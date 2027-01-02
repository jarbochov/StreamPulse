// Broadcast Bars & Tone Overlay — parameterized for OBS, Custom Overlay Editor, and Presentation Studio

const PATTERNS = {
    'smpte-hd': 'SMPTE HD',
    'smpte-sd': 'SMPTE SD',
    'ebu': 'EBU 8-Bar',
    'philips': 'PM5544',
    'grid': 'Alignment Grid',
    'grayscale': '10-Step IRE'
};

const TONES = new Set(['off', '1000', '440', 'ebu-blits', 'glits', 'pink', 'sweep', 'avsync']);
const CLOCKS = new Set(['tc', 'wall', 'utc', 'off']);
const PANS = new Set(['center', 'left', 'right', 'alt']);
const FPS_CHOICES = new Set([24, 25, 30, 60]);

const qs = new URLSearchParams(window.location.search);
const isEmbedded = window.self !== window.top || qs.get('embed') === '1' || qs.get('preview') === 'true';
const controlsParam = qs.get('controls');
const showControlsUi = controlsParam === '1' ? true : (controlsParam === '0' || qs.get('minimal') === '1' ? false : !isEmbedded);

const cfg = {
    pattern: PATTERNS[qs.get('pattern')] ? qs.get('pattern') : 'smpte-hd',
    tone: TONES.has(qs.get('tone')) ? qs.get('tone') : 'off',
    vol: Math.max(0, Math.min(100, Number(qs.get('vol') ?? 15) || 0)),
    pan: PANS.has(qs.get('pan')) ? qs.get('pan') : 'center',
    hud: qs.get('hud') !== '0',
    title: qs.has('title') ? String(qs.get('title')).slice(0, 80) : 'STREAMPULSE · TEST SIGNAL',
    sub: qs.has('sub') ? String(qs.get('sub')).slice(0, 100) : 'BROADCAST BARS & TONE',
    clock: CLOCKS.has(qs.get('clock')) ? qs.get('clock') : 'tc',
    fps: FPS_CHOICES.has(Number(qs.get('fps'))) ? Number(qs.get('fps')) : 30,
    res: qs.get('res') !== '0',
    safe: qs.get('safe') === '1',
    motion: qs.get('motion') === '1',
    crt: qs.get('crt') === '1'
};

const els = {
    root: document.getElementById('bt-root'),
    patternLayer: document.getElementById('bt-pattern-layer'),
    safeLayer: document.getElementById('bt-safe-layer'),
    avsyncFlash: document.getElementById('bt-avsync-flash'),
    hud: document.getElementById('bt-hud'),
    station: document.getElementById('bt-station'),
    subtitle: document.getElementById('bt-subtitle'),
    clock: document.getElementById('bt-clock'),
    meta: document.getElementById('bt-meta'),
    motionTrack: document.getElementById('bt-motion-track'),
    motionPuck: document.getElementById('bt-motion-puck'),
    audioUnlock: document.getElementById('bt-audio-unlock'),
    configToggle: document.getElementById('bt-config-toggle'),
    drawer: document.getElementById('bt-drawer'),
    drawerClose: document.getElementById('bt-drawer-close'),
    optPattern: document.getElementById('bt-opt-pattern'),
    optTone: document.getElementById('bt-opt-tone'),
    optVol: document.getElementById('bt-opt-vol'),
    optVolVal: document.getElementById('bt-opt-vol-val'),
    optPan: document.getElementById('bt-opt-pan'),
    optHud: document.getElementById('bt-opt-hud'),
    optTitle: document.getElementById('bt-opt-title'),
    optSub: document.getElementById('bt-opt-sub'),
    optClock: document.getElementById('bt-opt-clock'),
    optFps: document.getElementById('bt-opt-fps'),
    optRes: document.getElementById('bt-opt-res'),
    optSafe: document.getElementById('bt-opt-safe'),
    optMotion: document.getElementById('bt-opt-motion'),
    optCrt: document.getElementById('bt-opt-crt'),
    obsUrl: document.getElementById('bt-obs-url'),
    copyObs: document.getElementById('bt-copy-obs'),
    copyEmbed: document.getElementById('bt-copy-embed'),
    fullscreen: document.getElementById('bt-fullscreen'),
    copyStatus: document.getElementById('bt-copy-status')
};

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

function aspectLabel(w, h) {
    if (!w || !h) return '16:9';
    const d = gcd(w, h);
    const rw = Math.round(w / d);
    const rh = Math.round(h / d);
    if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
    return `${(w / h).toFixed(2)}:1`;
}

// ---------- Pattern Renderers ----------
function renderSmpteHd() {
    return `
        <div class="bt-smpte-hd-top">
            <div style="background:#666666;"></div>
            <div style="background:#c0c0c0;"></div>
            <div style="background:#c0c000;"></div>
            <div style="background:#00c0c0;"></div>
            <div style="background:#00c000;"></div>
            <div style="background:#c000c0;"></div>
            <div style="background:#c00000;"></div>
            <div style="background:#0000c0;"></div>
            <div style="background:#666666;"></div>
        </div>
        <div class="bt-smpte-hd-mid">
            <div style="background:#00c0c0;"></div>
            <div style="background:linear-gradient(90deg,#1d1d1d,#ffffff);"></div>
            <div style="background:#0000c0;"></div>
        </div>
        <div class="bt-smpte-hd-bot">
            <div style="background:#262626;"></div>
            <div style="background:#00214c;"></div>
            <div style="background:#ffffff;"></div>
            <div style="background:#32006a;"></div>
            <div style="background:#090909;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#1d1d1d;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#262626;"></div>
        </div>
    `;
}

function renderSmpteSd() {
    return `
        <div class="bt-smpte-sd-top">
            <div style="background:#c0c0c0;"></div>
            <div style="background:#c0c000;"></div>
            <div style="background:#00c0c0;"></div>
            <div style="background:#00c000;"></div>
            <div style="background:#c000c0;"></div>
            <div style="background:#c00000;"></div>
            <div style="background:#0000c0;"></div>
        </div>
        <div class="bt-smpte-sd-mid">
            <div style="background:#0000c0;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#c000c0;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#00c0c0;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#c0c0c0;"></div>
        </div>
        <div class="bt-smpte-sd-bot">
            <div style="background:#00214c;"></div>
            <div style="background:#ffffff;"></div>
            <div style="background:#32006a;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#090909;"></div>
            <div style="background:#131313;"></div>
            <div style="background:#1d1d1d;"></div>
            <div style="background:#131313;"></div>
        </div>
    `;
}

function renderEbu() {
    return `
        <div class="bt-ebu">
            <div style="background:#ffffff;"></div>
            <div style="background:#c0c000;"></div>
            <div style="background:#00c0c0;"></div>
            <div style="background:#00c000;"></div>
            <div style="background:#c000c0;"></div>
            <div style="background:#c00000;"></div>
            <div style="background:#0000c0;"></div>
            <div style="background:#000000;"></div>
        </div>
    `;
}

function renderGrayscale() {
    const steps = Array.from({ length: 10 }, (_, i) => {
        const ire = Math.round((i / 9) * 100);
        const lum = Math.round((i / 9) * 255);
        const hex = `#${lum.toString(16).padStart(2, '0').repeat(3)}`;
        const fg = ire > 55 ? '#111' : '#e2e8f0';
        return `<div class="bt-gray-step" style="background:${hex};color:${fg};">${ire}%</div>`;
    }).join('');
    return `
        <div class="bt-gray-top">${steps}</div>
        <div class="bt-gray-bot">
            <div class="bt-gray-pluge" style="background:#000000;">0 IRE</div>
            <div class="bt-gray-pluge" style="background:#080808;">-4% PLUGE</div>
            <div class="bt-gray-pluge" style="background:#121212;">BLACK REF</div>
            <div class="bt-gray-pluge" style="background:#1d1d1d;">+4% PLUGE</div>
            <div class="bt-gray-pluge" style="background:linear-gradient(90deg,#000000,#ffffff);color:#38bdf8;">CONTINUOUS LUMINANCE RAMP</div>
        </div>
    `;
}

function renderPhilipsPm5544() {
    // Classic retro Philips PM5544 television circle test card in scalable SVG
    const gridLines = [];
    for (let x = 120; x <= 1800; x += 120) gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="1080"/>`);
    for (let y = 90; y <= 990; y += 90) gridLines.push(`<line x1="0" y1="${y}" x2="1920" y2="${y}"/>`);
    const borderBlocks = [];
    for (let i = 0; i < 16; i++) {
        borderBlocks.push(`<rect x="${i * 120}" y="0" width="120" height="36" fill="${i % 2 === 0 ? '#ffffff' : '#111111'}"/>`);
        borderBlocks.push(`<rect x="${i * 120}" y="1044" width="120" height="36" fill="${i % 2 === 0 ? '#111111' : '#ffffff'}"/>`);
    }
    for (let j = 0; j < 12; j++) {
        borderBlocks.push(`<rect x="0" y="${j * 90}" width="44" height="90" fill="${j % 2 === 0 ? '#ffffff' : '#111111'}"/>`);
        borderBlocks.push(`<rect x="1876" y="${j * 90}" width="44" height="90" fill="${j % 2 === 0 ? '#111111' : '#ffffff'}"/>`);
    }
    return `
        <svg class="bt-svg-pattern" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
            <defs>
                <clipPath id="pm-circle"><circle cx="960" cy="540" r="430"/></clipPath>
                <pattern id="pm-grating-1" width="18" height="10" patternUnits="userSpaceOnUse"><rect width="9" height="10" fill="#e5e7eb"/><rect x="9" width="9" height="10" fill="#111827"/></pattern>
                <pattern id="pm-grating-2" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="10" fill="#e5e7eb"/><rect x="5" width="5" height="10" fill="#111827"/></pattern>
                <pattern id="pm-grating-3" width="6" height="10" patternUnits="userSpaceOnUse"><rect width="3" height="10" fill="#e5e7eb"/><rect x="3" width="3" height="10" fill="#111827"/></pattern>
            </defs>
            <rect width="1920" height="1080" fill="#4b5563"/>
            <g stroke="#e5e7eb" stroke-width="2" opacity="0.72">${gridLines.join('')}</g>
            ${borderBlocks.join('')}
            <!-- Corner color castellations -->
            <rect x="44" y="90" width="196" height="180" fill="#c0c000"/>
            <rect x="44" y="810" width="196" height="180" fill="#00c0c0"/>
            <rect x="1680" y="90" width="196" height="180" fill="#c00000"/>
            <rect x="1680" y="810" width="196" height="180" fill="#0000c0"/>
            <!-- Main PM5544 Circle -->
            <g clip-path="url(#pm-circle)">
                <rect x="520" y="110" width="880" height="110" fill="#d1d5db"/>
                <rect x="780" y="110" width="360" height="110" fill="#111111"/>
                <!-- Upper color bars -->
                <rect x="520" y="220" width="147" height="190" fill="#c0c000"/>
                <rect x="667" y="220" width="147" height="190" fill="#00c0c0"/>
                <rect x="814" y="220" width="146" height="190" fill="#00c000"/>
                <rect x="960" y="220" width="146" height="190" fill="#c000c0"/>
                <rect x="1106" y="220" width="147" height="190" fill="#c00000"/>
                <rect x="1253" y="220" width="147" height="190" fill="#0000c0"/>
                <!-- Center dark band + crosshair -->
                <rect x="520" y="410" width="880" height="160" fill="#111827"/>
                <line x1="520" y1="540" x2="1400" y2="540" stroke="#ffffff" stroke-width="3"/>
                <line x1="960" y1="410" x2="960" y2="570" stroke="#ffffff" stroke-width="3"/>
                <!-- Frequency gratings -->
                <rect x="520" y="570" width="220" height="145" fill="url(#pm-grating-1)"/>
                <rect x="740" y="570" width="220" height="145" fill="url(#pm-grating-2)"/>
                <rect x="960" y="570" width="220" height="145" fill="url(#pm-grating-3)"/>
                <rect x="1180" y="570" width="220" height="145" fill="url(#pm-grating-1)"/>
                <!-- 6-step grayscale -->
                <rect x="520" y="715" width="147" height="120" fill="#111111"/>
                <rect x="667" y="715" width="147" height="120" fill="#3f3f46"/>
                <rect x="814" y="715" width="146" height="120" fill="#71717a"/>
                <rect x="960" y="715" width="146" height="120" fill="#a1a1aa"/>
                <rect x="1106" y="715" width="147" height="120" fill="#d4d4d8"/>
                <rect x="1253" y="715" width="147" height="120" fill="#ffffff"/>
                <!-- Bottom yellow + red key -->
                <rect x="520" y="835" width="880" height="145" fill="#c0c000"/>
                <rect x="900" y="835" width="120" height="145" fill="#c00000"/>
            </g>
            <circle cx="960" cy="540" r="430" fill="none" stroke="#ffffff" stroke-width="4"/>
        </svg>
    `;
}

function renderAlignmentGrid() {
    const lines = [];
    for (let x = 0; x <= 1920; x += 80) lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="1080" stroke="${x % 320 === 0 ? 'rgba(56,189,248,0.45)' : 'rgba(255,255,255,0.14)'}" stroke-width="${x % 320 === 0 ? 2 : 1}"/>`);
    for (let y = 0; y <= 1080; y += 90) lines.push(`<line x1="0" y1="${y}" x2="1920" y2="${y}" stroke="${y % 270 === 0 ? 'rgba(56,189,248,0.45)' : 'rgba(255,255,255,0.14)'}" stroke-width="${y % 270 === 0 ? 2 : 1}"/>`);
    return `
        <svg class="bt-svg-pattern" viewBox="0 0 1920 1080" preserveAspectRatio="none">
            <rect width="1920" height="1080" fill="#090d16"/>
            ${lines.join('')}
            <line x1="0" y1="0" x2="1920" y2="1080" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
            <line x1="1920" y1="0" x2="0" y2="1080" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
            <rect x="96" y="54" width="1728" height="972" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="12 8"/>
            <rect x="192" y="108" width="1536" height="864" fill="none" stroke="#facc15" stroke-width="2.5" stroke-dasharray="10 8"/>
            <circle cx="960" cy="540" r="420" fill="none" stroke="#ffffff" stroke-width="2.5" opacity="0.75"/>
            <circle cx="960" cy="540" r="240" fill="none" stroke="#38bdf8" stroke-width="2" opacity="0.65"/>
            <circle cx="192" cy="180" r="90" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2"/>
            <circle cx="1728" cy="180" r="90" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2"/>
            <circle cx="192" cy="900" r="90" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2"/>
            <circle cx="1728" cy="900" r="90" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2"/>
            <line x1="880" y1="540" x2="1040" y2="540" stroke="#ef4444" stroke-width="3"/>
            <line x1="960" y1="460" x2="960" y2="620" stroke="#ef4444" stroke-width="3"/>
            <text x="108" y="84" fill="#38bdf8" font-size="20" font-weight="700">90% ACTION SAFE (1728 × 972)</text>
            <text x="204" y="138" fill="#facc15" font-size="20" font-weight="700">80% TITLE SAFE (1536 × 864)</text>
        </svg>
    `;
}

function renderPattern() {
    switch (cfg.pattern) {
        case 'smpte-sd': els.patternLayer.innerHTML = renderSmpteSd(); break;
        case 'ebu': els.patternLayer.innerHTML = renderEbu(); break;
        case 'philips': els.patternLayer.innerHTML = renderPhilipsPm5544(); break;
        case 'grid': els.patternLayer.innerHTML = renderAlignmentGrid(); break;
        case 'grayscale': els.patternLayer.innerHTML = renderGrayscale(); break;
        default: els.patternLayer.innerHTML = renderSmpteHd(); break;
    }
}

// ---------- Synthesized Broadcast Reference Audio Engine ----------
let audioCtx = null;
let masterGain = null;
let pannerNode = null;
let activeNodes = [];
let cadenceTimer = 0;
let panAltTimer = 0;
let panAltSide = -1;

function stopAudio() {
    clearInterval(cadenceTimer);
    cadenceTimer = 0;
    clearInterval(panAltTimer);
    panAltTimer = 0;
    for (const n of activeNodes) {
        try { n.stop?.(); } catch {}
        try { n.disconnect?.(); } catch {}
    }
    activeNodes = [];
    if (audioCtx) {
        try { audioCtx.close(); } catch {}
        audioCtx = null;
    }
    masterGain = null;
    pannerNode = null;
    els.audioUnlock.hidden = true;
}

function targetGain() {
    // Map 0..100 slider to a clean, distortion-free studio reference ceiling (0..0.35 linear)
    return Math.pow(Math.max(0, Math.min(100, cfg.vol)) / 100, 1.5) * 0.35;
}

function applyPanSetting() {
    clearInterval(panAltTimer);
    panAltTimer = 0;
    if (!pannerNode || !audioCtx) return;
    if (cfg.pan === 'left') pannerNode.pan.setValueAtTime(-1, audioCtx.currentTime);
    else if (cfg.pan === 'right') pannerNode.pan.setValueAtTime(1, audioCtx.currentTime);
    else if (cfg.pan === 'alt') {
        panAltSide = -1;
        pannerNode.pan.setValueAtTime(-1, audioCtx.currentTime);
        panAltTimer = setInterval(() => {
            if (!pannerNode || !audioCtx) return;
            panAltSide = -panAltSide;
            pannerNode.pan.setValueAtTime(panAltSide, audioCtx.currentTime);
        }, 2000);
    } else {
        pannerNode.pan.setValueAtTime(0, audioCtx.currentTime);
    }
}

function startAudio() {
    stopAudio();
    if (cfg.tone === 'off' || cfg.vol <= 0 || document.hidden) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
        audioCtx = new AudioCtx();
    } catch {
        return;
    }
    masterGain = audioCtx.createGain();
    masterGain.gain.value = targetGain();
    pannerNode = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
    if (pannerNode) {
        masterGain.connect(pannerNode);
        pannerNode.connect(audioCtx.destination);
        applyPanSetting();
    } else {
        masterGain.connect(audioCtx.destination);
    }

    if (cfg.tone === '1000' || cfg.tone === '440') {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = cfg.tone === '440' ? 440 : 1000;
        osc.connect(masterGain);
        osc.start();
        activeNodes.push(osc);
    } else if (cfg.tone === 'ebu-blits' || cfg.tone === 'glits') {
        // Stereo channel-split identification tones
        const oscL = audioCtx.createOscillator();
        const oscR = audioCtx.createOscillator();
        const gL = audioCtx.createGain();
        const gR = audioCtx.createGain();
        const merger = audioCtx.createChannelMerger(2);
        oscL.type = 'sine';
        oscR.type = 'sine';
        oscL.frequency.value = 1000;
        oscR.frequency.value = 1000;
        oscL.connect(gL);
        oscR.connect(gR);
        gL.connect(merger, 0, 0);
        gR.connect(merger, 0, 1);
        merger.connect(masterGain);
        oscL.start();
        oscR.start();
        activeNodes.push(oscL, oscR, gL, gR, merger);

        const scheduleCycle = () => {
            if (!audioCtx) return;
            const t = audioCtx.currentTime;
            if (cfg.tone === 'ebu-blits') {
                // EBU: brief 250ms interruption on Left channel every 3s
                gL.gain.setValueAtTime(1, t);
                gL.gain.setValueAtTime(0, t + 0.1);
                gL.gain.setValueAtTime(1, t + 0.35);
            } else {
                // BBC GLITS: 1 dip Left, then 2 dips Right every 4s
                gL.gain.setValueAtTime(1, t);
                gL.gain.setValueAtTime(0, t + 0.1);
                gL.gain.setValueAtTime(1, t + 0.35);
                gR.gain.setValueAtTime(1, t);
                gR.gain.setValueAtTime(0, t + 1.0);
                gR.gain.setValueAtTime(1, t + 1.2);
                gR.gain.setValueAtTime(0, t + 1.4);
                gR.gain.setValueAtTime(1, t + 1.6);
            }
        };
        scheduleCycle();
        cadenceTimer = setInterval(scheduleCycle, cfg.tone === 'ebu-blits' ? 3000 : 4000);
    } else if (cfg.tone === 'pink') {
        // Paul Kellet pink noise buffer (looped 4s buffer for low CPU)
        const sr = audioCtx.sampleRate || 48000;
        const len = sr * 4;
        const buf = audioCtx.createBuffer(1, len, sr);
        const out = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
            const w = Math.random() * 2 - 1;
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520;
            b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.0168980;
            out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.08;
            b6 = w * 0.115926;
        }
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(masterGain);
        src.start();
        activeNodes.push(src);
    } else if (cfg.tone === 'sweep') {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.connect(masterGain);
        const runSweep = () => {
            if (!audioCtx) return;
            const t = audioCtx.currentTime;
            osc.frequency.cancelScheduledValues(t);
            osc.frequency.setValueAtTime(80, t);
            osc.frequency.exponentialRampToValueAtTime(8000, t + 5.8);
        };
        osc.start();
        runSweep();
        cadenceTimer = setInterval(runSweep, 6000);
        activeNodes.push(osc);
    } else if (cfg.tone === 'avsync') {
        // Triggered on exact 1-second boundary by animation loop
    }

    if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
        if (showControlsUi) els.audioUnlock.hidden = false;
    }
}

function fireAvSyncPip() {
    if (!audioCtx || !masterGain || audioCtx.state !== 'running') return;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const t = audioCtx.currentTime;
    osc.type = 'sine';
    osc.frequency.value = 1000;
    g.gain.setValueAtTime(1, t);
    g.gain.setValueAtTime(0, t + 0.035);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t);
    osc.stop(t + 0.04);
}

// ---------- Animation / Clock / Motion / A-V Sync Loop (Idle when not needed!) ----------
let rafId = 0;
let lastSyncSec = -1;

function needsRaf() {
    return !document.hidden && (cfg.clock !== 'off' || cfg.motion || cfg.tone === 'avsync');
}

function tick(ts) {
    rafId = 0;
    if (!needsRaf()) return;
    const now = new Date();
    if (cfg.hud && cfg.clock !== 'off') {
        if (cfg.clock === 'tc') {
            const frames = Math.floor((now.getMilliseconds() / 1000) * cfg.fps);
            els.clock.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
        } else if (cfg.clock === 'utc') {
            els.clock.textContent = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}:${String(now.getUTCSeconds()).padStart(2, '0')} UTC`;
        } else {
            els.clock.textContent = now.toLocaleTimeString([], { hour12: false });
        }
    }
    if (cfg.motion && cfg.hud) {
        const phase = (Math.sin((ts / 1000) * Math.PI * 1.25) + 1) / 2;
        els.motionPuck.style.transform = `translateX(${(phase * 455).toFixed(1)}%)`;
    }
    if (cfg.tone === 'avsync') {
        const sec = Math.floor(now.getTime() / 1000);
        const ms = now.getMilliseconds();
        const showFlash = ms < 65;
        els.avsyncFlash.hidden = !showFlash;
        if (sec !== lastSyncSec && ms < 80) {
            lastSyncSec = sec;
            fireAvSyncPip();
        }
    } else {
        els.avsyncFlash.hidden = true;
    }
    rafId = requestAnimationFrame(tick);
}

function syncLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (needsRaf()) rafId = requestAnimationFrame(tick);
}

// ---------- URL Builder & UI Sync ----------
function buildParams({ forObs = false, forEmbed = false } = {}) {
    const p = new URLSearchParams();
    if (cfg.pattern !== 'smpte-hd') p.set('pattern', cfg.pattern);
    if (cfg.tone !== 'off') p.set('tone', cfg.tone);
    if (cfg.tone !== 'off' && cfg.vol !== 15) p.set('vol', String(cfg.vol));
    if (cfg.tone !== 'off' && cfg.pan !== 'center') p.set('pan', cfg.pan);
    if (!cfg.hud) p.set('hud', '0');
    if (cfg.title !== 'STREAMPULSE · TEST SIGNAL') p.set('title', cfg.title);
    if (cfg.sub !== 'BROADCAST BARS & TONE') p.set('sub', cfg.sub);
    if (cfg.clock !== 'tc') p.set('clock', cfg.clock);
    if (cfg.clock === 'tc' && cfg.fps !== 30) p.set('fps', String(cfg.fps));
    if (!cfg.res) p.set('res', '0');
    if (cfg.safe) p.set('safe', '1');
    if (cfg.motion) p.set('motion', '1');
    if (cfg.crt) p.set('crt', '1');
    if (forObs) p.set('controls', '0');
    if (forEmbed) { p.set('controls', '0'); p.set('embed', '1'); }
    return p.toString();
}

function updateMetaAndUrls() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const parts = [];
    if (cfg.res) parts.push(`${w} × ${h}`, aspectLabel(w, h));
    parts.push(PATTERNS[cfg.pattern] || 'SMPTE HD');
    if (cfg.tone !== 'off') parts.push(`TONE: ${cfg.tone.toUpperCase()}`);
    els.meta.textContent = parts.join(' · ');
    els.meta.hidden = !cfg.res && cfg.tone === 'off';

    if (showControlsUi) {
        const obsQuery = buildParams({ forObs: true });
        els.obsUrl.value = `${window.location.origin}/overlays/bars-tone.html${obsQuery ? `?${obsQuery}` : ''}`;
        const curQuery = buildParams();
        history.replaceState(null, '', `${window.location.pathname}${curQuery ? `?${curQuery}` : ''}`);
    }
}

function applyAll({ restartAudio = false } = {}) {
    renderPattern();
    els.root.classList.toggle('is-crt', cfg.crt);
    els.safeLayer.hidden = !cfg.safe;
    els.hud.hidden = !cfg.hud;
    els.station.textContent = cfg.title;
    els.subtitle.textContent = cfg.sub;
    els.clock.hidden = cfg.clock === 'off';
    els.motionTrack.hidden = !cfg.motion;
    els.avsyncFlash.hidden = true;
    updateMetaAndUrls();
    syncLoop();
    if (restartAudio) startAudio();
}

function syncFormInputs() {
    els.optPattern.value = cfg.pattern;
    els.optTone.value = cfg.tone;
    els.optVol.value = String(cfg.vol);
    els.optVolVal.textContent = `${cfg.vol}%`;
    els.optPan.value = cfg.pan;
    els.optHud.checked = cfg.hud;
    els.optTitle.value = cfg.title;
    els.optSub.value = cfg.sub;
    els.optClock.value = cfg.clock;
    els.optFps.value = String(cfg.fps);
    els.optRes.checked = cfg.res;
    els.optSafe.checked = cfg.safe;
    els.optMotion.checked = cfg.motion;
    els.optCrt.checked = cfg.crt;
}

if (showControlsUi) {
    els.configToggle.hidden = false;
    syncFormInputs();

    const setDrawer = open => {
        els.drawer.hidden = !open;
        els.configToggle.hidden = open;
        els.configToggle.setAttribute('aria-expanded', String(open));
    };
    els.configToggle.addEventListener('click', () => setDrawer(true));
    els.drawerClose.addEventListener('click', () => setDrawer(false));

    els.optPattern.addEventListener('change', () => { cfg.pattern = els.optPattern.value; applyAll(); });
    els.optTone.addEventListener('change', () => { cfg.tone = els.optTone.value; applyAll({ restartAudio: true }); });
    els.optVol.addEventListener('input', () => {
        cfg.vol = Number(els.optVol.value) || 0;
        els.optVolVal.textContent = `${cfg.vol}%`;
        if (masterGain && audioCtx) masterGain.gain.setValueAtTime(targetGain(), audioCtx.currentTime);
        else if (cfg.tone !== 'off' && cfg.vol > 0) startAudio();
        updateMetaAndUrls();
    });
    els.optPan.addEventListener('change', () => {
        cfg.pan = els.optPan.value;
        applyPanSetting();
        updateMetaAndUrls();
    });
    els.optHud.addEventListener('change', () => { cfg.hud = els.optHud.checked; applyAll(); });
    els.optTitle.addEventListener('input', () => { cfg.title = els.optTitle.value.slice(0, 80); applyAll(); });
    els.optSub.addEventListener('input', () => { cfg.sub = els.optSub.value.slice(0, 100); applyAll(); });
    els.optClock.addEventListener('change', () => { cfg.clock = els.optClock.value; applyAll(); });
    els.optFps.addEventListener('change', () => { cfg.fps = Number(els.optFps.value) || 30; applyAll(); });
    els.optRes.addEventListener('change', () => { cfg.res = els.optRes.checked; applyAll(); });
    els.optSafe.addEventListener('change', () => { cfg.safe = els.optSafe.checked; applyAll(); });
    els.optMotion.addEventListener('change', () => { cfg.motion = els.optMotion.checked; applyAll(); });
    els.optCrt.addEventListener('change', () => { cfg.crt = els.optCrt.checked; applyAll(); });

    const flashCopy = msg => {
        els.copyStatus.textContent = msg;
        clearTimeout(els.copyStatus._t);
        els.copyStatus._t = setTimeout(() => { els.copyStatus.textContent = ''; }, 2000);
    };
    els.copyObs.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(els.obsUrl.value); flashCopy('Copied OBS Browser Source URL'); }
        catch { flashCopy('Copy failed — select URL above'); }
    });
    els.copyEmbed.addEventListener('click', async () => {
        const q = buildParams({ forEmbed: true });
        const pathStr = `/overlays/bars-tone.html${q ? `?${q}` : ''}`;
        try { await navigator.clipboard.writeText(pathStr); flashCopy('Copied portable embed path for Editor / Presentation'); }
        catch { flashCopy('Copy failed'); }
    });
    els.fullscreen.addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else document.documentElement.requestFullscreen?.().catch(() => {});
    });

    document.addEventListener('keydown', e => {
        if (e.target?.matches('input, select, textarea')) return;
        if (e.key === 'c' || e.key === 'C') setDrawer(els.drawer.hidden);
        else if (e.key === 'Escape' && !els.drawer.hidden) setDrawer(false);
    });
}

els.audioUnlock.addEventListener('click', async () => {
    if (!audioCtx) startAudio();
    if (audioCtx?.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
    }
    els.audioUnlock.hidden = true;
});

window.addEventListener('resize', updateMetaAndUrls);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        stopAudio();
    } else {
        syncLoop();
        if (cfg.tone !== 'off') startAudio();
    }
});
window.addEventListener('pagehide', () => {
    if (rafId) cancelAnimationFrame(rafId);
    stopAudio();
});

applyAll({ restartAudio: cfg.tone !== 'off' });
