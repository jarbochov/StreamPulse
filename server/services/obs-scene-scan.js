'use strict';

function isSceneScanFailure(error) {
    return error?.code === 'OBS_SCENE_SCAN_STALLED'
        || /OBS (?:request timed out|scene scan paused|WebSocket is not connected)/.test(error?.message || '');
}

module.exports = { isSceneScanFailure };
