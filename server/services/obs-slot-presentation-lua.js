'use strict';

module.exports = `
local slot_presentation_rules = nil
-- item_remove fires under the scene lock and would deadlock against rendering,
-- so removals are picked up by this epoch, bumped from the 1 s poll tick.
local slot_presentation_epoch = 0

local function tick_slot_presentation()
    slot_presentation_epoch = slot_presentation_epoch + 1
end

local function release_slot_binding(data, parent_hint)
    if data == nil then return end
    local cb = data.slot_dirty_callback
    if cb ~= nil then
        local live_parent = parent_hint
        local release_temp = nil
        if live_parent == nil and data.context ~= nil then
            local ok_p, p = pcall(obs.obs_filter_get_parent, data.context)
            if ok_p then live_parent = p end
        end
        if live_parent == nil and data.slot_target ~= nil and data.slot_target ~= "" then
            local ok_s, s = pcall(obs.obs_get_source_by_name, data.slot_target)
            if ok_s and s ~= nil then
                live_parent = s
                release_temp = s
            end
        end
        if live_parent ~= nil then
            local ok_h, handler = pcall(obs.obs_source_get_signal_handler, live_parent)
            if ok_h and handler ~= nil then
                pcall(obs.signal_handler_disconnect, handler, "item_add", cb)
            end
        end
        if release_temp ~= nil then
            pcall(obs.obs_source_release, release_temp)
        end
    end
    data.slot_handler = nil
    data.slot_dirty_callback = nil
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
        release_slot_binding(data)
        data.slot_target = name
        data.slot_dirty = true
        if obs.obs_scene_from_source(parent) ~= nil then
            local ok_h, handler = pcall(obs.obs_source_get_signal_handler, parent)
            if ok_h and handler ~= nil then
                local cb = function() data.slot_dirty = true end
                if pcall(obs.signal_handler_connect, handler, "item_add", cb) then
                    data.slot_handler = handler
                    data.slot_dirty_callback = cb
                end
            end
        end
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
