'use strict';

module.exports = `
local slot_presentation_rules = nil
-- Matches the default 300 ms Show/Hide transition.
local SLOT_HIDE_FADE_SECONDS = 0.3
-- Filters never own signal connections: item_remove fires under the scene lock
-- (deadlock), and OBS destroys filters during script unload without a current
-- script, so disconnecting from destroy crashes. Child changes are picked up by
-- this epoch, bumped from the 1 s poll tick.
local slot_presentation_epoch = 0

local function tick_slot_presentation()
    slot_presentation_epoch = slot_presentation_epoch + 1
end

local function slot_rule(name)
    if slot_presentation_rules == nil or name == nil or name == "" then
        return nil
    end
    if not obs.obs_data_has_user_value(slot_presentation_rules, name) then
        return nil
    end
    return obs.obs_data_get_int(slot_presentation_rules, name)
end

local function resolve_slot_presentation(data)
    if data == nil or data.context == nil then return 0 end
    local ok_p, parent = pcall(obs.obs_filter_get_parent, data.context)
    if not ok_p or parent == nil then return 0 end
    local name = obs.obs_source_get_name(parent) or ""
    if data.slot_target ~= name then
        data.slot_target = name
        data.slot_dirty = true
    end
    if data.slot_revision == manifest_revision and data.slot_epoch == slot_presentation_epoch and not data.slot_dirty then
        return data.slot_mode or 0
    end
    local mode = slot_rule(name)
    if mode == nil then
        local scene = obs.obs_scene_from_source(parent)
        local items = scene ~= nil and obs.obs_scene_enum_items(scene) or nil
        if items ~= nil then
            local ok_i, child_mode = pcall(function()
                if #items == 1 then
                    local child = obs.obs_sceneitem_get_source(items[1])
                    if child ~= nil then
                        local cname = obs.obs_source_get_name(child)
                        if cname ~= nil and cname ~= "" then
                            return slot_rule(cname)
                        end
                    end
                end
                return nil
            end)
            obs.sceneitem_list_release(items)
            if ok_i then mode = child_mode end
        end
    end
    data.slot_mode = mode or 0
    data.slot_revision = manifest_revision
    data.slot_epoch = slot_presentation_epoch
    data.slot_dirty = false
    return data.slot_mode
end
`;
