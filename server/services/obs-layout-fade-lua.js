const { PROTOCOL, HELPER_VERSION } = require('./obs-layout-fades');
const buildEdgeLua = require('./obs-layout-edge-lua');

module.exports = function buildItemFadeLua({ responsePath }) {
    const literal = JSON.stringify(String(responsePath || '')).replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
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
local function fade_now() return obs.os_gettime_ns() / 1000000 end
local function fade_count(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end
local function fade_check_api()
    local required = {
        "obs_data_create_from_json", "obs_data_get_json", "obs_data_get_obj", "obs_data_get_array",
        "obs_data_has_user_value", "obs_data_get_bool", "obs_data_get_string", "obs_data_get_int",
        "obs_data_get_double", "obs_data_set_bool", "obs_data_set_string", "obs_data_set_int",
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
local function fade_reply()
    if fade_session == "" then return end
    local data = obs.obs_data_create()
    obs.obs_data_set_int(data, "protocol", ${PROTOCOL})
    obs.obs_data_set_string(data, "helperVersion", "${HELPER_VERSION}")
    obs.obs_data_set_string(data, "session", fade_session)
    obs.obs_data_set_string(data, "helperId", fade_helper_id)
    obs.obs_data_set_string(data, "probe", fade_probe)
    obs.obs_data_set_bool(data, "available", fade_available)
    obs.obs_data_set_string(data, "reason", fade_reason)
    local arr = obs.obs_data_array_create()
    for _, result in ipairs(fade_results) do
        local row = obs.obs_data_create()
        obs.obs_data_set_string(row, "id", result.id)
        obs.obs_data_set_bool(row, "cancelled", result.cancelled == true)
        obs.obs_data_set_bool(row, "recoveryFailed", result.recoveryFailed == true)
        if result.error then obs.obs_data_set_string(row, "error", result.error) end
        obs.obs_data_array_push_back(arr, row)
        obs.obs_data_release(row)
    end
    obs.obs_data_set_array(data, "results", arr)
    obs.obs_data_array_release(arr)
    local text = obs.obs_data_get_json(data)
    local f = io.open(FADE_RESPONSE_PATH .. ".tmp", "wb")
    if f then
        f:write(text)
        f:close()
        os.rename(FADE_RESPONSE_PATH .. ".tmp", FADE_RESPONSE_PATH)
    end
    obs.obs_data_release(data)
end
local function fade_result(id, cancelled, err, recovery_failed)
    if fade_seen[id] then return end
    fade_seen[id] = true
    table.insert(fade_results, {id = id, cancelled = cancelled, error = err, recoveryFailed = recovery_failed})
    local slot = fade_slots[id]
    if slot ~= nil then
        local ack = obs.obs_data_create()
        obs.obs_data_set_string(ack, "id", id)
        obs.obs_data_set_string(ack, "session", fade_session)
        obs.obs_data_set_string(ack, "helperId", fade_helper_id)
        obs.obs_data_set_bool(ack, "cancelled", cancelled == true)
        obs.obs_data_set_bool(ack, "recoveryFailed", recovery_failed == true)
        if err then obs.obs_data_set_string(ack, "error", err) end
        local file_path = FADE_RESPONSE_PATH .. ".slot-" .. slot .. ".json"
        local file = io.open(file_path .. ".tmp", "wb")
        if file then
            file:write(obs.obs_data_get_json(ack))
            file:close()
            os.rename(file_path .. ".tmp", file_path)
        end
        obs.obs_data_release(ack)
    end
    if #fade_results > 64 then
        local old = table.remove(fade_results, 1)
        if not fade_present[old.id] then fade_seen[old.id], fade_slots[old.id] = nil, nil end
    end
end
local function fade_valid(job)
    return obs.obs_sceneitem_get_scene(job.item) ~= nil
        and obs.obs_source_get_name(job.container) == job.container_name
        and obs.obs_source_get_name(obs.obs_sceneitem_get_source(job.item)) == job.source_name
        and obs.obs_source_get_uuid(obs.obs_sceneitem_get_source(job.item)) == job.source_uuid
end
local function fade_cleanup(job, rollback)
    local first_error = nil
    local function safely(fn)
        local ok, err = pcall(fn)
        if not ok and not first_error then first_error = tostring(err) end
    end
    -- Release every acquired reference even if an individual restoration fails.
    for _, tr in ipairs(job.fades or {}) do safely(function() obs.obs_transition_force_stop(tr) end) end
    if job.item and job.touched and obs.obs_sceneitem_get_scene(job.item) ~= nil then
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
    if job.show then safely(function() obs.obs_source_release(job.show) end) end
    if job.hide then safely(function() obs.obs_source_release(job.hide) end) end
    for _, tr in ipairs(job.fades or {}) do safely(function() obs.obs_source_release(tr) end) end
    if job.item then safely(function() obs.obs_sceneitem_release(job.item) end) end
    if job.container then safely(function() obs.obs_source_release(job.container) end) end
    return first_error
end
local function fade_finish(job, cancelled, err)
    local cleanup_error = fade_cleanup(job, err ~= nil or (cancelled and not job.edge))
    if cleanup_error then
        fade_available, fade_reason = false, "Could not restore native item transitions: " .. cleanup_error
    end
    fade_jobs[job.id] = nil
    fade_result(job.id, cancelled, err or cleanup_error, cleanup_error ~= nil)
    fade_reply()
    if next(fade_jobs) == nil and fade_tick_running then
        obs.timer_remove(fade_tick)
        fade_tick_running = false
    end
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
    if patch.boundsType ~= nil then info.bounds_type = obs[patch.boundsType] end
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
            if job.visibility_motion then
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
        if scene_name == name then return scene end
        if depth > 12 or visited[scene_name] then return nil end
        visited[scene_name] = true
        local found = nil
        local items = obs.obs_scene_enum_items(scene)
        for _, item in ipairs(items or {}) do
            count = count + 1
            if count > 512 then break end
            if obs.obs_sceneitem_is_group(item) then
                found = walk(obs.obs_sceneitem_group_get_scene(item),
                    obs.obs_source_get_name(obs.obs_sceneitem_get_source(item)), depth + 1)
                if found then break end
            end
        end
        obs.sceneitem_list_release(items)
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
        job.container_name = obs.obs_data_get_string(cmd, "containerName")
        job.source_name = obs.obs_data_get_string(cmd, "sourceName")
        job.source_uuid = obs.obs_data_get_string(cmd, "sourceUuid")
        local root = obs.obs_get_source_by_name(obs.obs_data_get_string(cmd, "sceneName"))
        if root == nil then error("Root scene is unavailable") end
        local found_ok, scene = pcall(fade_find_container, root, job.container_name)
        obs.obs_source_release(root)
        if not found_ok then error(scene) end
        if scene == nil then error("Saved container is no longer in the scene; rebind this state") end
        job.container = obs.obs_get_source_by_name(job.container_name)
        if job.container == nil then error("Saved container is unavailable") end
        local items = obs.obs_scene_enum_items(scene)
        for _, item in ipairs(items or {}) do
            if obs.obs_sceneitem_get_id(item) == obs.obs_data_get_int(cmd, "sceneItemId") then
                obs.obs_sceneitem_addref(item)
                job.item = item
                break
            end
        end
        obs.sceneitem_list_release(items)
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
            for _, key in ipairs({"positionX", "positionY", "scaleX", "scaleY", "rotation", "alignment",
                "boundsAlignment", "boundsWidth", "boundsHeight", "cropLeft", "cropRight", "cropTop", "cropBottom"}) do
                if obs.obs_data_has_user_value(patch, key) then job.patch[key] = obs.obs_data_get_double(patch, key) end
            end
            if obs.obs_data_has_user_value(patch, "cropToBounds") then job.patch.cropToBounds = obs.obs_data_get_bool(patch, "cropToBounds") end
            if obs.obs_data_has_user_value(patch, "boundsType") then
                local kind = obs.obs_data_get_string(patch, "boundsType")
                if obs[kind] == nil then obs.obs_data_release(patch) error("Unsupported OBS bounds type") end
                job.patch.boundsType = kind
            end
            obs.obs_data_release(patch)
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
        if mode == "canvas_slide" or mode == "native_visibility" then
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
            fade_result(id, false, tostring(err), cleanup_error ~= nil)
        end
    end
end
local function fade_cancel_all(reason)
    local pending = {}
    for _, job in pairs(fade_jobs) do table.insert(pending, job) end
    for _, job in ipairs(pending) do fade_finish(job, true, reason) end
end
local function fade_ack_recoveries(bridge)
    local entries = obs.obs_data_get_array(bridge, "recoveries")
    if entries == nil then return end
    for i = 0, math.min(31, obs.obs_data_array_count(entries) - 1) do
        local recovery = obs.obs_data_array_item(entries, i)
        local slot = obs.obs_data_get_int(recovery, "slot")
        local safe = slot >= 0 and slot < 32 and fade_available
        local container = obs.obs_get_source_by_name(obs.obs_data_get_string(recovery, "containerName"))
        if container ~= nil then
            local scene = obs.obs_scene_from_source(container) or obs.obs_group_from_source(container)
            if scene ~= nil then
                local items = obs.obs_scene_enum_items(scene)
                for _, item in ipairs(items or {}) do
                    if obs.obs_sceneitem_get_id(item) == obs.obs_data_get_int(recovery, "sceneItemId") then
                        for _, show in ipairs({true, false}) do
                            local tr = obs.obs_sceneitem_get_transition(item, show)
                            if tr ~= nil and string.find(obs.obs_source_get_name(tr), "StreamPulse Item Fade", 1, true) == 1 then
                                safe = false
                            end
                        end
                        break
                    end
                end
                obs.sceneitem_list_release(items)
            end
            obs.obs_source_release(container)
        end
        if safe then
            local ack = obs.obs_data_create()
            obs.obs_data_set_string(ack, "id", obs.obs_data_get_string(recovery, "id"))
            obs.obs_data_set_string(ack, "session", obs.obs_data_get_string(recovery, "session"))
            obs.obs_data_set_string(ack, "helperId", obs.obs_data_get_string(recovery, "helperId"))
            obs.obs_data_set_string(ack, "recoveredBy", fade_helper_id)
            obs.obs_data_set_bool(ack, "cancelled", true)
            obs.obs_data_set_bool(ack, "recoveryFailed", false)
            local file_path = FADE_RESPONSE_PATH .. ".slot-" .. slot .. ".json"
            -- A failed restoration acknowledgement must never be replaced by an inferred success.
            local existing_file = io.open(file_path, "rb")
            local failed = false
            if existing_file then
                local existing_raw = existing_file:read("*all")
                existing_file:close()
                local previous = obs.obs_data_create_from_json(existing_raw)
                if previous ~= nil then
                    failed = obs.obs_data_get_string(previous, "id") == obs.obs_data_get_string(recovery, "id")
                        and obs.obs_data_get_bool(previous, "recoveryFailed")
                    obs.obs_data_release(previous)
                end
            end
            if not failed then
                local file = io.open(file_path .. ".tmp", "wb")
                if file then
                    file:write(obs.obs_data_get_json(ack))
                    file:close()
                    os.rename(file_path .. ".tmp", file_path)
                end
            end
            obs.obs_data_release(ack)
        end
        obs.obs_data_release(recovery)
    end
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
    local bridge = obs.obs_data_get_obj(data, "itemFade")
    obs.obs_data_release(data)
    if bridge == nil then
        fade_cancel_all("StreamPulse bridge ended; original item state restored")
        return
    end
    local ok = obs.obs_data_get_int(bridge, "protocol") == ${PROTOCOL}
        and obs.obs_data_get_string(bridge, "helperVersion") == "${HELPER_VERSION}"
        and obs.obs_data_get_double(bridge, "expiresAt") >= os.time() * 1000
    if not ok then obs.obs_data_release(bridge) return end
    local session = obs.obs_data_get_string(bridge, "session")
    if session ~= fade_session then
        fade_cancel_all("StreamPulse restarted; original item state restored")
        fade_session, fade_results, fade_seen, fade_slots = session, {}, {}, {}
    end
    local requested_helper = obs.obs_data_get_string(bridge, "helperId")
    if requested_helper ~= "" and requested_helper ~= fade_helper_id then
        obs.obs_data_release(bridge)
        return
    end
    fade_probe = obs.obs_data_get_string(bridge, "probe")
    if not fade_api_checked then
        local api_ok, available, reason = pcall(fade_check_api)
        fade_available, fade_reason = api_ok and available == true, api_ok and reason or tostring(available)
        fade_api_checked = true
    end
    fade_ack_recoveries(bridge)
    local cmds = obs.obs_data_get_array(bridge, "commands")
    local present = {}
    if cmds ~= nil then
        for i = 0, math.min(31, obs.obs_data_array_count(cmds) - 1) do
            local cmd = obs.obs_data_array_item(cmds, i)
            present[obs.obs_data_get_string(cmd, "id")] = true
            obs.obs_data_release(cmd)
        end
    end
    for id in pairs(fade_seen) do
        if not present[id] and fade_present[id] then fade_seen[id], fade_slots[id] = nil, nil end
    end
    fade_present = present
    if cmds ~= nil then
        for i = 0, math.min(31, obs.obs_data_array_count(cmds) - 1) do
            local cmd = obs.obs_data_array_item(cmds, i)
            local id = obs.obs_data_get_string(cmd, "id")
            if id ~= "" and #id <= 64 and not fade_seen[id] then
                local slot = obs.obs_data_get_int(cmd, "slot")
                if slot >= 0 and slot < 32 then fade_slots[id] = slot end
                if obs.obs_data_get_bool(cmd, "cancel") then
                    if fade_jobs[id] then fade_finish(fade_jobs[id], true, nil)
                    else fade_result(id, true, nil) end
                elseif not fade_jobs[id] then fade_start(cmd) end
            end
            obs.obs_data_release(cmd)
        end
        obs.obs_data_array_release(cmds)
    end
    obs.obs_data_release(bridge)
    fade_reply()
end
local function fade_unload()
    fade_cancel_all("OBS helper unloaded; original item state restored")
    fade_available, fade_reason = false, "OBS Lua helper is unloaded; reload streampulse-aspect.lua"
    fade_reply()
    if fade_tick_running then obs.timer_remove(fade_tick) fade_tick_running = false end
end
`;
};
