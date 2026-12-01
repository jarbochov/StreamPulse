module.exports = () => `
local function edge_ease(t, easing)
    if easing == "linear" then return t end
    if easing == "ease-in" then return t * t * t end
    if easing == "ease-in-out" then
        if t < 0.5 then return 4 * t * t * t end
        return 1 - ((-2 * t + 2) ^ 3) / 2
    end
    return 1 - ((1 - t) ^ 3)
end
local function edge_tick(job)
    local raw = job.duration > 0 and math.min(1, (fade_now() - job.started) / job.duration) or 1
    if job.edge then
        local t = edge_ease(raw, job.easing)
        job.motion_info.pos.x = job.start_x + (job.end_x - job.start_x) * t
        job.motion_info.pos.y = job.start_y + (job.end_y - job.start_y) * t
        obs.obs_sceneitem_set_info2(job.item, job.motion_info)
    elseif raw < 1 or (job.duration > 0 and obs.obs_transition_get_time(job.fades[1]) < 1) then
        return
    end
    if raw < 1 then return end
    if not job.target_visible then
        obs.obs_sceneitem_set_visible(job.item, false)
        fade_apply_pose(job)
    end
    fade_finish(job, false, nil)
end
local function edge_start(job, cmd, duration)
    job.visibility_motion = true
    job.edge = obs.obs_data_get_string(cmd, "mode") == "canvas_slide"
    job.duration = duration
    job.easing = obs.obs_data_get_string(cmd, "easing")
    if job.original_visible == job.target_visible then
        fade_apply_pose(job)
        fade_finish(job, false, nil)
        return
    end
    if job.edge and job.container_name ~= obs.obs_data_get_string(cmd, "sceneName") then
        error("Canvas-edge slides require a top-level scene item. Animate the group itself or select the nested scene.")
    end
    local kind = job.edge and "cut_transition" or obs.obs_data_get_string(cmd, "nativeKind")
    if kind == "" or kind == "none" then kind = "cut_transition" job.duration = 0 end
    local settings = obs.obs_data_create()
    local ok_tr, tr = pcall(function()
        obs.obs_data_set_string(settings, "direction", obs.obs_data_get_string(cmd, "direction"))
        return obs.obs_source_create_private(kind, "StreamPulse Item Fade visibility", settings)
    end)
    obs.obs_data_release(settings)
    if not ok_tr then error(tr) end
    if tr == nil then error("The selected OBS Show/Hide transition is unavailable") end
    table.insert(job.fades, tr)
    job.touched = true
    obs.obs_sceneitem_set_transition(job.item, job.target_visible, tr)
    obs.obs_sceneitem_set_transition(job.item, not job.target_visible, nil)
    obs.obs_sceneitem_set_transition_duration(job.item, job.target_visible, job.edge and 0 or job.duration)
    obs.obs_sceneitem_set_transition_duration(job.item, not job.target_visible, 0)
    if job.target_visible then fade_apply_pose(job) end
    if job.edge then
        if not obs.matrix4 or not obs.obs_video_info or not obs.obs_sceneitem_get_box_transform or not obs.obs_get_video_info then
            error("This OBS Lua runtime does not support canvas-edge bounds")
        end
        local video = obs.obs_video_info()
        if not obs.obs_get_video_info(video) then error("OBS canvas dimensions are unavailable") end
        local matrix = obs.matrix4()
        if obs.obs_sceneitem_force_update_transform then obs.obs_sceneitem_force_update_transform(job.item) end
        obs.obs_sceneitem_get_box_transform(job.item, matrix)
        local left, right, top, bottom = math.huge, -math.huge, math.huge, -math.huge
        for _, corner in ipairs({{0,0},{1,0},{0,1},{1,1}}) do
            local x = matrix.t.x + matrix.x.x * corner[1] + matrix.y.x * corner[2]
            local y = matrix.t.y + matrix.x.y * corner[1] + matrix.y.y * corner[2]
            left, right = math.min(left,x), math.max(right,x)
            top, bottom = math.min(top,y), math.max(bottom,y)
        end
        local direction = obs.obs_data_get_string(cmd, "direction")
        local dx, dy = 0, 0
        if direction == "right" then dx = video.base_width - left + 2
        elseif direction == "up" then dy = -bottom - 2
        elseif direction == "down" then dy = video.base_height - top + 2
        else dx = -right - 2 end
        job.motion_info = obs.obs_transform_info()
        obs.obs_sceneitem_get_info2(job.item, job.motion_info)
        local x, y = job.motion_info.pos.x, job.motion_info.pos.y
        job.start_x, job.start_y = x, y
        job.end_x, job.end_y = x + dx, y + dy
        if job.target_visible then
            job.start_x, job.start_y = x + dx, y + dy
            job.end_x, job.end_y = x, y
            job.motion_info.pos.x, job.motion_info.pos.y = job.start_x, job.start_y
            obs.obs_sceneitem_set_info2(job.item, job.motion_info)
        end
    end
    obs.obs_sceneitem_set_visible(job.item, job.target_visible or job.edge)
    job.started = fade_now()
    if job.duration == 0 then edge_tick(job) end
end
`;
