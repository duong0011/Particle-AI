// Particles Library "pp-luna" bundle (the data its preview hands to Luna 7.2 + Luna Particle Patch, docs/local-api.md
// of ParticlePower) → IUnityParticleSystemData for Babylon's ThinParticleSystem.unityData. Reads the same DTO arrays
// Luna's Deserializers read (field indices from GET /v1/luna/schema) and the patch's extra settings (patch.extra),
// so Babylon simulates exactly what the library preview simulates. No Babylon import (runs in Node too).

const T = 'Luna.Unity.DTO.UnityEngine.';

/** Field reader for one DTO type: f('duration') → value. */
function reader(schema, type, dto) {
  const fields = schema.fields[T + type];
  if (!fields) throw new Error('pp-luna schema has no ' + type);
  return (name, width = 1) => {
    const i = fields[name];
    if (i === undefined) return undefined;
    return width === 1 ? dto[i] : dto.slice(i, i + width);
  };
}

// Luna's Keyframe: left constant = left mode 3 or tangent mode 7 / 71 / 103; right = right mode 3 or 97 / 101 / 103.
function animationCurve(flat) {
  if (!flat || !flat.length) return undefined;
  const keys = [];
  for (let i = 0; i + 6 < flat.length; i += 7) {
    const mode = flat[i + 4];
    keys.push({
      time: flat[i], value: flat[i + 1], inSlope: flat[i + 2], outSlope: flat[i + 3],
      leftConstant: flat[i + 5] === 3 || mode === 7 || mode === 71 || mode === 103,
      rightConstant: flat[i + 6] === 3 || mode === 97 || mode === 101 || mode === 103,
    });
  }
  return { keys, preWrapMode: 2, postWrapMode: 2 };
}

// A float the prefab saves as Infinity (Start Lifetime "Infinity": the particle never dies) reaches the bundle's JSON as
// null; as a number null is 0, and such a particle died on its first step (Lootbeam_Shock_Blue's ground swirl).
const finiteOr = (v) => (v === null ? Infinity : v);

/** MinMaxCurve DTO [mode, curveMin, curveMax, curveMultiplier, constantMin, constantMax]. Constant reads constantMax. */
export function minMaxCurve(schema, dto, fallback = 0) {
  if (!dto) return { mode: 0, scalar: fallback, minScalar: fallback };
  const f = reader(schema, 'ParticleSystemTypes.MinMaxCurve', dto);
  const mode = f('mode') | 0;
  const constant = mode === 0 || mode === 3;
  return {
    mode,
    scalar: finiteOr(constant ? f('constantMax') : f('curveMultiplier')),
    minScalar: finiteOr(f('constantMin')),
    curveMin: animationCurve(f('curveMin')),
    curveMax: animationCurve(f('curveMax')),
  };
}

function gradient(schema, dto) {
  if (!dto) return undefined;
  const f = reader(schema, 'ParticleSystemTypes.Gradient', dto);
  const ck = schema.fields[T + 'ParticleSystemTypes.Data.GradientColorKey'];
  const ak = schema.fields[T + 'ParticleSystemTypes.Data.GradientAlphaKey'];
  return {
    mode: f('mode') | 0,
    colorKeys: (f('colorKeys') || []).map((k) => ({ time: k[ck.time], color: k.slice(ck.color, ck.color + 3) })),
    alphaKeys: (f('alphaKeys') || []).map((k) => ({ time: k[ak.time], alpha: k[ak.alpha] })),
  };
}

/** MinMaxGradient DTO [mode, gradientMin, gradientMax, colorMin rgba, colorMax rgba]. */
export function minMaxGradient(schema, dto) {
  if (!dto) return { mode: 0, colorMin: [1, 1, 1, 1], colorMax: [1, 1, 1, 1] };
  const f = reader(schema, 'ParticleSystemTypes.MinMaxGradient', dto);
  return {
    mode: f('mode') | 0, colorMin: f('colorMin', 4), colorMax: f('colorMax', 4),
    gradientMin: gradient(schema, f('gradientMin')), gradientMax: gradient(schema, f('gradientMax')),
  };
}

