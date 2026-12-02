'use strict';

module.exports = `
local scale_bindings = {}
local scale_refresh_pending = false
local scale_root_weak = nil
local refresh_active_scene_name
local flush_scene_scales
-- OBS emits item_remove while holding the scene lock, and Lua callbacks take the
-- script mutex that Border filters hold while rendering nested scenes. Listening
-- to it deadlocks OBS when an item is removed, so only lock-free signals are used.
local scale_signals = {"item_transform", "item_add", "item_visible", "rename"}

local function queue_scene_scale_refresh()
    if scale_refresh_pending then return end
    scale_refresh_pending = true
    obs.timer_add(flush_scene_scales, 16)
end

local function on_scale_scene_rename(cd)
    local previous = obs.calldata_string(cd, "prev_name")
    local name = obs.calldata_string(cd, "new_name")
    if scale_bindings[previous] ~= nil then
        scale_bindings[name] = scale_bindings[previous]
        scale_bindings[previous] = nil
    end
    queue_scene_scale_refresh()
end

-- Releasing a source can destroy Lua-defined filters, whose callbacks clear
-- OBS's current Lua script, so finish every disconnect before releasing.
-- On script unload OBS drops our callbacks itself; only weak refs are released.
local function release_scene_scale_bindings(keep, unloading)
    local sources, weaks = {}, {}
    for name, binding in pairs(scale_bindings) do
        if keep == nil or not keep[name] then
            if not unloading then
                local source = obs.obs_weak_source_get_source(binding.weak)
                if source ~= nil then
                    local handler = obs.obs_source_get_signal_handler(source)
                    if handler ~= nil then
                        for _, signal in ipairs(scale_signals) do
                            obs.signal_handler_disconnect(handler, signal, signal == "rename" and on_scale_scene_rename or queue_scene_scale_refresh)
                        end
                    end
                    table.insert(sources, source)
                end
            end
            table.insert(weaks, binding.weak)
            scale_bindings[name] = nil
        end
    end
    for _, source in ipairs(sources) do obs.obs_source_release(source) end
    for _, weak in ipairs(weaks) do obs.obs_weak_source_release(weak) end
end

local function stop_scene_scale_tracking(unloading)
    if not unloading then obs.timer_remove(flush_scene_scales) end
    scale_refresh_pending = false
    release_scene_scale_bindings(nil, unloading)
    if scale_root_weak ~= nil then
        obs.obs_weak_source_release(scale_root_weak)
        scale_root_weak = nil
    end
    live_scene_scales = {}
end

local function bind_scale_scene(source, seen)
    local name = obs.obs_source_get_name(source) or ""
    seen[name] = true
    if scale_bindings[name] ~= nil then return end
    local handler = obs.obs_source_get_signal_handler(source)
    if handler == nil then return end
    local weak = obs.obs_source_get_weak_source(source)
    if weak == nil then return end
    scale_bindings[name] = {weak = weak}
    for _, signal in ipairs(scale_signals) do
        obs.signal_handler_connect(handler, signal, signal == "rename" and on_scale_scene_rename or queue_scene_scale_refresh)
    end
end

local function collect_live_scene_scales(scene_obj, scene_name, parent_scale, out_map, seen, path, depth)
    if scene_obj == nil or depth > 32 then return end
    local scene_source = obs.obs_scene_get_source(scene_obj)
    local name = obs.obs_source_get_name(scene_source) or ""
    if path[name] then return end
    path[name] = true
    bind_scale_scene(scene_source, seen)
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
                        collect_live_scene_scales(child, scene_name, cumulative, out_map, seen, path, depth + 1)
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
    local seen = {}
    local ok, err = pcall(function()
        active_scene_name = obs.obs_source_get_name(sc) or ""
        local next_live = {}
        collect_live_scene_scales(obs.obs_scene_from_source(sc), active_scene_name, 1, next_live, seen, {}, 0)
        live_scene_scales = next_live
    end)
    release_scene_scale_bindings(seen)
    if not ok then obs.blog(obs.LOG_WARNING, "[StreamPulse Borders] Scene refresh error: " .. tostring(err)) end
end

-- Frontend access stays on the UI thread; timer callbacks use only a weak source.
-- Enumeration is deferred to the graphics-thread timer so the UI thread never
-- waits on a scene lock while holding the script mutex.
refresh_active_scene_name = function()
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
