'use strict';

module.exports = `
local slot_presentation_rules = nil

local function release_slot_binding(data)
    if data.slot_handler ~= nil and data.slot_dirty_callback ~= nil then
        obs.signal_handler_disconnect(data.slot_handler, "item_add", data.slot_dirty_callback)
        obs.signal_handler_disconnect(data.slot_handler, "item_remove", data.slot_dirty_callback)
    end
    data.slot_handler = nil
    data.slot_dirty_callback = nil
end

local function slot_rule(name)
    if slot_presentation_rules == nil or not obs.obs_data_has_user_value(slot_presentation_rules, name) then
        return nil
    end
    return obs.obs_data_get_int(slot_presentation_rules, name)
end

local function resolve_slot_presentation(data)
    local parent = obs.obs_filter_get_parent(data.context)
    if parent == nil then return 0 end
    local name = obs.obs_source_get_name(parent) or ""
    if data.slot_target ~= name then
        release_slot_binding(data)
        data.slot_target = name
        data.slot_dirty = true
        if obs.obs_scene_from_source(parent) ~= nil then
            data.slot_handler = obs.obs_source_get_signal_handler(parent)
            data.slot_dirty_callback = function() data.slot_dirty = true end
            obs.signal_handler_connect(data.slot_handler, "item_add", data.slot_dirty_callback)
            obs.signal_handler_connect(data.slot_handler, "item_remove", data.slot_dirty_callback)
        end
    end
    if data.slot_revision == manifest_revision and not data.slot_dirty then
        return data.slot_mode or 0
    end
    local mode = slot_rule(name)
    if mode == nil then
        local scene = obs.obs_scene_from_source(parent)
        local items = scene ~= nil and obs.obs_scene_enum_items(scene) or nil
        if items ~= nil then
            if #items == 1 then
                local child = obs.obs_sceneitem_get_source(items[1])
                mode = slot_rule(obs.obs_source_get_name(child) or "")
            end
            obs.sceneitem_list_release(items)
        end
    end
    data.slot_mode = mode or 0
    data.slot_revision = manifest_revision
    data.slot_dirty = false
    return data.slot_mode
end
`;