/** patch.extra → { path: settings } (one "path\tJSON" line per system, LunaParticlePatchSync.ExtraJson). */
export function parseExtra(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const tab = line.indexOf('\t');
    if (tab <= 0) continue;
    try { out[line.slice(0, tab)] = JSON.parse(line.slice(tab + 1)); } catch { /* the patch skips a bad line too */ }
  }
  return out;
}

/** The patch matches a system to the longest extra entry that ends its own path. */
export function extraFor(extras, path) {
  const names = path.split('/');
  for (let n = names.length; n > 0; n--) {
    const key = names.slice(names.length - n).join('/');
    if (extras[key]) return extras[key];
  }
  return null;
}

// Curve wraps ("cw": [["VelocityModule.y.max", pre, post], …]): YAML module.field → where the curve sits in the data.
const CURVE_PATHS = {
  InitialModule: { module: 'main', fields: { startLifetime: 'startLifetime', startSpeed: 'startSpeed', startSize: 'startSize', startSizeY: 'startSizeY',
    startSizeZ: 'startSizeZ', startRotation: 'startRotation', startRotationX: 'startRotationX', startRotationY: 'startRotationY', gravityModifier: 'gravityModifier' } },
  EmissionModule: { module: 'emission', fields: { rateOverTime: 'rateOverTime', rateOverDistance: 'rateOverDistance' } },
  VelocityModule: { module: 'velocityOverLifetime', fields: { x: 'x', y: 'y', z: 'z', orbitalX: 'orbitalX', orbitalY: 'orbitalY', orbitalZ: 'orbitalZ',
    orbitalOffsetX: 'orbitalOffsetX', orbitalOffsetY: 'orbitalOffsetY', orbitalOffsetZ: 'orbitalOffsetZ', radial: 'radial', speedModifier: 'speedModifier' } },
  ForceModule: { module: 'forceOverLifetime', fields: { x: 'x', y: 'y', z: 'z' } },
  ClampVelocityModule: { module: 'limitVelocityOverLifetime', fields: { magnitude: 'limit', x: 'limitX', y: 'limitY', z: 'limitZ', drag: 'drag' } },
  SizeModule: { module: 'sizeOverLifetime', fields: { curve: 'x', y: 'y', z: 'z' } },
  RotationModule: { module: 'rotationOverLifetime', fields: { curve: 'z', x: 'x', y: 'y' } },
  SizeBySpeedModule: { module: 'sizeBySpeed', fields: { curve: 'x', y: 'y', z: 'z' } },
  RotationBySpeedModule: { module: 'rotationBySpeed', fields: { curve: 'z', x: 'x', y: 'y' } },
  NoiseModule: { module: 'noise', fields: { strength: 'strengthX', strengthY: 'strengthY', strengthZ: 'strengthZ', scrollSpeed: 'scrollSpeed',
    remap: 'remapX', remapY: 'remapY', remapZ: 'remapZ', positionAmount: 'positionAmount', rotationAmount: 'rotationAmount', sizeAmount: 'sizeAmount' } },
  InheritVelocityModule: { module: 'inheritVelocity', fields: { m_Curve: 'curve' } },
  UVModule: { module: 'textureSheetAnimation', fields: { frameOverTime: 'frameOverTime', startFrame: 'startFrame' } },
};

function applyCurveWraps(data, list) {
  for (const [where, pre, post] of list || []) {
    const [module, field, which] = String(where).split('.');
    const target = CURVE_PATHS[module];
    const name = target && target.fields[field];
    const curve = name && data[target.module][name];
    const animation = curve && (which === 'min' ? curve.curveMin : curve.curveMax);
    if (animation) { animation.preWrapMode = pre | 0; animation.postWrapMode = post | 0; }
  }
}

/**
 * One system. dto: particleSystem.dto; renderer: the bundle's renderer object; extra: this system's patch.extra entry;
 * subIndex(relativePath) → index of the sub system in the list handed to Babylon (or -1); mesh(key) → shape mesh.
 */
