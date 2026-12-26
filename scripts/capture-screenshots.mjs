import puppeteer from 'puppeteer';
import path from 'path';
import fs from 'fs';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath } from 'url';
import promoModel from '../public/js/promo-model.js';
import staticRouter from '../server/static-router.js';
import alertModel from '../server/services/alerts.js';
import triviaModel from '../server/services/trivia.js';
import inventoryFixture from './fixtures/variable-display.cjs';
import variableDisplaysShared from '../shared/variable-displays.cjs';
import obsBordersFactory from '../server/services/obs-borders.js';
import obsPatternsFactory from '../server/services/obs-patterns.js';
import mpBingoShared from '../shared/multiplayer-bingo.cjs';
import creditSuiteEngine from '../shared/credit-suite-engine.cjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const docsImgDir = path.join(__dirname, '..', 'docs', 'images');
const dummyCreditSuite = creditSuiteEngine.normalizeProject({
    id: 'fictional-credit-suite', name: 'Fictional Expedition Credits',
    timing: { mode: 'duration', targetDurationSec: 40, autoplay: false },
    blocks: [
        { id: 'opening', type: 'featured', presentation: 'card', title: 'THE NEXT EXPEDITION', subtitle: 'A Fictional Studio Broadcast', duration: 5 },
        { id: 'crew', type: 'role-split', presentation: 'crawl', title: 'Mission Crew', rows: [
            { role: 'Mission Lead', name: 'Fictional Host' }, { role: 'Flight Director', name: 'Sample Producer' },
            { role: 'Community Support', name: 'The Fictional Crew' }, { role: 'Signal & Sound', name: 'Demo Studio Team' }
        ] },
        { id: 'thanks', type: 'section', presentation: 'crawl', title: 'Special Thanks', content: 'Our Fictional Community\nEvery explorer who joined the journey' },
        { id: 'closing', type: 'featured', presentation: 'card', title: 'UNTIL THE NEXT EXPEDITION', duration: 5 }
    ],
    tracks: [{ id: 'music', name: 'Background Music', layer: 'audio', clips: [{
        id: 'fictional-bed', name: 'Fictional Music Bed', elementType: 'audio', startSec: 0, durationSec: 40,
        mediaUrl: '/custom-overlay-assets/fictional-music.wav', audioVolume: 70, audioLoop: true,
        audioFadeInSec: 1, audioFadeOutSec: 2,
        audioGainPoints: [{ timeSec: 0, volume: 100 }, { timeSec: 12, volume: 100 },
            { timeSec: 14, volume: 25, curve: 'hold' }, { timeSec: 22, volume: 25 },
            { timeSec: 24, volume: 100 }, { timeSec: 40, volume: 100 }]
    }] }]
});
const dummyCompositeCredits = creditSuiteEngine.normalizeProject({
    id: 'fictional-composite', name: 'Fictional Community Celebration',
    theme: { headingFont: 'Arial', contentFont: 'Arial', maxColumnWidth: 1680,
        textEffects: { outlineEnabled: true, outlineWidth: 1, outlineColor: '#071021FF',
            shadowEnabled: true, shadowX: 0, shadowY: 2, shadowBlur: 6, shadowColor: '#00000099' } },
    background: { type: 'gradient', color1: '#070E21FF', color2: '#142C45FF', angle: 135 },
    timing: { autoplay: false, leadInSec: 0, leadOutSec: 0 },
    blocks: [{
        id: 'composite-campaign', type: 'composite', title: 'Community Celebration', duration: 10,
        transitionIn: 'none', transitionOut: 'none',
        composite: { canvasWidth: 1400, canvasHeight: 650, elements: [
            { id: 'panel', type: 'shape', name: 'Card Surface', x: 2, y: 3, width: 96, height: 94, bgMode: 'gradient', bgColor: '#142641FF', bgColor2: '#0A172DFF', radius: 32, borderWidth: 1, borderStyle: 'solid', borderColor: '#58C5FA99', borderColor2: '#58C5FA99' },
            { id: 'logo', type: 'image', name: 'Fictional Expedition Logo', x: 7, y: 25, width: 22, height: 45, mediaUrl: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="160" height="160"%3E%3Ccircle cx="80" cy="80" r="68" fill="%2338bdf8" fill-opacity=".12" stroke="%2338bdf8" stroke-width="2"/%3E%3Cpath d="M37 102 73 44 120 102Z" fill="none" stroke="%23a5e5ff" stroke-width="5"/%3E%3Cpath d="m60 65 13-21 17 21" fill="none" stroke="white" stroke-width="5"/%3E%3C/svg%3E' },
            { id: 'heading', type: 'text', name: 'Campaign Heading', text: 'FICTIONAL COMMUNITY FUND', x: 34, y: 15, width: 58, height: 12, fontSize: 28, color: '#9BCCEDFF', letterSpacing: 0.1 },
            { id: 'total', type: 'number', name: 'Fundraising Total', text: '$2,450.00', x: 34, y: 32, width: 58, height: 25, fontSize: 108, color: '#FFFFFFFF' },
            { id: 'message', type: 'text', name: 'Thank You Message', text: 'Every contribution helps the next expedition.', x: 34, y: 63, width: 58, height: 12, fontSize: 27, color: '#B9C9DEFF' },
            { id: 'footer', type: 'text', name: 'Closing Line', text: 'THANK YOU FOR BEING PART OF THE JOURNEY', x: 12, y: 83, width: 76, height: 8, fontSize: 19, letterSpacing: 0.12, color: '#6A91B5FF' }
        ] }
    }]
});
let dummyCreditAudio = null;
function getDummyCreditAudio() {
    if (dummyCreditAudio) return dummyCreditAudio;
    const samples = 24000;
    const buffer = Buffer.alloc(44 + samples * 2);
    buffer.write('RIFF', 0); buffer.writeUInt32LE(buffer.length - 8, 4);
    buffer.write('WAVEfmt ', 8); buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(samples, 24); buffer.writeUInt32LE(samples * 2, 28);
    buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36); buffer.writeUInt32LE(samples * 2, 40);
    for (let i = 0; i < samples; i++) {
        const envelope = 0.4 + 0.6 * Math.abs(Math.sin(i / samples * Math.PI * 8));
        buffer.writeInt16LE(Math.round(Math.sin(i / samples * Math.PI * 880) * 8000 * envelope), 44 + i * 2);
    }
    dummyCreditAudio = buffer;
    return buffer;
}

