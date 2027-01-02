const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizeSourceState, sameSourceTarget, pruneSourceTransitions, validateSourceTransitions } = require('./obs-source-states');
const { normalizeSourceSlot, normalizeSourcePool, normalizeSceneAudioRule, normalizeSlotTransition, normalizeSlotPreset, slotInputs } = require('./obs-source-slots');
const createItemFadeBridge = require('./obs-layout-fades');
const buildItemFadeLua = require('./obs-layout-fade-lua');
const createDimensionProbe = require('./obs-layout-dimensions');
const { normalizeLayoutTransitions, readLayoutTransitions, validateLayoutTransitions, pruneLayoutTransitions } = require('./obs-layout-sequences');
const { writableTransform, normalizeBrowserSize } = require('../../shared/obs-layout-state.cjs');
const {
    ASPECT_PRESETS,
    RESIZE_MODES,
    ANCHORS,
    TRANSITION_TYPES,
    PATH_TYPES,
    EASINGS,
    normalizeAspectConfig,
    resolveTargetRatio
} = require('../../shared/obs-layout.cjs');

const copy = v => JSON.parse(JSON.stringify(v));

function writeAtomic(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, filePath);
}

/**
 * Generates the standalone Metal / OpenGL / D3D11 compatible OBS Lua Effect Filter (`streampulse-aspect.lua`).
 * Place upstream of `StreamPulse Border` (or standalone on any source) to crop & smoothly morph
 * between aspect ratios with Pan X/Y and Zoom at 60fps on the GPU.
 */
