'use strict';

module.exports = `
local scale_refresh_pending = false
local scale_root_weak = nil
local refresh_active_scene_name
local flush_scene_scales

local function queue_scene_scale_refresh()
    if scale_refresh_pending or obs_exiting then return end
    scale_refresh_pending = true
    obs.timer_add(flush_scene_scales, 16)
end

local function stop_scene_scale_tracking(unloading)
    if not unloading then obs.timer_remove(flush_scene_scales) end
    scale_refresh_pending = false
    if scale_root_weak ~= nil then
        obs.obs_weak_source_release(scale_root_weak)
        scale_root_weak = nil
    end
    live_scene_scales = {}
end

local function collect_live_scene_scales(scene_obj, scene_name, parent_scale, out_map, path, depth)
    if scene_obj == nil or depth > 32 then return end
    local scene_source = obs.obs_scene_get_source(scene_obj)
    local name = obs.obs_source_get_name(scene_source) or ""
    if path[name] then return end
    path[name] = true
    local items = obs.obs_scene_enum_items(scene_obj)
    if items ~= nil then
        local ok, err = pcall(function()
            local sv, bv, crop = obs.vec2(), obs.vec2(), obs.obs_sceneitem_crop()
            for _, item in ipairs(items) do
                local src = obs.obs_sceneitem_get_source(item)
                if src ~= nil then
                    obs.obs_sceneitem_get_scale(item, sv)
                    local scale = math.min(math.abs(sv.x), math.abs(sv.y))
                    local btype = obs.obs_sceneitem_get_bounds_type(item)
                    if btype ~= obs.OBS_BOUNDS_NONE then
                        obs.obs_sceneitem_get_bounds(item, bv)
                        obs.obs_sceneitem_get_crop(item, crop)
                        local sw, sh = obs.obs_source_get_width(src), obs.obs_source_get_height(src)
                        if sw > 0 and sh > 0 and bv.x > 0 and bv.y > 0 then
                            local x = bv.x / math.max(1, sw - crop.left - crop.right)
                            local y = bv.y / math.max(1, sh - crop.top - crop.bottom)
                            scale = math.min(x, y)
                            if btype == obs.OBS_BOUNDS_SCALE_OUTER then scale = math.max(x, y)
                            elseif btype == obs.OBS_BOUNDS_SCALE_TO_WIDTH then scale = x
                            elseif btype == obs.OBS_BOUNDS_SCALE_TO_HEIGHT then scale = y
                            elseif btype == obs.OBS_BOUNDS_MAX_ONLY then scale = math.min(1, x, y) end
                        end
                    end
                    local cumulative = math.max(0.05, scale) * parent_scale
                    local sname = obs.obs_source_get_name(src) or ""
                    local key = scene_name .. "::" .. sname
                    local visible = obs.obs_sceneitem_visible(item)
                    if out_map[key] == nil or visible then out_map[key] = cumulative end
                    local child = obs.obs_scene_from_source(src) or obs.obs_group_from_source(src)
                    if child ~= nil and visible then
                        collect_live_scene_scales(child, scene_name, cumulative, out_map, path, depth + 1)
                    end
                end
            end
        end)
        obs.sceneitem_list_release(items)
        if not ok then obs.blog(obs.LOG_WARNING, "[StreamPulse Borders] Scene scale enum error: " .. tostring(err)) end
    end
    path[name] = nil
end

local function refresh_scene_scales(sc)
    local ok, err = pcall(function()
        active_scene_name = obs.obs_source_get_name(sc) or ""
        local next_live = {}
        collect_live_scene_scales(obs.obs_scene_from_source(sc), active_scene_name, 1, next_live, {}, 0)
        live_scene_scales = next_live
    end)
    if not ok then obs.blog(obs.LOG_WARNING, "[StreamPulse Borders] Scene refresh error: " .. tostring(err)) end
end

-- Frontend access stays on the UI thread; timer callbacks use only a weak source.
-- No C signal handlers are attached to scenes, eliminating teardown/reload crashes.
refresh_active_scene_name = function()
    if obs_exiting then return end
    local sc = obs.obs_frontend_get_current_scene()
    if sc == nil then
        active_scene_name = ""
        stop_scene_scale_tracking()
        return
    end
    if scale_root_weak ~= nil then obs.obs_weak_source_release(scale_root_weak) end
    scale_root_weak = obs.obs_source_get_weak_source(sc)
    active_scene_name = obs.obs_source_get_name(sc) or ""
    obs.obs_source_release(sc)
    queue_scene_scale_refresh()
end

flush_scene_scales = function()
    obs.timer_remove(flush_scene_scales)
    scale_refresh_pending = false
    if obs_exiting then return end
    local sc = scale_root_weak ~= nil and obs.obs_weak_source_get_source(scale_root_weak) or nil
    if sc ~= nil then
        refresh_scene_scales(sc)
        obs.obs_source_release(sc)
    else
        active_scene_name = ""
        stop_scene_scale_tracking()
    end
end
`;
