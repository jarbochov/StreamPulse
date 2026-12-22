const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const { createObsBordersService, BORDER_STYLES, ANIMATION_TYPES, resolveProfileForManifest } = require('../server/services/obs-borders');
const { createObsBordersRoutes } = require('../server/routes/obs-borders');

it('matches scene placement scaling for bounds, crop and mirrored transforms', () => {
    const { computeSceneItemScale, computeEffectiveBorderMetrics } = require('../shared/obs-border-transform.cjs');
    const transform = {
        sourceWidth: 1920, sourceHeight: 1080, boundsWidth: 640, boundsHeight: 480,
        scaleX: 1, scaleY: 1
    };
    for (const [boundsType, expected] of [
        ['OBS_BOUNDS_SCALE_INNER', 1 / 3], ['OBS_BOUNDS_SCALE_OUTER', 4 / 9],
        ['OBS_BOUNDS_STRETCH', 1 / 3], ['OBS_BOUNDS_SCALE_TO_WIDTH', 1 / 3],
        ['OBS_BOUNDS_SCALE_TO_HEIGHT', 4 / 9], ['OBS_BOUNDS_MAX_ONLY', 1 / 3]
    ]) {
        assert.ok(Math.abs(computeSceneItemScale({ ...transform, boundsType }) - expected) < 1e-8, boundsType);
    }
    assert.equal(computeSceneItemScale({ ...transform, boundsType: 'OBS_BOUNDS_SCALE_INNER', cropLeft: 320, cropRight: 320 }), 4 / 9);
    assert.equal(computeSceneItemScale({ ...transform, boundsType: 'OBS_BOUNDS_NONE', scaleX: -0.5, scaleY: 0.5 }), 0.5);
    const profile = { placement: 'outside', autoScale: false, pad: 40, baseWidth: 1920, baseHeight: 1080 };
    assert.equal(computeEffectiveBorderMetrics(profile, 1920, 1080, 0.25).sizeScale, 4);
    assert.equal(computeEffectiveBorderMetrics({ ...profile, autoScale: true }, 1920, 1080, 0.25).sizeScale, 1);
});

