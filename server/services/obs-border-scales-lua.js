'use strict';

module.exports = `
-- Scene scale calculation runs on the Node server via OBS WebSocket and is
-- written to manifest.json ("sceneScales"). Lua never calls obs_scene_enum_items()
-- or connects C signal handlers on the graphics/timer thread, eliminating AB-BA
-- mutex deadlocks (script->mutex <-> scene->items_mutex) and unload crashes.
local function stop_scene_scale_tracking()
    live_scene_scales = {}
end

local function refresh_active_scene_name()
    if obs_exiting then return end
    if obs.obs_frontend_get_current_scene == nil then return end
    local sc = obs.obs_frontend_get_current_scene()
    if sc == nil then
        active_scene_name = ""
        return
    end
    active_scene_name = obs.obs_source_get_name(sc) or ""
    obs.obs_source_release(sc)
end
`;
