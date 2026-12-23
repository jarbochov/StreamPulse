const { PROTOCOL, HELPER_VERSION } = require('./obs-layout-fades');
const buildEdgeLua = require('./obs-layout-edge-lua');
const buildMorphLua = require('./obs-layout-morph-lua');

function toLuaStringLiteral(value) {
    return '"' + String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/[\x00-\x1f\x7f]/g, ch => '\\' + String(ch.charCodeAt(0)).padStart(3, '0'))
        + '"';
}

module.exports = function buildItemFadeLua({ responsePath }) {
    const literal = toLuaStringLiteral(responsePath);
    return `
-- Native scene-item Fade bridge. No source filters or scene/source restructuring.
local FADE_RESPONSE_PATH = ${literal}
local fade_jobs, fade_results, fade_seen = {}, {}, {}
local fade_session, fade_probe, fade_raw = "", "", ""
local fade_helper_id = tostring(obs.os_gettime_ns()) .. tostring({})
local fade_present = {}
local fade_slots = {}
local fade_tick_running = false
local fade_available, fade_reason = false, ""
local fade_api_checked = false
local fade_tick
local morph_filters, morph_jobs, morph_frozen = {}, {}, {}
local morph_cleanup
local function fade_now() return obs.os_gettime_ns() / 1000000 end
local function fade_count(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end
local function atomic_write(target, content)
    local tmp = target .. ".tmp"
    local f = io.open(tmp, "wb")
    if not f then return false end
    local ok = pcall(function() f:write(content) end)
    pcall(function() f:close() end)
    if not ok then
        pcall(os.remove, tmp)
        return false
    end
    local renamed = os.rename(tmp, target)
    if not renamed then
        pcall(os.remove, target)
        renamed = os.rename(tmp, target)
    end
    if not renamed then
        pcall(os.remove, tmp)
        return false
    end
    return true
end
local function fade_item_busy(scene_name, source_name)
    for _, job in pairs(fade_jobs) do
        if job.source_name == source_name and (job.container_name == scene_name or job.scene_name == scene_name) then
            return true
        end
    end
    return false
end
local function fade_check_api()
    local required = {
        "obs_data_create_from_json", "obs_data_get_json", "obs_data_get_obj", "obs_data_get_array",
        "obs_data_has_user_value", "obs_data_get_bool", "obs_data_get_string", "obs_data_get_int",
        "obs_data_get_double", "obs_data_set_bool", "obs_data_set_string", "obs_data_set_int", "obs_data_set_double", "obs_data_set_obj",
        "obs_data_create", "obs_data_release", "obs_data_array_count", "obs_data_array_item",
        "obs_data_array_create", "obs_data_array_push_back", "obs_data_array_release", "obs_data_set_array",
        "obs_get_source_by_name", "obs_source_get_uuid", "obs_source_get_name", "obs_source_get_ref",
        "obs_source_release", "obs_source_create_private", "obs_scene_from_source", "obs_group_from_source",
        "obs_scene_enum_items", "sceneitem_list_release", "obs_sceneitem_group_get_scene",
        "obs_sceneitem_is_group", "obs_sceneitem_get_id", "obs_sceneitem_get_source",
        "obs_sceneitem_get_scene", "obs_sceneitem_addref", "obs_sceneitem_release",
        "obs_sceneitem_get_transition", "obs_sceneitem_set_transition",
        "obs_sceneitem_get_transition_duration", "obs_sceneitem_set_transition_duration",
        "obs_sceneitem_visible", "obs_sceneitem_set_visible", "obs_sceneitem_locked",
        "obs_transform_info", "obs_sceneitem_get_info2", "obs_sceneitem_set_info2",
        "obs_sceneitem_crop", "obs_sceneitem_get_crop", "obs_sceneitem_set_crop",
        "obs_transition_force_stop", "obs_transition_get_time", "os_gettime_ns",
        "matrix4", "obs_video_info", "obs_get_video_info", "obs_sceneitem_get_box_transform"
    }
    for _, name in ipairs(required) do
        local value = obs[name]
        local meta = type(value) == "table" and getmetatable(value) or nil
        if type(value) ~= "function" and not (meta and type(meta.__call) == "function") then
            return false, "OBS Lua API unavailable: " .. name
        end
    end
    local tr = obs.obs_source_create_private("fade_transition", "StreamPulse Item Fade capability", nil)
    if tr == nil then return false, "OBS native Fade transition is unavailable" end
    obs.obs_source_release(tr)
    return true, ""
end
local function fade_write_aspect(row, aspect)
    if not aspect then return end
    local data = obs.obs_data_create()
    local ok, err = pcall(function()
        obs.obs_data_set_string(data, "ratio", aspect.ratio)
        for _, name in ipairs({"customW","customH","cropLeft","cropRight","cropTop","cropBottom","rotation","panX","panY","zoom","durationMs"}) do
            obs.obs_data_set_double(data, name, aspect[name])
        end
        obs.obs_data_set_bool(data, "flipH", aspect.flipH)
        obs.obs_data_set_bool(data, "flipV", aspect.flipV)
        obs.obs_data_set_obj(row, "aspect", data)
    end)
    obs.obs_data_release(data)
    if not ok then error(err) end
end
local function fade_reply()
    if fade_session == "" then return end
    local data = obs.obs_data_create()
    if data == nil then return end
    local arr = nil
    local ok_build, text = pcall(function()
        obs.obs_data_set_int(data, "protocol", ${PROTOCOL})
        obs.obs_data_set_string(data, "helperVersion", "${HELPER_VERSION}")
        obs.obs_data_set_string(data, "session", fade_session)
        obs.obs_data_set_string(data, "helperId", fade_helper_id)
        obs.obs_data_set_string(data, "probe", fade_probe)
        obs.obs_data_set_bool(data, "available", fade_available)
        obs.obs_data_set_bool(data, "layoutMorph", type(obs.obs_source_get_width) == "function" and type(obs.obs_source_get_height) == "function")
        obs.obs_data_set_string(data, "reason", fade_reason)
        arr = obs.obs_data_array_create()
        for _, result in ipairs(fade_results) do
            local row = obs.obs_data_create()
            local ok_row, row_err = pcall(function()
                obs.obs_data_set_string(row, "id", result.id)
                obs.obs_data_set_bool(row, "cancelled", result.cancelled == true)
                obs.obs_data_set_bool(row, "recoveryFailed", result.recoveryFailed == true)
                if result.error then obs.obs_data_set_string(row, "error", result.error) end
                fade_write_aspect(row, result.aspect)
                obs.obs_data_array_push_back(arr, row)
            end)
            obs.obs_data_release(row)
            if not ok_row then error(row_err) end
        end
        obs.obs_data_set_array(data, "results", arr)
        return obs.obs_data_get_json(data)
    end)
    if arr ~= nil then pcall(obs.obs_data_array_release, arr) end
    pcall(obs.obs_data_release, data)
    if ok_build and text then
        atomic_write(FADE_RESPONSE_PATH, text)
    end
end
local function fade_result(id, cancelled, err, recovery_failed, aspect)
    if fade_seen[id] then return end
    fade_seen[id] = true
    table.insert(fade_results, {id = id, cancelled = cancelled, error = err, recoveryFailed = recovery_failed, aspect = aspect})
    local slot = fade_slots[id]
    if slot ~= nil then
        local ack = obs.obs_data_create()
        if ack ~= nil then
            local ok_ack, ack_text = pcall(function()
                obs.obs_data_set_string(ack, "id", id)
                obs.obs_data_set_string(ack, "session", fade_session)
                obs.obs_data_set_string(ack, "helperId", fade_helper_id)
                obs.obs_data_set_bool(ack, "cancelled", cancelled == true)
                obs.obs_data_set_bool(ack, "recoveryFailed", recovery_failed == true)
                if err then obs.obs_data_set_string(ack, "error", err) end
                fade_write_aspect(ack, aspect)
                return obs.obs_data_get_json(ack)
            end)
            pcall(obs.obs_data_release, ack)
            if ok_ack and ack_text then
                local file_path = FADE_RESPONSE_PATH .. ".slot-" .. slot .. ".json"
                atomic_write(file_path, ack_text)
            end
        end
    end
    if #fade_results > 64 then
        local old = table.remove(fade_results, 1)
        if not fade_present[old.id] then fade_seen[old.id], fade_slots[old.id] = nil, nil end
    end
end
local function fade_valid(job)
    if not job or job.item == nil or job.container == nil then return false end
    if obs.obs_sceneitem_get_scene(job.item) == nil then return false end
    local src = obs.obs_sceneitem_get_source(job.item)
    if src == nil then return false end
    if obs.obs_source_removed and (obs.obs_source_removed(job.container) or obs.obs_source_removed(src)) then
        return false
    end
    return obs.obs_source_get_name(job.container) == job.container_name
        and obs.obs_source_get_name(src) == job.source_name
        and obs.obs_source_get_uuid(src) == job.source_uuid
end
local function fade_cleanup(job, rollback)
    if not job or job.cleaned then return nil end
    job.cleaned = true
    local first_error = nil
    local function safely(fn)
        local ok, err = pcall(fn)
        if not ok and not first_error then first_error = tostring(err) end
    end
    if job.morph then safely(function() morph_cleanup(job, rollback) end) end
    -- Release every acquired reference even if an individual restoration fails.
    local fades = job.fades
    job.fades = nil
    for _, tr in ipairs(fades or {}) do safely(function() obs.obs_transition_force_stop(tr) end) end
    local touched = job.touched
    job.touched = false
    if job.item and touched and obs.obs_sceneitem_get_scene(job.item) ~= nil then
        safely(function() obs.obs_sceneitem_set_transition(job.item, true, nil) end)
        safely(function() obs.obs_sceneitem_set_transition(job.item, false, nil) end)
        if rollback then
            safely(function() obs.obs_sceneitem_set_info2(job.item, job.original_info) end)
            safely(function() obs.obs_sceneitem_set_crop(job.item, job.original_crop) end)
            safely(function() obs.obs_sceneitem_set_visible(job.item, job.original_visible) end)
        end
        safely(function() obs.obs_sceneitem_set_transition(job.item, true, job.show) end)
        safely(function() obs.obs_sceneitem_set_transition_duration(job.item, true, job.show_ms) end)
        safely(function() obs.obs_sceneitem_set_transition(job.item, false, job.hide) end)
        safely(function() obs.obs_sceneitem_set_transition_duration(job.item, false, job.hide_ms) end)
    end
    if job.show then local s = job.show; job.show = nil; safely(function() obs.obs_source_release(s) end) end
    if job.hide then local h = job.hide; job.hide = nil; safely(function() obs.obs_source_release(h) end) end
    for _, tr in ipairs(fades or {}) do safely(function() obs.obs_source_release(tr) end) end
    if job.item then local it = job.item; job.item = nil; safely(function() obs.obs_sceneitem_release(it) end) end
    if job.container then local c = job.container; job.container = nil; safely(function() obs.obs_source_release(c) end) end
    return first_error
end
local function fade_finish(job, cancelled, err)
    fade_jobs[job.id] = nil
    -- Stop the timer before cleanup releases sources (see fade_unload).
    if next(fade_jobs) == nil and fade_tick_running then
        obs.timer_remove(fade_tick)
        fade_tick_running = false
    end
    local cleanup_error = fade_cleanup(job, err ~= nil or (cancelled and not job.edge))
    if cleanup_error then
        fade_available, fade_reason = false, "Could not restore native item transitions: " .. cleanup_error
    end
    pcall(fade_result, job.id, cancelled, err or cleanup_error, cleanup_error ~= nil, job.result_aspect)
    pcall(fade_reply)
end
local function fade_apply_pose(job)
    local patch = job.patch
    local info = obs.obs_transform_info()
    obs.obs_sceneitem_get_info2(job.item, info)
    local map = {positionX = {"pos", "x"}, positionY = {"pos", "y"},
        scaleX = {"scale", "x"}, scaleY = {"scale", "y"},
        boundsWidth = {"bounds", "x"}, boundsHeight = {"bounds", "y"}}
    for key, path in pairs(map) do
        if patch[key] ~= nil then info[path[1]][path[2]] = patch[key] end
    end
    if patch.rotation ~= nil then info.rot = patch.rotation end
    if patch.alignment ~= nil then info.alignment = patch.alignment end
    if patch.boundsAlignment ~= nil then info.bounds_alignment = patch.boundsAlignment end
    if patch.boundsType ~= nil and type(obs[patch.boundsType]) == "number" then info.bounds_type = obs[patch.boundsType] end
    if patch.cropToBounds ~= nil then info.crop_to_bounds = patch.cropToBounds end
    obs.obs_sceneitem_set_info2(job.item, info)
    local crop = obs.obs_sceneitem_crop()
    obs.obs_sceneitem_get_crop(job.item, crop)
    for key, field in pairs({cropLeft = "left", cropRight = "right", cropTop = "top", cropBottom = "bottom"}) do
        if patch[key] ~= nil then crop[field] = patch[key] end
    end
    obs.obs_sceneitem_set_crop(job.item, crop)
end
${buildEdgeLua()}
${buildMorphLua()}
local function fade_show_or_finish(job)
    fade_apply_pose(job)
    if job.target_visible then
        obs.obs_sceneitem_set_visible(job.item, true)
        if job.duration > 0 then
            job.phase, job.started = "show", fade_now()
            return
        end
    end
    fade_finish(job, false, nil)
end
fade_tick = function()
    local pending = {}
    for _, job in pairs(fade_jobs) do table.insert(pending, job) end
    for _, job in ipairs(pending) do
        local ok, err = pcall(function()
            if os.time() * 1000 > job.expires then error("Item Fade command expired; original item state restored") end
            if not fade_valid(job) then error("Scene item was removed or renamed during Item Fade") end
            if obs.obs_sceneitem_locked(job.item) then error("Scene item was locked during Item Fade") end
            if job.morph then
                morph_tick(job)
            elseif job.visibility_motion then
                edge_tick(job)
            elseif fade_now() - job.started >= job.duration then
                local tr = job.phase == "hide" and job.fades[2] or job.fades[1]
                if job.duration == 0 or obs.obs_transition_get_time(tr) >= 1 then
                    if job.phase == "hide" then fade_show_or_finish(job)
                    else fade_finish(job, false, nil) end
                end
            end
        end)
        if not ok and fade_jobs[job.id] then fade_finish(job, false, tostring(err)) end
    end
end
local function fade_find_container(root, name)
    local visited, count = {}, 0
    local function walk(scene, scene_name, depth)
        if scene == nil then return nil end
        if scene_name == name then return scene end
        if depth > 12 or visited[scene_name] then return nil end
        visited[scene_name] = true
        local found = nil
        local items = obs.obs_scene_enum_items(scene)
        if items ~= nil then
            local ok, err = pcall(function()
                for _, item in ipairs(items) do
                    count = count + 1
                    if count > 512 then break end
                    if obs.obs_sceneitem_is_group(item) then
                        local child_scene = obs.obs_sceneitem_group_get_scene(item)
                        local child_src = obs.obs_sceneitem_get_source(item)
                        if child_scene ~= nil and child_src ~= nil then
                            found = walk(child_scene, obs.obs_source_get_name(child_src), depth + 1)
                            if found then break end
                        end
                    end
                end
            end)
            obs.sceneitem_list_release(items)
            if not ok then error(err) end
        end
        return found
    end
    return walk(obs.obs_scene_from_source(root), obs.obs_source_get_name(root), 0)
end
local function fade_start(cmd)
    local id = obs.obs_data_get_string(cmd, "id")
    local job = {id = id, fades = {}, patch = {}, touched = false}
    local ok, err = pcall(function()
        if not fade_available then error(fade_reason) end
        if fade_count(fade_jobs) >= 32 then error("Too many concurrent Item Fade commands") end
        job.expires = obs.obs_data_get_double(cmd, "expiresAt")
        if os.time() * 1000 > job.expires or job.expires > os.time() * 1000 + 13000 then error("Item Fade command expired") end
        job.scene_name = obs.obs_data_get_string(cmd, "sceneName")
        job.container_name = obs.obs_data_get_string(cmd, "containerName")
        job.source_name = obs.obs_data_get_string(cmd, "sourceName")
        job.source_uuid = obs.obs_data_get_string(cmd, "sourceUuid")
        local root = obs.obs_get_source_by_name(job.scene_name)
        if root == nil then error("Root scene is unavailable") end
        local found_ok, scene = pcall(fade_find_container, root, job.container_name)
        if found_ok and scene ~= nil then
            job.container = obs.obs_get_source_by_name(job.container_name)
        end
        obs.obs_source_release(root)
        if not found_ok then error(scene) end
        if scene == nil then error("Saved container is no longer in the scene; rebind this state") end
        if job.container == nil then error("Saved container is unavailable") end
        local container_scene = obs.obs_scene_from_source(job.container) or obs.obs_group_from_source(job.container)
        if container_scene == nil then error("Saved container is unavailable") end
        local items = obs.obs_scene_enum_items(container_scene)
        if items ~= nil then
            local enum_ok, enum_err = pcall(function()
                local want_id = obs.obs_data_get_int(cmd, "sceneItemId")
                for _, item in ipairs(items) do
                    if obs.obs_sceneitem_get_id(item) == want_id then
                        obs.obs_sceneitem_addref(item)
                        job.item = item
                        break
                    end
                end
            end)
            obs.sceneitem_list_release(items)
            if not enum_ok then error(enum_err) end
        end
        if job.item == nil or not fade_valid(job) or job.source_uuid == "" then error("Scene item identity changed; rebind this state") end
        if obs.obs_sceneitem_locked(job.item) then error("Item is locked in OBS; unlock it before applying a state") end
        job.key = obs.obs_source_get_uuid(job.container) .. ":" .. obs.obs_sceneitem_get_id(job.item)
        for _, active in pairs(fade_jobs) do
            if active.key == job.key then error("Another Item Fade owns this physical scene item") end
        end
        job.original_info = obs.obs_transform_info()
        obs.obs_sceneitem_get_info2(job.item, job.original_info)
        job.original_crop = obs.obs_sceneitem_crop()
        obs.obs_sceneitem_get_crop(job.item, job.original_crop)
        job.original_visible = obs.obs_sceneitem_visible(job.item)
        job.target_visible = job.original_visible
        if obs.obs_data_get_bool(cmd, "applyVisibility") then
            job.target_visible = obs.obs_data_get_bool(cmd, "targetVisible")
        end
        local patch = obs.obs_data_get_obj(cmd, "transform")
        if patch ~= nil then
            local patch_ok, patch_err = pcall(function()
                for _, key in ipairs({"positionX", "positionY", "scaleX", "scaleY", "rotation", "alignment",
                    "boundsAlignment", "boundsWidth", "boundsHeight", "cropLeft", "cropRight", "cropTop", "cropBottom"}) do
                    if obs.obs_data_has_user_value(patch, key) then job.patch[key] = obs.obs_data_get_double(patch, key) end
                end
                if obs.obs_data_has_user_value(patch, "cropToBounds") then job.patch.cropToBounds = obs.obs_data_get_bool(patch, "cropToBounds") end
                if obs.obs_data_has_user_value(patch, "boundsType") then
                    local kind = obs.obs_data_get_string(patch, "boundsType")
                    if type(obs[kind]) ~= "number" then error("Unsupported OBS bounds type") end
                    job.patch.boundsType = kind
                end
            end)
            obs.obs_data_release(patch)
            if not patch_ok then error(patch_err) end
        end
        -- get_transition returns a borrowed pointer: retain it before replacing either side.
        local show = obs.obs_sceneitem_get_transition(job.item, true)
        if show ~= nil then job.show = obs.obs_source_get_ref(show) end
        local hide = obs.obs_sceneitem_get_transition(job.item, false)
        if hide ~= nil then job.hide = obs.obs_source_get_ref(hide) end
        if (show ~= nil and string.find(obs.obs_source_get_name(show), "StreamPulse Item Fade", 1, true) == 1)
            or (hide ~= nil and string.find(obs.obs_source_get_name(hide), "StreamPulse Item Fade", 1, true) == 1) then
            error("Another StreamPulse Item Fade helper owns this item; reload the existing script instead of loading a second copy")
        end
        if (show ~= nil and obs.obs_transition_get_time(show) < 1)
            or (hide ~= nil and obs.obs_transition_get_time(hide) < 1) then
            error("An existing item Show/Hide transition is running; wait for it to finish")
        end
        job.show_ms = obs.obs_sceneitem_get_transition_duration(job.item, true)
        job.hide_ms = obs.obs_sceneitem_get_transition_duration(job.item, false)
        local duration = math.max(0, math.min(3000, obs.obs_data_get_int(cmd, "durationMs")))
        local mode = obs.obs_data_get_string(cmd, "mode")
        if mode == "layout_morph" then
            fade_jobs[id] = job
            morph_start(job, cmd, duration)
        elseif mode == "canvas_slide" or mode == "native_visibility" then
            fade_jobs[id] = job
            edge_start(job, cmd, duration)
        else
        job.duration = job.original_visible and job.target_visible and math.floor(duration / 2) or duration
        for side = 1, 2 do
            local tr = obs.obs_source_create_private("fade_transition", "StreamPulse Item Fade " .. side, nil)
            if tr == nil then error("Could not create native item Fade") end
            table.insert(job.fades, tr)
        end
        job.touched = true
        obs.obs_sceneitem_set_transition(job.item, true, job.duration > 0 and job.fades[1] or nil)
        obs.obs_sceneitem_set_transition(job.item, false, job.duration > 0 and job.fades[2] or nil)
        obs.obs_sceneitem_set_transition_duration(job.item, true, job.duration)
        obs.obs_sceneitem_set_transition_duration(job.item, false, job.duration)
        fade_jobs[id] = job
        if job.original_visible then
            obs.obs_sceneitem_set_visible(job.item, false)
            job.phase, job.started = "hide", fade_now()
            if job.duration == 0 then fade_show_or_finish(job) end
        else
            fade_show_or_finish(job)
        end
        end
        if next(fade_jobs) and not fade_tick_running then
            obs.timer_add(fade_tick, 16)
            fade_tick_running = true
        end
    end)
    if not ok then
        if fade_jobs[id] then fade_finish(job, false, tostring(err))
        else
            local cleanup_error = fade_cleanup(job, true)
            pcall(fade_result, id, false, tostring(err), cleanup_error ~= nil)
        end
    end
end
local function fade_cancel_all(reason)
    if fade_tick_running then
        obs.timer_remove(fade_tick)
        fade_tick_running = false
    end
    local pending = {}
    for _, job in pairs(fade_jobs) do table.insert(pending, job) end
    fade_jobs = {}
    for _, job in ipairs(pending) do fade_finish(job, true, reason) end
end
local function fade_ack_recoveries(bridge)
    local entries = obs.obs_data_get_array(bridge, "recoveries")
    if entries == nil then return end
    local ok_entries = pcall(function()
        for i = 0, math.min(31, obs.obs_data_array_count(entries) - 1) do
            local recovery = obs.obs_data_array_item(entries, i)
            if recovery ~= nil then
                pcall(function()
                    local slot = obs.obs_data_get_int(recovery, "slot")
                    local safe = slot >= 0 and slot < 32 and fade_available
                    local container = obs.obs_get_source_by_name(obs.obs_data_get_string(recovery, "containerName"))
                    if container ~= nil then
                        pcall(function()
                            local scene = obs.obs_scene_from_source(container) or obs.obs_group_from_source(container)
                            if scene ~= nil then
                                local items = obs.obs_scene_enum_items(scene)
                                if items ~= nil then
                                    pcall(function()
                                        local want_id = obs.obs_data_get_int(recovery, "sceneItemId")
                                        for _, item in ipairs(items) do
                                            if obs.obs_sceneitem_get_id(item) == want_id then
                                                for _, show in ipairs({true, false}) do
                                                    local tr = obs.obs_sceneitem_get_transition(item, show)
                                                    if tr ~= nil and string.find(obs.obs_source_get_name(tr), "StreamPulse Item Fade", 1, true) == 1 then
                                                        safe = false
                                                    end
                                                end
                                                break
                                            end
                                        end
                                    end)
                                    obs.sceneitem_list_release(items)
                                end
                            end
                        end)
                        obs.obs_source_release(container)
                    end
                    if safe then
                        local ack = obs.obs_data_create()
                        if ack ~= nil then
                            local ok_ack, ack_text = pcall(function()
                                obs.obs_data_set_string(ack, "id", obs.obs_data_get_string(recovery, "id"))
                                obs.obs_data_set_string(ack, "session", obs.obs_data_get_string(recovery, "session"))
                                obs.obs_data_set_string(ack, "helperId", obs.obs_data_get_string(recovery, "helperId"))
                                obs.obs_data_set_string(ack, "recoveredBy", fade_helper_id)
                                obs.obs_data_set_bool(ack, "cancelled", true)
                                obs.obs_data_set_bool(ack, "recoveryFailed", false)
                                return obs.obs_data_get_json(ack)
                            end)
                            obs.obs_data_release(ack)
                            if ok_ack and ack_text then
                                local file_path = FADE_RESPONSE_PATH .. ".slot-" .. slot .. ".json"
                                -- A failed restoration acknowledgement must never be replaced by an inferred success.
                                local existing_file = io.open(file_path, "rb")
                                local failed = false
                                if existing_file then
                                    local ok_read, existing_raw = pcall(function() return existing_file:read("*all") end)
                                    pcall(function() existing_file:close() end)
                                    if ok_read and existing_raw then
                                        local previous = obs.obs_data_create_from_json(existing_raw)
                                        if previous ~= nil then
                                            local ok_prev, prev_failed = pcall(function()
                                                return obs.obs_data_get_string(previous, "id") == obs.obs_data_get_string(recovery, "id")
                                                    and obs.obs_data_get_bool(previous, "recoveryFailed")
                                            end)
                                            obs.obs_data_release(previous)
                                            if ok_prev then failed = prev_failed end
                                        end
                                    end
                                end
                                if not failed then
                                    atomic_write(file_path, ack_text)
                                end
                            end
                        end
                    end
                end)
                obs.obs_data_release(recovery)
            end
        end
    end)
    obs.obs_data_array_release(entries)
end
local function fade_manifest(raw)
    if raw == fade_raw then return end
    fade_raw = raw
    if not string.find(raw, '"itemFade"', 1, true) then
        if next(fade_jobs) then fade_cancel_all("StreamPulse bridge ended; original item state restored") end
        return
    end
    if type(obs.obs_data_create_from_json) ~= "function" then return end
    local data = obs.obs_data_create_from_json(raw)
    if data == nil then return end
    local bridge_ok, bridge = pcall(obs.obs_data_get_obj, data, "itemFade")
    obs.obs_data_release(data)
    if not bridge_ok or bridge == nil then
        if bridge == nil then fade_cancel_all("StreamPulse bridge ended; original item state restored") end
        return
    end
    local should_reply = false
    pcall(function()
        local ok = obs.obs_data_get_int(bridge, "protocol") == ${PROTOCOL}
            and obs.obs_data_get_string(bridge, "helperVersion") == "${HELPER_VERSION}"
            and obs.obs_data_get_double(bridge, "expiresAt") >= os.time() * 1000
        if not ok then return end
        local session = obs.obs_data_get_string(bridge, "session")
        if session ~= fade_session then
            fade_cancel_all("StreamPulse restarted; original item state restored")
            fade_session, fade_results, fade_seen, fade_slots = session, {}, {}, {}
        end
        local requested_helper = obs.obs_data_get_string(bridge, "helperId")
        if requested_helper ~= "" and requested_helper ~= fade_helper_id then
            return
        end
        fade_probe = obs.obs_data_get_string(bridge, "probe")
        if not fade_api_checked then
            local api_ok, available, reason = pcall(fade_check_api)
            fade_available, fade_reason = api_ok and available == true, api_ok and reason or tostring(available)
            fade_api_checked = true
        end
        pcall(fade_ack_recoveries, bridge)
        local cmds = obs.obs_data_get_array(bridge, "commands")
        local present = {}
        local cmds_ok, cmds_err = pcall(function()
            if cmds ~= nil then
                for i = 0, math.min(31, obs.obs_data_array_count(cmds) - 1) do
                    local cmd = obs.obs_data_array_item(cmds, i)
                    if cmd ~= nil then
                        local ok_c, err_c = pcall(function()
                            present[obs.obs_data_get_string(cmd, "id")] = true
                        end)
                        obs.obs_data_release(cmd)
                        if not ok_c then error(err_c) end
                    end
                end
            end
            for id in pairs(fade_seen) do
                if not present[id] and fade_present[id] then fade_seen[id], fade_slots[id] = nil, nil end
            end
            fade_present = present
            if cmds ~= nil then
                for i = 0, math.min(31, obs.obs_data_array_count(cmds) - 1) do
                    local cmd = obs.obs_data_array_item(cmds, i)
                    if cmd ~= nil then
                        local ok_c, err_c = pcall(function()
                            local id = obs.obs_data_get_string(cmd, "id")
                            if id ~= "" and #id <= 64 and not fade_seen[id] then
                                local slot = obs.obs_data_get_int(cmd, "slot")
                                if slot >= 0 and slot < 32 then fade_slots[id] = slot end
                                if obs.obs_data_get_bool(cmd, "cancel") then
                                    if fade_jobs[id] then fade_finish(fade_jobs[id], true, nil)
                                    else fade_result(id, true, nil) end
                                elseif not fade_jobs[id] then fade_start(cmd) end
                            end
                        end)
                        obs.obs_data_release(cmd)
                        if not ok_c then error(err_c) end
                    end
                end
            end
        end)
        if cmds ~= nil then obs.obs_data_array_release(cmds) end
        if not cmds_ok then error(cmds_err) end
        should_reply = true
    end)
    obs.obs_data_release(bridge)
    if should_reply then pcall(fade_reply) end
end
local function fade_unload()
    -- Remove the timer first: releasing job sources can destroy Lua filters,
    -- which clears OBS's current Lua script for later callback removals.
    if fade_tick_running then obs.timer_remove(fade_tick) fade_tick_running = false end
    fade_cancel_all("OBS helper unloaded; original item state restored")
    fade_available, fade_reason = false, "OBS Lua helper is unloaded; reload streampulse-aspect.lua"
    pcall(fade_reply)
end
`;
};