export function unityParticleDataFromLuna(schema, dto, renderer, extra, { subIndex = () => -1, mesh = () => undefined, shapeMesh = null } = {}) {
  const ps = reader(schema, 'Components.ParticleSystem', dto);
  const mod = (name, type) => { const d = ps(name); return d ? reader(schema, 'ParticleSystemModules.' + type, d) : () => undefined; };
  const C = (d, fallback) => minMaxCurve(schema, d, fallback);
  const G = (d) => minMaxGradient(schema, d);
  const m = mod('main', 'MainModule');
  const e = mod('emission', 'EmissionModule');
  const s = mod('shape', 'ShapeModule');
  const v = mod('velocityOverLifetime', 'VelocityOverLifetimeModule');
  const l = mod('limitVelocityOverLifetime', 'LimitVelocityOverLifetimeModule');
  const iv = mod('inheritVelocity', 'InheritVelocityModule');
  const fo = mod('forceOverLifetime', 'ForceOverLifetimeModule');
  const col = mod('colorOverLifetime', 'ColorOverLifetimeModule');
  const cbs = mod('colorBySpeed', 'ColorBySpeedModule');
  const so = mod('sizeOverLifetime', 'SizeOverLifetimeModule');
  const sbs = mod('sizeBySpeed', 'SizeBySpeedModule');
  const ro = mod('rotationOverLifetime', 'RotationOverLifetimeModule');
  const rbs = mod('rotationBySpeed', 'RotationBySpeedModule');
  const n = mod('noise', 'NoiseModule');
  const uv = mod('textureSheetAnimation', 'TextureSheetAnimationModule');
  const x = extra || {};
  const burstProbability = x.bp || [];
  const ring = x.rb || [0, 0, 1];
  const sheetTime = x.tm || [0, 30, 0, 1];
  const r = renderer || {};
  const data = {
    main: {
      duration: m('duration'), loop: !!m('loop'), prewarm: !!m('prewarm'),
      startDelay: C(m('startDelay')), startLifetime: C(m('startLifetime'), 5), startSpeed: C(m('startSpeed'), 5),
      startSize3D: !!m('startSize3D'), startSize: C(m('startSizeX'), 1), startSizeY: C(m('startSizeY'), 1), startSizeZ: C(m('startSizeZ'), 1),
      startRotation3D: !!m('startRotation3D'), startRotationX: C(m('startRotationX')), startRotationY: C(m('startRotationY')), startRotation: C(m('startRotationZ')),
      flipRotation: +x.fr || 0,
      startColor: G(m('startColor')), gravityModifier: C(m('gravityModifier')),
      gravitySource: x.g2 ? 1 : 0, gravity2D: x.g2 || undefined,
      simulationSpace: m('simulationSpace') | 0, simulationSpeed: m('simulationSpeed'), useUnscaledTime: !!m('useUnscaledTime'),
      scalingMode: m('scalingMode') | 0, playOnAwake: !!m('playOnAwake'), maxParticles: m('maxParticles') | 0,
      emitterVelocityMode: m('emitterVelocityMode') | 0,
      ringBufferMode: ring[0] | 0, ringBufferLoopRange: [ring[1] || 0, ring[2] === undefined ? 1 : ring[2]],
      randomSeed: ps('randomSeed') | 0, useAutoRandomSeed: !!ps('useAutoRandomSeed'),
    },
    emission: {
      enabled: !!e('enabled'), rateOverTime: C(e('rateOverTime')), rateOverDistance: C(e('rateOverDistance')),
      bursts: (e('bursts') || []).map((b, i) => {
        const f = reader(schema, 'ParticleSystemTypes.Burst', b);
        return { time: f('time'), count: C(f('count')), cycleCount: f('cycleCount') | 0, repeatInterval: f('repeatInterval'),
          probability: burstProbability[i] === undefined ? 1 : burstProbability[i] };
      }),
    },
    shape: {
      enabled: !!s('enabled'), shapeType: s('shapeType') | 0, radius: s('radius'), radiusThickness: s('radiusThickness'),
      radiusMode: s('radiusMode') | 0, radiusSpread: s('radiusSpread'), angle: s('angle'), length: s('length'),
      arc: s('arc'), arcMode: s('arcMode') | 0, arcSpread: s('arcSpread'), arcSpeed: C(s('arcSpeed'), 1), donutRadius: s('donutRadius'),
      boxThickness: s('boxThickness', 3), position: s('position', 3), rotation: s('rotation', 3), scale: s('scale', 3),
      alignToDirection: !!s('alignToDirection'), randomDirectionAmount: s('randomDirectionAmount'),
      sphericalDirectionAmount: s('sphericalDirectionAmount'), randomPositionAmount: s('randomPositionAmount'),
      meshShapeType: s('meshShapeType') | 0, meshNormalOffset: s('normalOffset') || 0,
      mesh: shapeMesh ? mesh(shapeMesh) : undefined,
    },
    velocityOverLifetime: {
      enabled: !!v('enabled'), x: C(v('x')), y: C(v('y')), z: C(v('z')),
      orbitalX: C(v('orbitalX')), orbitalY: C(v('orbitalY')), orbitalZ: C(v('orbitalZ')),
      orbitalOffsetX: C(v('orbitalOffsetX')), orbitalOffsetY: C(v('orbitalOffsetY')), orbitalOffsetZ: C(v('orbitalOffsetZ')),
      radial: C(v('radial')), speedModifier: C(v('speedModifier'), 1), space: v('space') | 0,
    },
    limitVelocityOverLifetime: {
      enabled: !!l('enabled'), separateAxes: !!l('separateAxes'), limit: C(l('limit'), 1),
      limitX: C(l('limitX'), 1), limitY: C(l('limitY'), 1), limitZ: C(l('limitZ'), 1), dampen: l('dampen'), drag: C(l('drag')),
      multiplyDragByParticleSize: !!l('multiplyDragByParticleSize'), multiplyDragByParticleVelocity: !!l('multiplyDragByParticleVelocity'),
      space: l('space') | 0,
    },
    inheritVelocity: { enabled: !!iv('enabled'), mode: iv('mode') | 0, curve: C(iv('curve')) },
    forceOverLifetime: { enabled: !!fo('enabled'), x: C(fo('x')), y: C(fo('y')), z: C(fo('z')), space: fo('space') | 0, randomized: !!fo('randomized') },
    colorOverLifetime: { enabled: !!col('enabled'), color: G(col('color')) },
    colorBySpeed: { enabled: !!cbs('enabled'), color: G(cbs('color')), range: cbs('range', 2) },
    sizeOverLifetime: { enabled: !!so('enabled'), separateAxes: !!so('separateAxes'), x: C(so('x'), 1), y: C(so('y'), 1), z: C(so('z'), 1) },
    sizeBySpeed: { enabled: !!sbs('enabled'), separateAxes: !!sbs('separateAxes'), x: C(sbs('x'), 1), y: C(sbs('y'), 1), z: C(sbs('z'), 1), range: sbs('range', 2) },
    rotationOverLifetime: { enabled: !!ro('enabled'), separateAxes: !!ro('separateAxes'), x: C(ro('x')), y: C(ro('y')), z: C(ro('z')) },
    rotationBySpeed: { enabled: !!rbs('enabled'), separateAxes: !!rbs('separateAxes'), x: C(rbs('x')), y: C(rbs('y')), z: C(rbs('z')), range: rbs('range', 2) },
    noise: {
      enabled: !!n('enabled'), separateAxes: !!n('separateAxes'),
      strengthX: C(n('strengthX'), 1), strengthY: C(n('strengthY'), 1), strengthZ: C(n('strengthZ'), 1),
      frequency: n('frequency'), damping: !!n('damping'), octaveCount: n('octaveCount') | 0, octaveMultiplier: n('octaveMultiplier'),
      octaveScale: n('octaveScale'), quality: n('quality') | 0, scrollSpeed: C(n('scrollSpeed')), remapEnabled: !!n('remapEnabled'),
      remapX: C(n('remapX'), 1), remapY: C(n('remapY'), 1), remapZ: C(n('remapZ'), 1),
      positionAmount: C(n('positionAmount'), 1), rotationAmount: C(n('rotationAmount')), sizeAmount: C(n('sizeAmount')),
    },
    textureSheetAnimation: {
      enabled: !!uv('enabled'), mode: uv('mode') | 0, timeMode: sheetTime[0] | 0, fps: sheetTime[1], speedRange: [sheetTime[2] || 0, sheetTime[3] || 1],
      numTilesX: Math.max(1, uv('numTilesX') | 0), numTilesY: Math.max(1, uv('numTilesY') | 0), animation: uv('animation') | 0,
      rowMode: uv('useRandomRow') ? 1 : 0, rowIndex: uv('rowIndex') | 0,
      frameOverTime: C(uv('frameOverTime')), startFrame: C(uv('startFrame')), cycleCount: uv('cycleCount'),
      flipU: uv('flipU') || 0, flipV: uv('flipV') || 0,
    },
    subEmitters: {
      enabled: !!(x.se && x.se.length),
      list: (x.se || []).map((entry) => ({ system: subIndex(entry[0]), type: entry[1] | 0, properties: entry[2] | 0, emitProbability: entry[3] === undefined ? 1 : entry[3] }))
        .filter((entry) => entry.system >= 0),
    },
    renderer: {
      enabled: r.enabled !== false, renderMode: r.renderMode | 0, lengthScale: r.lengthScale, velocityScale: r.velocityScale,
      cameraVelocityScale: r.cameraVelocityScale || 0, freeformStretching: !!r.freeformStretching, alignment: r.alignment | 0,
      sortMode: r.sortMode | 0, minParticleSize: r.minParticleSize || 0, maxParticleSize: r.maxParticleSize, pivot: r.pivot || [0, 0, 0], flip: r.flip || [0, 0, 0],
      // Renderer custom vertex streams (the patch's "vs"), read by the material shader through lps-streams.
      vertexStreams: Array.isArray(x.vs) ? x.vs : undefined,
    },
    // Custom Data module (the patch's "cd").
    customData: Array.isArray(x.cd) ? x.cd : undefined,
  };
  applyCurveWraps(data, x.cw);
  return data;
}