it('executes slot Hidden/Standby rendering, cache invalidation and cleanup in isolated Lua fixtures', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-slot-render-'));
    try {
        const hiddenName = 'Slot: Fictional } "Camera"';
        const slots = [
            { slotScene: hiddenName, selectedSource: '', emptyMode: 'hidden' },
            { slotScene: 'Slot: Background', selectedSource: '', emptyMode: 'standby' },
            { slotScene: 'Slot: Media', selectedSource: '', emptyMode: 'standby', standbySource: 'Fictional Holding Scene' }
        ];
        const engine = createObsBordersService({ dataDir: dir, sourceSlots: slots });
        engine.upsertProfile({ id: 'fixture', name: 'Fictional Frame', background: { mode: 'none', standby: false } });
        const state = engine.getState();
        const manifest = JSON.parse(fs.readFileSync(state.manifestPath, 'utf8'));
        assert.deepEqual(manifest.slotPresentationRules, { [hiddenName]: 1, 'Slot: Background': 2, 'Slot: Media': 3 });
        engine.syncSlotPresentations(slots.map(slot => ({ ...slot, width: 1280 })));
        assert.equal(JSON.parse(fs.readFileSync(state.manifestPath, 'utf8')).revision, manifest.revision, 'unchanged presentation must not rewrite the manifest');

        // Verify Node resolves both single-child Frame wrapper slotPresentationRules and nested sceneScales
        // without Lua ever calling obs_scene_enum_items().
        const frameWrapperName = 'Legacy Frame (Fictional Scene)';
        const multiSceneName = 'Multi-Child Scene';
        engine.syncFromObsDiscovery({
            scenes: ['Scale Scene', 'Scale Frame', 'Scale Slot', frameWrapperName, multiSceneName, hiddenName],
            sources: ['Scale Camera', 'Fictional Camera'],
            byScene: {
                'Scale Scene': [{ sourceName: 'Scale Frame', inputKind: 'scene', sceneScale: 372 / 1202, sceneItemEnabled: true }],
                'Scale Frame': [{ sourceName: 'Scale Slot', inputKind: 'scene', sceneScale: 1, sceneItemEnabled: true }],
                'Scale Slot': [{ sourceName: 'Scale Camera', inputKind: 'av_capture_input', sceneScale: 0.5, sceneItemEnabled: true }],
                [frameWrapperName]: [{ sourceName: hiddenName, inputKind: 'scene', sceneScale: 1, sceneItemEnabled: true }],
                [multiSceneName]: [
                    { sourceName: hiddenName, inputKind: 'scene', sceneScale: 1, sceneItemEnabled: true },
                    { sourceName: 'Fictional Camera', inputKind: 'av_capture_input', sceneScale: 1, sceneItemEnabled: true }
                ],
                [hiddenName]: []
            }
        });
        const wrappedManifest = JSON.parse(fs.readFileSync(state.manifestPath, 'utf8'));
        assert.equal(wrappedManifest.slotPresentationRules[frameWrapperName], 1, 'Node must propagate slotPresentationRules to single-child Frame wrapper');
        assert.equal(wrappedManifest.sourceBgModeRules[hiddenName], 0, 'Hidden slot must suppress standby background mode in manifest');
        assert.equal(wrappedManifest.sourceStandbyRules[hiddenName], 0, 'Hidden slot must suppress standby flag in manifest');
        assert.equal(wrappedManifest.sourceBgModeRules[frameWrapperName], 0, 'Hidden frame wrapper must suppress standby background mode in manifest');
        assert.equal(wrappedManifest.sourceStandbyRules[frameWrapperName], 0, 'Hidden frame wrapper must suppress standby flag in manifest');
        assert.equal(wrappedManifest.slotPresentationRules[multiSceneName], undefined, 'Node must never hide multi-child scenes');
        assert.ok(Math.abs(wrappedManifest.sceneScales['Scale Scene::Scale Frame'] - (372 / 1202)) < 1e-3, 'Node must publish direct scene scale');
        assert.ok(Math.abs(wrappedManifest.sceneScales['Scale Scene::Scale Camera'] - (372 / 1202) * 0.5) < 1e-3, 'Node must compose nested scene scales');

        const embeddedRuntime = '/Applications/OBS.app/Contents/Frameworks/obs-scripting.dylib';
        const hasNative = process.platform === 'darwin' && fs.existsSync(embeddedRuntime);
        const mock = `
local native = nil
${hasNative ? 'package.cpath = package.cpath .. ";/Applications/OBS.app/Contents/PlugIns/?.so"; native = require("obslua")' : ''}
local hidden_name = ${JSON.stringify(hiddenName)}
local frame_wrapper_name = ${JSON.stringify(frameWrapperName)}
local rules = {[hidden_name] = 1, [frame_wrapper_name] = 1, ["Slot: Background"] = 2, ["Slot: Media"] = 3}
local counts = {compiled=0, rendered=0, skipped=0, connected=0, disconnected=0, released=0, lists=0, weak=0, weak_released=0, scheduled=0, enter_gfx=0, base_reads=0}
local uniforms = {}
local current_scene = nil
local frontend_allowed = true
local timers = {}
local obs = {
    OBS_SOURCE_TYPE_FILTER=1, OBS_SOURCE_VIDEO=1, GS_RGBA=1, OBS_NO_DIRECT_RENDERING=1,
    OBS_FRONTEND_EVENT_EXIT=99,
    OBS_BOUNDS_NONE=0, OBS_BOUNDS_STRETCH=1, OBS_BOUNDS_SCALE_INNER=2, OBS_BOUNDS_SCALE_OUTER=3,
    OBS_BOUNDS_SCALE_TO_WIDTH=4, OBS_BOUNDS_SCALE_TO_HEIGHT=5, OBS_BOUNDS_MAX_ONLY=6,
    vec2=function() return {} end, vec4=function() return {} end,
    obs_enter_graphics=function() counts.enter_gfx=counts.enter_gfx+1 end,
    obs_leave_graphics=function() end,
    obs_data_create_from_json=function(text)
        if native then return native.obs_data_create_from_json(text) end
        return {slotPresentationRules=rules}
    end,
    obs_data_get_obj=function(data,key)
        if native then return native.obs_data_get_obj(data,key) end
        return data[key]
    end,
    obs_data_release=function(data)
        counts.released=counts.released+1
        if native then native.obs_data_release(data) end
    end,
    obs_data_has_user_value=function(data,key)
        if native then return native.obs_data_has_user_value(data,key) end
        return data[key] ~= nil
    end,
    obs_data_get_int=function(data,key)
        if native then return native.obs_data_get_int(data,key) end
        return data[key]
    end,
    obs_data_set_int=function(data,key,value)
        if native then native.obs_data_set_int(data,key,value) else data[key]=value end
    end,
    obs_data_get_string=function(data,key) return data[key] or "" end,
    obs_data_get_bool=function(data,key) return data[key] == true end,
    obs_filter_get_parent=function(context) return context.parent end,
    obs_filter_get_target=function(context) return context.parent end,
    obs_source_get_name=function(source) return source.name end,
    obs_source_get_base_width=function() counts.base_reads=counts.base_reads+1; return 1920 end,
    obs_source_get_base_height=function() counts.base_reads=counts.base_reads+1; return 1080 end,
    obs_source_get_width=function(source) return source.output and source.output.total_w or source.width or 1920 end,
    obs_source_get_height=function(source) return source.output and source.output.total_h or source.height or 1080 end,
    obs_source_release=function() end,
    obs_source_get_weak_source=function(source) counts.weak=counts.weak+1; return source end,
    obs_weak_source_get_source=function(source) if not source.removed then return source end end,
    obs_weak_source_release=function() counts.weak_released=counts.weak_released+1 end,
    obs_scene_from_source=function(source) return source.items and not source.group and source or nil end,
    obs_group_from_source=function(source) return source.group and source or nil end,
    obs_scene_get_source=function(scene) return scene end,
    obs_scene_enum_items=function(scene) return scene.items end,
    obs_sceneitem_get_source=function(item) return item.source end,
    obs_sceneitem_visible=function(item) return item.visible ~= false end,
    obs_sceneitem_get_scale=function(item,vec) vec.x=item.sx or 1; vec.y=item.sy or 1 end,
    obs_sceneitem_get_bounds_type=function(item) return item.bounds_type or 0 end,
    obs_sceneitem_get_bounds=function(item,vec) vec.x=item.bw or 1920; vec.y=item.bh or 1080 end,
    obs_sceneitem_crop=function() return {} end,
    obs_sceneitem_get_crop=function(item,crop)
        crop.left=item.cropLeft or 0; crop.right=item.cropRight or 0
        crop.top=item.cropTop or 0; crop.bottom=item.cropBottom or 0
    end,
    calldata_string=function(cd,key) return cd[key] end,
    sceneitem_list_release=function() counts.lists=counts.lists+1 end,
    obs_source_get_signal_handler=function(source) return source.callbacks end,
    signal_handler_connect=function(handler,name,callback)
        assert(name~="item_remove", "item_remove fires under the scene lock; Lua listeners deadlock OBS")
        handler.listeners=handler.listeners or {}
        handler.listeners[name]=handler.listeners[name] or {}
        table.insert(handler.listeners[name],callback)
        handler[name]=function(...) for _,cb in ipairs(handler.listeners[name]) do cb(...) end end
        counts.connected=counts.connected+1
    end,
    signal_handler_disconnect=function(handler,name,callback)
        local found=false
        for i,cb in ipairs(handler.listeners[name]) do
            if cb==callback then table.remove(handler.listeners[name],i); found=true; break end
        end
        assert(found); counts.disconnected=counts.disconnected+1
    end,
    gs_texture_create=function() return {} end,
    gs_effect_create=function() counts.compiled=counts.compiled+1; return {} end,
    gs_effect_get_param_by_name=function(_,name) return name end,
    gs_effect_set_float=function(name,value) uniforms[name]=value end,
    gs_effect_set_vec2=function() end, gs_effect_set_vec4=function() end,
    gs_effect_set_texture=function() end,
    gs_effect_destroy=function() end, gs_texture_destroy=function() end,
    obs_source_skip_video_filter=function() counts.skipped=counts.skipped+1 end,
    obs_source_process_filter_begin=function() return true end,
    obs_source_process_filter_end=function() counts.rendered=counts.rendered+1 end,
    obs_frontend_get_current_scene=function()
        assert(frontend_allowed, "timer callbacks must never call Qt frontend accessors")
        return current_scene
    end,
    obs_register_source=function() end,
    timer_add=function(callback,ms) timers[callback]=ms; if ms==16 then counts.scheduled=counts.scheduled+1 end end,
    timer_remove=function(callback) timers[callback]=nil end,
    blog=function(_,message) error(message) end
}
obslua=obs
`;
        const fixtures = `
script_load({})
local function scene(name,items) return {name=name,items=items or {},callbacks={}} end
local slot=scene(hidden_name)
local frame=scene("Legacy Frame (Fictional Scene)", {{source=slot}})
local data=filter_def.create({profile_id="fixture"}, {parent=frame})
filter_def.video_render(data)
assert(counts.compiled==0 and counts.rendered==0 and counts.skipped==0, "Hidden must neither draw nor bypass/allocate GPU resources")
assert(data.slot_mode==1, "quoted/braced slot names must survive native JSON parsing")
local enumerated=counts.lists
filter_def.video_render(data)
assert(counts.lists==enumerated, "unchanged wrappers must not enumerate scene items every frame")

local function mode(value)
    obs.obs_data_set_int(slot_presentation_rules,hidden_name,value)
    obs.obs_data_set_int(slot_presentation_rules,frame_wrapper_name,value)
    if value == 1 then
        source_bg_mode_rules[hidden_name] = 0
        source_standby_rules[hidden_name] = 0
        source_bg_mode_rules[frame_wrapper_name] = 0
        source_standby_rules[frame_wrapper_name] = 0
    else
        source_bg_mode_rules[hidden_name] = nil
        source_standby_rules[hidden_name] = nil
        source_bg_mode_rules[frame_wrapper_name] = nil
        source_standby_rules[frame_wrapper_name] = nil
    end
    manifest_revision=manifest_revision+1
end
mode(2)
filter_def.video_render(data)
assert(counts.rendered==1 and uniforms.bg_standby==1 and uniforms.bg_mode==4, "Standby must use the existing fallback fill without a source override")
local profile=profiles_by_id.fixture
profile.background.standby=1
profile.background.modeCode=2
mode(3)
filter_def.video_render(data)
assert(uniforms.bg_standby==0 and uniforms.bg_mode==2, "custom standby media must not be covered by profile standby")
mode(0)
filter_def.video_render(data)
assert(uniforms.bg_standby==1 and uniforms.bg_mode==2, "returning live must restore original profile settings")
profile.background.standby=0
mode(1)
local camera={name="Fictional Camera"}
local multi=filter_def.create({profile_id="fixture"}, {parent=scene("Multi-Child Scene", {{source=slot}, {source=camera}})})
filter_def.video_render(multi)
assert(multi.slot_mode==0, "never hide unrelated content in a multi-child scene")

local direct=filter_def.create({profile_id="fixture"}, {parent=slot})
filter_def.video_render(direct)
assert(direct.slot_mode==1, "direct slot borders must also hide")
local raw=filter_def.create({profile_id="fixture"}, {parent=camera})
filter_def.video_render(raw)
assert(raw.slot_mode==0, "raw camera filters must remain independent")
local background=filter_def.create({profile_id="fixture"}, {parent=scene("Slot: Background")})
filter_def.video_render(background)
assert(background.slot_mode==2 and uniforms.bg_standby==1)
local media=filter_def.create({profile_id="fixture"}, {parent=scene("Slot: Media")})
filter_def.video_render(media)
assert(media.slot_mode==3 and uniforms.bg_standby==0)
filter_def.video_tick(direct, 0.016)
assert(direct.master_alpha==0, "filters created while Hidden start fully hidden")
mode(0)
filter_def.video_tick(direct, 0.15)
assert(math.abs(direct.master_alpha-0.5)<1e-6, "leaving Hidden fades in over the show timing")
filter_def.video_render(direct)
assert(math.abs(uniforms.master_alpha-0.5)<1e-6)
mode(1)
profile.background.standby=1
profile.background.modeCode=2
filter_def.video_tick(direct, 0.06)
local before_fade=counts.rendered
filter_def.video_render(direct)
assert(counts.rendered==before_fade+1 and math.abs(uniforms.master_alpha-0.3)<1e-6, "entering Hidden keeps drawing while fading out")
assert(uniforms.bg_mode==0 and uniforms.bg_standby==0, "Hidden fade-out must never flash Standby background fill")
profile.background.standby=0
filter_def.video_tick(direct, 1.0)
filter_def.video_render(direct)
assert(direct.master_alpha==0 and counts.rendered==before_fade+1, "Hidden stops drawing once the fade completes")
assert(counts.connected==0 and counts.disconnected==0, "border script must never own C signal connections")
assert(counts.lists==0, "border script must never call obs_scene_enum_items()")
for _,entry in ipairs({data,multi,direct,raw,background,media}) do filter_def.destroy(entry) end

local scaled_frame=scene("Scale Frame", {})
local root=scene("Scale Scene", {})
current_scene=root
refresh_active_scene_name()
local expected=372/1202
local scale_data=filter_def.create({profile_id="fixture"}, {parent=scaled_frame})
local reads=counts.base_reads
assert(filter_def.get_width(scale_data)==0 and filter_def.get_height(scale_data)==0)
assert(counts.base_reads==reads, "dimension callbacks must not call OBS to initialize layout")
filter_def.video_tick(scale_data, 0.016)
assert(filter_def.get_width(scale_data)>0 and filter_def.get_height(scale_data)>0, "video tick initializes dimensions")
assert(counts.base_reads>reads, "layout initialization must still query the source outside dimension callbacks")
reads=counts.base_reads
filter_def.get_width(scale_data)
filter_def.get_height(scale_data)
assert(counts.base_reads==reads, "dimension callbacks must use cached layout")
local pending_data=filter_def.create({profile_id="fixture"}, {parent=nil})
filter_def.video_tick(pending_data, 0.016)
assert(filter_def.get_width(pending_data)==0 and filter_def.get_height(pending_data)==0, "missing source must remain uninitialized")
pending_data.context.parent=scaled_frame
filter_def.video_tick(pending_data, 0.016)
assert(filter_def.get_width(pending_data)>0 and filter_def.get_height(pending_data)>0, "layout initializes when the source becomes available")
filter_def.destroy(pending_data)
profile=profiles_by_id.fixture
profile.autoScale=0
assert(update_render_layout(scale_data))
assert(math.abs(scale_data.size_scale-(1/expected))<1e-2, "fixed pixels must compensate manifest sceneScales")
scene_scales["Scale Scene::Scale Frame"]=expected*0.5
assert(update_render_layout(scale_data))
assert(math.abs(scale_data.size_scale-(2/expected))<1e-2, "manifest scale update must refresh fixed-pixel compensation")
profile.autoScale=1
assert(update_render_layout(scale_data) and scale_data.size_scale==1, "auto scale must preserve native-reference behavior")
profile.autoScale=0
scene_scales["Scale Scene::Scale Frame"]=1.0
assert(update_render_layout(scale_data) and scale_data.size_scale==1, "returning to native size must clear old compensation")
scene_scales["Scale Scene::Scale Frame"]=0.01
assert(update_render_layout(scale_data) and scale_data.size_scale==8, "tiny placements must use the safety cap")
filter_def.destroy(scale_data)
on_frontend_event(obs.OBS_FRONTEND_EVENT_EXIT)
local releases=counts.released
script_unload()
assert(counts.released==releases+1, "unload must release the native rules object")
assert(counts.enter_gfx==0, "script_unload must skip obs_enter_graphics during OBS exit")
assert(counts.lists==0 and counts.connected==0 and counts.disconnected==0, "zero scene enumeration and zero signal hooks across entire lifecycle")
print("Isolated slot rendering fixtures passed")
`;
        const script = `${mock}\n${fs.readFileSync(state.luaScriptPath, 'utf8')}\n${fixtures}`;
        let result = hasNative ? { error: { code: 'ENOENT' } } : spawnSync('lua', ['-'], { input: script, encoding: 'utf8' });
        if (result.error?.code === 'ENOENT') {
            if (!hasNative) {
                t.skip('Lua interpreter or installed OBS embedded Lua runtime is needed');
                return;
            }
            const python = String.raw`
import ctypes, sys
base = '/Applications/OBS.app/Contents/Frameworks/'
for name in ['libobs.framework/Versions/A/libobs', 'obs-frontend-api.dylib', 'obs-scripting.dylib']:
    lib = ctypes.CDLL(base + name, mode=ctypes.RTLD_GLOBAL)
lib.luaL_newstate.restype = ctypes.c_void_p
lib.luaL_openlibs.argtypes = [ctypes.c_void_p]
lib.luaL_loadbuffer.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t, ctypes.c_char_p]
lib.lua_pcall.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int]
lib.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
lib.lua_tolstring.restype = ctypes.c_char_p
lib.lua_close.argtypes = [ctypes.c_void_p]
state = lib.luaL_newstate()
lib.luaL_openlibs(state)
code = sys.stdin.buffer.read()
rc = lib.luaL_loadbuffer(state, code, len(code), b'isolated-slot-rendering')
if rc == 0:
    rc = lib.lua_pcall(state, 0, 0, 0)
if rc:
    print(lib.lua_tolstring(state, -1, None).decode(), file=sys.stderr)
lib.lua_close(state)
sys.exit(1 if rc else 0)
`;
            result = spawnSync('python3', ['-c', python], {
                input: script, encoding: 'utf8',
                env: { ...process.env, DYLD_LIBRARY_PATH: path.dirname(embeddedRuntime), DYLD_FRAMEWORK_PATH: path.dirname(embeddedRuntime) }
            });
        }
        assert.equal(result.status, 0, `${result.error || ''}\n${result.stdout}\n${result.stderr}`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('Lua filter destroy callbacks never touch OBS callback registries', () => {
    // OBS 33 runs filter destroy during script unload without a current script;
    // callback APIs there dereference NULL and crash OBS on Reload.
    const forbidden = /timer_add|timer_remove|signal_handler_(dis)?connect|_event_callback|hotkey_(un)?register/;
    const sources = ['obs-borders.js', 'obs-layout.js', 'obs-patterns.js', 'obs-slot-presentation-lua.js']
        .map(name => fs.readFileSync(path.join(__dirname, '../server/services', name), 'utf8'));
    let checked = 0;
    for (const text of sources) {
        for (const match of text.matchAll(/^(?:filter_def|source_def)\.(?:destroy|filter_remove) = function[\s\S]*?^end$/gm)) {
            checked++;
            assert.doesNotMatch(match[0], forbidden, match[0].split('\n')[0]);
            for (const call of match[0].matchAll(/\b([a-z_]+)\(/g)) {
                const helper = sources.join('\n').match(new RegExp(`^local function ${call[1]}\\([\\s\\S]*?^end$`, 'm'));
                if (helper) assert.doesNotMatch(helper[0], forbidden, `${call[1]} is reachable from destroy`);
            }
        }
    }
    assert.ok(checked >= 3);
});

function requestJson(port, method, reqPath, body) {
    return new Promise((resolve, reject) => {
        const payload = body !== undefined ? JSON.stringify(body) : null;
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: reqPath,
            method,
            headers: payload ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            } : {}
        }, res => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => {
                let parsed = data;
                try { parsed = JSON.parse(data); } catch {}
                resolve({ status: res.statusCode, headers: res.headers, body: parsed });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

describe('OBS Border Studio (Beta / Advanced)', () => {
    let tmpDir;
    let varValues;
    let varSettingsEnabled;
    let service;
    let server;
    let port;

    before(async () => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-obs-borders-'));
        varValues = {
            'theme.primary': '#FF0088FF',
            'theme.border_width': '16',
            'theme.radius': '28'
        };
        varSettingsEnabled = true;

        service = createObsBordersService({
            dataDir: tmpDir,
            getVariablesValues: () => varValues,
            isVariableSettingsEnabled: () => varSettingsEnabled
        });

        const handleRoutes = createObsBordersRoutes({
            obsBordersService: service,
            isLoopbackRequest: () => true
        });

        server = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://localhost');
            if (await handleRoutes(req, res, url, url.pathname)) return;
            res.writeHead(404);
            res.end('Not found');
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        port = server.address().port;
    });

    after(async () => {
        if (server) await new Promise(resolve => server.close(resolve));
        if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('creates default profiles (with all 31 styles & 17 animations), manifest.json, and Lua script without hardcoded example scenes', () => {
        assert.equal(BORDER_STYLES.length, 31);
        assert.equal(ANIMATION_TYPES.length, 18); // none + 17 animations

        const state = service.getState();
        assert.ok(state.profiles.length >= 4);
        assert.equal(state.activeProfileId, 'dual-gradient');
        assert.deepEqual(state.knownScenes, []);
        assert.deepEqual(state.knownSources, []);
        assert.ok(fs.existsSync(state.manifestPath));
        assert.ok(fs.existsSync(state.luaScriptPath));

        const lua = fs.readFileSync(state.luaScriptPath, 'utf8');
        assert.match(lua, /obs\.OBS_SOURCE_TYPE_FILTER/);
        assert.match(lua, /sdRoundedBox/);
        assert.match(lua, /sdChamferBox/);
        assert.match(lua, /assignment_rules/);
        assert.match(lua, /technique Draw/);
        assert.doesNotMatch(lua, /uniform int /);
    });

    it('resolves Variable Settings tokens into manifest.json and respects gate', () => {
        const saved = service.upsertProfile({
            id: 'var-bound-test',
            name: 'Variable Bound Frame',
            radius: 'var:theme.radius|10',
            inner: {
                enabled: true,
                style: 'outset',
                thickness: 'var:theme.border_width|6',
                color1: 'var:theme.primary|#112233FF',
                color2: '#000000FF'
            },
            animation: {
                type: 'dual-beam',
                speed: 3,
                size: 40,
                color2: '#00FFAAFF',
                direction: 'ccw'
            }
        }, { setActive: true });

        assert.equal(saved.id, 'var-bound-test');
        let manifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
        let resolved = manifest.profiles.find(p => p.id === 'var-bound-test');
        assert.equal(resolved.radius, 28);
        assert.equal(resolved.inner.thickness, 16);
        assert.equal(resolved.inner.color1, '#FF0088FF');
        assert.equal(resolved.inner.styleCode, 7); // outset
        assert.equal(resolved.animation.typeCode, 2); // dual-beam
        assert.equal(resolved.animation.dirCode, -1); // ccw

        // Gate disabled -> falls back to inline fallback values
        varSettingsEnabled = false;
        manifest = service.syncResolvedManifest();
        resolved = manifest.profiles.find(p => p.id === 'var-bound-test');
        assert.equal(resolved.radius, 10);
        assert.equal(resolved.inner.thickness, 6);
        assert.equal(resolved.inner.color1, '#112233FF');
        varSettingsEnabled = true;
    });

    it('tracks live OBS discovered sources/scenes and supports per-source and per-scene border overrides', async () => {
        const syncRes = service.syncFromObsDiscovery({
            scenes: ['Main Scene', 'Fullscreen Cam'],
            sources: ['Facecam', 'Overlay Chat', 'Yeti Mic'],
            byScene: {
                'Main Scene': [
                    { sourceName: 'Facecam', inputKind: 'macos-avcapture' },
                    { sourceName: 'Overlay Chat', inputKind: 'browser_source' }
                ],
                'Fullscreen Cam': [
                    { sourceName: 'Facecam', inputKind: 'macos-avcapture' },
                    { sourceName: 'Yeti Mic', inputKind: 'coreaudio_input_capture' }
                ]
            }
        });

        assert.deepEqual(syncRes.scenes, ['Fullscreen Cam', 'Main Scene']);
        assert.ok(syncRes.sources.includes('Facecam'));
        assert.ok(syncRes.sources.includes('Overlay Chat'));
        assert.ok(!syncRes.sources.includes('Yeti Mic')); // audio-only filtered out

        // Assign different defaults to Facecam vs Overlay Chat, plus bypass Facecam on Fullscreen Cam
        await requestJson(port, 'POST', '/api/obs-borders/assign', {
            sourceName: 'Facecam',
            profileId: 'neon-rotating'
        });
        await requestJson(port, 'POST', '/api/obs-borders/assign', {
            sourceName: 'Overlay Chat',
            profileId: 'cyber-hud'
        });
        const overrideRes = await requestJson(port, 'POST', '/api/obs-borders/assign', {
            sourceName: 'Facecam',
            sceneName: 'Fullscreen Cam',
            profileId: 'none'
        });

        assert.equal(overrideRes.status, 200);
        assert.equal(overrideRes.body.state.assignmentRules['Facecam'], 'neon-rotating');
        assert.equal(overrideRes.body.state.assignmentRules['Overlay Chat'], 'cyber-hud');
        assert.equal(overrideRes.body.state.assignmentRules['Fullscreen Cam::Facecam'], 'none');
    });

    it('supports Companion HTTP activation, duplication, and Lua download', async () => {
        const actRes = await requestJson(
            port,
            'GET',
            '/api/obs-borders/activate?profile=outset-3d-bevel&target=Facecam&scene=Main%20Scene'
        );
        assert.equal(actRes.status, 200);
        assert.equal(actRes.body.status, 'assigned');
        assert.equal(actRes.body.state.assignmentRules['Main Scene::Facecam'], 'outset-3d-bevel');

        const statusRes = await requestJson(port, 'GET', '/api/obs-borders/status');
        assert.equal(statusRes.status, 200);
        assert.ok(statusRes.body.profilesCount >= 4);

        const dupRes = await requestJson(port, 'POST', '/api/obs-borders/profile/outset-3d-bevel/duplicate');
        assert.equal(dupRes.status, 200);
        assert.equal(dupRes.body.profile.id, 'outset-3d-bevel-copy');

        const delRes = await requestJson(port, 'DELETE', '/api/obs-borders/profile/outset-3d-bevel-copy');
        assert.equal(delRes.status, 200);

        const luaRes = await requestJson(port, 'GET', '/api/obs-borders/lua?download=1');
        assert.equal(luaRes.status, 200);
        assert.match(luaRes.headers['content-disposition'] || '', /streampulse-borders\.lua/);
        assert.match(String(luaRes.body), /StreamPulse Border Filter/);
    });

    it('keeps border styles and animations synchronized with Custom Overlay Editor via shared catalog', () => {
        const catalog = require('../shared/border-catalog.cjs');
        assert.deepEqual(BORDER_STYLES, catalog.BORDER_STYLES);
        assert.deepEqual(ANIMATION_TYPES, catalog.BORDER_ANIM_TYPES);

        const stylesJs = fs.readFileSync(path.join(__dirname, '../public/js/overlay/styles.js'), 'utf8');
        assert.match(stylesJs, /border-catalog\.cjs/);

        const inspectorJs = fs.readFileSync(path.join(__dirname, '../public/js/editor/editor-inspector.js'), 'utf8');
        assert.match(inspectorJs, /BORDER_STYLE_GROUPS/);
        assert.match(inspectorJs, /BORDER_ANIMATION_GROUPS/);

        const studioJs = fs.readFileSync(path.join(__dirname, '../public/js/obs-borders/obs-borders-studio.js'), 'utf8');
        assert.match(studioJs, /window\.OverlayShared/);
        assert.match(studioJs, /BORDER_STYLE_GROUPS/);
        assert.match(studioJs, /BORDER_ANIMATION_GROUPS/);
    });

    it('supports Outside Auto-Padding, Auto-Scale, Background Fill Modes (Person, TV Static), and Standby Companion API', async () => {
        const catalog = require('../shared/border-catalog.cjs');
        const autoPad = catalog.computeAutoBorderPad({
            placement: 'outside',
            autoPad: true,
            extraPad: 6,
            seamOverlap: 1,
            inner: { enabled: true, style: 'solid', thickness: 12, gap: 0 },
            outer: { enabled: false, style: 'solid', thickness: 0, gap: 0 },
            glow: { enabled: true, inner: false, blur: 10 }
        });
        // (12 - 1) + ceil(10 * 1.9) = 11 + 19 = 30 + 6 extra + 2 safety = 38
        assert.equal(autoPad, 38);
        assert.equal(catalog.computeAutoBorderPad({ placement: 'inside', autoPad: true, inner: { enabled: true, thickness: 20 } }), 0);

        const saved = service.upsertProfile({
            id: 'standby-tv-static',
            name: 'Standby TV Static',
            placement: 'outside',
            autoPad: true,
            autoScale: true,
            extraPad: 4,
            inner: { enabled: true, style: 'film-sprocket', thickness: 14, color1: '#FFFFFFFF' },
            background: {
                mode: 'tv-static',
                standby: false,
                color1: '#101820FF',
                staticNoise: 85,
                staticScale: 2.5,
                staticSpeed: 20,
                staticColor: true,
                staticGlitch: 45
            }
        });
        assert.equal(saved.autoPad, true);
        assert.equal(saved.autoScale, true);
        assert.equal(saved.background.mode, 'tv-static');

        const manifest = service.syncResolvedManifest();
        const resolved = manifest.profiles.find(p => p.id === 'standby-tv-static');
        assert.equal(resolved.background.modeCode, 4);
        assert.equal(resolved.background.standby, false);
        assert.ok(resolved.pad >= 17);

        const toggleRes = await requestJson(port, 'GET', '/api/obs-borders/standby?profile=standby-tv-static&enabled=1');
        assert.equal(toggleRes.status, 200);
        assert.equal(toggleRes.body.standby, true);

        const lua = fs.readFileSync(service.getState().luaScriptPath, 'utf8');
        assert.match(lua, /evalBackgroundFill/);
        assert.match(lua, /bg_static_glitch/);
        assert.match(lua, /size_scale/);
        assert.match(lua, /scene_scales/);
        assert.doesNotMatch(lua, /tick_poll_accum/);
    });

    it('tracks OBS scene transform scales and avoids redundant revision bumps on unchanged discovery', () => {
        const discovery = {
            scenes: ['Live'],
            sources: ['Facecam'],
            byScene: {
                Live: [{ sourceName: 'Facecam', inputKind: 'macos-avcapture', sceneScale: 0.494, sceneItemEnabled: true }]
            }
        };
        const first = service.syncFromObsDiscovery(discovery);
        assert.equal(first.sceneScales['Live::Facecam'], 0.494);
        const revAfterFirst = service.getState().revision;

        const manifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
        assert.equal(manifest.sceneScales['Live::Facecam'], 0.494);

        // Repeat identical discovery -> must not bump revision
        service.syncFromObsDiscovery(discovery);
        assert.equal(service.getState().revision, revAfterFirst);
    });

    it('duplicates maximum-length IDs without replacing the original and uses distinct manifest revisions', () => {
        const id = 'b'.repeat(64);
        service.upsertProfile({ id, name: 'Original' });
        const first = service.duplicateProfile(id);
        const second = service.duplicateProfile(id);
        assert.notEqual(first.id, id);
        assert.notEqual(first.id, second.id);
        assert.equal(service.getState().profiles.find(p => p.id === id).name, 'Original');
        const now = Date.now;
        try {
            Date.now = () => 1;
            const a = service.syncResolvedManifest({ force: true });
            const b = service.syncResolvedManifest({ force: true });
            assert.ok(b.revision > a.revision);
        } finally { Date.now = now; }
    });

    it('reloads restored profile state and its manifest', () => {
        const statePath = path.join(tmpDir, 'obs-borders.json');
        const saved = fs.readFileSync(statePath, 'utf8');
        service.upsertProfile({ id: 'temporary-restore-test', name: 'Temporary' });
        fs.writeFileSync(statePath, saved);
        service.reload();
        assert.equal(service.getState().profiles.some(p => p.id === 'temporary-restore-test'), false);
        assert.equal(JSON.parse(fs.readFileSync(service.getState().manifestPath)).profiles.some(p => p.id === 'temporary-restore-test'), false);
    });

    it('updates an existing OBS filter without re-enabling it', async () => {
        const calls = [];
        const obsService = {
            getStatus: () => ({ connected: true }),
            callRequest: async (type, params) => {
                calls.push({ type, params });
                if (type === 'GetSourceFilterList') return { filters: [{ filterName: 'StreamPulse Border', filterKind: 'streampulse_border_filter', filterEnabled: false }] };
                return {};
            }
        };
        const route = createObsBordersRoutes({ obsBordersService: service, obsService, isLoopbackRequest: () => true });
        const mockServer = http.createServer(async (req, res) => {
            const url = new URL(req.url, 'http://localhost');
            if (!await route(req, res, url, url.pathname)) { res.writeHead(404); res.end(); }
        });
        await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
        try {
            const result = await requestJson(mockServer.address().port, 'GET', '/api/obs-borders/activate?profile=dual-gradient&target=Facecam');
            assert.equal(result.status, 200);
            await new Promise(resolve => setImmediate(resolve));
            assert.ok(calls.some(c => c.type === 'SetSourceFilterSettings'));
            assert.equal(calls.some(c => c.type === 'SetSourceFilterEnabled'), false);
        } finally {
            await new Promise(resolve => mockServer.close(resolve));
        }
    });

    it('organizes Border Designer into Hybrid Inspector tabs, collapsible advanced calibration, and preview quickbar', () => {
        const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'tools', 'obs-borders.html'), 'utf8');
        const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'obs-borders', 'obs-borders-studio.js'), 'utf8');
        for (const token of [
            'id="ob-inspector-tabs"', 'data-ob-inspector="geometry"', 'data-ob-inspector="layers"',
            'data-ob-inspector="fx"', 'data-ob-inspector="standby"', 'class="ob-adv-details"',
            'id="ob-btn-preview-pause"', 'id="ob-btn-preview-restart"', 'id="ob-dirty-pill"', 'id="ob-preview-sync-pill"'
        ]) {
            assert.ok(html.includes(token), `obs-borders.html missing ${token}`);
        }
        for (const fn of ['updateBorderDesignerVisibility', 'switchInspectorTab', 'updateDirtyIndicators']) {
            assert.ok(js.includes(fn), `obs-borders-studio.js missing ${fn}`);
        }
        for (const shToken of ['id="ob-shadow-enabled"', 'id="ob-shadow-mode"', 'id="ob-shadow-multiply"', 'id="ob-shadow-blur-wrap"']) {
            assert.ok(html.includes(shToken), `obs-borders.html missing ${shToken}`);
        }
    });

    it('computes borderless Drop Shadow padding, resolves all 4 shadow modes, and exports HLSL/Lua uniforms', () => {
        const catalog = require('../shared/border-catalog.cjs');
        assert.ok(Array.isArray(catalog.SHADOW_MODES) && catalog.SHADOW_MODES.length === 4);

        // Borderless Soft Drop expands evenly by offset + spread + blur * 1.65 + minSafeBleed
        const softPad = catalog.computeAutoBorderPad({
            placement: 'outside',
            autoPad: true,
            inner: { enabled: false },
            outer: { enabled: false },
            glow: { enabled: false },
            shadow: { enabled: true, mode: 'soft', offsetX: 10, offsetY: 14, blur: 20, spread: 0 }
        });
        assert.equal(softPad, 49);

        // Hard Offset expands tightly for crisp solid edge without blur bleed
        const hardPad = catalog.computeAutoBorderPad({
            placement: 'outside',
            autoPad: true,
            inner: { enabled: false },
            outer: { enabled: false },
            shadow: { enabled: true, mode: 'hard', offsetX: 12, offsetY: 16, blur: 30, spread: 4 }
        });
        assert.equal(hardPad, 24);

        // Inner Shadow needs 0 expansion when no outer border/glow is active
        const insetPad = catalog.computeAutoBorderPad({
            placement: 'outside',
            autoPad: true,
            inner: { enabled: false },
            outer: { enabled: false },
            shadow: { enabled: true, mode: 'inset', offsetX: 10, offsetY: 14, blur: 28, spread: 0 }
        });
        assert.equal(insetPad, 0);

        const resolved = service.upsertProfile({
            id: 'borderless-shadow-test',
            name: 'Borderless Shadow',
            inner: { enabled: false },
            outer: { enabled: false },
            shadow: { enabled: true, mode: 'inset', color: '#2563EBCC', offsetX: 8, offsetY: 12, blur: 32, spread: 2, multiply: true }
        });
        const res = resolveProfileForManifest(resolved);
        assert.equal(res.shadow.enabled, true);
        assert.equal(res.shadow.mode, 'inset');
        assert.equal(res.shadow.modeCode, 3);
        assert.equal(res.shadow.multiply, true);
        assert.equal(res.pad, 0);

        const luaText = fs.readFileSync(service.getState().luaScriptPath, 'utf8');
        for (const uName of ['shadow_enabled', 'shadow_mode', 'shadow_color', 'shadow_offset', 'shadow_blur', 'shadow_spread', 'shadow_multiply', 'evalSoftShadowAlpha']) {
            assert.ok(luaText.includes(uName), `streampulse-borders.lua missing ${uName}`);
        }
    });

    it('enforces sharp 0px corners, manifest scene scale lookup without Lua scene locks, and Inside placement notes/guards', () => {
        const luaText = fs.readFileSync(service.getState().luaScriptPath, 'utf8');
        for (const token of ['sdShapeBox', 'scene_scales', 'placement_code < 1.5']) {
            assert.ok(luaText.includes(token), `streampulse-borders.lua missing ${token}`);
        }
        assert.doesNotMatch(luaText, /obs\.obs_scene_enum_items\s*\(/, 'streampulse-borders.lua must never call obs_scene_enum_items()');
        assert.doesNotMatch(luaText, /obs\.signal_handler_(dis)?connect\s*\(/, 'streampulse-borders.lua must never connect C signal handlers');
        assert.ok(!luaText.includes('scene_scale > 4.0'), 'inverse scene scale cap should exceed 4.0');

        const htmlPath = path.join(__dirname, '..', 'public', 'tools', 'obs-borders.html');
        const htmlText = fs.readFileSync(htmlPath, 'utf8');
        assert.ok(htmlText.includes('id="ob-glow-inside-note"'), 'obs-borders.html missing #ob-glow-inside-note');
        assert.ok(htmlText.includes('id="ob-shadow-inside-note"'), 'obs-borders.html missing #ob-shadow-inside-note');

        const cssPath = path.join(__dirname, '..', 'public', 'css', 'obs-borders.css');
        const cssText = fs.readFileSync(cssPath, 'utf8');
        assert.ok(!/\.ob-preview-stage\s*\{[^}]*border-radius\s*:\s*[1-9]/.test(cssText), '.ob-preview-stage should not clip previews with non-zero border-radius');
    });

    it('compensates OBS scene item transforms with exact sub-pixel accuracy for outer-border and content pin modes', () => {
        const { computeCompensatedTransform } = require('../shared/obs-border-transform.cjs');

        // 1. Pin Outer Border Edge: Top-Left aligned, border thickness + shadow blur both increase
        const prevProf = {
            placement: 'outside', autoScale: false, baseWidth: 1920, baseHeight: 1080,
            seamOverlap: 0, pad: 30,
            inner: { enabled: true, thickness: 10, gap: 0 },
            outer: { enabled: false }
        };
        const nextProf = {
            placement: 'outside', autoScale: false, baseWidth: 1920, baseHeight: 1080,
            seamOverlap: 0, pad: 70,
            inner: { enabled: true, thickness: 20, gap: 0 },
            outer: { enabled: false }
        };
        // baseW = 1000, baseH = 500 -> sourceWidth = 1060, sourceHeight = 560
        const txTL = {
            positionX: 100, positionY: 80, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5,
            sourceWidth: 1060, sourceHeight: 560, boundsType: 'OBS_BOUNDS_NONE'
        };
        const resOuter = computeCompensatedTransform(txTL, prevProf, nextProf, { pinMode: 'outer-border' });
        assert.equal(resOuter.changed, true);
        // Verify outer border left edge stays at 100 + (30 - 10) = 120.000
        const newLeftEdge = resOuter.patch.positionX + (70 - 20) * resOuter.patch.scaleX;
        const newRightEdge = newLeftEdge + (1000 + 40) * resOuter.patch.scaleX;
        assert.ok(Math.abs(newLeftEdge - 120) < 0.01, `expected left edge 120, got ${newLeftEdge}`);
        assert.ok(Math.abs(newRightEdge - 1140) < 0.01, `expected right edge 1140, got ${newRightEdge}`);

        // 2. Pin Inner Content Box: Top-Left aligned shifts by -Δpad, scale stays unchanged
        const resContent = computeCompensatedTransform(txTL, prevProf, nextProf, { pinMode: 'content' });
        assert.equal(resContent.changed, true);
        assert.equal(resContent.patch.positionX, 60);
        assert.equal(resContent.patch.positionY, 40);
        assert.equal(resContent.patch.scaleX, undefined);

        // 3. Center aligned (alignment = 0): symmetric padding change needs zero position shift in content mode
        const txCenter = { ...txTL, alignment: 0 };
        const resCenter = computeCompensatedTransform(txCenter, prevProf, nextProf, { pinMode: 'content' });
        assert.equal(resCenter.patch.positionX, 100);
        assert.equal(resCenter.patch.positionY, 80);

        // 4. Bounding Box (OBS_BOUNDS_STRETCH): expands boundsWidth/boundsHeight so source never shrinks
        const txBounds = {
            positionX: 100, positionY: 80, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5,
            sourceWidth: 1060, sourceHeight: 560,
            boundsType: 'OBS_BOUNDS_STRETCH', boundsWidth: 530, boundsHeight: 280
        };
        const resBounds = computeCompensatedTransform(txBounds, prevProf, nextProf, { pinMode: 'content' });
        // effScale = 0.5, Δpad = +40 -> bounds grow by 2 * 40 * 0.5 = +40, pos shifts by -40 * 0.5 = -20
        assert.equal(resBounds.patch.boundsWidth, 570);
        assert.equal(resBounds.patch.boundsHeight, 320);
        assert.equal(resBounds.patch.positionX, 80);
        assert.equal(resBounds.patch.positionY, 60);

        // 5. 90-degree rotated source: local (-40, -40) rotates to (+40, -40)
        const txRot = { ...txTL, rotation: 90 };
        const resRot = computeCompensatedTransform(txRot, prevProf, nextProf, { pinMode: 'content' });
        assert.ok(Math.abs(resRot.patch.positionX - 140) < 0.01);
        assert.ok(Math.abs(resRot.patch.positionY - 40) < 0.01);

        // 6. OBS_BOUNDS_SCALE_OUTER (matching Facecam 871x571.5): bottom outer border edge stays exact
        const txScaleOuter = {
            positionX: 524.5, positionY: 277, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5,
            sourceWidth: 1340, sourceHeight: 780, // 1280x720 + 2*30
            boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: 871, boundsHeight: 571.5
        };
        const resSO = computeCompensatedTransform(txScaleOuter, prevProf, nextProf, { pinMode: 'outer-border' });
        const oldEffS = 571.5 / 780;
        const oldBottomBorder = 277 + 571.5 - (30 - 10) * oldEffS;
        const newEffS = resSO.patch.boundsHeight / (720 + 140);
        const newBottomBorder = resSO.patch.positionY + resSO.patch.boundsHeight - (70 - 20) * newEffS;
        assert.ok(Math.abs(newBottomBorder - oldBottomBorder) < 0.05, `expected bottom border ${oldBottomBorder}, got ${newBottomBorder}`);
    });

    it('persists transformLock settings and calls SetSceneItemTransform on OBS sync when enabled', async () => {
        const calls = [];
        let useBounds = false;
        const mockObs = {
            getStatus: () => ({ enabled: true, connected: true }),
            callRequest: async (type, data) => {
                calls.push({ type, data });
                if (type === 'GetSourceFilterList') {
                    return { filters: [{ filterName: 'StreamPulse Border', filterKind: 'streampulse_border_filter' }] };
                }
                if (type === 'GetSceneList') {
                    return { scenes: [{ sceneName: 'Main' }] };
                }
                if (type === 'GetSceneItemList') {
                    return { sceneItems: [{ sceneItemId: 7, sourceName: 'Facecam', isGroup: false }] };
                }
                if (type === 'GetSceneItemTransform') {
                    return {
                        sceneItemTransform: {
                            positionX: 100, positionY: 80, scaleX: 1, scaleY: 1, rotation: 0, alignment: 5,
                            sourceWidth: 1920, sourceHeight: 1080,
                            boundsType: useBounds ? 'OBS_BOUNDS_SCALE_INNER' : 'OBS_BOUNDS_NONE',
                            boundsWidth: 640, boundsHeight: 360
                        }
                    };
                }
                return {};
            }
        };
        const mockRoutes = createObsBordersRoutes({ obsBordersService: service, obsService: mockObs });
        const mockServer = http.createServer(async (req, res) => {
            const u = new URL(req.url, 'http://127.0.0.1');
            if (await mockRoutes(req, res, u, u.pathname)) return;
            res.writeHead(404); res.end();
        });
        await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
        try {
            const port = mockServer.address().port;
            // Enable Transform Lock
            const setRes = await requestJson(port, 'POST', '/api/obs-borders/settings', {
                transformLock: { enabled: true, mode: 'outer-border' }
            });
            assert.equal(setRes.status, 200);
            assert.equal(setRes.body.state.transformLock.enabled, true);
            assert.equal(setRes.body.state.transformLock.mode, 'outer-border');

            // Ensure Facecam is assigned to a profile and edit its shadow blur so padding increases
            service.syncFromObsDiscovery({ scenes: ['Main'], sources: ['Facecam'], byScene: { Main: [{ sourceName: 'Facecam' }] } });
            await requestJson(port, 'POST', '/api/obs-borders/assign', { sourceName: 'Facecam', profileId: 'dual-gradient' });
            calls.length = 0;

            const existing = service.getState().profiles.find(p => p.id === 'dual-gradient');
            const saveRes = await requestJson(port, 'POST', '/api/obs-borders/profile', {
                profile: { ...existing, shadow: { enabled: true, mode: 'soft', offsetX: 15, offsetY: 20, blur: 40, spread: 5 } }
            });
            assert.equal(saveRes.status, 200);
            const txCall = calls.find(c => c.type === 'SetSceneItemTransform');
            assert.ok(txCall, 'SetSceneItemTransform should be invoked when transformLock is enabled and padding changes');
            assert.equal(txCall.data.sceneName, 'Main');
            assert.equal(txCall.data.sceneItemId, 7);
            assert.ok(txCall.data.sceneItemTransform.positionX < 100, 'positionX shifts outward to compensate larger shadow pad');

            useBounds = true;
            const previousManifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
            calls.length = 0;
            const boundedSave = await requestJson(port, 'POST', '/api/obs-borders/profile', {
                profile: { ...saveRes.body.state.profiles.find(p => p.id === existing.id), autoScale: false }
            });
            assert.equal(boundedSave.status, 200);
            const boundedCall = calls.find(c => c.type === 'SetSceneItemTransform');
            assert.ok(boundedCall, 'switching a bounded placement to fixed pixels must compensate its transform');
            const nextManifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
            const previous = service.resolveManifestProfileForSource(previousManifest, 'Facecam', 'Main');
            const next = service.resolveManifestProfileForSource(nextManifest, 'Facecam', 'Main');
            const { sceneItemTransform } = await mockObs.callRequest('GetSceneItemTransform');
            const { computeCompensatedTransform } = require('../shared/obs-border-transform.cjs');
            const expected = computeCompensatedTransform(sceneItemTransform, previous, next, { txScale: 1 / 3 });
            const stale = computeCompensatedTransform(sceneItemTransform, previous, next, { txScale: 1 });
            assert.notDeepEqual(expected.patch, stale.patch, 'fixture must distinguish bounds scaling from stale discovery');
            assert.deepEqual(boundedCall.data.sceneItemTransform, expected.patch, 'live bounds must take precedence over cached scale=1');
        } finally {
            await new Promise(resolve => mockServer.close(resolve));
        }
    });

    it('supports Icon Border pinned corners, independent palettes, icon motion, auto-pad overhang, and safe Lua texture binding', () => {
        const catalog = require('../shared/border-catalog.cjs');
        const { computeOuterBorderReach } = require('../shared/obs-border-transform.cjs');

        // Icon-only Outside Auto-Padding accounts for icon size, offset, cornerScale, and bob motion
        const iconOnlyPad = catalog.computeAutoBorderPad({
            placement: 'outside',
            autoPad: true,
            inner: { enabled: false },
            outer: { enabled: false },
            glow: { enabled: false },
            shadow: { enabled: false },
            icons: {
                enabled: true,
                layout: 'corners-edges',
                size: 40,
                offset: 12,
                cornerScale: 1.5,
                motion: 'bob',
                motionAmount: 100
            }
        });
        assert.ok(iconOnlyPad >= 48, `expected icon-only autoPad >= 48, got ${iconOnlyPad}`);

        const reach = computeOuterBorderReach({
            placement: 'outside',
            inner: { enabled: false },
            outer: { enabled: false },
            icons: { enabled: true, layout: 'corners', size: 40, offset: 10, cornerScale: 1.5 }
        });
        assert.ok(reach >= 40, `expected outer reach >= 40 for corner icons, got ${reach}`);

        const saved = service.upsertProfile({
            id: 'pinned-corners-test',
            name: 'Pinned Corners Icon Test',
            placement: 'outside',
            autoPad: true,
            inner: { enabled: false },
            outer: { enabled: false },
            animation: {
                type: 'palette-flow',
                speed: 2.5,
                size: 40,
                direction: 'cw'
            },
            icons: {
                enabled: true,
                layout: 'corners-edges',
                size: 36,
                spacing: -8,
                offset: 6,
                cornerScale: 1.4,
                cornerOrient: 'outward',
                cornerRotation: 15,
                cornerMotion: 'staggered',
                cornerTuck: true,
                colorMode: 'custom-palette',
                gradientMode: 'per-icon-order',
                palette: 'custom',
                paletteColors: ['#FF0088FF', '#00E5FFFF', '#FFD700FF'],
                blendMode: 'normal',
                motion: 'wobble',
                motionSpeed: 2,
                motionAmount: 80,
                speed: 1.5,
                applyBorderAnim: false,
                items: [
                    { kind: 'icon', iconClass: 'fa-solid fa-crown', color: '#FFD700FF', role: 'corner' },
                    { kind: 'asset', assetUrl: '/uploads/star.png', assetName: 'star.png', color: '#FFFFFFFF', desaturate: true, contrast: 145, role: 'edge' }
                ]
            }
        });

        assert.equal(saved.icons.layout, 'corners-edges');
        assert.equal(saved.icons.colorMode, 'custom-palette');
        assert.equal(saved.icons.gradientMode, 'per-icon-order');
        assert.equal(saved.icons.cornerTuck, true);
        assert.equal(saved.icons.items[0].role, 'corner');
        assert.equal(saved.icons.items[1].role, 'edge');
        assert.equal(saved.icons.items[1].desaturate, true);
        assert.equal(saved.icons.items[1].contrast, 145);

        const resolved = resolveProfileForManifest(saved, {}, { atlasesDir: path.join(tmpDir, 'obs-borders', 'atlases') });
        assert.equal(resolved.animation.typeCode, 11); // palette-flow
        assert.equal(resolved.icons.layoutCode, 2); // corners-edges
        assert.deepEqual(resolved.icons.cornerSlots, [0, 0, 0, 0]);
        assert.equal(resolved.icons.edgeCount, 1);
        assert.equal(resolved.icons.edgeSlots0[0], 1);
        assert.equal(resolved.icons.cornerOrientCode, 1); // outward
        assert.equal(resolved.icons.cornerMotionCode, 1); // staggered
        assert.equal(resolved.icons.cornerTuck, 1);
        assert.equal(resolved.icons.colorModeCode, 2); // custom-palette
        assert.equal(resolved.icons.gradStepped, 2); // per-icon-order
        assert.equal(resolved.icons.motionCode, 1); // wobble
        assert.ok(resolved.pad >= 24, `expected manifest pad >= 24 for outside icons, got ${resolved.pad}`);

        const luaText = fs.readFileSync(service.getState().luaScriptPath, 'utf8');
        for (const token of [
            'dummy_tex',
            'ensure_icon_atlas',
            'parse_rgba_list',
            'icons_layout',
            'icons_corner_slots',
            'icons_edge_count',
            'icons_corner_tuck',
            'icons_grad_stepped'
        ]) {
            assert.ok(luaText.includes(token), `streampulse-borders.lua missing ${token}`);
        }
    });

    it('allows slow border animations up to 600s and spread repeats up to 64x', () => {
        const saved = service.upsertProfile({
            id: 'slow-wide-repeat',
            name: 'Slow Ambient High Repeat',
            inner: { enabled: true, paletteMode: 'palette', gradientSpread: 24 },
            outer: { enabled: true, paletteMode: 'palette', gradientSpread: 64 },
            glow: { enabled: true, paletteMode: 'palette', gradientSpread: 16 },
            icons: { enabled: true, gradientSpread: 32, motion: 'bob', motionSpeed: 90 },
            animation: { type: 'palette-flow', speed: 240 }
        });
        assert.equal(saved.animation.speed, 240);
        assert.equal(saved.inner.gradientSpread, 24);
        assert.equal(saved.outer.gradientSpread, 64);
        assert.equal(saved.glow.gradientSpread, 16);
        assert.equal(saved.icons.gradientSpread, 32);
        assert.equal(saved.icons.motionSpeed, 90);

        const clamped = service.upsertProfile({
            id: 'slow-wide-clamp',
            name: 'Clamp Check',
            inner: { enabled: true, gradientSpread: 200 },
            animation: { type: 'rotating', speed: 999 }
        });
        assert.equal(clamped.animation.speed, 600);
        assert.equal(clamped.inner.gradientSpread, 64);

        const resolved = resolveProfileForManifest(saved, {});
        assert.equal(resolved.animation.speed, 240);
        assert.equal(resolved.inner.gradSpread, 24);
        assert.equal(resolved.outer.gradSpread, 64);
        assert.equal(resolved.glow.gradSpread, 16);
        assert.equal(resolved.icons.gradSpread, 32);
        assert.equal(resolved.icons.motionSpeed, 90);
    });

    it('supports batch multi-source and multi-scene assignment via POST /api/obs-borders/activate', async () => {
        const res = await requestJson(port, 'POST', '/api/obs-borders/activate', {
            profileId: 'neon-rotator',
            sourceNames: ['Webcam', 'Gameplay'],
            sceneNames: ['Main', 'Just Chatting']
        });
        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'assigned');
        assert.equal(res.body.count, 4);
        assert.equal(res.body.state.assignments.Webcam.sceneOverrides.Main, 'neon-rotator');
        assert.equal(res.body.state.assignments.Webcam.sceneOverrides['Just Chatting'], 'neon-rotator');
        assert.equal(res.body.state.assignments.Gameplay.sceneOverrides.Main, 'neon-rotator');
        assert.equal(res.body.state.assignments.Gameplay.sceneOverrides['Just Chatting'], 'neon-rotator');
    });

    it('supports per-source standby video blocking and background fill changes via Companion API and Lua manifest', async () => {
        // 1. Per-source standby + TV Static mode override on Webcam only (does not alter profile)
        const sbRes = await requestJson(port, 'POST', '/api/obs-borders/standby', {
            sourceNames: ['Webcam', 'Guest Cam'],
            enabled: '1',
            mode: 'tv-static'
        });
        assert.equal(sbRes.status, 200);
        assert.equal(sbRes.body.status, 'source-standby-updated');
        assert.equal(sbRes.body.state.sourceBackgrounds.Webcam.standby, true);
        assert.equal(sbRes.body.state.sourceBackgrounds.Webcam.mode, 'tv-static');
        assert.equal(sbRes.body.state.sourceBackgrounds['Guest Cam'].standby, true);

        const manifest = JSON.parse(fs.readFileSync(service.getState().manifestPath, 'utf8'));
        assert.equal(manifest.sourceStandbyRules.Webcam, 1);
        assert.equal(manifest.sourceBgModeRules.Webcam, 4);

        // 2. Toggle Webcam standby off while keeping Guest Cam blocked
        const toggleRes = await requestJson(port, 'POST', '/api/obs-borders/standby', {
            sourceNames: ['Webcam'],
            enabled: 'toggle'
        });
        assert.equal(toggleRes.status, 200);
        assert.equal(toggleRes.body.state.sourceBackgrounds.Webcam.standby, false);
        assert.equal(toggleRes.body.state.sourceBackgrounds['Guest Cam'].standby, true);

        // 3. Change background mode per-profile and per-source via /api/obs-borders/background
        const activeId = service.getState().activeProfileId;
        const bgProfRes = await requestJson(port, 'POST', '/api/obs-borders/background', {
            profileId: activeId,
            mode: 'person',
            standby: '0'
        });
        assert.equal(bgProfRes.status, 200);
        assert.equal(bgProfRes.body.mode, 'person');
        assert.equal(bgProfRes.body.standby, false);

        const bgSrcRes = await requestJson(port, 'POST', '/api/obs-borders/background', {
            sourceNames: ['Webcam'],
            sceneNames: ['Main'],
            mode: 'gradient',
            standby: '1'
        });
        assert.equal(bgSrcRes.status, 200);
        assert.equal(bgSrcRes.body.state.sourceBackgrounds.Webcam.sceneOverrides.Main.mode, 'gradient');
        assert.equal(bgSrcRes.body.state.sourceBackgrounds.Webcam.sceneOverrides.Main.standby, true);

        const lua = fs.readFileSync(service.getState().luaScriptPath, 'utf8');
        assert.match(lua, /source_standby_rules/);
        assert.match(lua, /source_bg_mode_rules/);
        assert.doesNotMatch(lua, /filter_def\.filter_remove = function/);
        assert.match(lua, /pcall\(update_render_layout, data\)/);
        assert.doesNotMatch(lua, /obs\.obs_scene_enum_items\s*\(/);
        assert.match(lua, /is_standby_graphic/, 'standby graphics must be gated against mid-fade alpha bleed');
    });
});
