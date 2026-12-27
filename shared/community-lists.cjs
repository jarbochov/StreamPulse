const COMMUNITY_LIST_KINDS = [
    'chatters',
    'donors',
    'bits',
    'gifters',
    'subscribers',
    'followers',
    'raiders'
];

const COMMUNITY_KIND_ALIASES = {
    donations: 'donors',
    cheerers: 'bits',
    gift_subs: 'gifters',
    subs: 'subscribers',
    raids: 'raiders'
};

const COMMUNITY_KIND_REVERSE_ALIASES = {
    donors: ['donations'],
    bits: ['cheerers'],
    gifters: ['gift_subs'],
    subscribers: ['subs'],
    raiders: ['raids']
};

const DEFAULT_COMMUNITY_LIST_SPECS = [
    'chatters.session',
    'chatters.7d',
    'donors.session',
    'donors.3d',
    'donors.7d',
    'bits.session',
    'bits.3d',
    'bits.7d',
    'gifters.session',
    'subscribers.session',
    'followers.session',
    'raiders.session'
];

const COMMUNITY_SPEC_RE = /\b(chatters|donors|donations|bits|cheerers|gifters|gift_subs|subscribers|subs|followers|raiders|raids)\.(session|today|all|lifetime|\d{1,4}[mhdw])\b/gi;

function normalizeCommunityKind(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (COMMUNITY_LIST_KINDS.includes(clean)) return clean;
    return COMMUNITY_KIND_ALIASES[clean] || '';
}

function parseCommunityWindow(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return null;
    if (clean === 'session') return { key: 'session', type: 'session', ms: 0, days: 0, label: 'this session' };
    if (clean === 'today') return { key: 'today', type: 'today', ms: 86400000, days: 1, label: 'today' };
    if (clean === 'all' || clean === 'lifetime') return { key: 'all', type: 'all', ms: 0, days: 0, label: 'all time' };
    const m = /^(\d{1,4})(m|h|d|w)$/.exec(clean);
    if (!m) return null;
    const n = Number(m[1]);
    const unit = m[2];
    if (!Number.isInteger(n) || n < 1) return null;
    if (unit === 'm') {
        if (n > 10080) return null;
        return { key: `${n}m`, type: 'duration', unit: 'm', value: n, ms: n * 60000, days: Math.max(1, Math.ceil(n / 1440)), label: `last ${n}m` };
    }
    if (unit === 'h') {
        if (n > 2160) return null;
        return { key: `${n}h`, type: 'duration', unit: 'h', value: n, ms: n * 3600000, days: Math.max(1, Math.ceil(n / 24)), label: `last ${n}h` };
    }
    if (unit === 'd') {
        if (n > 3650) return null;
        return { key: `${n}d`, type: 'duration', unit: 'd', value: n, ms: n * 86400000, days: n, label: `last ${n}d` };
    }
    if (unit === 'w') {
        if (n > 520) return null;
        return { key: `${n}w`, type: 'duration', unit: 'w', value: n, ms: n * 7 * 86400000, days: n * 7, label: `last ${n}w` };
    }
    return null;
}

function parseCommunitySpec(spec) {
    const parts = String(spec || '').trim().toLowerCase().split('.');
    if (parts.length < 2) return null;
    const kind = normalizeCommunityKind(parts[0]);
    const win = parseCommunityWindow(parts[1]);
    if (!kind || !win) return null;
    return { kind, window: win, key: `${kind}.${win.key}`, rawWindow: parts[1] };
}

function extractCommunityListSpecs(text, maxSpecs = 40) {
    if (!text || typeof text !== 'string') return [];
    const seen = new Set();
    let match;
    COMMUNITY_SPEC_RE.lastIndex = 0;
    while ((match = COMMUNITY_SPEC_RE.exec(text)) !== null) {
        const parsed = parseCommunitySpec(`${match[1]}.${match[2]}`);
        if (parsed && !seen.has(parsed.key)) {
            seen.add(parsed.key);
            if (seen.size >= maxSpecs) break;
        }
    }
    return [...seen];
}