let baseUrl;
const dummyCustomOverlay = {
    id: 'border-showcase', name: 'Fictional Studio - Broadcast Layout',
    canvas: { width: 1920, height: 1080, background: '#10172a' },
    pages: { enabled: false, items: [{ id: 'page-1', name: 'Main' }] },
    elements: [
        { id: 'elem-neon', type: 'shape', name: 'Camera frame', page: 'page-1',
            x: 80, y: 180, width: 1180, height: 660, visible: true,
            style: { shape: 'rectangle', background: '#182840', borderWidth: 4, borderColor: '#38bdf8',
                borderRadius: 24, opacity: 1, shadow: { blur: 28, color: 'rgba(56,189,248,0.35)' } } },
        { id: 'fictional-title', type: 'text', name: 'Show title', page: 'page-1',
            content: 'FICTIONAL STUDIO', x: 80, y: 70, width: 1400, height: 90, visible: true,
            style: { fontFamily: 'sans-serif', fontSize: 62, fontWeight: '700', color: '#f0f6fc' } },
        { id: 'fictional-subtitle', type: 'text', name: 'Tonight', page: 'page-1',
            content: 'Tonight: a new expedition', x: 80, y: 890, width: 1400, height: 80, visible: true,
            style: { fontFamily: 'sans-serif', fontSize: 36, color: '#94a3b8' } },
        { id: 'fictional-sidebar', type: 'shape', name: 'Community panel', page: 'page-1',
            x: 1320, y: 180, width: 500, height: 660, visible: true,
            style: { shape: 'rectangle', background: '#182840', borderWidth: 2, borderColor: '#8957e5', borderRadius: 24 } }
    ]
};
const dummyPromo = {
    ...promoModel.normalize({
        name: 'Fictional expedition', url: 'fictionalstudio42', theme: 'purple',
        elements: [
            { id: 'photo', type: 'image', role: 'photo', name: 'Fictional landscape', src: '/custom-overlay-assets/promo-fictional-scene.svg' },
            { id: 'badge', type: 'text', role: 'badge', name: 'Status', content: 'LIVE TONIGHT / 8 PM' },
            { id: 'title', type: 'text', role: 'title', name: 'Headline', content: 'Tonight,\nwe go beyond.' },
            { id: 'subtitle', type: 'text', role: 'subtitle', name: 'Subtitle', content: 'First steps. Big discoveries.\nJoin the expedition.' },
            { id: 'url', type: 'text', role: 'url', name: 'Channel', source: 'channel-url' },
            { id: 'qr', type: 'qr', role: 'qr', name: 'Channel QR', source: 'channel-url' }
        ]
    }),
    id: 'fictional-promo'
};
dummyPromo.layouts.square.background = promoModel.background({
    ...dummyPromo.layouts.square.background, mode: 'pattern', pattern: 'hexagons', motion: 'sweep'
});
const dummyPromoImage = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<defs><linearGradient id="sky" x2=".6" y2="1"><stop stop-color="#080d29"/><stop offset=".55" stop-color="#66379d"/><stop offset="1" stop-color="#ffb382"/></linearGradient>
<radialGradient id="moon"><stop stop-color="#ffe8bd"/><stop offset="1" stop-color="#e395d9"/></radialGradient></defs>
<path fill="url(#sky)" d="M0 0h1600v900H0z"/><circle cx="1150" cy="300" r="175" fill="url(#moon)"/>
<g fill="white" opacity=".8"><circle cx="200" cy="120" r="2"/><circle cx="450" cy="230" r="3"/><circle cx="800" cy="80" r="2"/><circle cx="1450" cy="160" r="2"/><circle cx="650" cy="310" r="2"/><circle cx="130" cy="350" r="2"/></g>
<path fill="#46355f" d="M0 590 230 350 410 560 680 400 960 610 1270 470 1600 620V900H0Z"/>
<path fill="#221c40" d="M0 710 300 560 520 740 850 520 1120 720 1440 590 1600 740V900H0Z"/>
<path fill="#101329" d="M0 830 290 720 590 820 840 710 1180 840 1450 710 1600 800V900H0Z"/>
<path stroke="#f3b6ff" stroke-width="3" fill="none" opacity=".55" d="m300 560 220 180 330-220 270 200"/>
<g transform="translate(820 666)" fill="#0a1021"><circle cx="0" cy="-42" r="12"/><path d="m-10-28 20 0 8 45-35 0zM-9 12l-10 35h12L2 16l8 31h12L12 10z"/></g>
</svg>`;

// Fictional, engaging dummy community members
const dummyCommunityList = {
    chatters: [
        {
            username: 'PixelKnight',
            displayName: 'PixelKnight',
            firstSeen: '2026-01-10T18:00:00.000Z',
            lastSeen: '2026-10-18T20:30:00.000Z',
            streamCount: 48,
            messageCount: 3840,
            bits: 12500,
            gifts: 15,
            raids: 3,
            isMod: true,
            isVip: false,
            isSub: true,
            subMonths: 18,
            tags: ['mod', 'speedrunner', 'regular'],
            notes: 'Channel moderator & speedrun community host. Very helpful with new viewers.',
            pronouns: 'they/them'
        },
        {
            username: 'CosmicVoyager',
            displayName: 'CosmicVoyager',
            firstSeen: '2026-02-14T19:00:00.000Z',
            lastSeen: '2026-10-17T22:15:00.000Z',
            streamCount: 36,
            messageCount: 2410,
            bits: 7500,
            gifts: 30,
            raids: 1,
            isMod: false,
            isVip: true,
            isSub: true,
            subMonths: 12,
            tags: ['vip', 'artist', 'regular'],
            notes: 'Community artist, created sub badges and channel emotes.',
            pronouns: 'she/her'
        },
        {
            username: 'RetroSamurai',
            displayName: 'RetroSamurai',
            firstSeen: '2026-03-01T20:00:00.000Z',
            lastSeen: '2026-10-16T21:00:00.000Z',
            streamCount: 29,
            messageCount: 1850,
            bits: 5000,
            gifts: 8,
            raids: 2,
            isMod: false,
            isVip: true,
            isSub: true,
            subMonths: 9,
            tags: ['vip', 'regular'],
            notes: 'Retro gaming fan, always recommends classic SNES RPGs.',
            pronouns: 'he/him'
        },
        {
            username: 'NebulaFox',
            displayName: 'NebulaFox',
            firstSeen: '2026-04-12T18:30:00.000Z',
            lastSeen: '2026-10-15T23:00:00.000Z',
            streamCount: 22,
            messageCount: 1120,
            bits: 2500,
            gifts: 4,
            raids: 0,
            isMod: false,
            isVip: false,
            isSub: true,
            subMonths: 6,
            tags: ['regular'],
            notes: 'Joined during anniversary subathon, active during evening streams.',
            pronouns: 'they/them'
        },
        {
            username: 'ArcadeHero',
            displayName: 'ArcadeHero',
            firstSeen: '2026-05-20T19:00:00.000Z',
            lastSeen: '2026-10-14T20:00:00.000Z',
            streamCount: 18,
            messageCount: 940,
            bits: 1000,
            gifts: 2,
            raids: 0,
            isMod: false,
            isVip: false,
            isSub: false,
            subMonths: 0,
            tags: ['regular'],
            notes: 'High-score chaser on retro arcade games.',
            pronouns: 'he/him'
        },
        {
            username: 'StarGazer',
            displayName: 'StarGazer',
            firstSeen: '2026-10-18T19:30:00.000Z',
            lastSeen: '2026-10-18T21:45:00.000Z',
            streamCount: 1,
            messageCount: 42,
            bits: 500,
            gifts: 0,
            raids: 0,
            isMod: false,
            isVip: false,
            isSub: false,
            subMonths: 0,
            tags: ['newcomer'],
            notes: 'First time viewer, discovered channel from a raid by RetroSamurai.',
            pronouns: 'she/her'
        }
    ],
    tags: ['mod', 'vip', 'regular', 'artist', 'speedrunner', 'newcomer', 'lapsed'],
    summary: { totalMembers: 6, activeTonight: 2, regularsCount: 5, vipsCount: 2,
        modsCount: 1, subscribersCount: 4, lapsedCount: 0, withNotesCount: 6 }
};
dummyCommunityList.chatters = dummyCommunityList.chatters.map(member => ({
    ...member, chatname: member.displayName, sessionsAttended: member.streamCount,
    totalMessages: member.messageCount, isSubscriber: member.isSub
}));

const dummyDossierPixelKnight = {
    username: 'PixelKnight',
    broadcaster: 'DemoStreamer',
    pronouns: 'they/them',
    isMod: true,
    isVip: false,
    isSubscriber: true,
    subMonths: 18,
    firstSeen: '2026-01-10T18:00:00.000Z',
    lastSeen: '2026-10-18T20:30:00.000Z',
    sessionsAttended: 48,
    totalMessages: 3840,
    bitsTotal: 12500,
    giftSubsTotal: 15,
    raidsCount: 3,
    community: {
        status: { enabled: true, phase: 'ready' },
        follow: { followedAt: '2022-05-12T18:00:00.000Z', syncedAt: '2026-10-18T20:30:00.000Z' },
        insights: { streams: 35, streak: 6, hashtagsStarted: 3,
            hashtags: [{ name: '#fictionalrun', count: 42 }, { name: '#retroadventure', count: 17 }],
            emotes: [{ name: 'FictionalWave', count: 28, imageUrl: 'https://emotes.example/wave.svg' }], lastReturn: { at: Date.parse('2026-09-10T18:00:00Z'), absenceDays: 33 } }
    },
    favoriteGames: [
        { category: "Castlevania: Belmont's Curse", sessions: 24, messages: 1850 },
        { category: 'The Legend of Zelda: Ocarina of Time', sessions: 14, messages: 1120 },
        { category: 'Super Meat Boy', sessions: 10, messages: 870 }
    ],
    notes: 'Channel moderator & speedrun community host. Very helpful with new viewers.',
    tags: ['mod', 'speedrunner', 'regular']
};

const dummyAlertEvents = [
    {
        id: 'ev-1',
        type: 'cheer',
        username: 'PixelKnight',
        details: 'cheered 500 bits',
        amount: 500,
        timestamp: Date.now() - 1000 * 60 * 2,
        ruleName: 'Bits Tier 2'
    },
    {
        id: 'ev-2',
        type: 'subscription',
        username: 'CosmicVoyager',
        details: 'subscribed at Tier 1 (12 months)',
        amount: 1,
        timestamp: Date.now() - 1000 * 60 * 14,
        ruleName: 'Resub Chime'
    },
    {
        id: 'ev-3',
        type: 'raid',
        username: 'RetroSamurai',
        details: 'raided with 45 viewers',
        amount: 45,
        timestamp: Date.now() - 1000 * 60 * 32,
        ruleName: 'Raid Fanfare'
    },
    {
        id: 'ev-4',
        type: 'follow',
        username: 'StarGazer',
        details: 'followed the channel',
        amount: 1,
        timestamp: Date.now() - 1000 * 60 * 55,
        ruleName: 'New Follower Pop'
    }
];

const dummyAlertsState = {
    rules: [
        { id: 'r1', name: 'Bits Tier 2', eventType: 'bits', minAmount: 500, enabled: true },
        { id: 'r2', name: 'Resub Chime', eventType: 'sub', enabled: true },
        { id: 'r3', name: 'Raid Fanfare', eventType: 'raid', minAmount: 20, enabled: true },
        { id: 'r4', name: 'New Follower Pop', eventType: 'follow', enabled: true }
    ],
    queue: {
        paused: false,
        current: null,
        pending: 0,
        events: [
            {
                id: 'ev-1',
                at: Date.now() - 1000 * 45,
                status: 'shown',
                event: { type: 'bits', user: 'PixelKnight', amount: '500 bits' }
            },
            {
                id: 'ev-2',
                at: Date.now() - 1000 * 120,
                status: 'corrected',
                event: { type: 'resub', user: 'CosmicVoyager', tierLabel: 'Prime', months: 12 }
            },
            {
                id: 'ev-gift',
                at: Date.now() - 1000 * 180,
                status: 'corrected',
                event: { type: 'gift', user: 'Anonymous', recipient: 'StarGazer', count: 1, amount: 1 }
            },
            {
                id: 'ev-gift-duplicate',
                at: Date.now() - 1000 * 179,
                status: 'duplicate',
                duplicateOf: 'ev-gift',
                event: { type: 'gift', user: 'Anonymous', recipient: 'StarGazer', count: 1, amount: 1 }
            },
            {
                id: 'ev-3',
                at: Date.now() - 1000 * 300,
                status: 'shown',
                event: { type: 'raid', user: 'RetroSamurai', amount: '45 viewers' }
            },
            {
                id: 'ev-4',
                at: Date.now() - 1000 * 600,
                status: 'shown',
                event: { type: 'follow', user: 'StarGazer', amount: '' }
            }
        ],
        history: [
            {
                id: 'h-1',
                title: 'Bits Tier 2 — PixelKnight (500 bits)',
                shownAt: Date.now() - 1000 * 45,
                test: false
            },
            {
                id: 'h-2',
                title: 'Resub Chime — CosmicVoyager (Tier 1)',
                shownAt: Date.now() - 1000 * 120,
                test: false
            },
            {
                id: 'h-3',
                title: 'Raid Fanfare — RetroSamurai (45 viewers)',
                shownAt: Date.now() - 1000 * 300,
                test: false
            }
        ]
    }
};

const dummyChatLog = {
    session: '__current__',
    messages: [
        { id: 'm1', user: 'PixelKnight', displayName: 'PixelKnight', message: 'Welcome in everyone! Tonight we are doing the Castlevania run!', timestamp: Date.now() - 3600000, isMod: true, isSub: true, isVip: false, subMonths: 18, color: '#3b82f6', badges: ['moderator/1', 'subscriber/12'] },
        { id: 'm2', user: 'CosmicVoyager', displayName: 'CosmicVoyager', message: 'Hype! Grab your snacks and settle in chat :D', timestamp: Date.now() - 3400000, isMod: false, isSub: true, isVip: true, subMonths: 12, color: '#ec4899', badges: ['vip/1', 'subscriber/12'] },
        { id: 'm3', user: 'RetroSamurai', displayName: 'RetroSamurai', message: 'cheered 500 bits: Let\'s get that sub-40 minute run tonight!', timestamp: Date.now() - 3100000, isMod: false, isSub: true, isVip: true, subMonths: 9, bits: 500, color: '#eab308', badges: ['vip/1', 'bits/100'] },
        { id: 'm4', user: 'NebulaFox', displayName: 'NebulaFox', message: 'That jump in stage 4 was insane! Clean execution!', timestamp: Date.now() - 2500000, isMod: false, isSub: true, isVip: false, subMonths: 6, color: '#10b981', badges: ['subscriber/6'] },
        { id: 'm5', user: 'StarGazer', displayName: 'StarGazer', message: 'First time chatter here, loving the vibes in this community!', timestamp: Date.now() - 1900000, isMod: false, isSub: false, isVip: false, subMonths: 0, color: '#8b5cf6', badges: [] },
        { id: 'm6', user: 'ArcadeHero', displayName: 'ArcadeHero', message: 'The overlay ticker looks so clean! What game is next on the schedule?', timestamp: Date.now() - 1200000, isMod: false, isSub: false, isVip: false, subMonths: 0, color: '#06b6d4', badges: [] },
        { id: 'm7', user: 'PixelKnight', displayName: 'PixelKnight', message: 'Up next is Zelda Ocarina of Time! Check the Game Plan banner above.', timestamp: Date.now() - 600000, isMod: true, isSub: true, isVip: false, subMonths: 18, color: '#3b82f6', badges: ['moderator/1', 'subscriber/12'] }
    ]
};

const dummySessionData = {
    streamer: 'DemoStreamer',
    title: 'Retro Speedruns & Community Hangout',
    category: "Castlevania: Belmont's Curse",
    startedAt: new Date(Date.now() - 3600000 * 3).toISOString(),
    chatters: {
        PixelKnight: { count: 48, first: Date.now() - 3600000 * 3, last: Date.now(), isSub: true, isMod: true, isVip: false },
        CosmicVoyager: { count: 36, first: Date.now() - 3600000 * 3, last: Date.now(), isSub: true, isMod: false, isVip: true },
        RetroSamurai: { count: 29, first: Date.now() - 3600000 * 2, last: Date.now(), isSub: true, isMod: false, isVip: true },
        NebulaFox: { count: 22, first: Date.now() - 3600000 * 2, last: Date.now(), isSub: true, isMod: false, isVip: false },
        StarGazer: { count: 12, first: Date.now() - 3600000, last: Date.now(), isSub: false, isMod: false, isVip: false },
        ArcadeHero: { count: 14, first: Date.now() - 3600000, last: Date.now(), isSub: false, isMod: false, isVip: false }
    },
    subs: [
        { name: 'PixelKnight', tier: 'Tier 3', months: 18 },
        { name: 'CosmicVoyager', tier: 'Tier 1', months: 12 },
        { name: 'RetroSamurai', tier: 'Tier 1', months: 9 },
        { name: 'NebulaFox', tier: 'Tier 1', months: 6 }
    ],
    cheers: {
        PixelKnight: 12500,
        CosmicVoyager: 7500,
        RetroSamurai: 5000
    },
    emotes: {
        'streampulseHype': 24,
        'streampulseGG': 18,
        'streampulseHeart': 15
    },
    hashtags: {
        '#speedrun': 12,
        '#retro': 8
    },
    viewerStats: {
        current: 84,
        peak: 112,
        average: 76,
        samples: [45, 52, 68, 79, 94, 112, 98, 88, 84]
    }
};

const dummyHighlights = [
    {
        id: 'h1',
        ts: Date.now() - 3100000,
        user: 'RetroSamurai',
        message: 'cheered 500 bits: Let\'s get that sub-40 minute run tonight!',
        pinned: true
    }
];

const dummyActivePoll = {
    id: 'poll-fictional-1',
    title: "Tonight's Next Retro Run?",
    status: 'ACTIVE',
    source: 'streampulse',
    duration: 120,
    startedAt: new Date(Date.now() - 45000).toISOString(),
    remainingSeconds: 75,
    totalVotes: 98,
    blind: false,
    keywordVoting: true,
    isTie: false,
    winner: '',
    winningVotes: 0,
    winningPercent: 0,
    settings: {
        blind: false,
        keywordVoting: true,
        subMultiplier: 2,
        resultsSeconds: 15,
        celebration: { sound: true, confetti: true }
    },
    choices: [
        { id: '1', title: "Castlevania: Symphony of the Night", votes: 47, percent: 48 },
        { id: '2', title: "Super Metroid (Any% Speedrun)", votes: 31, percent: 32 },
        { id: '3', title: "Chrono Trigger (Level 1 Run)", votes: 20, percent: 20 }
    ]
};

const dummyTournament = {
    id: 'tourney-fictional-1',
    title: 'Community Retro Championship',
    format: 'single',
    progressionMode: 'manual',
    scoringType: 'bestOf',
    bestOf: 3,
    targetScore: 2,
    status: 'ACTIVE',
    activeMatchId: 'm_1_1',
    rounds: [
        {
            roundIndex: 0,
            name: 'Semifinals',
            matches: [
                {
                    id: 'm_0_1',
                    roundIndex: 0,
                    matchIndex: 0,
                    status: 'COMPLETED',
                    entrant1: { name: 'PixelKnight', seed: 1, score: 2, tag: 'Ryu', winner: true },
                    entrant2: { name: 'RetroSamurai', seed: 4, score: 0, tag: 'Ken', winner: false },
                    winner: 'PixelKnight',
                    matchDetails: 'Semifinal 1'
                },
                {
                    id: 'm_0_2',
                    roundIndex: 0,
                    matchIndex: 1,
                    status: 'COMPLETED',
                    entrant1: { name: 'CosmicVoyager', seed: 2, score: 2, tag: 'Chun-Li', winner: true },
                    entrant2: { name: 'NebulaFox', seed: 3, score: 1, tag: 'Cammy', winner: false },
                    winner: 'CosmicVoyager',
                    matchDetails: 'Semifinal 2'
                }
            ]
        },
        {
            roundIndex: 1,
            name: 'Grand Finals',
            matches: [
                {
                    id: 'm_1_1',
                    roundIndex: 1,
                    matchIndex: 0,
                    status: 'ACTIVE',
                    entrant1: { name: 'PixelKnight', seed: 1, score: 1, tag: 'Ryu' },
                    entrant2: { name: 'CosmicVoyager', seed: 2, score: 1, tag: 'Chun-Li' },
                    matchDetails: 'Grand Finals — Game 3'
                }
            ]
        }
    ],
    entrants: ['PixelKnight', 'RetroSamurai', 'CosmicVoyager', 'NebulaFox'],
    champion: null
};
dummyTournament.entrantsList = dummyTournament.entrants;
dummyTournament.entrantCount = dummyTournament.entrants.length;
dummyTournament.bracketSize = 4;
dummyTournament.matches = dummyTournament.rounds.flatMap(round => round.matches.map(match => ({
    ...match, round: round.roundIndex + 1, roundName: round.name, bracket: 'winners',
    scores: [match.entrant1.score, match.entrant2.score], bestOf: 3, targetScore: 2,
    nextMatchId: round.roundIndex === 0 ? 'm_1_1' : null, nextSlot: match.matchIndex + 1
})));
dummyTournament.activeMatch = dummyTournament.matches.find(match => match.id === dummyTournament.activeMatchId);

const dummyPollTournament = {
    ...dummyTournament,
    progressionMode: 'vote',
    scoringType: 'points',
    bestOf: 0,
    matchDuration: 60,
    entrantsList: dummyTournament.entrants,
    matches: dummyTournament.rounds.flatMap(round => round.matches.map(match => ({ ...match, round: round.roundIndex + 1 })))
};
const dummyPollTournamentTemplate = {
    id: 'template-fictional-1', name: 'Weekly retro bracket', title: dummyPollTournament.title,
    format: 'single', entrants: dummyPollTournament.entrantsList, matchDuration: 60,
    blind: false, subMultiplier: 2, announceChat: true
};
const dummyPollTournamentHistory = [
    {
        ...dummyPollTournament, id: 'checkpoint-fictional-1', tournamentId: dummyPollTournament.id,
        savedName: 'Before the final vote', savedAt: '2026-10-18T20:30:00.000Z', isCheckpoint: true
    },
    {
        ...dummyPollTournament, id: 'tourney-fictional-completed', title: 'Previous Retro Championship',
        status: 'COMPLETED', champion: 'PixelKnight', endedAt: '2026-10-16T22:30:00.000Z',
        matches: dummyPollTournament.matches.map(match => ({ ...match, status: 'COMPLETED' }))
    }
];

const dummyMatchup = {
    id: 'matchup-fictional-1',
    title: 'EVO Champions Exhibition',
    phase: 'Grand Finals',
    details: 'Best of 5',
    competitorCount: 2,
    competitors: [
        { id: 'c1', name: 'PixelKnight', tag: 'Ryu', color: '#3b82f6', score: 2, rounds: 1 },
        { id: 'c2', name: 'CosmicVoyager', tag: 'Chun-Li', color: '#ec4899', score: 1, rounds: 0 }
    ],
    format: 'bestOf',
    bestOf: 5,
    targetScore: 3,
    status: 'ACTIVE',
    winner: null,
    clock: {
        enabled: true,
        mode: 'countdown',
        runnerTimersMode: 'finish',
        showSplits: true,
        duration: 99,
        remaining: 74,
        elapsed: 25,
        isRunning: true,
        startedAt: Date.now() - 25000,
        estimate: '45:00',
        split: ''
    },
    queue: [
        { id: 'q1', title: 'Next Exhibition: Speedrun Showdown', format: 'bestOf', bestOf: 3, targetScore: 2,
            competitors: [{ id: 'c1', name: 'ArcadeHero', score: 0 }, { id: 'c2', name: 'StarGazer', score: 0 }] }
    ],
    presets: []
};

const dummyStatus = {
    uptime: 5400,
    memory: { rss: 83886080, heapUsed: 33554432, heapTotal: 50331648 },
    sessionPhase: 'live', sessionActive: true,
    startedAt: new Date(Date.now() - 5400000).toISOString(),
    streamStartedAt: new Date(Date.now() - 5400000).toISOString(),
    lifecycle: { auto: true, state: 'live' }, overlayClients: 4, websocketClients: 6,
    ssn: { connected: true, session: 'configured', messages: 320, chatters: 24,
        emotes: 42, hashtags: 8, raids: 1, subscribers: 3, followers: 5 },
    twitch: { hasToken: true },
    obs: { enabled: true, connected: true, sceneSyncEnabled: false },
    viewers: { live: true, current: 42, peak: 58, average: 36, source: 'twitch' },
    modules: { chatbot: true, clips: true, weather: true, music: true,
        hashtags: true, polls: true, versus: true, trivia: true, obs: true,
        obsBorders: true, obsPatterns: true, obsLayout: true,
        multiplayerBingo: true, promoCreator: true, variableSets: true },
    goals: { enabled: 3, completed: 1 },
    goalMetrics: { persistent: { subscribers: 128, followers: 640 },
        session: { subscribers: 3, followers: 5, gift_subs: 2, bits: 500, donations: 12 } },
    timers: { total: 4, running: 1, countdowns: 3, stopwatches: 1 },
    music: { enabled: true, state: 'playing', source: 'apple_music',
        track: 'Starlight Circuit', artist: 'Fictional Ensemble' },
    library: { highlights: 8, sessions: 12, clipCandidates: 3 },
    backups: { autoEnabled: true, count: 6, latest: 'backup-fictional-show.zip' },
    chatbot: { enabled: true, botActive: true, commandsCount: 12, timedCount: 3,
        triggersCount: 4, quotesCount: 9 },
    alerts: { enabled: true, rulesCount: 8, queuePending: 0, paused: false },
    hashtags: { tracked: 8, activeSession: 4, banned: 0, topTag: '#OrbitNight' },
    milestones: { stream_number: 24, total_hours: 72, streak_days: 3, streak_weeks: 4,
        lifetime_chatters: 180, lifetime_messages: 6400, next_stream_goal: 25 },
    streamInfo: [{ title: 'Fictional Friday Showcase', category: 'Demo Adventure' }],
    hourlyMessages: { '2026-10-31T22:00:00': 180, '2026-10-31T23:00:00': 140 },
    topChatters: [{ chatname: 'OrbitViewer', messageCount: 28 }, { chatname: 'MeadowViewer', messageCount: 21 }],
    recentEvents: [{ type: 'follow', user: 'CloudVisitor', detail: 'Followed the channel' }],
    poll: dummyActivePoll, matchup: dummyMatchup, tournament: dummyTournament, pollTournament: dummyPollTournament,
    gamePlan: { playingNowId: 'fixture-game',
        playingNow: { id: 'fixture-game', name: 'Demo Adventure', category: 'Demo Adventure', notes: '' },
        scheduledCount: 2 },
    variableSets: null
};

const makeAvatarSvg = (bg, fg, initials) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="18" fill="${bg}"/><circle cx="40" cy="30" r="14" fill="${fg}" opacity="0.9"/><path d="M14 74c2-16 14-24 26-24s24 8 26 24" fill="${fg}" opacity="0.85"/><text x="40" y="36" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="700" fill="${bg}">${initials}</text></svg>`)}`;

const makeBadgeSvg = (color, label) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="${color}" stroke="#ffffff" stroke-width="2"/><text x="16" y="21" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="800" fill="#ffffff">${label}</text></svg>`)}`;

const dummyVariablesPayload = {
    variableSetsEnabled: true,
    groups: ['Broadcast', 'Theme'],
    variables: [
        { name: 'deaths', type: 'number', value: 14, resetValue: 0, min: 0, max: 999, step: 1, group: 'Broadcast', description: 'Current expedition retries' },
        { name: 'current_map', type: 'list', value: 'Moon Harbor', options: ['Moon Harbor', 'Silver Meadow', 'Cloud Ridge'], group: 'Broadcast', description: 'Active map rotation' },
        { name: 'coop_mode', type: 'toggle', value: true, group: 'Broadcast', description: 'Squad overlay active' },
        { name: 'team_accent', type: 'color', value: '#38bdf8', group: 'Theme', description: 'Primary broadcast accent' },
        { name: 'title_size', type: 'number', value: 48, resetValue: 48, min: 8, max: 120, step: 2, group: 'Theme' },
        { name: 'scoreboard', type: 'template', value: '{{var.broadcast.current_map}} | Retries: {{var.broadcast.deaths}}', group: 'Broadcast', description: 'Formatted header ticker' }
    ],
    sets: [
        {
            id: 'squad',
            name: 'Moon Harbor Squad',
            label: 'Moon Harbor Squad',
            slotsCount: 2,
            slotCount: 2,
            slotNames: ['Host', 'Guest'],
            slots: ['alex-rivera', 'jordan-kim'],
            group: { separator: ', ', lastSeparator: ', and ', itemTemplate: '{{name}} ({{role}})' },
            rotation: { enabled: false, intervalSeconds: 30, mode: 'enabled', transition: 'fade', durationMs: 350 },
            fields: [
                { key: 'name', label: 'Name', type: 'text' },
                { key: 'role', label: 'Role', type: 'text' },
                { key: 'avatar', label: 'Avatar', type: 'image' },
                { key: 'emblem', label: 'Role Emblem', type: 'image' },
                { key: 'accent', label: 'Accent Color', type: 'color' }
            ],
            roster: [
                { id: 'alex-rivera', label: 'Alex Rivera', enabled: true, inGroup: true, values: { name: 'Alex Rivera', role: 'Navigator', avatar: makeAvatarSvg('#1e3a5f', '#7dd3fc', 'AR'), emblem: makeBadgeSvg('#0284c7', 'N'), accent: '#38bdf8' } },
                { id: 'jordan-kim', label: 'Jordan Kim', enabled: true, inGroup: true, values: { name: 'Jordan Kim', role: 'Pilot', avatar: makeAvatarSvg('#3b1d5e', '#d8b4fe', 'JK'), emblem: makeBadgeSvg('#7c3aed', 'P'), accent: '#a855f7' } },
                { id: 'casey-lin', label: 'Casey Lin', enabled: true, inGroup: true, values: { name: 'Casey Lin', role: 'Engineer', avatar: makeAvatarSvg('#14452f', '#86efac', 'CL'), emblem: makeBadgeSvg('#059669', 'E'), accent: '#10b981' } },
                { id: 'morgan-hale', label: 'Morgan Hale', enabled: true, inGroup: false, values: { name: 'Morgan Hale', role: 'Reserve', avatar: makeAvatarSvg('#4c2614', '#fdba74', 'MH'), emblem: makeBadgeSvg('#d97706', 'R'), accent: '#f59e0b' } }
            ]
        }
    ]
};
dummyStatus.variableSets = dummyVariablesPayload.sets;

const dummyChatbotSnapshot = {
    enabled: true,
    moduleEnabled: true,
    botActive: true,
    ssnConfigured: true,
    broadcaster: 'DemoStreamer',
    twitchMods: [{ name: 'PixelKnight', displayName: 'PixelKnight' }],
    settings: {
        enabled: true,
        prefix: '!',
        tag: '[BOT]',
        cooldown: 5,
        mods: ['PixelKnight'],
        autoShoutout: {
            enabled: true,
            message: 'Huge thanks for the raid @{{user}}! Show some love over at twitch.tv/{{user}}',
            minViewers: 5
        },
        pollAnnouncements: {
            enabled: true,
            announceStart: true,
            announceEnd: true,
            startTemplate: '[Poll] {title} ({duration})\n{choices}',
            endTemplate: '[Poll Result] Winner: {winner} with {votes} votes ({percent}%)!',
            tieTemplate: '[Poll Result] The poll ended in a tie between {choices}!',
            championTemplate: '[Tournament Champion] {champion} has won {title}!'
        }
    },
    commands: [
        { name: 'discord', reply: 'Join our friendly retro gaming Discord community: https://discord.gg/streampulse', enabled: true, modOnly: false, cooldown: 5, count: 84 },
        { name: 'game', reply: "Tonight's featured speedrun: Castlevania: Belmont's Curse! Check out Game Plan above.", enabled: true, modOnly: false, cooldown: 5, count: 62 },
        { name: 'schedule', reply: 'Live Mon/Wed/Fri at 7 PM ET, Retro Marathon Saturdays at 2 PM ET!', enabled: true, modOnly: false, cooldown: 10, count: 41 },
        { name: 'rules', reply: '1. Be respectful to chat and mods. 2. No backseating unless asked. 3. Have fun!', enabled: true, modOnly: false, cooldown: 15, count: 28 },
        { name: 'hype', reply: 'StreamPulse HYPE! Let\'s go chat!!', enabled: true, modOnly: false, cooldown: 5, count: 119 },
        { name: 'hydrate', reply: 'Friendly hydration reminder for the streamer and chat! Drink some water!', enabled: true, modOnly: false, cooldown: 30, count: 35 }
    ],
    quotes: [
        { id: 'q1', text: 'That jump was pixel-perfect!', author: 'PixelKnight', date: '2026-10-14' },
        { id: 'q2', text: 'Never celebrate before the final boss phase.', author: 'CosmicVoyager', date: '2026-10-16' },
        { id: 'q3', text: 'Sub-40 minute run or we riot!', author: 'RetroSamurai', date: '2026-10-18' }
    ],
    messages: [
        { id: 'm1', name: 'Socials Reminder', text: 'Enjoying the stream? Don\'t forget to follow and check !discord !', kind: 'interval', value: 20, enabled: true }
    ],
    triggers: []
};

const dummySessionsList = [
    {
        file: '__current__',
        label: 'Current Broadcast (Live)',
        date: '2026-10-18',
        duration: '3h 12m',
        category: "Castlevania: Belmont's Curse",
        title: 'Retro Speedruns & Community Hangout',
        chatters: 6,
        messages: 168
    },
    {
        file: 'chat-2026-10-16T20-00.json',
        label: 'Friday Retro Night',
        date: '2026-10-16',
        duration: '4h 05m',
        category: 'Super Meat Boy',
        title: 'Dark World Gauntlet — No Death Runs',
        chatters: 24,
        messages: 890
    }
];

const makeCoverSvg = (bg1, bg2, fg, title) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 220"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs><rect width="160" height="220" rx="14" fill="url(#g)"/><circle cx="115" cy="52" r="24" fill="${fg}" opacity="0.28"/><path d="M0 165 L52 115 L96 148 L134 102 L160 132 V220 H0 Z" fill="#090d16" opacity="0.45"/><text x="16" y="196" font-family="sans-serif" font-size="14" font-weight="700" fill="#f8fafc">${title}</text></svg>`)}`;

const currentYm = new Date().toISOString().slice(0, 7);
const todayDate = new Date().toISOString().slice(0, 10);

const dummyGamePlan = {
    lists: [
        { id: 'list-coop', name: 'Co-op Night' },
        { id: 'list-indie', name: 'Indie Gems' }
    ],
    tiers: [
        { id: 'S', label: 'S', color: '#ff7f7f' },
        { id: 'A', label: 'A', color: '#ffbf7f' },
        { id: 'B', label: 'B', color: '#ffdf7f' },
        { id: 'C', label: 'C', color: '#bfff7f' }
    ],
    tierSets: {},
    periods: ['Tonight', 'This Week', 'Next Month'],
    playingNowId: 'gp-moon-harbor',
    items: [
        {
            id: 'gp-moon-harbor',
            name: 'Moon Harbor Odyssey',
            status: 'tonight',
            tonight: true,
            playingNow: true,
            gameType: 'playthrough',
            streamDate: todayDate,
            streamTime: '20:00',
            streamDuration: 180,
            period: 'Tonight',
            note: 'Harbor puzzle shrine & co-op boss',
            twitchCategory: 'Moon Harbor',
            customCover: '/custom-overlay-assets/fictional-picker-0.svg',
            cover: '/custom-overlay-assets/fictional-picker-0.svg',
            rating: 5,
            tier: 'S',
            tags: ['co-op', 'adventure']
        },
        {
            id: 'gp-star-valley',
            name: 'Star Valley Express',
            status: 'scheduled',
            tonight: true,
            gameType: 'one-off',
            streamDate: `${currentYm}-12`,
            streamTime: '19:30',
            streamDuration: 150,
            period: 'Tonight',
            note: 'Timed conductor relay with chat alerts',
            twitchCategory: 'Star Valley',
            customCover: '/custom-overlay-assets/fictional-picker-2.svg',
            cover: '/custom-overlay-assets/fictional-picker-2.svg',
            rating: 4.5,
            tier: 'A',
            tags: ['speedrun']
        },
        {
            id: 'gp-cloud-ridge',
            name: 'Cloud Ridge Tactics',
            status: 'scheduled',
            gameType: 'playthrough',
            streamDate: `${currentYm}-20`,
            streamTime: '20:00',
            streamDuration: 180,
            period: 'This Week',
            note: 'Permadeath campaign chapter 3',
            twitchCategory: 'Cloud Ridge',
            customCover: '/custom-overlay-assets/fictional-picker-3.svg',
            cover: '/custom-overlay-assets/fictional-picker-3.svg',
            rating: 4.5,
            tier: 'A',
            tags: ['strategy']
        },
        {
            id: 'gp-aurora-coast',
            name: 'Aurora Coast Drift',
            status: 'scheduled',
            gameType: 'one-off',
            streamDate: `${currentYm}-26`,
            streamTime: '18:00',
            streamDuration: 120,
            period: 'This Week',
            note: 'Weekend community race night',
            twitchCategory: 'Aurora Coast',
            customCover: '/custom-overlay-assets/fictional-picker-4.svg',
            cover: '/custom-overlay-assets/fictional-picker-4.svg',
            rating: 4,
            tier: 'B',
            tags: ['racing', 'community']
        },
        {
            id: 'gp-orbit-garden',
            name: 'Orbit Garden',
            status: 'played',
            gameType: 'playthrough',
            streamDate: `${currentYm}-04`,
            finished: `${currentYm}-04`,
            period: 'Completed',
            note: '100% greenhouse unlock finale',
            customCover: '/custom-overlay-assets/fictional-picker-6.svg',
            cover: '/custom-overlay-assets/fictional-picker-6.svg',
            rating: 5,
            tier: 'S'
        }
    ]
};

const dummyTierList = {
    id: 'tl-fictional-1',
    title: 'Cozy & Retro Expeditions Tier List',
    description: 'Community live ranking from this season’s stream nights',
    theme: {
        layout: 'board',
        theme: 'dark',
        cardScale: 'medium',
        cardAspect: '3/4',
        showTitles: true,
        hideUnranked: false
    },
    tiers: [
        { id: 'tier-s', label: 'S', color: '#ff7f7f', description: 'Instant Classics' },
        { id: 'tier-a', label: 'A', color: '#ffbf7f', description: 'Great Run' },
        { id: 'tier-b', label: 'B', color: '#ffdf7f', description: 'Fun Night' },
        { id: 'tier-c', label: 'C', color: '#ffff7f', description: 'Solid Indulgence' },
        { id: 'tier-d', label: 'D', color: '#bfff7f', description: 'Slow Pacing' }
    ],
    items: [
        { id: 'tl-1', name: 'Moon Harbor', tierId: 'tier-s', imageUrl: makeCoverSvg('#1e3a8a', '#3b82f6', '#bae6fd', 'Moon Harbor') },
        { id: 'tl-2', name: 'Silver Meadow', tierId: 'tier-s', imageUrl: makeCoverSvg('#14532d', '#10b981', '#bbf7d0', 'Silver Meadow') },
        { id: 'tl-3', name: 'Star Valley', tierId: 'tier-a', imageUrl: makeCoverSvg('#4c1d95', '#8b5cf6', '#ddd6fe', 'Star Valley') },
        { id: 'tl-4', name: 'Cloud Ridge', tierId: 'tier-a', imageUrl: makeCoverSvg('#7c2d12', '#f97316', '#fed7aa', 'Cloud Ridge') },
        { id: 'tl-5', name: 'Aurora Coast', tierId: 'tier-b', imageUrl: makeCoverSvg('#155e75', '#06b6d4', '#cffafe', 'Aurora Coast') },
        { id: 'tl-6', name: 'Orbit Garden', tierId: 'tier-b', imageUrl: makeCoverSvg('#831843', '#ec4899', '#fbcfe8', 'Orbit Garden') },
        { id: 'tl-7', name: 'Violet Lagoon', tierId: null, imageUrl: makeCoverSvg('#312e81', '#6366f1', '#e0e7ff', 'Violet Lagoon') },
        { id: 'tl-8', name: 'Lunar Summit', tierId: null, imageUrl: makeCoverSvg('#1e293b', '#475569', '#e2e8f0', 'Lunar Summit') }
    ],
    activeVote: {
        itemId: 'tl-7',
        itemName: 'Violet Lagoon',
        itemImage: makeCoverSvg('#312e81', '#6366f1', '#e0e7ff', 'Violet Lagoon'),
        consensusMode: 'weighted_mean',
        startedAt: Date.now() - 18000,
        votes: {},
        consensus: {
            mode: 'weighted_mean',
            totalVotes: 28,
            totalWeight: 36,
            subVotes: 8,
            agreementPercent: 64,
            consensusTier: { id: 'tier-a', label: 'A', color: '#ffbf7f' },
            consensusIndex: 1,
            recentVoters: [
                { name: 'PixelKnight', tierLabel: 'S', tierColor: '#ff7f7f', isSub: true },
                { name: 'CosmicVoyager', tierLabel: 'A', tierColor: '#ffbf7f', isSub: true },
                { name: 'RetroSamurai', tierLabel: 'A', tierColor: '#ffbf7f', isSub: false },
                { name: 'NebulaFox', tierLabel: 'B', tierColor: '#ffdf7f', isSub: false }
            ],
            distribution: [
                { tierId: 'tier-s', label: 'S', color: '#ff7f7f', count: 6, weightedCount: 9, percent: 25 },
                { tierId: 'tier-a', label: 'A', color: '#ffbf7f', count: 16, weightedCount: 21, percent: 58 },
                { tierId: 'tier-b', label: 'B', color: '#ffdf7f', count: 5, weightedCount: 5, percent: 14 },
                { tierId: 'tier-c', label: 'C', color: '#ffff7f', count: 1, weightedCount: 1, percent: 3 },
                { tierId: 'tier-d', label: 'D', color: '#bfff7f', count: 0, weightedCount: 0, percent: 0 }
            ]
        }
    },
    presets: [
        { id: 'preset-standard', name: 'Standard (S - F)', description: 'Classic 6-tier ranking' }
    ],
    settings: {
        chatVoting: true,
        consensusMode: 'weighted_mean',
        subWeight: 2,
        announceInChat: true
    }
};

const dummyOperatorOverlay = {
    id: 'border-showcase',
    name: 'Broadcast Layout',
    pages: {
        enabled: true,
        activePage: 'page-1',
        items: [
            { id: 'page-1', name: 'Main Show' },
            { id: 'page-2', name: 'Intermission' },
            { id: 'page-3', name: 'Ending Soon' }
        ]
    },
    elements: [
        { id: 'op-cutout-1', type: 'cutout', name: 'Webcam Frame', page: 'page-1', visible: true }
    ]
};

const dummyOperatorProfile = {
    id: 'main-show',
    name: 'Main Show',
    description: 'Primary showrunner console with live alerts, timers, and overlay deck',
    lockMode: 'none',
    board: {
        columns: 2,
        cards: [
            { id: 'op-alerts', type: 'alerts-queue', title: 'Alert Queue', span: 1 },
            { id: 'op-timers', type: 'timers-list', title: 'Live Timers', span: 1 },
            { id: 'op-overlay', type: 'overlay-control', title: 'Broadcast Layout', span: 1, config: { overlayId: 'border-showcase' } },
            { id: 'op-music', type: 'music-now-playing', title: 'Now Playing', span: 1 }
        ]
    },
    overlays: ['border-showcase'],
    tabs: { hidden: [] }
};
const dummyOperatorPresentation = creditSuiteEngine.normalizeProject({
    id: 'fictional-show', name: 'Fictional Show', mode: 'presentation',
    blocks: [
        { id: 'opening', type: 'featured', title: 'Welcome' },
        { id: 'segment', type: 'featured', title: 'Community Spotlight' },
        { id: 'closing', type: 'featured', title: 'Thank You' }
    ]
});
const dummyPresentationProfile = {
    ...dummyOperatorProfile,
    board: { columns: 1, cards: [{ id: 'op-presentation', type: 'credit-suite', title: 'Presentation',
        span: 1, config: { projectId: dummyOperatorPresentation.id } }] }
};

const dummyTimersPayload = {
    timers: [
        { id: 'tm-intermission', label: 'Intermission Break', kind: 'countdown', state: 'running', endsAt: Date.now() + 195000, remainingMs: 195000, durationMs: 300000, visible: true },
        { id: 'tm-speedrun', label: 'Chapter Split', kind: 'stopwatch', state: 'running', startedAt: Date.now() - 842000, accumulatedMs: 842000, visible: true }
    ]
};

const dummyPalettesPayload = {
    palettes: [
        { id: 'pal-aurora', name: 'Aurora Drift', stops: ['#38bdf8', '#818cf8', '#c084fc', '#f472b6'] },
        { id: 'pal-sunset', name: 'Sunset Broadcast', stops: ['#f97316', '#f43f5e', '#a855f7'] },
        { id: 'pal-emerald', name: 'Emerald Arcade', stops: ['#10b981', '#06b6d4', '#3b82f6'] }
    ]
};

const dummyOperatorRunbooks = [
    {
        id: 'rb-friday',
        name: 'Friday Expedition Runbook',
        columns: 2,
        items: [
            { id: 'rb-s1', kind: 'section', text: 'Pre-Show Checklist' },
            { id: 'rb-t1', kind: 'task', text: 'Verify mic levels & OBS Border filter', done: true },
            { id: 'rb-t2', kind: 'task', text: 'Start Intermission countdown timer (5 min)', done: true },
            { id: 'rb-n1', kind: 'note', text: '**Sponsor read cue:** Mention *Moon Harbor Launch* before switching to Gameplay scene.\n\n- Share `!discord` in chat\n- Pin tonight\'s bingo link' },
            { id: 'rb-s2', kind: 'section', text: 'Live Segment Cues' },
            { id: 'rb-t3', kind: 'task', text: 'Run Audience Poll for next expedition route', done: false },
            { id: 'rb-t4', kind: 'task', text: 'Trigger Versus Matchup overlay for co-op race', done: false },
            { id: 'rb-n2', kind: 'note', text: 'If chat hits **500 bits**, activate `Bonus Round` layout in OBS Layout Studio.' }
        ]
    }
];

const dummyDisplayVariables = [
    { name: 'hearts_river', type: 'number', value: 4.5, min: 0, max: 5, step: 0.5, resetValue: 5, description: 'River Vale hearts' },
    { name: 'hearts_sky', type: 'number', value: 3, min: 0, max: 5, step: 0.5, resetValue: 5, description: 'Sky Meadow hearts' },
    { name: 'boss_hp', type: 'number', value: 68, min: 0, max: 100, step: 1, resetValue: 100, description: 'Orbital Boss HP' },
    { name: 'squad_energy', type: 'number', value: 84, min: 0, max: 100, step: 1, resetValue: 100, description: 'Squad Energy' },
    {
        name: 'headlines',
        type: 'list',
        value: 'Tonight: Moon Harbor Co-Op Expedition starts at 8:00 PM',
        items: [
            'Tonight: Moon Harbor Co-Op Expedition starts at 8:00 PM',
            'Community Poll open: vote !a or !b for the next boss route',
            'New Personal Best split: 14:22 in Cloud Ridge'
        ]
    }
];

const dummyExtraDisplays = [
    variableDisplaysShared.normalizeDisplay({
        id: 'fictional-counter',
        name: 'Expedition Hearts Counter',
        kind: 'counter',
        counter: {
            sourceMode: 'variables',
            style: 'hearts',
            theme: 'cozy',
            variables: [
                { name: 'hearts_river', label: 'River Vale', cap: 5 },
                { name: 'hearts_sky', label: 'Sky Meadow', cap: 5 }
            ]
        }
    }),
    variableDisplaysShared.normalizeDisplay({
        id: 'fictional-meter',
        name: 'Boss Shield & Hype Meter',
        kind: 'meter',
        meter: {
            sourceMode: 'variables',
            style: 'bar',
            theme: 'esports',
            useThresholds: true,
            variables: [
                { name: 'boss_hp', label: 'Orbital Boss HP', cap: 100 },
                { name: 'squad_energy', label: 'Squad Energy', cap: 100 }
            ]
        }
    }),
    variableDisplaysShared.normalizeDisplay({
        id: 'fictional-ticker',
        name: 'Broadcast News Ticker',
        kind: 'ticker',
        ticker: {
            sourceMode: 'list',
            listVariable: 'headlines',
            theme: 'sports',
            badgeText: 'LIVE UPDATES',
            speed: 55
        }
    }),
    variableDisplaysShared.normalizeDisplay({
        id: 'fictional-bingo',
        name: 'Stream Night Bingo Card',
        kind: 'bingo',
        bingo: {
            theme: 'arcade',
            size: 5,
            freeSpace: true,
            freeSpaceLabel: 'FREE',
            stampStyle: 'dauber',
            prompts: mpBingoShared.DEFAULT_PROMPTS
        }
    }),
    variableDisplaysShared.normalizeDisplay({
        id: 'fictional-checklist',
        name: 'Speedrun Challenge Checklist',
        kind: 'checklist',
        checklist: {
            sourceMode: 'custom',
            theme: 'esports',
            title: 'Tonight\'s Run Goals',
            checkStyle: 'check',
            showProgress: true,
            showCount: true,
            highlightNext: true,
            items: [
                { text: 'Clear Opening Temple without taking damage' },
                { text: 'Unlock the Starlight Grapple Hook' },
                { text: 'Defeat Iron Warden under 3 minutes' },
                { text: 'Collect all 5 Sky Shards in one run' }
            ]
        }
    }),
    variableDisplaysShared.normalizeDisplay({
        id: 'fictional-carousel',
        name: 'Sponsor & Schedule Carousel',
        kind: 'carousel',
        carousel: {
            sourceMode: 'custom',
            theme: 'esports',
            layout: 'multi',
            visibleCards: 3,
            queueOpacity: 48,
            transition: 'slide',
            orderMode: 'weighted',
            gradient: { enabled: true, type: 'linear', angle: 135, from: '#0f172aeb', to: '#1e1b4beb' },
            slides: [
                { title: 'Join the Community Discord', subtitle: 'Squad up and vote on Friday game nights', badge: 'DISCORD', weight: 3, duration: 8, gradientColors: ['#312e81', '#1e1b4b'] },
                { title: 'Weekly Stream Schedule', subtitle: 'Live Tue, Thu & Sat at 7 PM EST', badge: 'SCHEDULE', weight: 2, duration: 10 },
                { title: 'Partner Gear — Code PULSE', subtitle: 'Save 15% on broadcast audio & lighting', badge: 'SPONSOR', weight: 4, duration: 12, accentColor: '#f59e0b' }
            ]
        }
    })
];

const tmpFixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-shots-'));
const dummyObsBordersService = obsBordersFactory.createObsBordersService({ dataDir: tmpFixtureDir, getVariableValues: () => ({}) });
const dummyObsBordersState = {
    ...dummyObsBordersService.getState(),
    obsConnected: true,
    luaPath: '/Users/streamer/StreamPulse/data/obs-borders/streampulse-borders.lua',
    manifestPath: '/Users/streamer/StreamPulse/data/obs-borders/manifest.json'
};
const dummyObsPatternsService = obsPatternsFactory.createObsPatternsService({ dataDir: tmpFixtureDir, getVariableValues: () => ({}) });
const dummyObsPatternsState = {
    ...dummyObsPatternsService.getState(),
    obsConnected: true,
    luaPath: '/Users/streamer/StreamPulse/data/obs-patterns/streampulse-patterns.lua',
    manifestPath: '/Users/streamer/StreamPulse/data/obs-patterns/manifest.json'
};
fs.rmSync(tmpFixtureDir, { recursive: true, force: true });

const dummyObsLayoutState = {
    enabled: true,
    obsConnected: true,
    version: 1,
    revision: 4,
    luaPath: '/Users/streamer/StreamPulse/data/obs-layout/streampulse-aspect.lua',
    manifestPath: '/Users/streamer/StreamPulse/data/obs-layout/manifest.json',
    sources: {
        'Facecam': { ratio: '4:3', resizeMode: 'lock-width', anchor: 'tr', zoom: 1, panX: 0, panY: 0 },
        'Game Capture': { ratio: '16:9', resizeMode: 'fit-slot', anchor: 'cc', zoom: 1, panX: 0, panY: 0 }
    },
    itemTransitions: {},
    sourcePools: [{
        id: 'pool-interview', name: 'Interview Cameras', conflictMode: 'swap',
        sources: [{ sourceName: 'Studio Camera', fit: 'fill', audioSources: ['Studio Mic'], audioMode: 'follow' },
            { sourceName: 'Guest Camera', fit: 'fit', audioSources: ['Guest Mic'], audioMode: 'follow' }]
    }],
    sourceSlots: [{
        id: 'slot-guest', name: 'Interview Guest', slotScene: 'Slot: Interview Guest', poolId: 'pool-interview',
        width: 1920, height: 1080, selectedSource: '', emptyMode: 'standby', standbySource: 'Guest Holding Scene', standbyFit: 'fit',
        sources: [{ sourceName: 'Studio Camera', fit: 'fill', audioSources: ['Studio Mic'], audioMode: 'follow' },
            { sourceName: 'Guest Camera', fit: 'fit', audioSources: ['Guest Mic'], audioMode: 'follow' }]
    }],
    sourceSlotPresets: [],
    layouts: [
        { id: 'lay-gameplay', name: 'Gameplay 16:9', sceneName: 'Main Show', durationMs: 500, easing: 'ease-in-out', items: [
            { sourceName: 'Game Capture', rect: { x: 48, y: 48, width: 1380, height: 776 }, visible: true },
            { sourceName: 'Facecam', rect: { x: 1468, y: 48, width: 404, height: 303 }, visible: true },
            { sourceName: 'Chat Overlay', rect: { x: 1468, y: 380, width: 404, height: 444 }, visible: true }
        ] },
        { id: 'lay-chatting', name: 'Just Chatting Focus', sceneName: 'Main Show', durationMs: 550, easing: 'ease-in-out', items: [
            { sourceName: 'Facecam', rect: { x: 120, y: 80, width: 1280, height: 720 }, visible: true },
            { sourceName: 'Chat Overlay', rect: { x: 1440, y: 80, width: 380, height: 720 }, visible: true }
        ] }
    ]
};

const dummyObsLayoutScene = {
    sceneName: 'Main Show',
    baseWidth: 1920,
    baseHeight: 1080,
    items: [
        {
            sceneItemId: 1, sceneItemIndex: 0, sourceName: 'Game Capture', inputKind: 'game_capture', isGroup: false,
            visible: true, locked: false, hasBorderFilter: true, hasAspectFilter: true, borderPad: 12, borderReach: 12,
            transform: { positionX: 48, positionY: 64, sourceWidth: 1920, sourceHeight: 1080, width: 1380, height: 776, scaleX: 0.71875, scaleY: 0.7185, boundsType: 'OBS_BOUNDS_NONE', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, alignment: 5 },
            rect: { left: 48, top: 64, width: 1380, height: 776, rotation: 0 },
            borderOuterRect: { left: 36, top: 52, width: 1404, height: 800 },
            contentRect: { left: 48, top: 64, width: 1380, height: 776 },
            aspect: dummyObsLayoutState.sources['Game Capture']
        },
        {
            sceneItemId: 2, sceneItemIndex: 1, sourceName: 'Facecam', inputKind: 'av_capture_input_v2', isGroup: false,
            visible: true, locked: false, hasBorderFilter: true, hasAspectFilter: true, borderPad: 14, borderReach: 14,
            transform: { positionX: 1468, positionY: 64, sourceWidth: 1280, sourceHeight: 960, width: 404, height: 303, scaleX: 0.3156, scaleY: 0.3156, boundsType: 'OBS_BOUNDS_NONE', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, alignment: 5 },
            rect: { left: 1468, top: 64, width: 404, height: 303, rotation: 0 },
            borderOuterRect: { left: 1454, top: 50, width: 432, height: 331 },
            contentRect: { left: 1468, top: 64, width: 404, height: 303 },
            aspect: dummyObsLayoutState.sources['Facecam']
        },
        {
            sceneItemId: 3, sceneItemIndex: 2, sourceName: 'Chat Overlay', inputKind: 'browser_source', isGroup: false,
            visible: true, locked: false, hasBorderFilter: false, hasAspectFilter: false, borderPad: 0, borderReach: 0,
            transform: { positionX: 1468, positionY: 408, sourceWidth: 404, sourceHeight: 432, width: 404, height: 432, scaleX: 1, scaleY: 1, boundsType: 'OBS_BOUNDS_NONE', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, alignment: 5 },
            rect: { left: 1468, top: 408, width: 404, height: 432, rotation: 0 },
            aspect: null
        }
    ]
};
dummyObsLayoutState.sourceStates = [
    { id: 'camera-corner', name: 'Corner', sceneName: 'Main Show', containerName: 'Main Show', sceneItemId: 2,
        sourceName: 'Facecam', applyMask: { transform: true, crop: true, visible: true },
        transform: { ...dummyObsLayoutScene.items[1].transform }, visible: true, durationMs: 450, transitionType: 'move', easing: 'ease-in-out', pathType: 'direct' },
    { id: 'camera-focus', name: 'Focus', sceneName: 'Main Show', containerName: 'Main Show', sceneItemId: 2,
        sourceName: 'Facecam', applyMask: { transform: true, crop: false, visible: true },
        transform: { ...dummyObsLayoutScene.items[1].transform, positionX: 120, positionY: 100, scaleX: 0.75, scaleY: 0.75 },
        visible: true, durationMs: 450, transitionType: 'move', easing: 'ease-in-out', pathType: 'custom', pathCurve: 0.28, waypoints: [{ x: 850, y: 420 }] }
];

const dummyMpBingoPack = mpBingoShared.defaultPack('default-race');
const dummyMpBingoOrderA = Array.from({ length: 25 }, (_, i) => i);
const dummyMpBingoOrderB = Array.from({ length: 25 }, (_, i) => (i * 7 + 3) % 25);
const dummyMpBingoOrderC = Array.from({ length: 25 }, (_, i) => (i * 11 + 5) % 25);
const dummyMpBingoState = {
    enabled: true,
    revision: 8,
    network: { lanIp: '192.168.1.42', lanIps: ['192.168.1.42'], port: 3000, lanOrigin: 'http://192.168.1.42:3000' },
    activePackId: dummyMpBingoPack.id,
    activePack: dummyMpBingoPack,
    packs: [dummyMpBingoPack],
    session: {
        hidden: false,
        locked: false,
        fourCorners: true,
        confirmCalls: true,
        focusedCardId: '',
        calledPrompts: [0, 4, 10],
        cards: [
            { id: 'card-nova', name: 'Nova', color: '#ef4444', token: 'fictionaltoken0001', order: dummyMpBingoOrderA, stamped: [0, 4, 10, 20] },
            { id: 'card-echo', name: 'Echo', color: '#3b82f6', token: 'fictionaltoken0002', order: dummyMpBingoOrderB, stamped: [1, 6, 11] },
            { id: 'card-pixel', name: 'Pixel', color: '#22c55e', token: 'fictionaltoken0003', order: dummyMpBingoOrderC, stamped: [2, 8] }
        ],
        claims: {
            '0': { cardId: 'card-nova', at: Date.now() - 90000 },
            '4': { cardId: 'card-nova', at: Date.now() - 60000 },
            '10': { cardId: 'card-echo', at: Date.now() - 45000 },
            '14': { cardId: 'card-pixel', at: Date.now() - 30000 },
            '20': { cardId: 'card-nova', at: Date.now() - 20000 }
        },
        pendingCalls: [
            { id: 'pend-1', cardId: 'card-nova', cell: 24, promptIndex: 23, requestedAt: Date.now() - 8000 },
            { id: 'pend-2', cardId: 'card-echo', cell: 7, promptIndex: 2, requestedAt: Date.now() - 3000 }
        ]
    },
    appearance: mpBingoShared.defaultAppearance()
};

async function run() {
    const router = staticRouter.createStaticRouter({ rootDir: path.join(__dirname, '..') });
    const serverInstance = http.createServer((req, res) => {
        if (/^\/(?:api|custom-overlay-assets|emote-cache)(?:\/|$)/.test(req.url)) {
            res.writeHead(404);
            res.end();
            return;
        }
        router.handleRequest(req, res);
    });
    await new Promise(resolve => serverInstance.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${serverInstance.address().port}`;

    console.log(`Connecting to ${baseUrl} to capture sanitized documentation screenshots...`);
    const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1600,1000']
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(() => {
        window.WebSocket = class extends window.EventTarget {
            static OPEN = 1;
            constructor() { super(); this.readyState = 3; }
            send() {}
            close() {}
        };
    });
    page.on('dialog', async d => { await d.accept(); });

    // Enable request interception to guarantee zero real streamer or chatter data
    let captureAssetPicker = false;
    let captureCompositeCredits = false;
    let capturePresentationOperator = false;
    await page.setRequestInterception(true);
    page.on('request', req => {
        const url = req.url();
        if (new URL(url).pathname.startsWith('/api/credit-suite')) {
            const pathname = new URL(url).pathname;
            const credits = capturePresentationOperator ? dummyOperatorPresentation : captureCompositeCredits ? dummyCompositeCredits : dummyCreditSuite;
            const body = pathname === '/api/credit-suite'
                ? { enabled: true, activeProjectId: credits.id, projects: [credits], revision: 1,
                    themes: creditSuiteEngine.buildDefaultThemes(), canvasPresets: creditSuiteEngine.CANVAS_PRESETS, blockTypes: creditSuiteEngine.BLOCK_TYPES }
                : capturePresentationOperator && pathname === '/api/credit-suite/status'
                    ? { enabled: true, mode: 'presentation', projectId: credits.id, projectName: credits.name,
                        cueId: 'opening', cueName: 'Welcome', nextCueId: 'segment', nextCueName: 'Community Spotlight',
                        cueIndex: 0, cueCount: 3, phase: 'holding', playing: true, manualHold: true,
                        buildCount: 2, buildIndex: 1, remainingBuilds: 1, timeSec: 18 }
                : capturePresentationOperator && pathname === '/api/credit-suite/cues/layers'
                    ? { ok: true, layers: [] }
                : pathname === '/api/credit-suite/data-sources'
                    ? { listVariables: [], variableSets: [], sessionCategories: [] }
                    : { ok: true, enabled: true, project: credits };
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        } else if (new URL(url).pathname === '/custom-overlay-assets/fictional-music.wav') {
            req.respond({ status: 200, contentType: 'audio/wav', body: getDummyCreditAudio() });
        } else if (new URL(url).pathname === '/api/custom-overlays/assets' && captureAssetPicker) {
            const names = ['Moon Harbor', 'Silver Meadow', 'Star Valley', 'Cloud Ridge', 'Aurora Coast', 'Lunar Summit', 'Orbit Garden', 'Violet Lagoon'];
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(names.map((label, index) => ({
                name: `fictional-picker-${index}.svg`, label, kind: 'image', size: 1536,
                url: `/custom-overlay-assets/fictional-picker-${index}.svg`,
                tags: index % 2 ? ['backgrounds'] : ['artwork'], caption: `Fictional ${label} scene`,
                modifiedAt: new Date(Date.UTC(2026, 2, 20 - index)).toISOString()
            }))) });
        } else if (page.url().includes('overlay-control.html') && new URL(url).pathname.startsWith('/api/')) {
            const badge = { id: 'fictional-host', name: 'Host badge', page: 'main', speakerBadge: {
                speaker: { name: 'Fictional Host', handle: '@fictionalhost', pronouns: 'they/them',
                    avatarSrc: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#233654" d="M0 0h64v64H0z"/><circle cx="32" cy="24" r="12" fill="#93b9ec"/><path d="M9 64v-5a23 23 0 0 1 46 0v5" fill="#93b9ec"/></svg>')}`,
                    callIn: { statusText: 'ON THE LINE', location: 'Remote studio' } },
                audio: { inputName: 'Host microphone' }
            } };
            const pathname = new URL(url).pathname;
            const data = pathname.endsWith('/speakers') ? { speakers: [badge, { ...badge, id: 'fictional-guest', name: 'Guest badge',
                speakerBadge: { ...badge.speakerBadge, speaker: { ...badge.speakerBadge.speaker, name: 'Fictional Guest' }, audio: { inputName: 'Guest audio' } } }] }
                : pathname === '/api/obs/audio-inputs' ? { connected: true, inputs: ['Host microphone', 'Guest audio'] }
                : pathname.endsWith('/page') ? { enabled: false } : { elements: [] };
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
        } else if (page.url().includes('config-editor') && new URL(url).pathname.startsWith('/api/')) {
            const pathname = new URL(url).pathname;
            const data = pathname === '/api/config' ? {
                broadcaster_name: 'FictionalStudio',
                banned_users: ['FictionalManualAccount'], exclude_users: ['FictionalBot'], twitch_ban_sync: { enabled: true },
                obs: { enabled: true, host: '127.0.0.1', port: 4455, hasPassword: true, motionEngine: 'auto', syncOnSave: false },
                speaker_badges_enabled: true, obs_scene_sync_enabled: false,
                obs_borders_enabled: true, obs_patterns_enabled: true, obs_layout_enabled: true,
                multiplayer_bingo_enabled: true, promo_creator_enabled: true,
                connection: {
                    port: 3000, broadcaster_name: 'FictionalStudio', broadcaster_id: '10042000',
                    ssn_server: 'wss://io.socialstream.ninja', ssn_session_configured: true,
                    twitch_client_configured: true, twitch_auth_mode: 'shared_device', subs_source: 'Twitch',
                    twitch_refresh_minutes: 10, twitch_stream_info_seconds: 30
                }
            }
                : pathname === '/api/twitch/auth/status' ? {
                    connected: true, mode: 'shared_device', clientId: 'fictional-client',
                    broadcasterConfigured: true, broadcasterSaved: true,
                    scopes: ['channel:read:subscriptions', 'channel:read:polls', 'channel:manage:broadcast', 'clips:edit']
                }
                : pathname === '/api/obs/status' ? { enabled: true, connected: true, obsVersion: '32.0', host: '127.0.0.1', port: 4455 }
                : pathname === '/api/twitch/bans' ? { enabled: true, count: 2, users: [{ id: 'fictional-1', login: 'fictionalblockedone' }, { id: 'fictional-2', login: 'fictionalblockedtwo' }], lastSyncAt: '2026-11-03T20:00:00Z', liveUpdates: true }
                : pathname === '/api/twitch/message-deletions' ? { enabled: true, events: 3, scopeReady: true, connected: true } : {};
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
        } else if (page.url().includes('custom-overlay-editor') && new URL(url).pathname.startsWith('/api/')) {
            const pathname = new URL(url).pathname;
            const data = pathname === '/api/custom-overlays/border-showcase' ? dummyCustomOverlay
                : pathname === '/api/custom-overlays' ? [dummyCustomOverlay]
                : pathname === '/api/alerts' ? { rules: [{ id: 'fictional-brb', name: 'BRB in 5 minutes' }, { id: 'fictional-follow', name: 'Welcome follower' }] }
                : pathname === '/api/variables' ? dummyVariablesPayload
                : pathname === '/api/variables/sets' ? { sets: dummyVariablesPayload.sets }
                : pathname === '/api/obs/status' ? { enabled: false, connected: false }
                : pathname === '/api/status' ? dummyStatus
                : pathname === '/api/config' ? {} : [];
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
        } else if (new URL(url).pathname === '/api/trivia') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
                status: 'idle', currentIndex: 0, totalQuestions: 1, activeQuestion: null,
                chatbotEnabled: true, chatVotingActive: false, playedQuestionIds: [],
                settings: { ...triviaModel.DEFAULT_SETTINGS, chatVoting: false },
                theme: triviaModel.DEFAULT_THEME, presets: [],
                questions: [{ id: 'fictional-quiz', category: 'Fictional Expedition', question: 'Which moon is the next expedition visiting?',
                    choices: ['Moon Harbor', 'Silver Meadow', 'Star Valley', 'Cloud Ridge'], correctIndex: 0, duration: 20 }]
            }) });
        } else if (url.includes('/api/promo-themes')) {
            req.respond({ status: 200, contentType: 'application/json', body: '[]' });
        } else if (url.includes('/api/promos')) {
            const pathname = new URL(url).pathname;
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(pathname === '/api/promos' ? [dummyPromo] : dummyPromo) });
        } else if (new URL(url).pathname === '/api/custom-overlays') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([dummyCustomOverlay]) });
        } else if (new URL(url).pathname.startsWith('/custom-overlay-assets/fictional-picker-')) {
            req.respond({ status: 200, contentType: 'image/svg+xml', body: dummyPromoImage });
        } else if (new URL(url).pathname === '/api/custom-overlays/assets') {
            req.respond({ status: 200, contentType: 'application/json', body: '[]' });
        } else if (url.includes('/custom-overlay-assets/promo-fictional-scene.svg')) {
            req.respond({ status: 200, contentType: 'image/svg+xml', body: dummyPromoImage });
        } else if (url === 'https://emotes.example/wave.svg') {
            req.respond({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#58a6ff"/><path d="M7 17q4-6 8 0t9 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>' });
        } else if (url.includes('/api/chatters/PixelKnight')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyDossierPixelKnight) });
        } else if (url.includes('/api/chatters')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyCommunityList) });
        } else if (new URL(url).pathname === '/api/twitch/rewards') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ rewards: [{ id: 'fictional-stretch', title: 'Fictional Stretch Break', cost: 250, enabled: true }] }) });
        } else if (url.includes('/api/alerts/events') || url.includes('/api/events')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyAlertEvents) });
        } else if (page.url().includes('/tools/alerts.html#sim') && new URL(url).pathname === '/api/alerts') {
            const data = alertModel.normalizeConfig({ settings: { enabled: true }, rules: [
                { id: 'fictional-redeem', name: 'Fictional Stretch Break', trigger: 'redeem', conditions: { rewardIds: ['fictional-stretch'] },
                    variants: [{ title: '{{alert.user}} redeemed {{alert.reward}}' }] }
            ] });
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...data, queue: { pending: [], history: [] } }) });
        } else if (url.endsWith('/api/alerts') || url.includes('/api/alerts?')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyAlertsState) });
        } else if (url.includes('/api/chat-log')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyChatLog) });
        } else if (url.includes('/api/chat')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummySessionData) });
        } else if (url.includes('/api/sessions')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummySessionsList) });
        } else if (url.includes('/api/highlights')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyHighlights) });
        } else if (url.includes('/api/polls/active') || url.includes('/api/polls/status') || url.includes('/api/polls/latest')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', poll: page.url().includes('capture=library') ? null : dummyActivePoll }) });
        } else if (url.includes('/api/polls/presets')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        } else if (url.includes('/api/polls/tournament/presets')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', presets: [dummyPollTournamentTemplate] }) });
        } else if (url.includes('/api/polls/tournament/history')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', history: dummyPollTournamentHistory }) });
        } else if (url.includes('/api/polls/tournament')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', tournament: dummyPollTournament }) });
        } else if (url.includes('/api/tournament/presets')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        } else if (url.includes('/api/tournament/drafts') || url.includes('/api/tournament/history')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        } else if (url.includes('/api/tournament')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', tournament: dummyTournament }) });
        } else if (url.includes('/api/matchup/history') || url.includes('/api/matchup/queue')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        } else if (url.includes('/api/matchup')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', matchup: dummyMatchup }) });
        } else if (url.includes('/api/chatbot')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyChatbotSnapshot) });
        } else if (page.url().includes('operator.html') && new URL(url).pathname === '/api/custom-overlays') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify([dummyOperatorOverlay]) });
        } else if (new URL(url).pathname === '/api/custom-overlays/border-showcase') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(page.url().includes('operator.html') ? dummyOperatorOverlay : dummyCustomOverlay) });
        } else if (new URL(url).pathname === '/api/game-plan' || new URL(url).pathname === '/api/game-plan/overlay') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyGamePlan) });
        } else if (new URL(url).pathname === '/api/tier-list/presets') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ presets: dummyTierList.presets }) });
        } else if (new URL(url).pathname === '/api/tier-list') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyTierList) });
        } else if (new URL(url).pathname === '/api/operator/runbooks') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, runbooks: dummyOperatorRunbooks }) });
        } else if (new URL(url).pathname === '/api/operator' || new URL(url).pathname === '/api/operator/profiles') {
            const profile = capturePresentationOperator ? dummyPresentationProfile : dummyOperatorProfile;
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 1, activeProfileId: 'main-show', profiles: [profile], profile, runbooks: dummyOperatorRunbooks }) });
        } else if (new URL(url).pathname.startsWith('/api/operator/')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, profile: dummyOperatorProfile, runbook: dummyOperatorRunbooks[0], runbooks: dummyOperatorRunbooks }) });
        } else if (new URL(url).pathname === '/api/palettes') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyPalettesPayload) });
        } else if (new URL(url).pathname === '/api/obs-borders' || new URL(url).pathname === '/api/obs-borders/status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyObsBordersState) });
        } else if (new URL(url).pathname === '/api/obs-borders/obs-status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ connected: true, scenes: ['Main Show', 'Intermission'], sources: ['Facecam', 'Game Capture'] }) });
        } else if (new URL(url).pathname === '/api/obs-patterns' || new URL(url).pathname === '/api/obs-patterns/status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyObsPatternsState) });
        } else if (new URL(url).pathname === '/api/obs-patterns/obs-status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ connected: true, scenes: ['Main Show', 'Intermission'], sources: ['Pattern Backdrop'] }) });
        } else if (new URL(url).pathname === '/api/obs-layout' || new URL(url).pathname === '/api/obs-layout/status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyObsLayoutState) });
        } else if (new URL(url).pathname === '/api/obs-layout/source-slots/obs-catalog') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
                connected: true, scenes: ['Main Show', 'Intermission', 'Guest Holding Scene', 'Slot: Interview Guest'],
                inputs: [{ inputName: 'Studio Camera' }, { inputName: 'Guest Camera' }], audioInputs: ['Studio Mic', 'Guest Mic'],
                slotSync: { 'slot-guest': { status: 'in_sync', detail: 'Managed OBS inputs match the saved slot.',
                    placements: [{ sceneName: 'Main Show', sourceName: 'Frame: Interview Guest', mode: 'bordered', borderProfileId: 'dual-gradient' }] } }
            }) });
        } else if (new URL(url).pathname === '/api/obs-layout/source-slots') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyObsLayoutState) });
        } else if (new URL(url).pathname === '/api/obs-layout/scenes') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ scenes: ['Main Show', 'Intermission', 'Starting Soon'], currentProgramSceneName: 'Main Show' }) });
        } else if (new URL(url).pathname === '/api/obs-layout/source-states/status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
                states: dummyObsLayoutState.sourceStates, enabled: true, obsConnected: true,
                items: [{ sceneName: 'Main Show', containerName: 'Main Show', sceneItemId: 2, sourceName: 'Facecam',
                    status: 'active', activeStateIds: ['camera-corner'], lastStateId: 'camera-corner', error: null }]
            }) });
        } else if (new URL(url).pathname === '/api/obs-layout/scene') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyObsLayoutScene) });
        } else if (new URL(url).pathname === '/api/obs-layout/transition-kinds') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ kinds: ['fade_transition', 'slide_transition', 'swipe_transition'] }) });
        } else if (new URL(url).pathname === '/api/multiplayer-bingo' || new URL(url).pathname === '/api/multiplayer-bingo/overlay') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyMpBingoState) });
        } else if (new URL(url).pathname.startsWith('/api/bingo/play/')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
                pack: dummyMpBingoPack,
                cardId: 'card-nova',
                session: dummyMpBingoState.session,
                appearance: dummyMpBingoState.appearance
            }) });
        } else if (new URL(url).pathname === '/api/timers') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyTimersPayload) });
        } else if (new URL(url).pathname === '/api/alerts/rules') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyAlertsState) });
        } else if (new URL(url).pathname === '/api/alerts/queue') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({
                queue: {
                    pending: 2,
                    paused: false,
                    muted: false,
                    current: { id: 'q-cur', title: 'Resub: CosmicVoyager · 12 months', type: 'resub' },
                    waiting: [
                        { id: 'w1', title: 'Bits: PixelKnight · 500 bits', type: 'cheer' },
                        { id: 'w2', title: 'Raid: RetroSamurai · 45 viewers', type: 'raid' }
                    ],
                    history: [
                        { id: 'h1', title: 'Follow: StarGazer', type: 'follow' },
                        { id: 'h2', title: 'Gift Sub: NebulaFox -> ArcadeHero', type: 'sub' }
                    ]
                }
            }) });
        } else if (new URL(url).pathname === '/api/music/now-playing') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ state: 'playing', track: 'Starlight Circuit', artist: 'Fictional Ensemble', album: 'Moon Harbor OST', artworkUrl: '' }) });
        } else if (new URL(url).pathname === '/api/music/overlay') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ visible: true }) });
        } else if (new URL(url).pathname === '/api/music' || new URL(url).pathname === '/api/music/status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: true, state: 'playing', playing: true, track: 'Starlight Circuit', artist: 'Fictional Ensemble', album: 'Moon Harbor OST', visible: true }) });
        } else if (new URL(url).pathname === '/api/features') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ features: { alerts: true, timers: true, subathon: false, overlays: true, variables: true, music: true, variableSets: true } }) });
        } else if (new URL(url).pathname === '/api/variable-displays') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ displays: [inventoryFixture.display, inventoryFixture.table, inventoryFixture.badge, ...dummyExtraDisplays], revision: 1 }) });
        } else if (new URL(url).pathname.startsWith('/api/variable-displays/') && new URL(url).pathname.endsWith('/bingo')) {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'fictional-bingo', state: { order: dummyMpBingoOrderA, stamped: [0, 4, 6, 12, 18, 24] } }) });
        } else if ((page.url().includes('variable-displays.html') || page.url().includes('linked=1')) && new URL(url).pathname === '/api/variables') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ variables: dummyDisplayVariables, sets: inventoryFixture.sets, variableSetsEnabled: true }) });
        } else if (new URL(url).pathname === '/api/variables') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(dummyVariablesPayload) });
        } else if (new URL(url).pathname === '/api/variables/sets') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ sets: dummyVariablesPayload.sets }) });
        } else if (new URL(url).pathname === '/api/status') {
            req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(capturePresentationOperator
                ? { ...dummyStatus, modules: { ...dummyStatus.modules, creditSuite: true } } : dummyStatus) });
        } else if (new URL(url).pathname.startsWith('/api/')) {
            req.respond({ status: 200, contentType: 'application/json', body: '{}' });
        } else {
            req.continue();
        }
    });

    const targets = [
        {
            url: `${baseUrl}/placeholders.html?linked=1`,
            file: 'linked-placeholders.png',
            action: async p => {
                await p.setViewport({ width: 1366, height: 768, deviceScaleFactor: 2 });
                await p.waitForSelector('[data-copy="{{var.schedule_1_p1.field.name}}"]');
                await p.type('#q', 'River Vale');
                await p.waitForSelector('[data-copy="{{var.schedule_1_p1.field.name}}"]');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html`,
            file: 'display-library.png',
            action: async p => {
                await p.setViewport({ width: 1366, height: 768, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-list');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-schedule`,
            file: 'table-builder.png',
            action: async p => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview .sp-display-table');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-badges`,
            file: 'badge-display-builder.png',
            action: async p => {
                await p.setViewport({ width: 1366, height: 768, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview .sp-variable-display .sp-image-group');
                await p.$eval('#ig-zone-blueprint', node => node.scrollIntoView({ block: 'start' }));
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-inventory`,
            file: 'inventory-builder.png',
            action: async p => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview .sp-variable-display');
            }
        },
        {
            url: `${baseUrl}/tools/trivia.html`,
            file: 'trivia-gameplay-settings.png',
            action: async p => {
                await p.waitForFunction(() => document.getElementById('chatbot-status-pill')?.textContent === 'Chat voting off');
                await p.evaluate(() => document.getElementById('cfg-chat-voting').closest('.panel').scrollIntoView({ block: 'center' }));
            }
        },
        {
            url: `${baseUrl}/custom-overlay-editor.html?id=border-showcase`,
            file: 'speaker-badge-style.png',
            wait: 1000,
            action: async p => {
                await p.waitForFunction(() => window.editorState?.overlay?.elements?.length);
                await p.evaluate(async () => {
                    const { state, prefs, createElementData, setSelection } = await import('/js/editor/editor-state.js');
                    const { renderAll } = await import('/js/editor/editor-main.js');
                    const { applyView } = await import('/js/editor/editor-canvas.js');
                    const samples = [
                        ['horizontal', 70, 90, 610, 110],
                        ['compact-pill', 70, 280, 610, 72],
                        ['cspan-banner', 70, 420, 610, 110],
                        ['vertical-card', 760, 90, 250, 360],
                        ['avatar-only', 835, 550, 100, 100]
                    ];
                    state.overlay.canvas = { width: 1180, height: 780, background: '#10172a' };
                    state.overlay.elements = samples.map(([layout, x, y, width, height], index) => {
                        const element = createElementData('speaker-badge');
                        Object.assign(element, { id: `fictional-speaker-${index}`, name: `${layout} badge`, x, y, width, height, _simulateSpeaking: index % 2 === 0 });
                        Object.assign(element.style, { fontSize: 20, fontWeight: '600', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.2,
                            gradient: { enabled: true, from: '#1f6feb', to: '#8957e5', angle: 135 } });
                        element.speakerBadge.layout = layout;
                        Object.assign(element.speakerBadge.speaker, { name: layout === 'compact-pill' || layout === 'vertical-card' ? 'Guest' : 'Fictional Guest',
                            handle: '@fictionalguest', pronouns: 'they/them', showPronouns: layout !== 'compact-pill',
                            callIn: { enabled: true, statusText: 'CALLING IN', location: 'Remote studio', statusColor: '#a5f3fc', showLocation: layout !== 'compact-pill' } });
                        element.speakerBadge.reaction.activeColor = '#a5f3fc';
                        return element;
                    });
                    prefs.live = false;
                    state.zoom = 0.7; state.pan = { x: 25, y: 35 }; state.autoFit = false;
                    renderAll(); applyView(); setSelection(['fictional-speaker-0']);
                    document.querySelector('[data-inspector-tab="style"]').click();
                });
            }
        },
        {
            url: `${baseUrl}/config-editor.html#modules`,
            file: 'obs-scene-sync.png',
            wait: 1000,
            action: async p => {
                await p.waitForSelector('#cfg-obs-scene-sync-enabled');
                await p.$eval('#cfg-obs-scene-sync-enabled', input => input.closest('.module-card').scrollIntoView({ block: 'center' }));
            }
        },
        {
            url: `${baseUrl}/config-editor.html#connection`,
            file: 'obs-connection.png',
            wait: 1000,
            action: async p => {
                await p.setViewport({ width: 1440, height: 960, deviceScaleFactor: 2 });
                await p.waitForSelector('#pane-connection:not([hidden]) #cfg-obs-host');
                await p.waitForFunction(() => document.getElementById('badge-twitch')?.textContent === 'Connected');
                await p.evaluate(() => window.scrollTo(0, 0));
            }
        },
        {
            url: `${baseUrl}/overlay-control.html?id=fictional-panel`,
            file: 'overlay-control-speakers.png',
            wait: 1000,
            action: async p => {
                await p.click('#tab-speakers');
                await p.waitForSelector('[data-speaker-form="fictional-host"]');
            }
        },
        {
            url: `${baseUrl}/config-editor.html`,
            file: 'twitch-ban-sync.png',
            wait: 1200,
            action: async p => {
                await p.click('[data-tab="general"]');
                await p.waitForFunction(() => document.querySelector('#cfg-ban-status').textContent.includes('2 permanent bans'));
                await p.evaluate(() => {
                    const accounts = document.querySelector('#cfg-ban-users').closest('details');
                    accounts.open = true;
                    accounts.closest('.card').scrollIntoView({ block: 'center' });
                });
            }
        },
        {
            url: `${baseUrl}/promo-creator.html?id=fictional-promo`,
            file: 'promo-creator.png',
            wait: 1200,
            action: async p => {
                await p.setViewport({ width: 1600, height: 1600, deviceScaleFactor: 2 });
                await p.waitForFunction(() => document.body.textContent.includes('Tonight,'));
                await p.waitForFunction(() => document.querySelector('img[src*="promo-fictional-scene"]')?.naturalWidth > 0);
                await p.click('#rail-tab-appearance');
            }
        },
        {
            url: `${baseUrl}/dashboard.html`,
            file: 'dashboard.png',
            wait: 1500
        },
        {
            url: `${baseUrl}/custom-overlay-editor.html?id=border-showcase&select=elem-neon`,
            file: 'custom-overlay-studio.png',
            wait: 2500,
            action: async (p) => {
                await p.click('[data-inspector-tab="style"]');
                if (await p.$('#load-error')) throw new Error('Editor failed to load the fictional screenshot fixture');
                await p.evaluate(() => {
                    if (window.fitView) window.fitView(true);
                });
                await new Promise(r => setTimeout(r, 800));
            }
        },
        {
            url: `${baseUrl}/custom-overlay-editor.html?id=border-showcase`,
            file: 'image-placeholder-source.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.evaluate(async () => {
                    const { state, prefs, createElementData } = await import('/js/editor/editor-state.js');
                    const { renderProperties } = await import('/js/editor/editor-inspector.js');
                    const { renderCanvas, fitView } = await import('/js/editor/editor-canvas.js');
                    const { renderLayers } = await import('/js/editor/editor-layers.js');
                    const image = createElementData('image', {
                        id: 'fictional-artwork', name: 'Live scene artwork', page: 'page-1',
                        x: 100, y: 200, width: 1140, height: 620,
                        src: '{{var.scene_art}}', style: { objectFit: 'cover', borderRadius: 16 }
                    });
                    state.liveStatus.customVars = [...(state.liveStatus.customVars || []),
                        { name: 'scene_art', type: 'image', value: '/custom-overlay-assets/promo-fictional-scene.svg' }];
                    state.overlay.elements.push(image);
                    state.selectedIds = new Set([image.id]);
                    prefs.live = true;
                    renderCanvas(); renderLayers(); renderProperties(); fitView(true);
                });
                await p.click('[data-inspector-tab="content"]');
                await p.waitForFunction(() => document.querySelector('.canvas-element img[src*="promo-fictional-scene"]')?.naturalWidth > 0);
            }
        },
        {
            url: `${baseUrl}/custom-overlay-editor.html?id=border-showcase`,
            file: 'asset-picker.png',
            wait: 1500,
            action: async p => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.evaluate(async () => {
                    const { state, createElementData } = await import('/js/editor/editor-state.js');
                    const { openAssetPicker } = await import('/js/editor/editor-main.js');
                    const element = createElementData('image', { id: 'fictional-picker-art', name: 'Scene artwork', page: 'page-1' });
                    state.overlay.elements.push(element);
                    await openAssetPicker(element.id);
                });
                await p.waitForFunction(() => document.querySelectorAll('#asset-grid .asset-tile').length === 8);
                await p.waitForFunction(() => [...document.querySelectorAll('#asset-grid img')].every(img => img.complete && img.naturalWidth > 0));
            }
        },
        {
            url: `${baseUrl}/randomizer-editor.html`,
            file: 'randomizer-studio.png',
            wait: 1500
        },
        {
            url: `${baseUrl}/credits-editor.html`,
            file: 'credits-studio.png',
            wait: 1500
        },
        {
            url: `${baseUrl}/game-plan-editor.html`,
            file: 'game-plan-studio.png',
            wait: 2000,
            action: async (p) => {
                await p.evaluate(() => {
                    const calBtn = document.querySelector('[data-view="calendar"]');
                    if (calBtn) calBtn.click();
                });
                await new Promise(r => setTimeout(r, 1000));
            }
        },
        {
            url: `${baseUrl}/analytics.html`,
            file: 'community-directory.png',
            wait: 1500,
            action: async (p) => {
                await p.evaluate(() => {
                    const crmTab = document.querySelector('.tab-btn[data-tab="crm"]');
                    if (crmTab) crmTab.click();
                });
                await new Promise(r => setTimeout(r, 1000));
            }
        },
        {
            url: `${baseUrl}/analytics.html`,
            file: 'chatter-dossier.png',
            wait: 1500,
            action: async (p) => {
                await p.evaluate(() => {
                    const crmTab = document.querySelector('.tab-btn[data-tab="crm"]');
                    if (crmTab) crmTab.click();
                });
                await new Promise(r => setTimeout(r, 800));
                await p.evaluate(() => {
                    if (typeof window.openChatterDossier === 'function') {
                        window.openChatterDossier('PixelKnight');
                    } else {
                        const firstChatter = document.querySelector('.crm-user-link, [data-chatter="PixelKnight"]');
                        if (firstChatter) firstChatter.click();
                    }
                });
                await new Promise(r => setTimeout(r, 1000));
            }
        },
        {
            url: `${baseUrl}/analytics.html`,
            file: 'chatter-dossier-activity.png',
            wait: 1500,
            action: async (p) => {
                await p.evaluate(() => document.querySelector('.tab-btn[data-tab="crm"]')?.click());
                await new Promise(r => setTimeout(r, 800));
                await p.evaluate(() => window.openChatterDossier('PixelKnight'));
                await p.waitForSelector('#dos-tab-activity');
                await new Promise(r => setTimeout(r, 500));
                await p.click('#dos-tab-activity');
                await new Promise(r => setTimeout(r, 500));
            }
        },
        {
            url: `${baseUrl}/alert-queue.html`,
            file: 'alert-queue.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 440, height: 680, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/overlays/randomizer.html?preset=jackbox`,
            file: 'randomizer-overlay.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/sessions.html`,
            file: 'overview-chat-log.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 860, deviceScaleFactor: 2 });
                await p.evaluate(async () => {
                    const firstSession = document.querySelector('.session-item');
                    if (firstSession) {
                        firstSession.click();
                        await new Promise(r => setTimeout(r, 800));
                        const chatBtn = Array.from(document.querySelectorAll('.detail-header-actions button')).find(b => b.textContent.includes('Chat Log'));
                        if (chatBtn) chatBtn.click();
                    }
                });
                await new Promise(r => setTimeout(r, 1200));
            }
        },
        {
            url: `${baseUrl}/overlays/credits.html?preview=true`,
            file: 'overview-credits-roll.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
                await p.evaluate(() => {
                    document.body.style.backgroundColor = '#0d1117';
                    const container = document.getElementById('credits-container');
                    if (container) {
                        container.style.position = 'relative';
                        container.style.top = '0';
                        container.style.display = 'block';
                        container.style.opacity = '1';
                        container.style.padding = '40px 60px';
                        container.style.maxWidth = '800px';
                        container.style.margin = '0 auto';
                        container.style.textAlign = 'center';
                        container.innerHTML = `
                            <div class="section" style="margin-bottom:32px;">
                                <h1 style="font-size:2.8rem;margin-bottom:8px;color:#fff;letter-spacing:1px;font-family:'Jersey 20',sans-serif;">Thank you for watching!</h1>
                                <h3 style="font-size:1.4rem;color:#8b949e;font-family:'Jersey 20',sans-serif;">Broadcast Credits · Six Year Anniversary Special</h3>
                            </div>
                            <div class="section" style="margin-bottom:32px;">
                                <h2 style="font-size:1.8rem;color:#58a6ff;margin-bottom:12px;text-transform:uppercase;letter-spacing:2px;font-family:'Jersey 20',sans-serif;">Subscribers</h2>
                                <div style="display:flex;justify-content:center;gap:24px;flex-wrap:wrap;font-size:1.4rem;color:#c9d1d9;font-family:'Jersey 20',sans-serif;">
                                    <span>PixelKnight</span>
                                    <span>CosmicVoyager</span>
                                    <span>RetroSamurai</span>
                                    <span>NebulaFox</span>
                                </div>
                            </div>
                            <div class="section" style="margin-bottom:32px;">
                                <h2 style="font-size:1.8rem;color:#e3b341;margin-bottom:12px;text-transform:uppercase;letter-spacing:2px;font-family:'Jersey 20',sans-serif;">Cheerers &amp; Supporters</h2>
                                <div style="display:flex;justify-content:center;gap:24px;flex-wrap:wrap;font-size:1.4rem;color:#c9d1d9;font-family:'Jersey 20',sans-serif;">
                                    <span>RetroSamurai (500 bits)</span>
                                    <span>PixelKnight (250 bits)</span>
                                </div>
                            </div>
                            <div class="section" style="margin-bottom:32px;">
                                <h2 style="font-size:1.8rem;color:#3fb950;margin-bottom:12px;text-transform:uppercase;letter-spacing:2px;font-family:'Jersey 20',sans-serif;">Today's Chatters</h2>
                                <div style="display:flex;justify-content:center;gap:18px;flex-wrap:wrap;font-size:1.3rem;color:#c9d1d9;font-family:'Jersey 20',sans-serif;max-width:650px;margin:0 auto;">
                                    <span>ArcadeHero</span>
                                    <span>StarGazer</span>
                                    <span>CosmicVoyager</span>
                                    <span>PixelKnight</span>
                                    <span>NebulaFox</span>
                                    <span>RetroSamurai</span>
                                </div>
                            </div>
                            <div class="section closing" style="margin-top:36px;">
                                <h2 style="font-size:1.8rem;color:#fff;font-family:'Jersey 20',sans-serif;">Thanks for being part of the community!</h2>
                            </div>
                        `;
                    }
                });
                await new Promise(r => setTimeout(r, 600));
            }
        },
        {
            url: `${baseUrl}/overlays/game-plan.html?mode=ticker&theme=dark`,
            file: 'game-plan-overlay-ticker.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 180, deviceScaleFactor: 2 });
                await p.waitForSelector('.ticker-bar');
                await p.evaluate(() => { document.documentElement.style.background = '#0b1120'; });
            }
        },
        {
            url: `${baseUrl}/overlays/game-plan.html?mode=schedule&theme=dark&max=4`,
            file: 'game-plan-overlay-schedule.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1200, height: 320, deviceScaleFactor: 2 });
                await p.waitForSelector('.view-schedule .schedule-card');
                await p.evaluate(() => { document.documentElement.style.background = '#0b1120'; });
            }
        },
        {
            url: `${baseUrl}/overlays/game-plan.html?mode=checklist&theme=dark&max=4`,
            file: 'game-plan-overlay-checklist.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 460, height: 480, deviceScaleFactor: 2 });
                await p.waitForSelector('.view-checklist .checklist-item');
                await p.evaluate(() => { document.documentElement.style.background = '#0b1120'; });
            }
        },
        {
            url: `${baseUrl}/operator.html?profile=main-show`,
            file: 'operator-studio.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('.op-board-card');
            }
        },
        {
            url: `${baseUrl}/operator.html?profile=main-show&dock=1`,
            file: 'operator-dock.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 340, height: 780, deviceScaleFactor: 2 });
                await p.waitForSelector('.op-board-card');
                await p.evaluate(() => {
                    const details = document.querySelector('[data-alert-queue-details]');
                    if (details) details.open = true;
                });
                await new Promise(r => setTimeout(r, 200));
            }
        },
        {
            url: `${baseUrl}/operator.html?profile=main-show&dock=1`,
            file: 'operator-presentation.png',
            action: async p => {
                await p.setViewport({ width: 440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('[data-cs-project-id="fictional-show"]');
            }
        },
        {
            url: `${baseUrl}/tools/tier-list.html`,
            file: 'tier-list-studio.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#tier-board .tier-row');
            }
        },
        {
            url: `${baseUrl}/overlays/tier-list.html?theme=dark`,
            file: 'tier-list-overlay.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
                await p.waitForSelector('#overlay-board > *');
                await p.evaluate(() => { document.documentElement.style.background = '#0b1120'; });
            }
        },
        {
            url: `${baseUrl}/overlay-url-wizard.html`,
            file: 'wizard-credits-overlay.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/game-plan-url-wizard.html`,
            file: 'wizard-game-plan.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/timer-url-wizard.html`,
            file: 'wizard-timer.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/music-url-wizard.html`,
            file: 'wizard-music.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/milestone-url-wizard.html`,
            file: 'wizard-milestone.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/polls.html`,
            file: 'polls-studio.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/polls.html?capture=library`,
            file: 'polls-library.png',
            wait: 1500,
            action: async p => {
                await p.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 2 });
                await p.click('#tab-btn-templates');
                await p.waitForSelector('[data-history-id]', { visible: true });
            }
        },
        {
            url: `${baseUrl}/overlays/poll.html?preview=1`,
            file: 'poll-overlay.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 640, height: 420, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/versus.html`,
            file: 'tournament-studio.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.evaluate(() => {
                    const btn = document.getElementById('tab-btn-tourney');
                    if (btn) btn.click();
                });
                await p.waitForFunction(() => document.body.textContent.includes('Community Retro Championship'));
                await new Promise(r => setTimeout(r, 1000));
            }
        },
        {
            url: `${baseUrl}/overlays/tournament.html?preview=1&layout=tree`,
            file: 'tournament-overlay.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/versus.html`,
            file: 'versus-studio.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.evaluate(() => {
                    const btn = document.getElementById('tab-btn-matchup');
                    if (btn) btn.click();
                });
                await p.waitForFunction(() => document.body.textContent.includes('PixelKnight') && document.body.textContent.includes('CosmicVoyager'));
                await new Promise(r => setTimeout(r, 1000));
            }
        },
        {
            url: `${baseUrl}/overlays/matchup.html?preview=1&layout=fgc`,
            file: 'matchup-overlay.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 180, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/chatbot.html`,
            file: 'chatbot-studio.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/tools/alerts.html#sim`,
            file: 'alerts-reward-simulator.png',
            wait: 1200,
            action: async p => {
                await p.select('#sim-type', 'redeem');
                await p.waitForSelector('#sim-reward option[value="fictional-stretch"]');
                await p.select('#sim-reward', 'fictional-stretch');
                await p.$eval('#sim-text', input => { input.value = 'Time for a fictional stretch break!'; });
            }
        },
        {
            url: `${baseUrl}/tools/alerts.html`,
            file: 'alerts-studio.png',
            wait: 2000,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
            }
        },
        {
            url: `${baseUrl}/custom-overlay-editor.html?id=border-showcase`,
            file: 'alert-looks.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.evaluate(async image => {
                    const { state, prefs, createElementData, alertLookSelection } = await import('/js/editor/editor-state.js');
                    const { renderProperties } = await import('/js/editor/editor-inspector.js');
                    const { renderCanvas, fitView } = await import('/js/editor/editor-canvas.js');
                    const { renderLayers } = await import('/js/editor/editor-layers.js');
                    const el = createElementData('alert', {
                        id: 'fictional-alert', page: 'page-1', x: 380, y: 300, width: 900, height: 460,
                        style: { fontFamily: 'sans-serif', fontWeight: '700', verticalAlign: 'bottom', textAlign: 'center' },
                        alert: { sampleImage: `data:image/svg+xml,${encodeURIComponent(image)}`, looks: [{
                            id: 'poster', name: 'Break card', ruleIds: ['fictional-brb'],
                            alert: { layout: 'media', hideMessage: true, mediaFit: 'cover', titleSize: 60, titleColor: '#ffffff', padding: 28 },
                            style: { fontFamily: 'sans-serif', fontWeight: '700', textAlign: 'center', verticalAlign: 'bottom', borderRadius: 24 },
                            mediaFilter: {}
                        }] }
                    });
                    state.overlay.elements = [el];
                    state.selectedIds = new Set([el.id]);
                    alertLookSelection.set(el.id, 'poster');
                    prefs.inspectorTabs.alert = 'style';
                    renderProperties(); renderCanvas(); renderLayers(); fitView(true);
                    const node = state.nodes.get(el.id);
                    node._alertHandle?.stop();
                    node._alertHandle = window.OverlayShared.playAlert(node, el, {
                        title: 'Back in 5 minutes', message: 'This message is hidden', image: el.alert.sampleImage,
                        ruleId: 'fictional-brb', animIn: 'none', durationMs: 3600000
                    }, { sound: false });
                }, dummyPromoImage);
                await p.waitForSelector('#alert-look-select');
            }
        },
        {
            url: `${baseUrl}/tools/placeholders.html#variables`,
            file: 'variables-directory.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#vars-list > *');
                await p.click('[data-select-variable="title_size"]');
            }
        },
        {
            url: `${baseUrl}/tools/placeholders.html#sets`,
            file: 'variable-sets-roster.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.evaluate(() => {
                    const btn = document.querySelector('[data-t="sets"]');
                    if (btn) btn.click();
                });
                await p.waitForSelector('.set-workspace[data-set-card="squad"]');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-badges`,
            file: 'badge-builder-studio.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1366, height: 768, deviceScaleFactor: 2 });
                await p.waitForSelector('#badge-design-controls');
                await p.waitForSelector('#display-preview .sp-variable-display .sp-image-group');
                await p.$eval('#ig-zone-blueprint', node => node.scrollIntoView({ block: 'start' }));
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-counter`,
            file: 'counter-display-builder.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview > div > *');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-meter`,
            file: 'meter-display-builder.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview > div > *');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-ticker`,
            file: 'ticker-display-builder.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview > div > *');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-bingo`,
            file: 'bingo-display-builder.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview .sp-variable-display');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-checklist`,
            file: 'checklist-display-builder.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview .sp-variable-display');
            }
        },
        {
            url: `${baseUrl}/variable-displays.html?id=fictional-carousel`,
            file: 'carousel-display-builder.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('#display-preview .sp-variable-display');
            }
        },
        {
            url: `${baseUrl}/operator.html?profile=main-show#tab=runbook`,
            file: 'operator-runbook.png',
            wait: 1500,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('.op-rb-item, .op-rb-card, .op-runbook-grid');
            }
        },
        {
            url: `${baseUrl}/tools/obs-borders.html`,
            file: 'obs-borders-studio.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('[data-ob-tab="designer"]');
                await p.click('[data-ob-tab="designer"]');
                await p.waitForSelector('canvas', { visible: true });
                await new Promise(r => setTimeout(r, 800));
            }
        },
        {
            url: `${baseUrl}/tools/obs-patterns.html`,
            file: 'obs-patterns-studio.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('[data-op-tab="designer"]');
                await p.click('[data-op-tab="designer"]');
                await p.waitForSelector('canvas', { visible: true });
                await new Promise(r => setTimeout(r, 800));
            }
        },
        {
            url: `${baseUrl}/tools/obs-layout.html`,
            file: 'obs-layout-studio.png',
            wait: 1800,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
                await p.waitForSelector('.ol-box, #ol-stage-wrap');
                await p.waitForSelector('[data-layer-id="2"]');
                await p.click('[data-layer-id="2"]');
                await p.click('#ol-show-distances');
                await p.click('[data-left-tab="states"]');
                await p.click('[data-state-row="camera-focus"] [data-state-action="preview"]');
                await p.select('#ol-state-from', 'camera-corner');
                await p.$eval('#ol-state-scrub', input => { input.value = '35'; input.dispatchEvent(new Event('input', { bubbles: true })); });
            }
        },
        {
            url: `${baseUrl}/tools/obs-layout.html`,
            file: 'obs-source-slots.png',
            wait: 1000,
            action: async p => {
                await p.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 2 });
                await p.click('[data-ol-tab="slots"]');
                await p.waitForSelector('#ol-mgr-obs-pill.is-ok');
                await p.waitForSelector('[data-mgr-slot-id="slot-guest"] [data-empty-mode="standby"].is-active');
                await p.click('[data-mgr-edit-btn="slot-guest"]');
                await p.waitForSelector('#ol-mgr-slot-wizard:not([hidden])');
                await p.select('#ol-mgr-slot-standby-source', '');
                await p.waitForFunction(() => document.getElementById('ol-mgr-slot-standby-fit-wrap').hidden);
                await p.select('#ol-mgr-slot-standby-source', 'Guest Holding Scene');
                await p.waitForFunction(() => !document.getElementById('ol-mgr-slot-standby-fit-wrap').hidden);
                await p.click('#ol-mgr-slot-cancel');
                await p.mouse.move(1430, 1090);
                await new Promise(resolve => setTimeout(resolve, 200));
            }
        },
        {
            url: `${baseUrl}/tools/bingo.html`,
            file: 'multiplayer-bingo-studio.png',
            wait: 1400,
            action: async (p) => {
                await p.setViewport({ width: 1440, height: 960, deviceScaleFactor: 2 });
                await p.waitForSelector('#btn-toggle-caller');
                await p.click('#btn-toggle-caller');
                await p.waitForSelector('#mpb-pending-panel:not([hidden])');
            }
        },
        {
            url: `${baseUrl}/bingo-play.html?t=fictionaltoken0001`,
            file: 'multiplayer-bingo-player.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 420, height: 780, deviceScaleFactor: 2 });
                await p.waitForSelector('.cell.is-pending');
            }
        },
        {
            url: `${baseUrl}/overlays/multiplayer-bingo.html?view=multi`,
            file: 'multiplayer-bingo-overlay.png',
            wait: 1200,
            action: async (p) => {
                await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
                await p.waitForSelector('.mp-card');
                await p.evaluate(() => { document.documentElement.style.background = '#0b1120'; });
            }
        }
    ];

    targets.push({
        url: `${baseUrl}/tools/credit-suite.html`,
        file: 'credit-suite-composite.png',
        action: async p => {
            await p.setViewport({ width: 1600, height: 1100, deviceScaleFactor: 2 });
            await p.waitForSelector('[data-block-id="composite-campaign"]');
            await p.click('.cs-block-row[data-block-id="composite-campaign"]');
            await p.click('[data-b-subtab="content"]');
            await p.click('[data-composite-select="total"]');
            await p.click('[data-composite-tab="style"]');
            await p.evaluate(() => document.querySelector('[data-ce="fontSize"]').scrollIntoView({ block: 'center' }));
        }
    });
    targets.push({
        url: `${baseUrl}/tools/credit-suite.html`,
        file: 'credit-suite-audio.png',
        action: async p => {
            await p.setViewport({ width: 1600, height: 1100, deviceScaleFactor: 2 });
            await p.waitForSelector('[data-tl-clip="fictional-bed"]');
            await p.click('[data-tl-clip="fictional-bed"]');
            await p.click('.cs-audio-points summary');
            await p.evaluate(() => {
                for (let i = 0; i < 16; i++) document.getElementById('cs-btn-step-fwd').click();
                document.getElementById('cs-audio-edit-controls').scrollIntoView({ block: 'start' });
            });
            await new Promise(resolve => setTimeout(resolve, 300));
        }
    });

    const only = process.argv.find(arg => arg.startsWith('--only='))?.slice('--only='.length);
    const onlyList = only ? only.split(',').map(s => s.trim().endsWith('.png') ? s.trim() : `${s.trim()}.png`) : null;
    const selectedTargets = onlyList ? targets.filter(target => onlyList.includes(target.file)) : targets;
    if (!selectedTargets.length) throw new Error(`Unknown screenshot target(s): ${only}`);
    const failures = [];
    for (const target of selectedTargets) {
        try {
            captureAssetPicker = target.file === 'asset-picker.png';
            captureCompositeCredits = target.file === 'credit-suite-composite.png';
            capturePresentationOperator = target.file === 'operator-presentation.png';
            console.log(`Capturing ${target.url} -> ${target.file}...`);
            await page.goto(target.url, { waitUntil: 'networkidle2', timeout: 30000 });
            if (target.wait) {
                await new Promise(r => setTimeout(r, target.wait));
            }
            if (target.action) {
                await target.action(page);
            }
            const outPath = path.join(docsImgDir, target.file);
            await page.screenshot({ path: outPath, fullPage: false });
            console.log(`Saved sanitized: ${outPath}`);
        } catch (err) {
            console.error(`Failed capturing ${target.file}:`, err.message);
            failures.push(target.file);
        }
    }

    await browser.close();
    await new Promise(resolve => serverInstance.close(resolve));
    if (failures.length) throw new Error(`Screenshot capture failed: ${failures.join(', ')}`);
    console.log('All sanitized screenshots captured successfully!');
    process.exit(0);
}

run().catch(err => {
    console.error('Fatal error capturing screenshots:', err);
    process.exit(1);
});
