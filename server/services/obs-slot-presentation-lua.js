'use strict';

module.exports = `
local slot_presentation_rules = nil
-- Matches the default 300 ms Show/Hide transition.
local SLOT_HIDE_FADE_SECONDS = 0.3

-- Pure manifest lookup: Node resolves both direct Slot scenes and single-child
-- Frame wrapper scenes into slotPresentationRules in manifest.json. Never calls
-- obs_scene_enum_items() inside video_render(), preventing AB-BA scene deadlocks.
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
    if data.slot_revision == manifest_revision and not data.slot_dirty then
        return data.slot_mode or 0
    end
    local mode = slot_rule(name)
    data.slot_mode = mode or 0
    data.slot_revision = manifest_revision
    data.slot_dirty = false
    return data.slot_mode
end
`;