function buildObsAspectLuaScript({ manifestPath }) {
    const escapedPath = String(manifestPath || '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/[\x00-\x1f\x7f]/g, ch => '\\' + String(ch.charCodeAt(0)).padStart(3, '0'));
    const fadeLua = buildItemFadeLua({ responsePath: manifestPath ? path.join(path.dirname(manifestPath), 'item-fade-response.json') : '' });
    const dimensionPath = String(manifestPath ? path.join(path.dirname(manifestPath), 'native-dimensions-response.json') : '')
        .replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        .replace(/[\x00-\x1f\x7f]/g, ch => '\\' + String(ch.charCodeAt(0)).padStart(3, '0'));
    return `-- ============================================================================
-- StreamPulse OBS Aspect & Frame Filter (macOS Metal / OpenGL / D3D11)
-- ============================================================================
-- Load ONCE in OBS Studio -> Tools -> Scripts.
-- Add "StreamPulse Aspect" filter to any source (place ABOVE StreamPulse Border
-- if using both). Smoothly morphs aspect ratio, pan, and zoom from manifest.json.
-- ============================================================================

local obs = obslua
local MANIFEST_PATH = "${escapedPath}"
local DIMENSION_RESPONSE_PATH = "${dimensionPath}"

local manifest_rev = 0
local transition_rev = 0
local source_rules = {}
local pending_destroy_effects = {}
local frontend_cb_registered = false

local function drain_pending_effects()
    if #pending_destroy_effects == 0 then return end
    local list = pending_destroy_effects
    pending_destroy_effects = {}
    for i = 1, #list do
        pcall(obs.gs_effect_destroy, list[i])
    end
end
${fadeLua}

local EFFECT_SOURCE = [[
uniform float4x4 ViewProj;
uniform texture2d image;
uniform float2 uv_min;
uniform float2 uv_max;
uniform float rot_steps;
uniform float flip_h;
uniform float flip_v;

sampler_state textureSampler {
    Filter   = Linear;
    AddressU = Clamp;
    AddressV = Clamp;
};

struct VertData {
    float4 pos : POSITION;
    float2 uv  : TEXCOORD0;
};

VertData VSDefault(VertData v_in) {
    VertData v_out;
    v_out.pos = mul(float4(v_in.pos.xyz, 1.0), ViewProj);
    v_out.uv  = v_in.uv;
    return v_out;
}

float4 PSDefault(VertData v_in) : TARGET {
    float2 uv = v_in.uv;
    if (flip_h > 0.5) uv.x = 1.0 - uv.x;
    if (flip_v > 0.5) uv.y = 1.0 - uv.y;
    float2 ruv = uv;
    if (rot_steps > 0.5 && rot_steps < 1.5) {
        ruv = float2(uv.y, 1.0 - uv.x);
    } else if (rot_steps >= 1.5 && rot_steps < 2.5) {
        ruv = float2(1.0 - uv.x, 1.0 - uv.y);
    } else if (rot_steps >= 2.5) {
        ruv = float2(1.0 - uv.y, uv.x);
    }
    float2 sample_uv = lerp(uv_min, uv_max, ruv);
    return image.Sample(textureSampler, clamp(sample_uv, 0.0, 1.0));
}

technique Draw {
    pass {
        vertex_shader = VSDefault(v_in);
        pixel_shader  = PSDefault(v_in);
    }
}
]]

local function read_file_text(file_path)
    local f = io.open(file_path, "rb")
    if not f then return nil end
    local ok, text = pcall(function() return f:read("*all") end)
    pcall(function() f:close() end)
    if not ok then return nil end
    return text
end

local function extract_number(block, key, fallback)
    local v = string.match(block or "", '"' .. key .. '"%s*:%s*([-+]?%d*%.?%d+)')
    return v and (tonumber(v) or fallback) or fallback
end

local function extract_string(block, key, fallback)
    local v = string.match(block or "", '"' .. key .. '"%s*:%s*"([^"]*)"')
    return v or fallback
end

local last_dimension_probe = ""
local function answer_dimension_probe(raw)
    if not string.find(raw, '"dimensionProbe"', 1, true) then return end
    local data = obs.obs_data_create_from_json(raw)
    if data == nil then return end
    local probe = obs.obs_data_get_obj(data, "dimensionProbe")
    if probe ~= nil then
        local id = obs.obs_data_get_string(probe, "id")
        if id ~= "" and id ~= last_dimension_probe then
            last_dimension_probe = id
            local source = nil
            local filter = nil
            local response = obs.obs_data_create()
            local ok = pcall(function()
                obs.obs_data_set_string(response, "id", id)
                source = obs.obs_get_source_by_name(obs.obs_data_get_string(probe, "sourceName"))
                if source ~= nil then
                    filter = obs.obs_source_get_filter_by_name(source, obs.obs_data_get_string(probe, "filterName"))
                end
                local target = filter ~= nil and (obs.obs_filter_get_target(filter) or obs.obs_filter_get_parent(filter)) or nil
                local width = target ~= nil and obs.obs_source_get_base_width(target) or 0
                local height = target ~= nil and obs.obs_source_get_base_height(target) or 0
                obs.obs_data_set_int(response, "width", width)
                obs.obs_data_set_int(response, "height", height)
                if width <= 0 or height <= 0 then obs.obs_data_set_string(response, "error", "OBS could not determine the unfiltered source dimensions.") end
                atomic_write(DIMENSION_RESPONSE_PATH, obs.obs_data_get_json(response))
            end)
            if filter ~= nil then obs.obs_source_release(filter) end
            if source ~= nil then obs.obs_source_release(source) end
            obs.obs_data_release(response)
            if not ok then last_dimension_probe = "" end
        end
        obs.obs_data_release(probe)
    end
    obs.obs_data_release(data)
end

local function reload_aspect_rules(raw_in, force)
    local raw = raw_in or read_file_text(MANIFEST_PATH)
    if not raw or raw == "" then return nil end
    local rev = extract_number(raw, "revision", 0)
    if not force and rev == manifest_rev and rev > 0 then return raw end
    manifest_rev = rev
    local next_rules = {}
    local sources_block = string.match(raw, '"sources"%s*:%s*(%b{})')
    if sources_block then
        for name, body in string.gmatch(sources_block, '"([^"]+)"%s*:%s*(%b{})') do
            next_rules[name] = {
                targetRatio = extract_number(body, "targetRatio", 0),
                cropLeft = math.max(0, extract_number(body, "cropLeft", 0)),
                cropRight = math.max(0, extract_number(body, "cropRight", 0)),
                cropTop = math.max(0, extract_number(body, "cropTop", 0)),
                cropBottom = math.max(0, extract_number(body, "cropBottom", 0)),
                rotation = extract_number(body, "rotation", 0),
                flipH = extract_number(body, "flipH", 0),
                flipV = extract_number(body, "flipV", 0),
                panX = extract_number(body, "panX", 0),
                panY = extract_number(body, "panY", 0),
                zoom = extract_number(body, "zoom", 1),
                durationSec = math.max(0.0, extract_number(body, "durationMs", 400) / 1000.0)
            }
        end
    end
    source_rules = next_rules
    return raw
end

local function reload_manifest(force, apply_fades)
    local raw = read_file_text(MANIFEST_PATH)
    if not raw or raw == "" then return end
    answer_dimension_probe(raw)
    if apply_fades then fade_manifest(raw) end
    reload_aspect_rules(raw, force)

    local tr_rev = extract_number(raw, "transitionRevision", 0)
    if tr_rev > 0 and (force or tr_rev ~= transition_rev) then
        local any_busy = false
        local tr_block = string.match(raw, '"itemTransitions"%s*:%s*(%b{})')
        if tr_block then
            for key, body in string.gmatch(tr_block, '"([^"]+)"%s*:%s*(%b{})') do
                local sep = string.find(key, "::", 1, true)
                if sep then
                    local sc_name = string.sub(key, 1, sep - 1)
                    local src_name = string.sub(key, sep + 2)
                    if fade_item_busy(sc_name, src_name) then
                        any_busy = true
                    else
                        local sc_src = obs.obs_get_source_by_name(sc_name)
                        if sc_src ~= nil then
                            pcall(function()
                                local scene = obs.obs_scene_from_source(sc_src)
                                if scene ~= nil then
                                    local item = obs.obs_scene_find_source_recursive(scene, src_name)
                                    if item ~= nil then
                                        local function apply_side(is_show, kind, dur_ms, dir)
                                            if not kind or kind == "" or kind == "none" then
                                                obs.obs_sceneitem_set_transition(item, is_show, nil)
                                                obs.obs_sceneitem_set_transition_duration(item, is_show, 0)
                                                return
                                            end
                                            local settings = obs.obs_data_create()
                                            local ok_tr, tr = pcall(function()
                                                if dir and dir ~= "" then
                                                    obs.obs_data_set_string(settings, "direction", dir)
                                                end
                                                return obs.obs_source_create_private(kind, "sp_item_tr", settings)
                                            end)
                                            obs.obs_data_release(settings)
                                            if ok_tr and tr ~= nil then
                                                pcall(function()
                                                    obs.obs_sceneitem_set_transition(item, is_show, tr)
                                                    obs.obs_sceneitem_set_transition_duration(item, is_show, math.max(0, math.floor(dur_ms or 300)))
                                                end)
                                                obs.obs_source_release(tr)
                                            end
                                        end
                                        apply_side(true, extract_string(body, "showKind", "none"), extract_number(body, "showDurationMs", 300), extract_string(body, "showDir", "left"))
                                        apply_side(false, extract_string(body, "hideKind", "none"), extract_number(body, "hideDurationMs", 300), extract_string(body, "hideDir", "right"))
                                    end
                                end
                            end)
                            obs.obs_source_release(sc_src)
                        end
                    end
                end
            end
        end
        if not any_busy then
            transition_rev = tr_rev
        end
    end
end

local function ease_in_out_cubic(t)
    if t < 0.5 then return 4 * t * t * t end
    local f = -2 * t + 2
    return 1 - (f * f * f) / 2
end

local function clamp(v, lo, hi)
    if v == nil or v ~= v then return lo end
    if v < lo then return lo end
    if v > hi then return hi end
    return v
end

local filter_def = {}
filter_def.id = "streampulse_aspect_filter"
filter_def.type = obs.OBS_SOURCE_TYPE_FILTER
filter_def.output_flags = obs.OBS_SOURCE_VIDEO

filter_def.get_name = function()
    return "StreamPulse Aspect"
end

filter_def.get_properties = function()
    local props = obs.obs_properties_create()
    obs.obs_properties_add_text(props, "info", "Controlled by StreamPulse OBS Layout & Aspect Studio.", obs.OBS_TEXT_INFO)
    return props
end

filter_def.update = function(data, settings)
    if data and data.morph_name and not morph_jobs[data.morph_name] then morph_frozen[data.morph_name] = nil end
    -- Only reload aspect rules on filter update; scene-item transitions apply safely on timer thread
    pcall(reload_aspect_rules, nil, false)
end

filter_def.create = function(settings, source)
    local data = {
        context = source,
        effect = nil,
        effect_failed = false,
        p_uv_min = nil,
        p_uv_max = nil,
        p_rot_steps = nil,
        p_flip_h = nil,
        p_flip_v = nil,
        base_w = 1920,
        base_h = 1080,
        cur_w = 1920,
        cur_h = 1080,
        cur_rot_steps = 0,
        cur_flip_h = 0,
        cur_flip_v = 0,
        cur_ratio = 0,
        cur_pan_x = 0,
        cur_pan_y = 0,
        cur_zoom = 1,
        cur_cl = 0,
        cur_cr = 0,
        cur_ct = 0,
        cur_cb = 0,
        start_ratio = 0,
        start_pan_x = 0,
        start_pan_y = 0,
        start_zoom = 1,
        start_cl = 0,
        start_cr = 0,
        start_ct = 0,
        start_cb = 0,
        tgt_ratio = 0,
        tgt_pan_x = 0,
        tgt_pan_y = 0,
        tgt_zoom = 1,
        tgt_cl = 0,
        tgt_cr = 0,
        tgt_ct = 0,
        tgt_cb = 0,
        morph_t = 1.0,
        morph_dur = 0.0,
        uv_min = obs.vec2(),
        uv_max = obs.vec2()
    }
    return data
end

filter_def.destroy = function(data)
    if data == nil then return end
    if data.morph_name and morph_filters[data.morph_name] == data then
        morph_filters[data.morph_name], morph_frozen[data.morph_name] = nil, nil
    end
    if data.effect ~= nil then
        table.insert(pending_destroy_effects, data.effect)
        data.effect = nil
        data.p_uv_min = nil
        data.p_uv_max = nil
        data.p_rot_steps = nil
        data.p_flip_h = nil
        data.p_flip_v = nil
    end
end

filter_def.get_width = function(data)
    if data == nil then return 2 end
    return clamp(math.floor((data.cur_w or 1920) + 0.5), 2, 8192)
end

filter_def.get_height = function(data)
    if data == nil then return 2 end
    return clamp(math.floor((data.cur_h or 1080) + 0.5), 2, 8192)
end

filter_def.video_tick = function(data, seconds)
    if data == nil or data.context == nil then return end
    local target = obs.obs_filter_get_target(data.context) or obs.obs_filter_get_parent(data.context)
    if target == nil then return end
    local bw = obs.obs_source_get_base_width(target)
    local bh = obs.obs_source_get_base_height(target)
    if bw <= 0 or bh <= 0 then return end
    data.base_w = bw
    data.base_h = bh
    local native_ratio = bw / bh

    local parent = obs.obs_filter_get_parent(data.context)
    local sname = (parent and obs.obs_source_get_name(parent)) or obs.obs_source_get_name(target) or ""
    if data.morph_name and data.morph_name ~= sname and morph_filters[data.morph_name] == data then
        morph_filters[data.morph_name], morph_frozen[data.morph_name] = nil, nil
    end
    data.morph_name = sname
    morph_filters[sname] = data
    local controlled = morph_jobs[sname]
    if controlled and controlled.morph then
        morph_set_filter(data, controlled.morph.cur)
        return
    end
    local rule = source_rules[sname]
    if morph_hold_filter(data, sname, rule) then return end

    local want_cl = 0
    local want_cr = 0
    local want_ct = 0
    local want_cb = 0
    local want_rot = 0
    local want_fh = 0
    local want_fv = 0
    local want_px = 0
    local want_py = 0
    local want_zoom = 1
    local want_dur = 0
    if rule ~= nil then
        want_cl = clamp(rule.cropLeft or 0, 0, bw - 2)
        want_cr = clamp(rule.cropRight or 0, 0, bw - want_cl - 2)
        want_ct = clamp(rule.cropTop or 0, 0, bh - 2)
        want_cb = clamp(rule.cropBottom or 0, 0, bh - want_ct - 2)
        local raw_rot = math.floor(((rule.rotation or 0) + 45) / 90) % 4
        if raw_rot < 0 then raw_rot = raw_rot + 4 end
        want_rot = raw_rot
        want_fh = (rule.flipH or 0) > 0.5 and 1 or 0
        want_fv = (rule.flipV or 0) > 0.5 and 1 or 0
        want_px = rule.panX or 0
        want_py = rule.panY or 0
        want_zoom = clamp(rule.zoom or 1, 1, 3)
        want_dur = rule.durationSec or 0
    end
    data.cur_rot_steps = want_rot
    data.cur_flip_h = want_fh
    data.cur_flip_v = want_fv
    local quarter = (want_rot == 1 or want_rot == 3)
    local want_eff_w = math.max(2, bw - want_cl - want_cr)
    local want_eff_h = math.max(2, bh - want_ct - want_cb)
    local want_ratio = want_eff_w / want_eff_h
    if rule ~= nil and rule.targetRatio and rule.targetRatio > 0.05 then
        want_ratio = quarter and (1.0 / rule.targetRatio) or rule.targetRatio
    end

    if data.cur_ratio <= 0.05 then
        data.cur_ratio = want_ratio
        data.cur_pan_x = want_px
        data.cur_pan_y = want_py
        data.cur_zoom = want_zoom
        data.cur_cl = want_cl
        data.cur_cr = want_cr
        data.cur_ct = want_ct
        data.cur_cb = want_cb
        data.tgt_ratio = want_ratio
        data.tgt_pan_x = want_px
        data.tgt_pan_y = want_py
        data.tgt_zoom = want_zoom
        data.tgt_cl = want_cl
        data.tgt_cr = want_cr
        data.tgt_ct = want_ct
        data.tgt_cb = want_cb
        data.morph_t = 1.0
    elseif math.abs(want_ratio - data.tgt_ratio) > 0.0005
        or math.abs(want_px - data.tgt_pan_x) > 0.05
        or math.abs(want_py - data.tgt_pan_y) > 0.05
        or math.abs(want_zoom - data.tgt_zoom) > 0.002
        or math.abs(want_cl - (data.tgt_cl or 0)) > 0.25
        or math.abs(want_cr - (data.tgt_cr or 0)) > 0.25
        or math.abs(want_ct - (data.tgt_ct or 0)) > 0.25
        or math.abs(want_cb - (data.tgt_cb or 0)) > 0.25 then
        data.start_ratio = data.cur_ratio
        data.start_pan_x = data.cur_pan_x
        data.start_pan_y = data.cur_pan_y
        data.start_zoom = data.cur_zoom
        data.start_cl = data.cur_cl or 0
        data.start_cr = data.cur_cr or 0
        data.start_ct = data.cur_ct or 0
        data.start_cb = data.cur_cb or 0
        data.tgt_ratio = want_ratio
        data.tgt_pan_x = want_px
        data.tgt_pan_y = want_py
        data.tgt_zoom = want_zoom
        data.tgt_cl = want_cl
        data.tgt_cr = want_cr
        data.tgt_ct = want_ct
        data.tgt_cb = want_cb
        data.morph_dur = want_dur
        data.morph_t = (want_dur <= 0.01) and 1.0 or 0.0
    end

    if data.morph_t < 1.0 then
        data.morph_t = math.min(1.0, data.morph_t + (seconds / math.max(0.01, data.morph_dur)))
        local e = ease_in_out_cubic(data.morph_t)
        data.cur_ratio = data.start_ratio + (data.tgt_ratio - data.start_ratio) * e
        data.cur_pan_x = data.start_pan_x + (data.tgt_pan_x - data.start_pan_x) * e
        data.cur_pan_y = data.start_pan_y + (data.tgt_pan_y - data.start_pan_y) * e
        data.cur_zoom  = data.start_zoom  + (data.tgt_zoom  - data.start_zoom)  * e
        data.cur_cl    = data.start_cl    + (data.tgt_cl    - data.start_cl)    * e
        data.cur_cr    = data.start_cr    + (data.tgt_cr    - data.start_cr)    * e
        data.cur_ct    = data.start_ct    + (data.tgt_ct    - data.start_ct)    * e
        data.cur_cb    = data.start_cb    + (data.tgt_cb    - data.start_cb)    * e
    else
        data.cur_ratio = data.tgt_ratio
        data.cur_pan_x = data.tgt_pan_x
        data.cur_pan_y = data.tgt_pan_y
        data.cur_zoom  = data.tgt_zoom
        data.cur_cl    = data.tgt_cl or 0
        data.cur_cr    = data.tgt_cr or 0
        data.cur_ct    = data.tgt_ct or 0
        data.cur_cb    = data.tgt_cb or 0
    end

    local cl = clamp(data.cur_cl or 0, 0, bw - 2)
    local cr = clamp(data.cur_cr or 0, 0, bw - cl - 2)
    local ct = clamp(data.cur_ct or 0, 0, bh - 2)
    local cb = clamp(data.cur_cb or 0, 0, bh - ct - 2)
    local eff_w = math.max(2, bw - cl - cr)
    local eff_h = math.max(2, bh - ct - cb)
    local eff_ratio = eff_w / eff_h

    local r = math.max(0.1, data.cur_ratio)
    local src_w = eff_w
    local src_h = eff_h
    if r < eff_ratio - 0.0005 then
        src_h = eff_h
        src_w = math.max(2, eff_h * r)
    elseif r > eff_ratio + 0.0005 then
        src_w = eff_w
        src_h = math.max(2, eff_w / r)
    end
    if quarter then
        data.cur_w = src_h
        data.cur_h = src_w
    else
        data.cur_w = src_w
        data.cur_h = src_h
    end
end

local function bind_aspect_uniforms(data, out_w, out_h)
    local bw = math.max(2, data.base_w or 1920)
    local bh = math.max(2, data.base_h or 1080)
    local cl = clamp(data.cur_cl or 0, 0, bw - 2)
    local cr = clamp(data.cur_cr or 0, 0, bw - cl - 2)
    local ct = clamp(data.cur_ct or 0, 0, bh - 2)
    local cb = clamp(data.cur_cb or 0, 0, bh - ct - 2)
    local eff_w = math.max(2, bw - cl - cr)
    local eff_h = math.max(2, bh - ct - cb)
    local rot_steps = data.cur_rot_steps or 0
    local quarter = (rot_steps == 1 or rot_steps == 3)
    local src_out_w = quarter and out_h or out_w
    local src_out_h = quarter and out_w or out_h
    local zoom = clamp(data.cur_zoom or 1, 1, 3)
    local vis_w = src_out_w / zoom
    local vis_h = src_out_h / zoom
    local max_sx = math.max(0, (eff_w - vis_w) * 0.5)
    local max_sy = math.max(0, (eff_h - vis_h) * 0.5)
    local cx = cl + eff_w * 0.5 + ((data.cur_pan_x or 0) / 100.0) * max_sx
    local cy = ct + eff_h * 0.5 + ((data.cur_pan_y or 0) / 100.0) * max_sy

    obs.vec2_set(data.uv_min, clamp((cx - vis_w * 0.5) / bw, 0.0, 1.0), clamp((cy - vis_h * 0.5) / bh, 0.0, 1.0))
    obs.vec2_set(data.uv_max, clamp((cx + vis_w * 0.5) / bw, 0.0, 1.0), clamp((cy + vis_h * 0.5) / bh, 0.0, 1.0))
    if data.p_uv_min ~= nil then obs.gs_effect_set_vec2(data.p_uv_min, data.uv_min) end
    if data.p_uv_max ~= nil then obs.gs_effect_set_vec2(data.p_uv_max, data.uv_max) end
    if data.p_rot_steps ~= nil then obs.gs_effect_set_float(data.p_rot_steps, rot_steps) end
    if data.p_flip_h ~= nil then obs.gs_effect_set_float(data.p_flip_h, data.cur_flip_h or 0) end
    if data.p_flip_v ~= nil then obs.gs_effect_set_float(data.p_flip_v, data.cur_flip_v or 0) end
end

filter_def.video_render = function(data)
    drain_pending_effects()
    if data == nil or data.context == nil then return end
    if data.effect == nil and not data.effect_failed then
        local ok_fx, fx = pcall(obs.gs_effect_create, EFFECT_SOURCE, "streampulse_aspect_effect", nil)
        if ok_fx and fx ~= nil then
            data.effect = fx
            data.p_uv_min = obs.gs_effect_get_param_by_name(data.effect, "uv_min")
            data.p_uv_max = obs.gs_effect_get_param_by_name(data.effect, "uv_max")
            data.p_rot_steps = obs.gs_effect_get_param_by_name(data.effect, "rot_steps")
            data.p_flip_h = obs.gs_effect_get_param_by_name(data.effect, "flip_h")
            data.p_flip_v = obs.gs_effect_get_param_by_name(data.effect, "flip_v")
        else
            data.effect_failed = true
        end
    end
    if data.effect == nil then
        obs.obs_source_skip_video_filter(data.context)
        return
    end
    local out_w = filter_def.get_width(data)
    local out_h = filter_def.get_height(data)
    if not obs.obs_source_process_filter_begin(data.context, obs.GS_RGBA, obs.OBS_NO_DIRECT_RENDERING) then
        return
    end

    pcall(bind_aspect_uniforms, data, out_w, out_h)
    obs.obs_source_process_filter_end(data.context, data.effect, out_w, out_h)
end

function script_description()
    return "StreamPulse OBS Aspect & Frame Filter — smoothly morph aspect ratios, pan, and zoom on any OBS source."
end

local obs_exiting = false

local function poll_manifest()
    if obs_exiting then return end
    pcall(reload_manifest, false, true)
end

local function on_frontend_event(event)
    if event == nil then return end
    if obs.OBS_FRONTEND_EVENT_EXIT ~= nil and event == obs.OBS_FRONTEND_EVENT_EXIT then
        obs_exiting = true
        pcall(fade_unload)
        return
    end
    if obs.OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGING ~= nil and event == obs.OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGING then
        pcall(fade_unload)
    elseif obs.OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGED ~= nil and event == obs.OBS_FRONTEND_EVENT_SCENE_COLLECTION_CHANGED then
        fade_api_checked = false
        fade_raw = ""
    end
end

function script_load(settings)
    obs_exiting = false
    pcall(reload_manifest, true, true)
    obs.obs_register_source(filter_def)
    if obs.obs_frontend_add_event_callback and not frontend_cb_registered then
        local ok = pcall(obs.obs_frontend_add_event_callback, on_frontend_event)
        if ok then frontend_cb_registered = true end
    end
    obs.timer_add(poll_manifest, 350)
end

function script_unload()
    local was_exiting = obs_exiting
    obs_exiting = true
    if frontend_cb_registered and obs.obs_frontend_remove_event_callback then
        pcall(obs.obs_frontend_remove_event_callback, on_frontend_event)
    end
    frontend_cb_registered = false
    obs.timer_remove(poll_manifest)
    fade_unload()
    if #pending_destroy_effects > 0 then
        if not was_exiting and obs.obs_enter_graphics and obs.obs_leave_graphics then
            local entered = pcall(obs.obs_enter_graphics)
            if entered then
                pcall(drain_pending_effects)
                pcall(obs.obs_leave_graphics)
            end
        end
        pending_destroy_effects = {}
    end
end
`;
}

function defaultState() {
    return {
        revision: 1,
        transitionRevision: 1,
        sources: {},
        framingPresets: [],
        sourcePools: [],
        sceneAudioRules: [],
        sourceSlots: [],
        sourceSlotPresets: [],
        sourceStates: [],
        layouts: [],
        activeLayoutsByScene: {},
        itemTransitions: {}
    };
}

function normalizeFramingPreset(raw = {}) {
    if (!raw || typeof raw !== 'object') throw new Error('Missing framing preset');
    const sourceName = String(raw.sourceName || raw.source || '').trim().slice(0, 120);
    const name = String(raw.name || '').trim().slice(0, 80);
    if (!name) throw new Error('A framing preset requires a name');
    const rawId = String(raw.id || '').trim();
    const id = /^[a-z0-9_-]{1,60}$/i.test(rawId)
        ? rawId
        : `frame-${crypto.randomBytes(6).toString('hex')}`;
    const aspect = normalizeAspectConfig(raw);
    return {
        id,
        sourceName,
        name,
        ...aspect
    };
}

module.exports = function createObsLayoutService({ dataDir, broadcastToOverlays = () => {} } = {}) {
    const stateFile = dataDir ? path.join(dataDir, 'obs-layout.json') : null;
    const assetsDir = dataDir ? path.join(dataDir, 'obs-layout') : null;
    const manifestPath = assetsDir ? path.join(assetsDir, 'manifest.json') : null;
    const luaScriptPath = assetsDir ? path.join(assetsDir, 'streampulse-aspect.lua') : null;
    const fadeJournalPath = assetsDir ? path.join(assetsDir, 'item-fade-journal.json') : null;

    let state = defaultState();
    let previousManifest = null;
    try {
        if (fadeJournalPath && fs.statSync(fadeJournalPath).size <= 128 * 1024) {
            previousManifest = { itemFadeRecovery: JSON.parse(fs.readFileSync(fadeJournalPath, 'utf8')).pending };
        }
    } catch { /* No previous helper commands to recover. */ }
    const itemFade = createItemFadeBridge({
        responsePath: assetsDir ? path.join(assetsDir, 'item-fade-response.json') : null,
        previous: previousManifest,
        publish: syncManifest
    });
    const dimensionProbe = createDimensionProbe({
        responsePath: assetsDir ? path.join(assetsDir, 'native-dimensions-response.json') : '',
        publish: syncManifest
    });

    function normalizeItemTransition(raw) {
        if (!raw || typeof raw !== 'object') return null;
        if ([raw.showKind, raw.hideKind].includes('canvas_slide') && raw.scope !== 'layout') {
            throw new Error('Canvas-edge slides are saved per layout. Choose Independent for a specific layout.');
        }
        return {
            scope: raw.scope === 'layout' ? 'layout' : 'shared',
            showKind: String(raw.showKind || 'none').slice(0, 60),
            showDurationMs: Math.max(0, Math.min(3000, Number(raw.showDurationMs ?? 300) || 0)),
            showDir: String(raw.showDir || 'right').slice(0, 20),
            hideKind: String(raw.hideKind || 'none').slice(0, 60),
            hideDurationMs: Math.max(0, Math.min(3000, Number(raw.hideDurationMs ?? 300) || 0)),
            hideDir: String(raw.hideDir || 'left').slice(0, 20),
            showEasing: ['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(raw.showEasing) ? raw.showEasing : 'ease-out',
            hideEasing: ['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(raw.hideEasing) ? raw.hideEasing : 'ease-in'
        };
    }

    function normalizeLayout(raw, idx = 0) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const id = String(src.id || `layout-${crypto.randomBytes(4).toString('hex')}`).trim().replace(/[^a-z0-9_-]/gi, '-').slice(0, 60);
        const items = Array.isArray(src.items)
            ? src.items.slice(0, 80).map(it => {
                const m = it?.motion && typeof it.motion === 'object' ? it.motion : null;
                const waypoints = Array.isArray(m?.waypoints)
                    ? m.waypoints.slice(0, 6)
                        .filter(wp => wp && Number.isFinite(Number(wp.x)) && Number.isFinite(Number(wp.y)))
                        .map(wp => ({ x: Number(Number(wp.x).toFixed(1)), y: Number(Number(wp.y).toFixed(1)) }))
                    : [];
                const motion = m ? {
                    transitionType: TRANSITION_TYPES.includes(m.transitionType) ? m.transitionType : null,
                    pathType: PATH_TYPES.includes(m.pathType) ? m.pathType : null,
                    pathCurve: m.pathCurve !== null && m.pathCurve !== undefined && Number.isFinite(Number(m.pathCurve))
                        ? Math.max(-1, Math.min(1, Number(m.pathCurve)))
                        : null,
                    waypoints,
                    delayMs: Math.max(0, Math.min(2000, Number(m.delayMs) || 0))
                } : null;
                return {
                    sourceName: String(it?.sourceName || '').trim(),
                    sceneItemId: Number.isInteger(it?.sceneItemId) ? it.sceneItemId : null,
                    containerName: String(it?.containerName || src.sceneName || '').trim(),
                    transform: it?.transform && typeof it.transform === 'object' ? writableTransform(it.transform) : null,
                    browserSize: normalizeBrowserSize(it?.browserSize),
                    visible: it?.visible !== false,
                    aspect: it?.aspect ? normalizeAspectConfig(it.aspect) : null,
                    motion,
                    itemTransition: it?.itemTransition ? normalizeItemTransition(it.itemTransition) : null
                };
            }).filter(it => it.sourceName)
            : [];
        const cpRaw = src.pathControlPoint && typeof src.pathControlPoint === 'object' ? src.pathControlPoint : null;
        const pathControlPoint = cpRaw && Number.isFinite(Number(cpRaw.x)) && Number.isFinite(Number(cpRaw.y))
            ? { x: Number(cpRaw.x), y: Number(cpRaw.y) }
            : null;
        return {
            id: id || `layout-${idx + 1}`,
            name: String(src.name || `Layout ${idx + 1}`).trim().slice(0, 80) || `Layout ${idx + 1}`,
            sceneName: String(src.sceneName || '').trim().slice(0, 120),
            recallSlots: src.recallSlots !== false,
            slotSelections: Array.isArray(src.slotSelections) ? src.slotSelections.slice(0, 100)
                .filter(selection => selection && String(selection.slotId || '').trim() && typeof selection.sourceName === 'string')
                .map(selection => ({
                    slotId: String(selection.slotId).trim().slice(0, 60),
                    sourceName: selection.sourceName.trim().slice(0, 120),
                    ...(selection.emptyMode === 'standby' ? { emptyMode: 'standby' } : {}),
                    ...(typeof selection.audioMuted === 'boolean' ? { audioMuted: selection.audioMuted } : {})
                })) : [],
            durationMs: Math.max(0, Math.min(3000, Number(src.durationMs ?? 450) || 0)),
            transitionType: TRANSITION_TYPES.includes(src.transitionType) ? src.transitionType : 'move',
            pathType: PATH_TYPES.includes(src.pathType) ? src.pathType : 'direct',
            pathCurve: Math.max(-1, Math.min(1, Number(src.pathCurve ?? 0.28) || 0)),
            pathControlPoint,
            easing: EASINGS.includes(src.easing) ? src.easing : 'ease-in-out',
            transitions: normalizeLayoutTransitions(src.transitions, id),
            overlayVariants: Array.isArray(src.overlayVariants)
                ? (() => {
                    const seenOv = new Set();
                    return src.overlayVariants.slice(0, 20).map(entry => {
                        if (!entry || typeof entry !== 'object') return null;
                        const overlayId = String(entry.overlayId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 60);
                        const variantId = String(entry.variantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 40);
                        if (!overlayId || !variantId || seenOv.has(overlayId)) return null;
                        seenOv.add(overlayId);
                        const rawMs = entry.transitionMs;
                        const transitionMs = rawMs !== undefined && rawMs !== null && rawMs !== '' && Number.isFinite(Number(rawMs))
                            ? Math.max(0, Math.min(5000, Math.round(Number(rawMs))))
                            : null;
                        return { overlayId, variantId, ...(transitionMs !== null ? { transitionMs } : {}) };
                    }).filter(Boolean);
                })()
                : [],
            items
        };
    }

    function normalizeState(raw) {
        if (!raw || typeof raw !== 'object') return defaultState();
        const sources = {};
        if (raw.sources && typeof raw.sources === 'object') {
            for (const [name, cfg] of Object.entries(raw.sources)) {
                const clean = String(name || '').trim();
                if (clean) sources[clean] = normalizeAspectConfig(cfg);
            }
        }
        const layouts = Array.isArray(raw.layouts)
            ? raw.layouts.slice(0, 100).map((l, i) => normalizeLayout({ ...l, transitions: readLayoutTransitions(l?.transitions, l?.id) }, i))
            : [];
        pruneLayoutTransitions(layouts);
        const itemTransitions = {};
        const sourceStates = [];
        const sourcePools = [];
        const sceneAudioRules = [];
        const sourceSlots = [];
        const sourceSlotPresets = [];
        for (const rawPool of (Array.isArray(raw.sourcePools) ? raw.sourcePools.slice(0, 60) : [])) {
            try {
                const normalized = normalizeSourcePool(rawPool);
                if (!sourcePools.some(pool => pool.id === normalized.id)) sourcePools.push(normalized);
            } catch { /* Keep valid pools when a restored entry is malformed. */ }
        }
        for (const rawRule of (Array.isArray(raw.sceneAudioRules) ? raw.sceneAudioRules.slice(0, 60) : [])) {
            try {
                const normalized = normalizeSceneAudioRule(rawRule);
                if (!sceneAudioRules.some(rule => rule.id === normalized.id)) sceneAudioRules.push(normalized);
            } catch { /* Keep valid scene audio rules when a restored entry is malformed. */ }
        }
        for (const rawSlot of (Array.isArray(raw.sourceSlots) ? raw.sourceSlots.slice(0, 100) : [])) {
            try {
                const normalized = normalizeSourceSlot(rawSlot);
                if (normalized.poolId && !sourcePools.some(pool => pool.id === normalized.poolId)) {
                    normalized.poolId = null;
                }
                if (!sourceSlots.some(slot => slot.id === normalized.id)) sourceSlots.push(normalized);
            } catch { /* Keep valid slots when a restored entry is malformed. */ }
        }
        for (const rawPreset of (Array.isArray(raw.sourceSlotPresets) ? raw.sourceSlotPresets.slice(0, 60) : [])) {
            try {
                const normalized = normalizeSlotPreset(rawPreset);
                if (!sourceSlotPresets.some(p => p.id === normalized.id)) sourceSlotPresets.push(normalized);
            } catch { /* Keep valid presets when a restored entry is malformed. */ }
        }
        for (const rawState of (Array.isArray(raw.sourceStates) ? raw.sourceStates.slice(0, 500) : [])) {
            try {
                const normalized = normalizeSourceState(rawState, { tolerateInvalidTransitions: true });
                if (!sourceStates.some(s => s.id === normalized.id)) sourceStates.push(normalized);
            } catch { /* Keep valid states when a restored entry is malformed. */ }
        }
        pruneSourceTransitions(sourceStates);
        if (raw.itemTransitions && typeof raw.itemTransitions === 'object') {
            for (const [k, v] of Object.entries(raw.itemTransitions)) {
                if (!k.includes('::') || !v || typeof v !== 'object') continue;
                itemTransitions[k] = normalizeItemTransition(v);
            }
        }
        const framingPresets = [];
        for (const rawFp of (Array.isArray(raw.framingPresets) ? raw.framingPresets.slice(0, 200) : [])) {
            try {
                const normalized = normalizeFramingPreset(rawFp);
                if (!framingPresets.some(p => p.id === normalized.id)) framingPresets.push(normalized);
            } catch { /* Keep valid framing presets when a restored entry is malformed. */ }
        }
        const layoutsById = new Map(layouts.map(l => [l.id, l]));
        const activeLayoutsByScene = {};
        if (raw.activeLayoutsByScene && typeof raw.activeLayoutsByScene === 'object') {
            for (const [sceneKey, entry] of Object.entries(raw.activeLayoutsByScene)) {
                const cleanScene = String(sceneKey || '').trim().slice(0, 120);
                const layoutId = typeof entry === 'string' ? entry.trim() : String(entry?.id || '').trim();
                const matched = cleanScene && layoutId ? layoutsById.get(layoutId) : null;
                if (!matched || matched.sceneName !== cleanScene) continue;
                activeLayoutsByScene[cleanScene] = {
                    id: matched.id,
                    name: matched.name,
                    appliedAt: Number(entry?.appliedAt) || 0
                };
            }
        }
        return {
            revision: Math.max(1, Number(raw.revision) || 1),
            transitionRevision: Math.max(1, Number(raw.transitionRevision) || 1),
            sources,
            framingPresets,
            sourcePools,
            sceneAudioRules,
            sourceSlots,
            sourceSlotPresets,
            sourceStates,
            layouts,
            activeLayoutsByScene,
            itemTransitions
        };
    }

    function syncManifest() {
        if (!manifestPath) return null;
        const journal = itemFade.journal();
        if (journal.pending.length) writeAtomic(fadeJournalPath, JSON.stringify(journal));
        else if (fs.existsSync(fadeJournalPath)) fs.unlinkSync(fadeJournalPath);
        const manifestSources = {};
        for (const [name, cfg] of Object.entries(state.sources || {})) {
            manifestSources[name] = {
                ratio: cfg.ratio,
                targetRatio: cfg.ratio === 'native' ? 0 : Number(resolveTargetRatio(cfg).toFixed(6)),
                cropLeft: cfg.cropLeft || 0,
                cropRight: cfg.cropRight || 0,
                cropTop: cfg.cropTop || 0,
                cropBottom: cfg.cropBottom || 0,
                rotation: cfg.rotation || 0,
                flipH: cfg.flipH ? 1 : 0,
                flipV: cfg.flipV ? 1 : 0,
                panX: cfg.panX,
                panY: cfg.panY,
                zoom: cfg.zoom,
                durationMs: cfg.durationMs
            };
        }
        const manifest = {
            revision: Math.max(Date.now(), state.revision),
            transitionRevision: Number(state.transitionRevision) || 1,
            updatedAt: new Date().toISOString(),
            sources: manifestSources,
            ...(dimensionProbe.current() ? { dimensionProbe: dimensionProbe.current() } : {}),
            itemFade: itemFade.snapshot(),
            itemFadeRecovery: itemFade.recoverySnapshot(),
            itemTransitions: state.itemTransitions || {}
        };
        writeAtomic(manifestPath, JSON.stringify(manifest, null, 2));
        return manifest;
    }

    function ensureLuaScript() {
        if (!luaScriptPath) return '';
        const expected = buildObsAspectLuaScript({ manifestPath });
        const existing = fs.existsSync(luaScriptPath) ? fs.readFileSync(luaScriptPath, 'utf8') : '';
        if (existing !== expected) {
            writeAtomic(luaScriptPath, expected);
        }
        return expected;
    }

    function loadState() {
        if (stateFile && fs.existsSync(stateFile)) {
            try {
                state = normalizeState(JSON.parse(fs.readFileSync(stateFile, 'utf8')));
            } catch {
                state = defaultState();
            }
        }
        syncManifest();
        ensureLuaScript();
    }

    function persist() {
        state.revision = (Number(state.revision) || 0) + 1;
        if (stateFile) {
            writeAtomic(stateFile, JSON.stringify(state, null, 2));
        }
        syncManifest();
        broadcastToOverlays('obs-layout-update', getPublicState());
    }

    function pruneStaleSlotTransitions(slotScene, previousSources = [], currentSources = []) {
        if (!slotScene || !state.itemTransitions) return false;
        const stillInSlot = new Set((currentSources || []).map(s => s?.sourceName).filter(Boolean));
        const usedElsewhere = new Set();
        for (const other of (state.sourceSlots || [])) {
            if (other.slotScene !== slotScene) continue;
            for (const src of slotInputs(other)) {
                if (src?.sourceName) usedElsewhere.add(src.sourceName);
            }
        }
        let changed = false;
        for (const src of (previousSources || [])) {
            const name = src?.sourceName;
            if (!name || stillInSlot.has(name) || usedElsewhere.has(name)) continue;
            const key = `${slotScene}::${name}`;
            if (Object.prototype.hasOwnProperty.call(state.itemTransitions, key)) {
                delete state.itemTransitions[key];
                changed = true;
            }
        }
        return changed;
    }

    function syncSlotItemTransitions(slot, previousSlot = null) {
        if (!slot || !slot.slotScene || !Array.isArray(slot.sources)) return;
        const tr = normalizeSlotTransition(slot.transition);
        if (!state.itemTransitions) state.itemTransitions = {};
        let changed = false;
        if (previousSlot?.slotScene) {
            if (previousSlot.slotScene !== slot.slotScene) {
                if (pruneStaleSlotTransitions(previousSlot.slotScene, slotInputs(previousSlot), [])) changed = true;
            } else {
                if (pruneStaleSlotTransitions(slot.slotScene, slotInputs(previousSlot), slotInputs(slot))) changed = true;
            }
        }
        for (const src of slotInputs(slot)) {
            if (!src?.sourceName) continue;
            const key = `${slot.slotScene}::${src.sourceName}`;
            const next = normalizeItemTransition({
                scope: 'shared',
                showKind: tr.showKind,
                showDurationMs: tr.showDurationMs,
                showDir: tr.showDir,
                hideKind: tr.hideKind,
                hideDurationMs: tr.hideDurationMs,
                hideDir: tr.hideDir
            });
            const prev = state.itemTransitions[key];
            if (!prev || prev.showKind !== next.showKind || prev.showDurationMs !== next.showDurationMs || prev.showDir !== next.showDir
                || prev.hideKind !== next.hideKind || prev.hideDurationMs !== next.hideDurationMs || prev.hideDir !== next.hideDir) {
                state.itemTransitions[key] = next;
                changed = true;
            }
        }
        if (changed) {
            state.transitionRevision = Date.now();
        }
    }

    function getPublicState() {
        return {
            ...copy(state),
            features: { canvasEdgeAnimations: true, canvasEdgeVisibility: true, directionalLayoutTransitions: true },
            manifestPath,
            luaScriptPath
        };
    }

    loadState();

    return {
        ASPECT_PRESETS,
        RESIZE_MODES,
        ANCHORS,
        getState: getPublicState,
        getItemFadeCapability: ({ checkHelper = false } = {}) => checkHelper
            ? itemFade.capability(true)
            : itemFade.status({ configured: state.sourceStates.some(item => item.transitionType === 'fade' || item.transitions.some(rule => rule.transitionType === 'fade'))
                || state.layouts.some(layout => layout.transitions.length || layout.items.some(item => [item.itemTransition?.showKind, item.itemTransition?.hideKind].includes('canvas_slide'))) }),
        animateItemFade: (entry, options, current) => itemFade.animate(entry, options, current),
        beforeItemMotion: entry => itemFade.beforeMotion(entry),
        dispose: () => itemFade.dispose(),
        saveSourceState(input, id = '') {
            const previous = id ? state.sourceStates.find(s => s.id === id) : null;
            if (id && !previous) throw Object.assign(new Error('Source state not found'), { statusCode: 404 });
            const next = normalizeSourceState({ ...previous, ...input, ...(id ? { id } : {}) });
            if (previous && !sameSourceTarget(previous, next)) {
                const oldOrigins = new Set(previous.transitions.map(rule => rule.fromStateId));
                const byId = new Map(state.sourceStates.map(item => [item.id, item]));
                next.transitions = next.transitions.filter(rule => {
                    const origin = byId.get(rule.fromStateId);
                    return !oldOrigins.has(rule.fromStateId) || (origin && sameSourceTarget(origin, next));
                });
            }
            validateSourceTransitions(next, state.sourceStates);
            const index = state.sourceStates.findIndex(s => s.id === next.id);
            if (index >= 0) state.sourceStates[index] = next;
            else {
                if (state.sourceStates.length >= 500) throw new Error('Source state limit reached (500)');
                state.sourceStates.push(next);
            }
            pruneSourceTransitions(state.sourceStates);
            persist();
            return { sourceState: copy(next), state: getPublicState() };
        },
        deleteSourceState(id) {
            if (!state.sourceStates.some(s => s.id === id)) throw Object.assign(new Error('Source state not found'), { statusCode: 404 });
            state.sourceStates = state.sourceStates.filter(s => s.id !== id);
            pruneSourceTransitions(state.sourceStates);
            persist();
            return getPublicState();
        },
        reorderSourceStates(ids) {
            if (!Array.isArray(ids) || ids.length !== state.sourceStates.length || new Set(ids).size !== ids.length
                || ids.some(id => !state.sourceStates.some(s => s.id === id))) throw new Error('Provide every state ID exactly once');
            const byId = new Map(state.sourceStates.map(s => [s.id, s]));
            state.sourceStates = ids.map(id => byId.get(id));
            persist();
            return getPublicState();
        },
        reload: loadState,
        reset() {
            state = defaultState();
            persist();
            return getPublicState();
        },
        setSourceAspect(sourceName, patch = {}) {
            const clean = String(sourceName || '').trim();
            if (!clean) throw new Error('Missing sourceName');
            const prev = state.sources[clean] || normalizeAspectConfig();
            state.sources[clean] = normalizeAspectConfig({ ...prev, ...patch });
            persist();
            return { sourceName: clean, aspect: copy(state.sources[clean]), state: getPublicState() };
        },
        getNativeFilterDimensions: (sourceName, filterName) => dimensionProbe.request(sourceName, filterName),
        saveSourcePool(input, id = '') {
            if (!state.sourcePools) state.sourcePools = [];
            const lookupId = id || input?.id || '';
            const previous = lookupId ? state.sourcePools.find(pool => pool.id === lookupId) : null;
            const next = normalizeSourcePool({ ...previous, ...input, ...(id ? { id } : {}) });
            const index = state.sourcePools.findIndex(pool => pool.id === next.id);
            if (index >= 0) state.sourcePools[index] = next;
            else {
                if (state.sourcePools.length >= 60) throw new Error('Source pool limit reached (60)');
                state.sourcePools.push(next);
            }
            // Propagate pool sources & conflictMode to linked slots while preserving per-slot framing
            for (const slot of (state.sourceSlots || [])) {
                if (slot.poolId !== next.id) continue;
                const previousSlotSnapshot = { ...slot, sources: [...(slot.sources || [])] };
                const existingByName = new Map(slot.sources.map(s => [s.sourceName, s]));
                slot.conflictMode = next.conflictMode;
                slot.sources = next.sources.map(poolSource => {
                    const prev = existingByName.get(poolSource.sourceName);
                    return prev ? { ...poolSource, fit: prev.fit, zoom: prev.zoom, panX: prev.panX, panY: prev.panY, cropLeft: prev.cropLeft, cropRight: prev.cropRight, cropTop: prev.cropTop, cropBottom: prev.cropBottom } : { ...poolSource };
                });
                if (slot.selectedSource && !slot.sources.some(s => s.sourceName === slot.selectedSource)) {
                    slot.selectedSource = slot.sources[0]?.sourceName || '';
                }
                syncSlotItemTransitions(slot, previousSlotSnapshot);
            }
            persist();
            return { sourcePool: copy(next), state: getPublicState() };
        },
        deleteSourcePool(id) {
            if (!state.sourcePools) state.sourcePools = [];
            const before = state.sourcePools.length;
            state.sourcePools = state.sourcePools.filter(pool => pool.id !== id);
            if (state.sourcePools.length === before) throw Object.assign(new Error('Source pool not found'), { statusCode: 404 });
            for (const slot of (state.sourceSlots || [])) {
                if (slot.poolId === id) slot.poolId = null;
            }
            persist();
            return getPublicState();
        },
        saveSceneAudioRule(input, id = '') {
            if (!state.sceneAudioRules) state.sceneAudioRules = [];
            const lookupId = id || input?.id || '';
            const previous = lookupId ? state.sceneAudioRules.find(rule => rule.id === lookupId) : null;
            const next = normalizeSceneAudioRule({ ...previous, ...input, ...(id ? { id } : {}) });
            const index = state.sceneAudioRules.findIndex(rule => rule.id === next.id);
            if (index >= 0) state.sceneAudioRules[index] = next;
            else {
                if (state.sceneAudioRules.length >= 60) throw new Error('Scene audio rule limit reached (60)');
                state.sceneAudioRules.push(next);
            }
            persist();
            return { sceneAudioRule: copy(next), state: getPublicState() };
        },
        deleteSceneAudioRule(id) {
            if (!state.sceneAudioRules) state.sceneAudioRules = [];
            const before = state.sceneAudioRules.length;
            state.sceneAudioRules = state.sceneAudioRules.filter(rule => rule.id !== id);
            if (state.sceneAudioRules.length === before) throw Object.assign(new Error('Scene audio rule not found'), { statusCode: 404 });
            persist();
            return getPublicState();
        },
        saveSourceSlot(input, id = '') {
            if (!state.sourceSlots) state.sourceSlots = [];
            const lookupId = id || input?.id || '';
            const previous = lookupId ? state.sourceSlots.find(slot => slot.id === lookupId) : null;
            const next = normalizeSourceSlot({ ...previous, ...input, ...(id ? { id } : {}) });
            if (next.poolId && !(state.sourcePools || []).some(pool => pool.id === next.poolId)) {
                throw new Error('Referenced source pool does not exist');
            }
            const index = state.sourceSlots.findIndex(slot => slot.id === next.id);
            if (index >= 0) state.sourceSlots[index] = next;
            else {
                if (state.sourceSlots.length >= 100) throw new Error('Source slot limit reached (100)');
                state.sourceSlots.push(next);
            }
            syncSlotItemTransitions(next, previous);
            persist();
            return { sourceSlot: copy(next), state: getPublicState() };
        },
        setSourceSlotTransition(id, transition = {}) {
            const slot = (state.sourceSlots || []).find(candidate => candidate.id === id);
            if (!slot) throw Object.assign(new Error('Source slot not found'), { statusCode: 404 });
            slot.transition = normalizeSlotTransition({ ...slot.transition, ...transition });
            syncSlotItemTransitions(slot);
            persist();
            return { sourceSlot: copy(slot), transition: copy(slot.transition), state: getPublicState() };
        },
        setSourceSlotSelection(id, sourceName) {
            const slot = (state.sourceSlots || []).find(candidate => candidate.id === id);
            if (!slot) throw Object.assign(new Error('Source slot not found'), { statusCode: 404 });
            const clean = sourceName === '' ? '' : String(sourceName || '').trim();
            if (clean !== '' && !slot.sources.some(source => source.sourceName === clean)) {
                throw new Error('Source is not configured for this slot');
            }
            if (clean !== '') slot.lastSelectedSource = clean;
            else if (slot.selectedSource) slot.lastSelectedSource = slot.selectedSource;
            slot.selectedSource = clean;
            slot.emptyMode = 'hidden';
            persist();
            return { sourceSlot: copy(slot), state: getPublicState() };
        },
        setSourceSlotAudio(id, { audioMuted, mutedScenes } = {}) {
            const slot = (state.sourceSlots || []).find(candidate => candidate.id === id);
            if (!slot) throw Object.assign(new Error('Source slot not found'), { statusCode: 404 });
            if (typeof audioMuted === 'boolean') slot.audioMuted = audioMuted;
            if (Array.isArray(mutedScenes)) {
                slot.mutedScenes = [...new Set(mutedScenes
                    .map(v => String(v || '').trim().slice(0, 120))
                    .filter(Boolean))].slice(0, 60);
            }
            persist();
            return { sourceSlot: copy(slot), state: getPublicState() };
        },
        setSourceSlotSelections(updates = []) {
            const updatedSlots = [];
            for (const { slotId, sourceName, emptyMode, audioMuted } of updates) {
                const slot = (state.sourceSlots || []).find(candidate => candidate.id === slotId);
                if (!slot) throw Object.assign(new Error(`Source slot "${slotId}" not found`), { statusCode: 404 });
                const clean = sourceName === '' ? '' : String(sourceName || '').trim();
                if (clean !== '' && !slot.sources.some(source => source.sourceName === clean)) {
                    throw new Error(`Source "${clean}" is not configured for slot "${slot.name}"`);
                }
                if (clean !== '') slot.lastSelectedSource = clean;
                else if (slot.selectedSource) slot.lastSelectedSource = slot.selectedSource;
                slot.selectedSource = clean;
                slot.emptyMode = clean === '' && emptyMode === 'standby' ? 'standby' : 'hidden';
                if (typeof audioMuted === 'boolean') slot.audioMuted = audioMuted;
                updatedSlots.push(copy(slot));
            }
            persist();
            return { updatedSlots, state: getPublicState() };
        },
        deleteSourceSlot(id) {
            const removed = (state.sourceSlots || []).find(slot => slot.id === id);
            if (!removed) throw Object.assign(new Error('Source slot not found'), { statusCode: 404 });
            state.sourceSlots = state.sourceSlots.filter(slot => slot.id !== id);
            if (pruneStaleSlotTransitions(removed.slotScene, slotInputs(removed), [])) {
                state.transitionRevision = Date.now();
            }
            for (const preset of (state.sourceSlotPresets || [])) {
                preset.assignments = (preset.assignments || []).filter(a => a.slotId !== id);
            }
            persist();
            return getPublicState();
        },
        reorderSourceSlots(ids) {
            const current = Array.isArray(state.sourceSlots) ? state.sourceSlots : [];
            if (!Array.isArray(ids) || ids.length !== current.length || new Set(ids).size !== ids.length
                || ids.some(id => !current.some(slot => slot.id === id))) {
                throw Object.assign(new Error('Provide every source slot ID exactly once'), { statusCode: 400 });
            }
            const byId = new Map(current.map(slot => [slot.id, slot]));
            state.sourceSlots = ids.map(id => byId.get(id));
            persist();
            return getPublicState();
        },
        saveSourceSlotPreset(input, id = '') {
            if (!state.sourceSlotPresets) state.sourceSlotPresets = [];
            const lookupId = id || input?.id || '';
            const previous = lookupId ? state.sourceSlotPresets.find(p => p.id === lookupId) : null;
            const rawAssignments = Array.isArray(input?.assignments) && input.assignments.length
                ? input.assignments
                : (input?.captureCurrent !== false && !previous
                    ? (state.sourceSlots || []).map(s => ({
                        slotId: s.id,
                        sourceName: s.selectedSource ?? '',
                        ...(s.emptyMode === 'standby' ? { emptyMode: 'standby' } : {}),
                        ...(s.audioMuted ? { audioMuted: true } : {})
                    }))
                    : (previous?.assignments || []));
            const next = normalizeSlotPreset({ ...previous, ...input, assignments: rawAssignments, ...(id ? { id } : {}) });
            const index = state.sourceSlotPresets.findIndex(p => p.id === next.id);
            if (index >= 0) state.sourceSlotPresets[index] = next;
            else {
                if (state.sourceSlotPresets.length >= 60) throw new Error('Slot routing preset limit reached (60)');
                state.sourceSlotPresets.push(next);
            }
            persist();
            return { preset: copy(next), state: getPublicState() };
        },
        deleteSourceSlotPreset(id) {
            if (!state.sourceSlotPresets) state.sourceSlotPresets = [];
            const before = state.sourceSlotPresets.length;
            state.sourceSlotPresets = state.sourceSlotPresets.filter(p => p.id !== id);
            if (state.sourceSlotPresets.length === before) throw Object.assign(new Error('Slot routing preset not found'), { statusCode: 404 });
            persist();
            return getPublicState();
        },
        clearSourceAspect(sourceName) {
            const clean = String(sourceName || '').trim();
            if (clean && state.sources[clean]) {
                delete state.sources[clean];
                persist();
            }
            return getPublicState();
        },
        saveFramingPreset(input, idOverride = '') {
            if (!Array.isArray(state.framingPresets)) state.framingPresets = [];
            const lookupId = idOverride || input?.id || '';
            const sourceName = String(input?.sourceName || input?.source || '').trim();
            const name = String(input?.name || '').trim();
            const existingById = lookupId ? state.framingPresets.find(p => p.id === lookupId) : null;
            const existingByName = !existingById && name
                ? state.framingPresets.find(p => (p.sourceName || '') === sourceName && p.name.toLowerCase() === name.toLowerCase())
                : null;
            const base = existingById || existingByName;
            const currentAspect = sourceName ? (state.sources?.[sourceName] || {}) : {};
            const hasExplicitSource = Object.prototype.hasOwnProperty.call(input || {}, 'sourceName')
                || Object.prototype.hasOwnProperty.call(input || {}, 'source');
            const next = normalizeFramingPreset({
                ...currentAspect,
                ...base,
                ...input,
                ...(hasExplicitSource ? { sourceName } : {}),
                ...(base?.id ? { id: base.id } : {}),
                ...(idOverride ? { id: idOverride } : {})
            });
            const idx = state.framingPresets.findIndex(p => p.id === next.id);
            if (idx >= 0) state.framingPresets[idx] = next;
            else {
                if (state.framingPresets.length >= 200) throw new Error('Framing preset limit reached (200)');
                state.framingPresets.push(next);
            }
            persist();
            return { preset: copy(next), state: getPublicState() };
        },
        deleteFramingPreset(id) {
            if (!Array.isArray(state.framingPresets)) state.framingPresets = [];
            const before = state.framingPresets.length;
            state.framingPresets = state.framingPresets.filter(p => p.id !== id);
            if (state.framingPresets.length === before) {
                throw Object.assign(new Error('Framing preset not found'), { statusCode: 404 });
            }
            persist();
            return getPublicState();
        },
        saveLayout(input, idOverride = '') {
            const previous = state.layouts.find(l => l.id === (idOverride || input.id));
            if (previous && input.transitions === undefined) input = { ...input,
                transitions: input.sceneName === previous.sceneName ? previous.transitions : [] };
            if (previous && input.overlayVariants === undefined) input = { ...input,
                overlayVariants: previous.overlayVariants || [] };
            const layout = normalizeLayout({ ...input, ...(idOverride ? { id: idOverride } : {}) }, state.layouts.length);
            validateLayoutTransitions(layout, state.layouts);
            const idx = state.layouts.findIndex(l => l.id === layout.id);
            if (idx >= 0) state.layouts[idx] = layout;
            else state.layouts.push(layout);
            pruneLayoutTransitions(state.layouts);
            if (state.activeLayoutsByScene && typeof state.activeLayoutsByScene === 'object') {
                for (const [sc, entry] of Object.entries(state.activeLayoutsByScene)) {
                    if (entry?.id !== layout.id) continue;
                    if (sc !== layout.sceneName) delete state.activeLayoutsByScene[sc];
                    else state.activeLayoutsByScene[sc] = { ...entry, name: layout.name };
                }
            }
            persist();
            return { layout: copy(layout), state: getPublicState() };
        },
        setLayoutOverlayVariants(layoutId, overlayVariants = []) {
            const cleanId = String(layoutId || '').trim();
            const idx = state.layouts.findIndex(l => l.id === cleanId);
            if (idx < 0) throw new Error('Layout preset not found');
            const updated = normalizeLayout({ ...state.layouts[idx], overlayVariants: Array.isArray(overlayVariants) ? overlayVariants : [] }, idx);
            state.layouts[idx] = updated;
            persist();
            return { layout: copy(updated), state: getPublicState() };
        },
        setActiveLayoutForScene(sceneName, layoutId = '') {
            const cleanScene = String(sceneName || '').trim().slice(0, 120);
            if (!cleanScene) return getPublicState();
            if (!state.activeLayoutsByScene || typeof state.activeLayoutsByScene !== 'object') {
                state.activeLayoutsByScene = {};
            }
            const cleanId = String(layoutId || '').trim();
            if (!cleanId) {
                if (state.activeLayoutsByScene[cleanScene]) {
                    delete state.activeLayoutsByScene[cleanScene];
                    persist();
                }
                return getPublicState();
            }
            const layout = (state.layouts || []).find(l => l.id === cleanId);
            if (!layout) return getPublicState();
            state.activeLayoutsByScene[cleanScene] = {
                id: layout.id,
                name: layout.name,
                appliedAt: Date.now()
            };
            persist();
            return getPublicState();
        },
        deleteLayout(id) {
            const before = state.layouts.length;
            state.layouts = state.layouts.filter(l => l.id !== id);
            if (state.layouts.length === before) {
                const err = new Error('Layout preset not found');
                err.statusCode = 404;
                throw err;
            }
            pruneLayoutTransitions(state.layouts);
            if (state.activeLayoutsByScene && typeof state.activeLayoutsByScene === 'object') {
                for (const [sc, entry] of Object.entries(state.activeLayoutsByScene)) {
                    if (entry?.id === id) delete state.activeLayoutsByScene[sc];
                }
            }
            persist();
            return getPublicState();
        },
        setItemTransition(sceneName, sourceName, cfg = {}) {
            const sc = String(sceneName || '').trim();
            const sn = String(sourceName || '').trim();
            if (!sc || !sn) throw new Error('Missing sceneName or sourceName');
            const key = `${sc}::${sn}`;
            const prev = state.itemTransitions?.[key] || {};
            const next = normalizeItemTransition({ ...prev, ...cfg });
            if ([next.showKind, next.hideKind].includes('canvas_slide')) throw new Error('Save canvas-edge animations in a layout itemTransition, not a shared native scene rule.');
            if (!state.itemTransitions) state.itemTransitions = {};
            state.itemTransitions[key] = next;
            state.transitionRevision = Date.now();
            persist();
            return { key, transition: copy(next), state: getPublicState() };
        },
        regenerateLuaScript() {
            const lua = buildObsAspectLuaScript({ manifestPath });
            if (luaScriptPath) writeAtomic(luaScriptPath, lua);
            return lua;
        },
        syncManifest
    };
};
