const fs = require('fs');
const WebSocket = require('ws');
const { getCurrentChannelInfo, getSessionStreamInfo } = require('./stream-info');

function formatDurationClock(s) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function createStatusService({
    sessionsDir,
    backupsDir,
    getConfig = () => ({}),
    getChatData = () => ({}),
    getVariablesStore = () => ({ list: () => ({}) }),
    getVariableDisplaysRevision = () => 0,
    getExternalData = () => ({}),
    getHostSources = () => [],
    getPollService = () => null,
    getTwitchService = () => null,
    getMatchupService = () => null,
    getOverlayService = () => null,
    buildGamePlanSnapshot = () => ({}),
    getMusicConfig = () => ({}),
    getMusicService = () => null,
    buildGoalsSnapshot = () => ({ summary: {}, metrics: {} }),
    getTimerService = () => null,
    getClipService = () => null,
    getChatbot = () => null,
    getAlertEngine = () => null,
    getObsService = () => null,
    getTierListService = () => null,
    getTriviaService = () => null,
    getSubathonService = () => null,
    getScheduleFeed = () => null,
    getOntimeService = () => null,
    getWsService = () => null,
    getSessionService = () => null,
    getProcessStartedAt = () => new Date().toISOString(),
    isSessionActive = () => false,
    getSsnSocket = () => null,
    getSsnSessionId = () => '',
    getBroadcasterId = () => '',
    getRefreshMinutes = () => 10,
    collectHashtagStats = () => ({ summary: {}, hashtags: [] }),
    archivedCategoryMinutes = () => ({}),
    currentCategoryStats = () => ({}),
    publicGameInfo = () => ({}),
    computeMilestones = () => [],
    normalizeViewerStats = (v) => v || {},
    getViewerSummary = () => ({}),
    getHighlights = () => [],
    recentChatSummary = () => [],
    buildRecentEvents = () => []
} = {}) {
    let statusHeavyCache = null;

    function invalidateHeavyCache() {
        statusHeavyCache = null;
    }

    function buildStatusSnapshot() {
        const nowMs = Date.now();
        if (!statusHeavyCache || nowMs - statusHeavyCache.at > 10000) {
            statusHeavyCache = {
                at: nowMs,
                archivedSessions: fs.existsSync(sessionsDir)
                    ? fs.readdirSync(sessionsDir).filter(file => file.startsWith('chat-') && file.endsWith('.json')).length
                    : 0,
                backupFiles: fs.existsSync(backupsDir)
                    ? fs.readdirSync(backupsDir).filter(file => file.endsWith('.zip')).sort().reverse()
                    : [],
                hashtagStats: collectHashtagStats(),
                categoryTotals: archivedCategoryMinutes()
            };
        }
        const { archivedSessions, backupFiles, hashtagStats, categoryTotals } = statusHeavyCache;
        const chatData = getChatData();
        const config = getConfig();
        const twitchService = getTwitchService();
        const pollService = getPollService();
        const matchupService = getMatchupService();
        const overlayService = getOverlayService();
        const musicService = getMusicService();
        const timerService = getTimerService();
        const clipService = getClipService();
        const chatbot = getChatbot();
        const alertEngine = getAlertEngine();
        const obsService = getObsService();
        const tierListService = getTierListService();
        const triviaService = getTriviaService();
        const wsService = getWsService();
        const sessionService = getSessionService();
        const variablesStore = getVariablesStore();
        const musicConfig = getMusicConfig();

        const viewerSummary = getViewerSummary();
        const goalsSnapshot = buildGoalsSnapshot();
        const startedAtTime = Date.parse(normalizeViewerStats(chatData.viewerStats).streamStartedAt || chatData.startedAt || '');
        const streamUptimeSec = Number.isFinite(startedAtTime) && startedAtTime > 0
            ? Math.max(0, Math.floor((Date.now() - startedAtTime) / 1000))
            : Math.floor(process.uptime());

        let gamePlanSummary = null;
        try {
            const planSnapshot = buildGamePlanSnapshot();
            const playingNowItem = planSnapshot.items?.find(i => i.id === planSnapshot.playingNowId) || null;
            gamePlanSummary = {
                playingNowId: planSnapshot.playingNowId || null,
                playingNow: playingNowItem ? {
                    id: playingNowItem.id,
                    name: playingNowItem.name,
                    category: playingNowItem.twitchCategory || playingNowItem.name,
                    notes: playingNowItem.notes || ''
                } : null,
                scheduledCount: (planSnapshot.items || []).filter(i => i.list === 'scheduled').length
            };
        } catch { /* ignore */ }

        const ssnSocket = getSsnSocket();

        return {
            serverPort: Number(process.env.PORT) || Number(config.port) || 3000,
            customVars: variablesStore.list(),
            variableDisplaysRevision: getVariableDisplaysRevision(),
            external: getExternalData(),
            hostSources: getHostSources(),
            poll: (pollService ? pollService.getLatestPoll() : twitchService?.getLatestPoll?.()) || null,
            tournament: pollService ? pollService.getTournament({ isPoll: false }) : null,
            pollTournament: pollService ? pollService.getTournament({ isPoll: true }) : null,
            matchup: matchupService ? matchupService.getMatchup() : null,
            scheduleFeed: getScheduleFeed && getScheduleFeed() ? getScheduleFeed().getSnapshot() : null,
            ontime: getOntimeService && getOntimeService() && config.ontime_enabled === true ? getOntimeService().getStatus() : null,
            randomizer: overlayService?.getRandomizerStatus ? overlayService.getRandomizerStatus() : null,
            gamePlan: gamePlanSummary,
            processStartedAt: getProcessStartedAt(),
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            ssn: {
                connected: ssnSocket?.readyState === WebSocket.OPEN,
                session: getSsnSessionId() ? 'configured' : null,
                messages: chatData.messageCount || 0,
                chatters: Object.keys(chatData.chatters || {}).length,
                emotes: Object.keys(chatData.emotes || {}).length,
                hashtags: Object.keys(chatData.hashtags || {}).length,
                raids: chatData.raids?.length || 0,
                subscribers: chatData.subscribers?.length || 0,
                followers: chatData.followers?.length || 0
            },
            twitch: {
                broadcaster_id: getBroadcasterId() || null,
                hasToken: Boolean(twitchService?.getAccessToken?.()),
                scopes: twitchService?.getTokenScopes?.() || [],
                refreshMinutes: getRefreshMinutes(),
                eventSub: twitchService?.getEventSubStatus ? twitchService.getEventSubStatus() : null
            },
            viewers: viewerSummary,
            music: {
                enabled: Boolean(musicConfig.enabled),
                source: musicConfig.source || 'apple_music',
                ...(musicService?.getState ? musicService.getState() : {}),
                bridge: musicService?.getBridgeInfo ? musicService.getBridgeInfo() : undefined,
                positionAgeMs: musicService?.getPolledAt?.() ? Date.now() - musicService.getPolledAt() : 0
            },
            stream: (() => {
                const channelInfo = getCurrentChannelInfo(chatData);
                return {
                    title: channelInfo.title,
                    category: currentCategoryStats(categoryTotals),
                    categoryId: channelInfo.categoryId || '',
                    game: publicGameInfo(channelInfo.category, '', channelInfo.categoryId),
                    uptimeSeconds: streamUptimeSec,
                    streamUptime: formatDurationClock(streamUptimeSec),
                    latestFollower: chatData.followers?.[chatData.followers.length - 1]?.chatname || '',
                    latestSubscriber: chatData.subscribers?.[chatData.subscribers.length - 1]?.chatname || ''
                };
            })(),
            goals: goalsSnapshot.summary,
            goalMetrics: goalsSnapshot.metrics,
            milestones: computeMilestones(),
            timers: timerService ? timerService.getStats() : {},
            library: {
                highlights: getHighlights().length,
                sessions: archivedSessions,
                clipCandidates: clipService ? clipService.getClipCandidates().length : 0
            },
            hashtags: hashtagStats.summary,
            popularHashtags: {
                overall: hashtagStats.hashtags.slice(0, 10).map(item => ({ tag: item.tag, count: item.count })),
                session: hashtagStats.hashtags.slice().sort((a, b) => b.sessionCount - a.sessionCount || a.tag.localeCompare(b.tag)).slice(0, 10).map(item => ({ tag: item.tag, count: item.sessionCount }))
            },
            backups: {
                autoEnabled: Boolean(config.auto_backup_on_session_end),
                count: backupFiles.length,
                latest: backupFiles[0] || null
            },
            chatbot: {
                ...(chatbot?.getStats ? chatbot.getStats() : { enabled: false, commandsCount: 0, timedCount: 0, quotesCount: 0, triggersCount: 0 }),
                botActive: chatbot?.isReady ? chatbot.isReady().ready : false
            },
            alerts: {
                enabled: alertEngine ? (alertEngine.getConfig()?.settings?.enabled !== false) : false,
                rulesCount: alertEngine ? (alertEngine.getConfig()?.rules?.length || 0) : 0,
                queuePending: alertEngine ? (alertEngine.getQueueState()?.pending || 0) : 0,
                paused: alertEngine ? (alertEngine.getQueueState()?.paused || false) : false,
                current: alertEngine ? alertEngine.getQueueState()?.current || null : null
            },
            modules: {
                chatbot: config.chatbot_enabled !== false,
                speakerBadges: config.speaker_badges_enabled === true,
                obsSceneSync: config.obs_scene_sync_enabled !== false,
                obsBorders: config.obs_borders_enabled !== false,
                obsPatterns: config.obs_patterns_enabled !== false,
                obsLayout: config.obs_layout_enabled === true,
                creditSuite: config.credit_suite_enabled === true,
                multiplayerBingo: config.multiplayer_bingo_enabled === true,
                promoCreator: config.promo_creator_enabled === true,
                ontime: config.ontime_enabled === true,
                clips: config.clip_candidates?.enabled !== false,
                weather: config.weather?.enabled === true,
                music: Boolean(musicConfig.enabled),
                hashtags: config.hashtags_enabled !== false,
                polls: config.polls_enabled !== false,
                versus: config.versus_enabled !== false,
                trivia: config.trivia_enabled === true,
                subathon: config.subathon_enabled === true,
                variableSets: typeof config.variable_sets_enabled === 'boolean'
                    ? config.variable_sets_enabled
                    : Boolean(variablesStore?.isModuleEnabled?.() ?? (variablesStore?.listSets?.().length > 0)),
                variableSettings: config.variable_settings_enabled !== false,
                obs: Boolean(config.obs?.enabled)
            },
            obs: obsService ? obsService.getStatus() : { connected: false },
            tierList: tierListService ? {
                title: tierListService.getState().title,
                itemsCount: tierListService.getState().items.length,
                tiersCount: tierListService.getState().tiers.length,
                activeVote: tierListService.getState().activeVote
            } : {},
            trivia: triviaService ? triviaService.getStatusSummary() : { status: 'idle', totalQuestions: 0 },
            subathon: getSubathonService && getSubathonService() && getSubathonService().isModuleEnabled() ? {
                enabled: getSubathonService().isSubathonActive(),
                mode: getSubathonService().getConfigSnapshot().mode || 'timer',
                targetTimerId: getSubathonService().getConfigSnapshot().targetTimerId,
                multiplier: getSubathonService().getRuleSummary().multiplier,
                happyHour: getSubathonService().getRuleSummary().happyHourActive,
                decayStage: getSubathonService().getRuleSummary().decayStage,
                totalAddedSeconds: getSubathonService().getStateSnapshot().totalTimeAddedSeconds,
                unassignedCount: (getSubathonService().getStateSnapshot().unassignedInbox || []).length,
                poll: getSubathonService().getPollWidgetSnapshot ? getSubathonService().getPollWidgetSnapshot() : null,
                rulesSummary: getSubathonService().getRuleSummary().summary
            } : null,
            overlayClients: wsService ? wsService.getSourceCount() : 0,
            websocketClients: wsService ? wsService.getClientCount() : 0,
            sessionActive: isSessionActive(),
            lifecycle: sessionService ? sessionService.getLifecycleStatus() : {},
            sessionPhase: sessionService ? sessionService.getSessionPhase() : 'idle',
            streamStartedAt: normalizeViewerStats(chatData.viewerStats).streamStartedAt || null,
            lastSessionEndedAt: sessionService?.getLifecycleMemo?.()?.lastArchive?.endedAt ? new Date(sessionService.getLifecycleMemo().lastArchive.endedAt).toISOString() : null,
            startedAt: chatData.startedAt,
            hourlyMessages: chatData.hourlyMessages,
            streamInfo: getSessionStreamInfo(chatData, { current: true }),
            channelInfo: getCurrentChannelInfo(chatData),
            topChatters: Object.values(chatData.chatters || {})
                .sort((a, b) => (b.messageCount || 0) - (a.messageCount || 0))
                .slice(0, 100)
                .map(c => ({ chatname: c.chatname, chatimg: c.chatimg || '', messageCount: c.messageCount || 0 })),
            recentChat: recentChatSummary(),
            recentEvents: buildRecentEvents(12)
        };
    }

    return {
        buildStatusSnapshot,
        invalidateHeavyCache,
        getHeavyCache: () => statusHeavyCache
    };
}

module.exports = {
    createStatusService,
    formatDurationClock
};
