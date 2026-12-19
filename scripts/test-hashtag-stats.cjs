'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const { createSsnService } = require('../server/services/ssn');
const { createSessionRoutes } = require('../server/routes/session');
const { createCommunityInsights } = require('../server/services/community-insights');
const fs = require('node:fs');
const path = require('node:path');

describe('Hashtag stats per-person rollup & CSV export', () => {
    function buildFixture() {
        const statsData = {
            hashtags: {
                '#chaos': { firstUsed: '2026-03-01T12:00:00Z', lastUsed: '2026-03-10T12:00:00Z', firstBy: 'Alice', days: { '2026-03-01': 5, '2026-03-10': 7 } },
                '#hype': { firstUsed: '2026-03-02T12:00:00Z', lastUsed: '2026-03-10T12:00:00Z', firstBy: 'Alice', days: { '2026-03-02': 3 } },
                '#gg': { firstUsed: '2026-03-05T12:00:00Z', lastUsed: '2026-03-10T12:00:00Z', firstBy: 'Bob', days: { '2026-03-05': 9 } },
                '#spam': { firstUsed: '2026-03-06T12:00:00Z', lastUsed: '2026-03-06T12:00:00Z', firstBy: 'Troll', days: { '2026-03-06': 20 } }
            }
        };
        const chatData = {
            hashtags: {
                '#chaos': { count: 4, users: ['Alice', 'Charlie'], firstBy: 'Alice' }
            }
        };
        const banned = new Set(['#spam']);
        const ssnService = createSsnService({
            dataDir: os.tmpdir(),
            getConfig: () => ({}),
            getChatData: () => chatData,
            getStatsData: () => statsData,
            getBannedHashtags: () => banned,
            getBannedUsers: () => [],
            getExcludeUsers: () => []
        });
        const originators = {
            '#chaos': { user: 'Alice', ts: 1 },
            '#hype': { user: 'Alice', ts: 2 },
            '#gg': { user: 'Bob', ts: 3 }
        };
        const peopleUsage = {
            alice: { user: 'Alice', totalUses: 18, uniqueUsed: 3, topTag: '#chaos', topCount: 10 },
            bob: { user: 'Bob', totalUses: 6, uniqueUsed: 2, topTag: '#gg', topCount: 4 },
            charlie: { user: 'Charlie', totalUses: 11, uniqueUsed: 4, topTag: '#chaos', topCount: 5 }
        };
        return { ssnService, statsData, chatData, banned, originators, peopleUsage };
    }

    it('aggregates created hashtags and lifetime usage per person, excluding banned tags', () => {
        const { ssnService, originators, peopleUsage } = buildFixture();
        const res = ssnService.collectHashtagStats(null, originators, peopleUsage);

        assert.equal(res.usageIndexed, true);
        assert.equal(res.summary.uniqueCreators, 2);
        assert.equal(res.people.length, 3);

        const alice = res.people.find(p => p.user === 'Alice');
        assert.ok(alice);
        assert.equal(alice.createdCount, 2);
        assert.equal(alice.createdMentions, 15);
        assert.equal(alice.uniqueUsed, 3);
        assert.equal(alice.usedMentions, 18);
        assert.equal(alice.topCreatedTag, '#chaos');
        assert.equal(alice.topUsedTag, '#chaos');
        assert.deepEqual(alice.createdTags.map(t => t.tag), ['#chaos', '#hype']);

        const bob = res.people.find(p => p.user === 'Bob');
        assert.ok(bob);
        assert.equal(bob.createdCount, 1);
        assert.equal(bob.createdMentions, 9);
        assert.equal(bob.usedMentions, 6);

        const charlie = res.people.find(p => p.user === 'Charlie');
        assert.ok(charlie);
        assert.equal(charlie.createdCount, 0);
        assert.equal(charlie.uniqueUsed, 4);
        assert.equal(charlie.usedMentions, 11);

        assert.equal(res.people.some(p => p.user === 'Troll'), false, 'Banned hashtag creator should not appear in rollup');
    });

    it('exports valid RFC-4180 CSV for both hashtags and people views via /api/hashtags/stats.csv', async () => {
        const { ssnService, statsData, chatData, banned, originators, peopleUsage } = buildFixture();
        const handler = createSessionRoutes({
            sessionService: {},
            ssnService,
            getChatData: () => chatData,
            getStatsData: () => statsData,
            bannedHashtags: banned,
            getTagOriginators: () => originators,
            getPeopleHashtagUsage: () => peopleUsage
        });

        const server = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            const handled = await handler(req, res, url, url.pathname);
            if (!handled) { res.writeHead(404); res.end('Not found'); }
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address();
        try {
            const tagsRes = await fetch(`http://127.0.0.1:${port}/api/hashtags/stats.csv`);
            assert.equal(tagsRes.status, 200);
            assert.match(tagsRes.headers.get('content-type') || '', /text\/csv/);
            assert.match(tagsRes.headers.get('content-disposition') || '', /streampulse-hashtags-hashtags-all-time\.csv/);
            const tagsCsv = await tagsRes.text();
            assert.ok(tagsCsv.startsWith('Hashtag,Originator,Count,Session Count,Unique Days,First Seen,Last Seen,Status\r\n'));
            assert.ok(tagsCsv.includes('#chaos,Alice,12,4,2,'));

            const peopleRes = await fetch(`http://127.0.0.1:${port}/api/hashtags/stats.csv?view=people`);
            assert.equal(peopleRes.status, 200);
            assert.match(peopleRes.headers.get('content-disposition') || '', /streampulse-hashtags-people-all-time\.csv/);
            const peopleCsv = await peopleRes.text();
            assert.ok(peopleCsv.startsWith('Person,Hashtags Created,Created Mentions,Unique Hashtags Used,Total Hashtag Uses,Top Created Tag,Top Used Tag,Created Hashtags\r\n'));
            assert.ok(peopleCsv.includes('Alice,2,15,3,18,#chaos,#chaos,#chaos (12) | #hype (3)'));
        } finally {
            server.closeAllConnections?.();
            await new Promise(resolve => server.close(resolve));
        }
    });

    it('filters per-person hashtag usage by date range using Community Insights daily buckets', async () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-ht-days-'));
        const sessionsDir = path.join(tmp, 'sessions');
        fs.mkdirSync(sessionsDir, { recursive: true });
        const chatLogPath = path.join(tmp, 'chatlog.jsonl');
        const records = [
            { user: 'Alice', ts: Date.parse('2026-03-01T12:00:00Z'), message: 'Hello #chaos #hype' },
            { user: 'Alice', ts: Date.parse('2026-03-01T13:00:00Z'), message: 'Again #chaos #spam' },
            { user: 'Alice', ts: Date.parse('2026-03-10T12:00:00Z'), message: 'Later #gg' },
            { user: 'Bob', ts: Date.parse('2026-03-10T14:00:00Z'), message: 'GG #gg #gg' }
        ];
        fs.writeFileSync(chatLogPath, records.map(r => JSON.stringify(r)).join('\n') + '\n');
        const banned = new Set(['#spam']);
        const insights = createCommunityInsights({
            dataDir: tmp,
            sessionsDir,
            chatLogPath,
            getConfig: () => ({ community_insights_enabled: true, hashtags_enabled: true }),
            getChatData: () => ({ startedAt: '2026-03-01T00:00:00Z', hashtags: {} }),
            getArchivedSessions: () => ({ sessions: [] }),
            sessionFilename: () => 'chat-current.json',
            flushChatLog: () => {},
            filterRecords: list => list,
            isExcluded: () => false,
            isBotMessage: () => false,
            getBannedHashtags: () => banned,
            isLive: () => false,
            allowSummaryFallback: () => false,
            safeWriteFileSync: (file, data) => fs.writeFileSync(file, data)
        });
        try {
            insights.start({ forceRebuild: true });
            for (let i = 0; i < 40 && insights.status().phase !== 'ready'; i++) {
                await new Promise(r => setTimeout(r, 25));
            }
            assert.equal(insights.status().phase, 'ready');

            const allTime = insights.getPeopleHashtagUsage();
            assert.equal(allTime.alice.totalUses, 4);
            assert.equal(allTime.alice.uniqueUsed, 3);
            assert.equal(allTime.bob.totalUses, 2);

            const mar1 = insights.getPeopleHashtagUsage({ from: '2026-03-01', to: '2026-03-01' });
            assert.equal(mar1.alice.totalUses, 3);
            assert.equal(mar1.alice.uniqueUsed, 2);
            assert.equal(mar1.alice.topTag, '#chaos');
            assert.equal(mar1.bob, undefined);

            const mar10 = insights.getPeopleHashtagUsage({ from: '2026-03-10', to: '2026-03-10' });
            assert.equal(mar10.alice.totalUses, 1);
            assert.equal(mar10.alice.topTag, '#gg');
            assert.equal(mar10.bob.totalUses, 2);

            const { ssnService } = buildFixture();
            const rangedStats = ssnService.collectHashtagStats({ from: '2026-03-10', to: '2026-03-10' }, insights.getTagOriginators(), mar10);
            assert.equal(rangedStats.usageIndexed, true);
            const aliceRow = rangedStats.people.find(p => p.user.toLowerCase() === 'alice');
            assert.equal(aliceRow.usedMentions, 1);
            assert.equal(aliceRow.topUsedTag, '#gg');

            // Empty historical date range must stay usageIndexed:true and NOT leak live session chatters (e.g. Charlie)
            const emptyRange = insights.getPeopleHashtagUsage({ from: '2026-01-01', to: '2026-01-02' });
            assert.deepEqual(emptyRange, {});
            const emptyStats = ssnService.collectHashtagStats({ from: '2026-01-01', to: '2026-01-02' }, insights.getTagOriginators(), emptyRange);
            assert.equal(emptyStats.usageIndexed, true);
            assert.equal(emptyStats.people.find(p => p.user.toLowerCase() === 'charlie'), undefined);
        } finally {
            insights.stop();
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    });
});
