'use strict';

const FIELD_LIMITS = { system: 80, systemTech: 80, year: 20, coverArt: 500 };

function normalizeScheduleMetadata(input = {}) {
    const result = {};
    for (const [field, limit] of Object.entries(FIELD_LIMITS)) {
        const value = String(input?.[field] ?? '').trim().slice(0, limit);
        if (value) result[field] = value;
    }
    return result;
}

function applyScheduleMetadata(item, ...sources) {
    if (!item) return item;
    const metadata = Object.assign({}, ...sources.map(normalizeScheduleMetadata));
    const result = { ...item, ...metadata };
    if (metadata.system && metadata.system !== item.system) delete result.systemMeta;
    if (metadata.systemTech && metadata.systemTech !== item.systemTech) delete result.systemTechMeta;
    return result;
}

module.exports = { FIELD_LIMITS, normalizeScheduleMetadata, applyScheduleMetadata };
