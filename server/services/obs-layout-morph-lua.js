module.exports = () => `
-- Layout aspect and placement share one bounded, timer-thread animation job.
local function morph_lerp(a, b, t) return a + (b - a) * t end
local function morph_axes(bits)
    local x = bits % 4
    local y = math.floor(bits / 4) % 4
    return x == 1 and 0 or x == 2 and 1 or 0.5, y == 1 and 0 or y == 2 and 1 or 0.5
end
local function morph_pose_axes(info)
    local ax, ay = morph_axes(info.alignment)
    if info.bounds_type == obs.OBS_BOUNDS_NONE then
        if info.scale.x < 0 then ax = 1 - ax end
        if info.scale.y < 0 then ay = 1 - ay end
    end
    return ax, ay
end
local function morph_ease(t, kind)
    if kind == "overshoot" then return 1 + 2.70158 * ((t - 1) ^ 3) + 1.70158 * ((t - 1) ^ 2) end
    return edge_ease(t, kind)
end
local function morph_point(job, x0, y0, x1, y1, t)
    local dx, dy = x1 - x0, y1 - y0
    local dist = math.sqrt(dx * dx + dy * dy)
    local kind = job.path
    if dist < 1 or kind == "direct" then return x0 + dx * t, y0 + dy * t end
    if kind == "elbow-hv" or kind == "elbow-vh" then
        t = math.max(0, math.min(1, t))
        local split = (kind == "elbow-hv" and math.abs(dx) or math.abs(dy)) / math.max(1, math.abs(dx) + math.abs(dy))
        if kind == "elbow-hv" then
            if split <= 0.001 then return x1, y0 + dy * t end
            if split >= 0.999 then return x0 + dx * t, y1 end
            if t <= split then return x0 + dx * t / split, y0 end
            return x1, y0 + dy * (t - split) / (1 - split)
        end
        if split <= 0.001 then return x0 + dx * t, y1 end
        if split >= 0.999 then return x1, y0 + dy * t end
        if t <= split then return x0, y0 + dy * t / split end
        return x0 + dx * (t - split) / (1 - split), y1
    end
    local points = job.path_scratch
    if not points then
        job.path_points = {{x0, y0}}
        local saved = job.path_points
        if kind == "arc-up" or kind == "arc-down" then
            saved[2] = {(x0 + x1) / 2, (y0 + y1) / 2 + (kind == "arc-up" and -1 or 1) * math.max(40, dist * math.abs(job.curve))}
        elseif kind == "s-curve" then
            local offset = math.max(40, dist * math.abs(job.curve))
            saved[2], saved[3] = {x0 + dx * 0.35, y0 - offset}, {x0 + dx * 0.65, y1 + offset}
        elseif kind == "custom" then
            for _, p in ipairs(job.points) do saved[#saved + 1] = p end
        end
        saved[#saved + 1] = {x1, y1}
        points = {}
        for i = 1, #saved do points[i] = {0, 0} end
        job.path_scratch = points
    end
    for i, p in ipairs(job.path_points) do points[i][1], points[i][2] = p[1], p[2] end
    for n = #points - 1, 1, -1 do
        for i = 1, n do
            points[i][1] = morph_lerp(points[i][1], points[i + 1][1], t)
            points[i][2] = morph_lerp(points[i][2], points[i + 1][2], t)
        end
    end
    return points[1][1], points[1][2]
end
local morph_fields = {"ratio", "pan_x", "pan_y", "zoom", "cl", "cr", "ct", "cb"}
local morph_crop_fields, morph_vectors, morph_axes_fields = {"left", "right", "top", "bottom"}, {"pos", "scale", "bounds"}, {"x", "y"}
local function morph_dimensions(data, cfg)
    local w = math.max(2, data.base_w - cfg.cl - cfg.cr)
    local h = math.max(2, data.base_h - cfg.ct - cfg.cb)
    local r = math.max(0.1, cfg.ratio)
    if r < w / h - 0.0005 then w = math.max(2, h * r)
    elseif r > w / h + 0.0005 then h = math.max(2, w / r) end
    if cfg.rot == 1 or cfg.rot == 3 then w, h = h, w end
    return math.floor(w + 0.5), math.floor(h + 0.5)
end
local function morph_set_filter(data, cfg)
    for _, key in ipairs(morph_fields) do
        data["cur_" .. key], data["tgt_" .. key] = cfg[key], cfg[key]
    end
    data.cur_rot_steps, data.cur_flip_h, data.cur_flip_v = cfg.rot, cfg.fh, cfg.fv
    data.morph_t = 1
    data.cur_w, data.cur_h = morph_dimensions(data, cfg)
end
local function morph_snapshot(data, cfg)
    local w, h = morph_dimensions(data, cfg)
    return {ratio = "custom", customW = w, customH = h, cropLeft = cfg.cl, cropRight = cfg.cr,
        cropTop = cfg.ct, cropBottom = cfg.cb, rotation = cfg.rot * 90,
        flipH = cfg.fh > 0.5, flipV = cfg.fv > 0.5, panX = cfg.pan_x, panY = cfg.pan_y, zoom = cfg.zoom, durationMs = 0}
end
local function morph_rule_matches(data, rule, cfg)
    if not rule then return false end
    local ratio = rule.targetRatio or 0
    if ratio > 0 and (cfg.rot == 1 or cfg.rot == 3) then ratio = 1 / ratio end
    if ratio <= 0 then ratio = (data.base_w - cfg.cl - cfg.cr) / (data.base_h - cfg.ct - cfg.cb) end
    if math.abs(ratio - cfg.ratio) > 0.0005 then return false end
    for key, name in pairs({cl="cropLeft",cr="cropRight",ct="cropTop",cb="cropBottom",pan_x="panX",pan_y="panY",zoom="zoom"}) do
        if math.abs((rule[name] or (key == "zoom" and 1 or 0)) - cfg[key]) > 0.001 then return false end
    end
    return (rule.rotation or 0) == cfg.rot * 90 and (rule.flipH or 0) == cfg.fh and (rule.flipV or 0) == cfg.fv
end
local function morph_hold_filter(data, name, rule)
    local frozen = morph_frozen[name]
    if not frozen then return false end
    if not morph_rule_matches(data, rule, frozen.target) then morph_frozen[name] = nil return false end
    morph_set_filter(data, frozen.cfg)
    return true
end
morph_cleanup = function(job, rollback)
    local m = job.morph
    if not m or not m.ready then return end
    local cfg = rollback and m.from or m.cur
    morph_set_filter(m.filter, cfg)
    job.result_aspect = morph_snapshot(m.filter, cfg)
    if morph_filters[job.source_name] == m.filter and (rollback or cfg.ratio ~= m.to.ratio or cfg.pan_x ~= m.to.pan_x or cfg.pan_y ~= m.to.pan_y or cfg.zoom ~= m.to.zoom
        or cfg.cl ~= m.to.cl or cfg.cr ~= m.to.cr or cfg.ct ~= m.to.ct or cfg.cb ~= m.to.cb
        or cfg.rot ~= m.to.rot or cfg.fh ~= m.to.fh or cfg.fv ~= m.to.fv) then
        morph_frozen[job.source_name] = {cfg = cfg, target = m.to}
    else
        morph_frozen[job.source_name] = nil
    end
    if morph_jobs[job.source_name] == job then morph_jobs[job.source_name] = nil end
end
local function morph_size(info, crop, w, h)
    if info.bounds_type ~= obs.OBS_BOUNDS_NONE and info.bounds.x > 0 and info.bounds.y > 0 then
        return info.bounds.x, info.bounds.y
    end
    return math.max(1, w - crop.left - crop.right) * math.abs(info.scale.x),
        math.max(1, h - crop.top - crop.bottom) * math.abs(info.scale.y)
end
local function morph_anchor(info, w, h, px, py)
    local ax, ay = morph_pose_axes(info)
    local dx, dy = (px - ax) * w, (py - ay) * h
    local angle = info.rot * math.pi / 180
    return info.pos.x + dx * math.cos(angle) - dy * math.sin(angle),
        info.pos.y + dx * math.sin(angle) + dy * math.cos(angle)
end
local function morph_tick(job)
    local m = job.morph
    if morph_filters[job.source_name] ~= m.filter then error("GPU Aspect filter was removed during the layout transition") end
    local elapsed = math.max(0, fade_now() - job.started)
    local function progress(offset, duration)
        if elapsed < offset then return 0 end
        return duration > 0 and math.min(1, (elapsed - offset) / duration) or 1
    end
    local move_offset = m.order == "aspect-move" and m.aspect_ms or 0
    local aspect_offset = m.order == "move-aspect" and m.move_ms or 0
    local raw_move, raw_aspect = progress(move_offset, m.move_ms), progress(aspect_offset, m.aspect_ms)
    local move = raw_move == 1 and 1 or morph_ease(raw_move, m.easing)
    local aspect = raw_aspect == 1 and 1 or math.max(0, math.min(1, morph_ease(raw_aspect, m.easing)))
    for _, key in ipairs(morph_fields) do m.cur[key] = morph_lerp(m.from[key], m.to[key], aspect) end
    -- Quarter turns and flips are discrete GPU settings; hold source orientation until the Aspect phase begins.
    if elapsed >= aspect_offset then
        m.cur.rot, m.cur.fh, m.cur.fv = m.to.rot, m.to.fh, m.to.fv
    else
        m.cur.rot, m.cur.fh, m.cur.fv = m.from.rot, m.from.fh, m.from.fv
    end
    morph_set_filter(m.filter, m.cur)
    local sw, sh = m.filter.cur_w + m.pad_w, m.filter.cur_h + m.pad_h
    local info, crop = m.info, m.crop
    local crop_changed = false
    for _, key in ipairs(morph_crop_fields) do
        local value = math.max(0, math.floor(morph_lerp(job.original_crop[key], m.end_crop[key], move) + 0.5))
        if crop[key] ~= value then crop_changed = true end
        crop[key] = value
    end
    info.rot = morph_lerp(job.original_info.rot, m.end_info.rot, move)
    local width, height
    if m.order == "together" then
        width, height = morph_lerp(m.start_w, m.end_w, move), morph_lerp(m.start_h, m.end_h, move)
    else
        info.scale.x = morph_lerp(m.start_scale_x, m.end_info.scale.x, move)
        info.scale.y = morph_lerp(m.start_scale_y, m.end_info.scale.y, move)
        info.bounds.x = morph_lerp(m.start_bounds_x, m.end_info.bounds.x, move)
        info.bounds.y = morph_lerp(m.start_bounds_y, m.end_info.bounds.y, move)
        width, height = morph_size(info, crop, sw, sh)
    end
    if info.bounds_type ~= obs.OBS_BOUNDS_NONE then
        info.bounds.x, info.bounds.y = math.max(1, width), math.max(1, height)
    else
        local sx = morph_lerp(job.original_info.scale.x, m.end_info.scale.x, move)
        local sy = morph_lerp(job.original_info.scale.y, m.end_info.scale.y, move)
        info.scale.x = (sx < 0 and -1 or 1) * math.max(0.001, width) / math.max(1, sw - crop.left - crop.right)
        info.scale.y = (sy < 0 and -1 or 1) * math.max(0.001, height) / math.max(1, sh - crop.top - crop.bottom)
    end
    local x, y = morph_point(m, m.start_x, m.start_y, m.end_x, m.end_y, move)
    local ax, ay = morph_pose_axes(info)
    local dx, dy = (m.pin_x - ax) * width, (m.pin_y - ay) * height
    local angle = info.rot * math.pi / 180
    info.pos.x = x - dx * math.cos(angle) + dy * math.sin(angle)
    info.pos.y = y - dx * math.sin(angle) - dy * math.cos(angle)
    local changed = not m.wrote
    for _, key in ipairs(morph_vectors) do
        for _, axis in ipairs(morph_axes_fields) do
            local name, value = key .. axis, info[key][axis]
            if m.last[name] ~= value then changed = true m.last[name] = value end
        end
    end
    if m.last.rot ~= info.rot then changed = true m.last.rot = info.rot end
    if changed then obs.obs_sceneitem_set_info2(job.item, info) m.wrote = true end
    if crop_changed then obs.obs_sceneitem_set_crop(job.item, crop) end
    if raw_move == 1 and raw_aspect == 1 then
        fade_apply_pose(job)
        fade_finish(job, false, nil)
    end
end
local function morph_start(job, cmd, duration)
    local data = morph_filters[job.source_name]
    if not data or data.cur_ratio <= 0 then error("Directional sequencing requires an active StreamPulse Aspect filter on this source") end
    if morph_jobs[job.source_name] then error("Another directional transition owns this shared Aspect filter") end
    local cfg = obs.obs_data_get_obj(cmd, "aspect")
    if cfg == nil then error("Missing layout Aspect settings") end
    local m = {filter = data, from = {}, to = {}, cur = {}, points = {}, last = {}}
    job.morph = m
    local ok, err = pcall(function()
        for _, key in ipairs(morph_fields) do m.from[key] = data["cur_" .. key] end
        m.from.rot, m.from.fh, m.from.fv = data.cur_rot_steps, data.cur_flip_h, data.cur_flip_v
        local map = {cl="cropLeft", cr="cropRight", ct="cropTop", cb="cropBottom", pan_x="panX", pan_y="panY", zoom="zoom"}
        for key, name in pairs(map) do m.to[key] = obs.obs_data_get_double(cfg, name) end
        m.to.zoom = math.max(1, math.min(3, m.to.zoom))
        m.to.cl = math.max(0, math.min(data.base_w - 2, m.to.cl))
        m.to.cr = math.max(0, math.min(data.base_w - m.to.cl - 2, m.to.cr))
        m.to.ct = math.max(0, math.min(data.base_h - 2, m.to.ct))
        m.to.cb = math.max(0, math.min(data.base_h - m.to.ct - 2, m.to.cb))
        m.to.rot = math.floor((obs.obs_data_get_double(cfg, "rotation") + 45) / 90) % 4
        m.to.fh = obs.obs_data_get_bool(cfg, "flipH") and 1 or 0
        m.to.fv = obs.obs_data_get_bool(cfg, "flipV") and 1 or 0
        local ratio = obs.obs_data_get_double(cfg, "targetRatio")
        if m.to.rot == 1 or m.to.rot == 3 then ratio = ratio > 0 and 1 / ratio or 0 end
        m.to.ratio = ratio > 0 and ratio or (data.base_w - m.to.cl - m.to.cr) / (data.base_h - m.to.ct - m.to.cb)
        local anchors = {tl={0,0},tc={0.5,0},tr={1,0},ml={0,0.5},c={0.5,0.5},mr={1,0.5},bl={0,1},bc={0.5,1},br={1,1}}
        local pin = anchors[obs.obs_data_get_string(cfg, "anchor")] or anchors.c
        m.pin_x, m.pin_y = pin[1], pin[2]
    end)
    obs.obs_data_release(cfg)
    if not ok then error(err) end
    local source = obs.obs_sceneitem_get_source(job.item)
    m.pad_w = math.max(0, obs.obs_source_get_width(source) - math.floor(data.cur_w + 0.5))
    m.pad_h = math.max(0, obs.obs_source_get_height(source) - math.floor(data.cur_h + 0.5))
    m.order = obs.obs_data_get_string(cmd, "order")
    if m.order ~= "together" and m.order ~= "aspect-move" and m.order ~= "move-aspect" then error("Invalid layout phase order") end
    m.move_ms, m.aspect_ms = duration, math.max(0, math.min(3000, obs.obs_data_get_double(cmd, "aspectDurationMs")))
    m.easing, m.path = obs.obs_data_get_string(cmd, "easing"), obs.obs_data_get_string(cmd, "pathType")
    m.curve = math.max(-1, math.min(1, obs.obs_data_get_double(cmd, "pathCurve")))
    local points = obs.obs_data_get_array(cmd, "waypoints")
    if points ~= nil then
        for i = 0, math.min(5, obs.obs_data_array_count(points) - 1) do
            local p = obs.obs_data_array_item(points, i)
            if p ~= nil then
                m.points[#m.points + 1] = {obs.obs_data_get_double(p, "x"), obs.obs_data_get_double(p, "y")}
                obs.obs_data_release(p)
            end
        end
        obs.obs_data_array_release(points)
    end
    m.info, m.end_info = obs.obs_transform_info(), obs.obs_transform_info()
    m.crop, m.end_crop = obs.obs_sceneitem_crop(), obs.obs_sceneitem_crop()
    obs.obs_sceneitem_get_info2(job.item, m.info)
    obs.obs_sceneitem_get_info2(job.item, m.end_info)
    obs.obs_sceneitem_get_crop(job.item, m.crop)
    obs.obs_sceneitem_get_crop(job.item, m.end_crop)
    local map = {scaleX={"scale","x"},scaleY={"scale","y"},positionX={"pos","x"},positionY={"pos","y"},boundsWidth={"bounds","x"},boundsHeight={"bounds","y"}}
    for key, p in pairs(map) do if job.patch[key] ~= nil then m.end_info[p[1]][p[2]] = job.patch[key] end end
    if job.patch.rotation ~= nil then m.end_info.rot = job.patch.rotation end
    if job.patch.alignment ~= nil then m.end_info.alignment = job.patch.alignment end
    if job.patch.boundsType ~= nil then m.end_info.bounds_type = obs[job.patch.boundsType] end
    if job.patch.boundsAlignment ~= nil then m.end_info.bounds_alignment = job.patch.boundsAlignment; m.info.bounds_alignment = job.patch.boundsAlignment end
    if job.patch.cropToBounds ~= nil then m.end_info.crop_to_bounds = job.patch.cropToBounds; m.info.crop_to_bounds = job.patch.cropToBounds end
    for key, field in pairs({cropLeft="left",cropRight="right",cropTop="top",cropBottom="bottom"}) do
        if job.patch[key] ~= nil then m.end_crop[field] = job.patch[key] end
    end
    local ew, eh = morph_dimensions(data, m.to)
    m.start_w, m.start_h = morph_size(job.original_info, job.original_crop, data.cur_w + m.pad_w, data.cur_h + m.pad_h)
    m.end_w, m.end_h = morph_size(m.end_info, m.end_crop, ew + m.pad_w, eh + m.pad_h)
    m.start_x, m.start_y = morph_anchor(job.original_info, m.start_w, m.start_h, m.pin_x, m.pin_y)
    m.end_x, m.end_y = morph_anchor(m.end_info, m.end_w, m.end_h, m.pin_x, m.pin_y)
    m.info.alignment = m.end_info.alignment
    m.start_scale_x, m.start_scale_y = job.original_info.scale.x, job.original_info.scale.y
    m.start_bounds_x, m.start_bounds_y = job.original_info.bounds.x, job.original_info.bounds.y
    if job.original_info.bounds_type ~= m.end_info.bounds_type then
        m.start_scale_x = (m.start_scale_x < 0 and -1 or 1) * m.start_w / math.max(1, data.cur_w + m.pad_w - job.original_crop.left - job.original_crop.right)
        m.start_scale_y = (m.start_scale_y < 0 and -1 or 1) * m.start_h / math.max(1, data.cur_h + m.pad_h - job.original_crop.top - job.original_crop.bottom)
        m.start_bounds_x, m.start_bounds_y = m.start_w, m.start_h
    end
    m.info.bounds_type = m.end_info.bounds_type
    for _, key in ipairs(morph_fields) do m.cur[key] = m.from[key] end
    m.cur.rot, m.cur.fh, m.cur.fv = m.from.rot, m.from.fh, m.from.fv
    m.ready = true
    job.edge, job.touched = true, true
    morph_jobs[job.source_name] = job
    morph_frozen[job.source_name] = nil
    job.started = fade_now()
    morph_tick(job)
end
`;