/**
 * Whole bundle → { roots, objects: [{ ...object, data? }] } with each system's data. extra paths resolve against the
 * object tree; sub emitter paths are relative to the system ("Child", "../Sibling", "Name[k]").
 */
export function lunaBundleSystems(bundle, schema) {
  const byId = new Map(bundle.objects.map((o) => [o.id, o]));
  const extras = parseExtra(bundle.patch && bundle.patch.extra);
  const systems = bundle.objects.filter((o) => o.particleSystem);
  const index = new Map(systems.map((o, i) => [o.id, i]));
  const childNamed = (o, name) => {
    const kids = (o.children || []).map((id) => byId.get(id)).filter(Boolean);
    const exact = kids.find((k) => k.name === name);
    if (exact) return exact;
    const m = /^(.*)\[(\d+)\]$/.exec(name);
    return m ? kids.filter((k) => k.name === m[1])[+m[2]] || null : null;
  };
  const at = (o, rel) => {
    for (const part of String(rel).split('/')) {
      if (!o) return null;
      if (part === '..') o = o.parent ? byId.get(o.parent) : null;
      else if (part && part !== '.') o = childNamed(o, part);
    }
    return o;
  };
  // freeform: "material|lengthScale|velocityScale" per stretched renderer with Freeform Stretching on.
  const freeform = String((bundle.patch && bundle.patch.freeform) || '').split('\n').filter(Boolean).map((line) => line.split('|'));
  const close = (a, b) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));
  return systems.map((o) => {
    const ps = o.particleSystem;
    const r = o.renderer ? { ...o.renderer } : null;
    if (r && r.renderMode === 1 && freeform.length) {
      const mat = bundle.materials[(r.materials || [])[0]];
      const name = mat ? mat.name : '';
      r.freeformStretching = freeform.some(([m, ls, vs]) => m === name && close(r.lengthScale, +ls) && close(r.velocityScale, +vs));
    }
    const data = unityParticleDataFromLuna(schema, ps.dto, r, extraFor(extras, ps.path), {
      subIndex: (rel) => { const t = at(o, rel); return t && index.has(t.id) ? index.get(t.id) : -1; },
      mesh: (key) => {
        // Unity-normalized geometry: vertices / normals as {x, y, z}, triangles as indices.
        const g = bundle.meshes && bundle.meshes[key];
        if (!g || !g.vertices || !g.vertices.length) return undefined;
        const flat = (list) => (list || []).flatMap((v) => (typeof v === 'number' ? [v] : Array.isArray(v) ? v : [v.x, v.y, v.z]));
        return { positions: flat(g.vertices), normals: flat(g.normals), indices: g.triangles || [] };
      },
      shapeMesh: ps.shapeMesh,
    });
    return { object: o, path: ps.path, data };
  });
}