function localDateKey(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseNumeric(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
    const cleaned = String(raw ?? '').replace(/,/g, '');
    const m = cleaned.match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : 0;
}

function formatUsd(amount) {
    const n = Number(amount) || 0;
    return `$${n.toLocaleString('en-US', {
        minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
        maximumFractionDigits: 2
    })}`;
}

function formatEntryAmount(kind, value) {
    const n = Number(value) || 0;
    if (kind === 'donors') return formatUsd(n);
    if (kind === 'bits') return `${Math.round(n).toLocaleString('en-US')} bits`;
    if (kind === 'gifters') return `${Math.round(n)} ${Math.round(n) === 1 ? 'gift' : 'gifts'}`;
    if (kind === 'chatters') return `${Math.round(n)} ${Math.round(n) === 1 ? 'msg' : 'msgs'}`;
    if (kind === 'raiders') return `${Math.round(n).toLocaleString('en-US')} viewers`;
    return String(Math.round(n));
}

function buildCommunityList(spec, {
    chatData = {},
    statsData = {},
    chatLogEntries = [],
    bannedUsers = [],
    now = Date.now(),
    maxItems = 250
} = {}) {
    const parsed = typeof spec === 'string' ? parseCommunitySpec(spec) : spec;
    if (!parsed) return null;
    const { kind, window: win } = parsed;
    const banned = new Set((Array.isArray(bannedUsers) ? bannedUsers : [...(bannedUsers || [])]).map(u => String(u || '').trim().toLowerCase()).filter(Boolean));
    const map = new Map(); // lowerName -> { name, value, count }

    const add = (rawName, val = 1, cnt = 1) => {
        const name = String(rawName || '').trim();
        if (!name) return;
        const lower = name.toLowerCase();
        if (banned.has(lower)) return;
        let rec = map.get(lower);
        if (!rec) {
            rec = { name, value: 0, count: 0 };
            map.set(lower, rec);
        }
        rec.value += Number(val) || 0;
        rec.count += Number(cnt) || 0;
    };

    const addSessionArray = (cutoffMs = 0) => {
        const inWindow = item => !cutoffMs || !item?.timestamp || Number(item.timestamp) >= cutoffMs;
        if (kind === 'chatters') {
            if (cutoffMs > 0 && Array.isArray(chatLogEntries) && chatLogEntries.length) {
                for (const entry of chatLogEntries) {
                    if (!entry || entry.event) continue;
                    const ts = Number(entry.timestamp) || Date.parse(entry.time || '') || 0;
                    if (ts && ts < cutoffMs) continue;
                    add(entry.chatname, 1, 1);
                }
            } else {
                for (const entry of Object.values(chatData.chatters || {})) {
                    if (!entry) continue;
                    const c = Math.max(1, Number(entry.messageCount) || 1);
                    add(entry.chatname, c, c);
                }
            }
            return;
        }
        if (kind === 'donors') {
            for (const item of (chatData.donations || [])) {
                if (!item || !inWindow(item)) continue;
                const amt = item.amountValue !== undefined && item.amountValue !== null
                    ? Number(item.amountValue) || 0
                    : parseNumeric(item.amount);
                add(item.chatname, amt, 1);
            }
            return;
        }
        if (kind === 'bits') {
            for (const item of (chatData.bits || [])) {
                if (!item || !inWindow(item)) continue;
                const amt = Number(item.bits) || parseNumeric(item.amount) || 0;
                add(item.chatname, amt, 1);
            }
            return;
        }
        if (kind === 'gifters') {
            for (const item of (chatData.giftSubs || [])) {
                if (!item || !inWindow(item)) continue;
                const cnt = Math.max(1, Number(item.count) || 1);
                add(item.gifter || item.chatname, cnt, cnt);
            }
            return;
        }
        if (kind === 'subscribers') {
            for (const item of (chatData.subscribers || [])) {
                if (!item || !inWindow(item)) continue;
                add(item.chatname, 1, 1);
            }
            return;
        }
        if (kind === 'followers') {
            for (const item of (chatData.followers || [])) {
                if (!item || !inWindow(item)) continue;
                add(item.chatname, 1, 1);
            }
            return;
        }
        if (kind === 'raiders') {
            for (const item of (chatData.raids || [])) {
                if (!item || !inWindow(item)) continue;
                const viewers = Number(item.viewers) || 0;
                add(item.chatname, viewers > 0 ? viewers : 1, 1);
            }
        }
    };

    const statsKeyMap = {
        chatters: 'chatters',
        donors: 'donations',
        bits: 'bits',
        gifters: 'giftSubs',
        subscribers: 'subscribers',
        followers: 'followers',
        raiders: 'raids'
    };

    const addStatsBuckets = (fromDay, toDay = '9999-12-31', { skipDay = '' } = {}) => {
        const bucket = statsData[statsKeyMap[kind]] || {};
        for (const [name, rec] of Object.entries(bucket)) {
            if (!rec || typeof rec !== 'object') continue;
            const daysObj = rec.days && typeof rec.days === 'object' ? rec.days : {};
            const amountsObj = rec.amounts && typeof rec.amounts === 'object' ? rec.amounts : {};
            let valSum = 0;
            let cntSum = 0;
            for (const [day, rawCount] of Object.entries(daysObj)) {
                if (skipDay && day === skipDay) continue;
                if (fromDay && day < fromDay) continue;
                if (toDay && day > toDay) continue;
                const c = Number(rawCount) || 0;
                if (c <= 0) continue;
                cntSum += c;
                if (kind === 'donors') {
                    valSum += Number(amountsObj[day]) || 0;
                } else {
                    valSum += c;
                }
            }
            if (cntSum > 0 || valSum > 0) {
                add(name, valSum, cntSum || 1);
            }
        }
    };

    if (win.type === 'session') {
        addSessionArray(0);
    } else if (win.type === 'all') {
        addStatsBuckets(null);
        if (!map.size) addSessionArray(0);
    } else if (win.type === 'today') {
        const today = localDateKey(now);
        addStatsBuckets(today, today);
        if (!map.size) addSessionArray(0);
    } else if (win.unit === 'd' || win.unit === 'w') {
        const fromDay = localDateKey(now - Math.max(0, win.days - 1) * 86400000);
        const today = localDateKey(now);
        addStatsBuckets(fromDay, today);
        if (!map.size) addSessionArray(now - win.ms);
    } else {
        // Sub-day duration (m or h): prefer exact timestamps from current session; add prior-day stats if window spans earlier days
        const cutoffMs = now - win.ms;
        const today = localDateKey(now);
        const fromDay = localDateKey(cutoffMs);
        addSessionArray(cutoffMs);
        if (fromDay < today) {
            addStatsBuckets(fromDay, today, { skipDay: today });
        }
    }

    const entries = [...map.values()]
        .map(e => ({
            name: e.name,
            value: kind === 'donors' ? Number(e.value.toFixed(2)) : Math.round(e.value),
            count: Math.round(e.count)
        }))
        .sort((a, b) => (b.value - a.value) || (b.count - a.count) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    const totalRaw = entries.reduce((sum, e) => sum + e.value, 0);
    const total = kind === 'donors' ? Number(totalRaw.toFixed(2)) : Math.round(totalRaw);
    const capped = entries.slice(0, Math.max(1, Math.min(500, Number(maxItems) || 250)));
    const items = capped.map(e => e.name);
    const amounts = capped.map(e => (e.value > 0 ? `${e.name} (${formatEntryAmount(kind, e.value)})` : e.name));
    const top = entries[0] || null;

    return {
        key: parsed.key,
        kind,
        window: win.key,
        windowLabel: win.label,
        count: entries.length,
        total,
        totalText: kind === 'donors' ? formatUsd(total) : String(total),
        items,
        amounts,
        top: top?.name || '',
        topAmount: top?.value || 0,
        topAmountText: top ? formatEntryAmount(kind, top.value) : ''
    };
}

module.exports = {
    COMMUNITY_LIST_KINDS,
    COMMUNITY_KIND_ALIASES,
    COMMUNITY_KIND_REVERSE_ALIASES,
    DEFAULT_COMMUNITY_LIST_SPECS,
    normalizeCommunityKind,
    parseCommunityWindow,
    parseCommunitySpec,
    extractCommunityListSpecs,
    formatUsd,
    formatEntryAmount,
    buildCommunityList
};
