// A Particles Library PS (pp-luna bundle: the data the library preview hands to Luna 7.2 + Luna Particle Patch) built
// with Babylon's UnityParticleSystem: the same DTO and patch settings, simulated by Babylon itself. No fetch here: the
// bundle, its schema and where its textures are come from the caller (library-build.js for the review page, the
// babylon-unity-particles package's loadUnityEffect for a game).
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Quaternion, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { UnityParticleSystem } from '../unity/unityParticleSystem';
import { lunaBundleSystems } from './pp-luna-data.js';
import { PROJECT_GRAVITY, PREVIEW_LIGHTING } from './preview-settings.js';
import { UnityMaterials } from './unity-materials.js';

export class UnityEffect {
  constructor(scene) {
    this.scene = scene;
    this.systems = []; this.root = null; this.name = '';
    this.report = [];
    this.bundle = null;
  }

  /**
   * Builds the effect from a pp-luna bundle and the schema of its DTOs (GET /v1/luna/schema), then plays it as the library
   * preview does. textures: { textureUrl(t) → url of a bundle texture that is not embedded, builtinTextureUrl(name) →
   * Promise of the url of a Unity built-in texture (Default-Particle…) or null }.
   */
  async build(bundle, schema, textures) {
    this.bundle = bundle;
    this.name = bundle.name;
    this.root = new TransformNode('library:' + bundle.name, this.scene);
    const byId = new Map(bundle.objects.map((o) => [o.id, o]));
    const nodes = new Map();
    const activeIn = new Map();
    const depthFirst = new Map(); // object id → position in the hierarchy, depth first (Luna's scene order)
    const ancestors = new Map(); // object id → its ancestors' ids (root first)
    const rootOf = new Map();
    const make = (id, parent, activeAbove, above = []) => {
      const o = byId.get(id);
      if (!o) return;
      depthFirst.set(id, depthFirst.size);
      ancestors.set(id, above);
      rootOf.set(id, above.length ? above[0] : id);
      // The API sends every object on (active) and the prefab's own flag as activeInPrefab: play as the prefab is.
      const on = o.activeInPrefab ?? o.active;
      const n = new TransformNode(o.name, this.scene);
      n.parent = parent;
      n.position.set(...o.position);
      n.rotationQuaternion = new Quaternion(...o.rotation);
      n.scaling.set(...o.scale);
      nodes.set(id, n);
      activeIn.set(id, activeAbove && on);
      for (const c of o.children || []) make(c, n, activeAbove && on, [...above, id]);
    };
    for (const r of bundle.roots) make(r, this.root, true);
    this.root.computeWorldMatrix(true);
    for (const n of nodes.values()) n.computeWorldMatrix(true);

    const systems = lunaBundleSystems(bundle, schema);
    const order = new Map(bundle.objects.map((o, i) => [o.id, i]));
    // Status 'error': something the effect needs is missing or not supported, so it is not drawn as the library preview
    // draws it (or not at all). The API's "… not in the DB" warnings are such gaps.
    for (const w of bundle.warnings || []) this.report.push({ path: '(library)', features: [{ module: 'Library', status: /not in (the )?DB/i.test(w) ? 'error' : 'approx', note: w }] });
    const built = [];
    // One lighting for every system of the effect: the preview scene's.
    const lighting = {
      mainLightDirection: new Vector3(...PREVIEW_LIGHTING.mainLightDirection),
      mainLightColor: new Vector3(...PREVIEW_LIGHTING.mainLightColor),
      sphericalHarmonics: PREVIEW_LIGHTING.sphericalHarmonics.map((v) => new Vector4(...v)),
    };
    const mats = new UnityMaterials(bundle, this.scene, textures);
    this.materials = mats;
    for (const s of systems) {
      const o = s.object;
      const r = o.renderer || {};
      // Texture Sheet Animation in Sprites mode: the sprites' texture replaces the material's main texture.
      const sprites = o.particleSystem && o.particleSystem.sprites && o.particleSystem.sprites.texture ? o.particleSystem.sprites : null;
      const matKey = (r.materials || [])[0];
      const look = await mats.material(matKey, sprites);
      // Sprites mode: each sprite's rect (pixels, origin bottom left) as the preview's UV transform.
      const sheet = s.data.textureSheetAnimation;
      if (sprites && sheet.mode === 1 && look && look.mainSize) {
        const W = look.mainSize.width, H = look.mainSize.height;
        sheet.sprites = (sprites.rects || []).map((rc) => (rc ? [rc[2] / W, rc[3] / H, rc[0] / rc[2], rc[1] / rc[3]] : [1, 1, 0, 0]));
      }
      const features = [{ module: 'Main', status: 'native', note: 'Unity simulation in Babylon from the library\'s Luna data (pp-luna DTO + patch extra)' }];
      if (look) {
        const m = look.material;
        features.push(m.shader
          ? { module: 'Material', status: 'native', note: `${m.name}: ${m.shaderName} translated from its HLSL (DXC → SPIR-V → GLSL)` }
          : { module: 'Material', status: 'error', note: `${m.name}: ${m.shaderName || 'built-in'} has no translated shader — drawn as main texture × colour only` });
      }
      if (!activeIn.get(o.id)) features.unshift({ module: 'GameObject', status: 'native', note: 'Inactive in the prefab: played only when the effect shows nothing on its own (the preview card then switches everything on)' });
      const particleMesh = r.renderMode === 4 ? mats.mesh((r.meshes || [])[0]) : null;
      if (r.renderMode === 4 && !particleMesh) features.push({ module: 'Renderer', status: 'error', note: 'Mesh render mode without mesh geometry: not drawn' });
      this.report.push({ path: s.path, plan: { active: activeIn.get(o.id), subEmitterTarget: false, renderer: { enabled: r.enabled !== false, modeName: ['Billboard', 'Stretch', 'Horizontal', 'Vertical', 'Mesh', 'None'][r.renderMode | 0] }, shape: { enabled: s.data.shape.enabled, name: 'type ' + s.data.shape.shapeType }, space: ['local', 'world', 'custom'][s.data.main.simulationSpace] }, features });
      const ps = new UnityParticleSystem(s.path, Math.max(1, Math.min(s.data.main.maxParticles, 20000)), this.scene);
      ps.emitter = nodes.get(o.id);
      ps.data = s.data;
      if (look) ps.particleMaterial = look.material;
      ps.particleMesh = particleMesh;
      ps.sortingOrder = r.sortingOrder | 0;
      ps.drawOrder = depthFirst.get(o.id) ?? 0;
      ps.gravity.set(...PROJECT_GRAVITY);
      ps.lighting = lighting;
      // drawable: something to draw once its renderer is on; rendererOn: the prefab's renderer flag.
      const drawable = !!look && r.renderMode !== 5 && (r.renderMode !== 4 || !!particleMesh);
      const rendererOn = r.enabled !== false;
      ps.visible = drawable && rendererOn;
      // No material, or one the DB lacks: the library preview draws nothing for this renderer.
      if (!look) {
        features.push(matKey
          ? { module: 'Material', status: 'error', note: 'material missing or failed to build: not drawn (see (material))' }
          : { module: 'Material', status: 'dropped', note: 'no material on the renderer: not drawn (the library preview draws nothing either)' });
      }
      built.push({ path: s.path, ps, data: s.data, id: o.id, depth: depthFirst.get(o.id), ancestors: ancestors.get(o.id), root: rootOf.get(o.id),
        prefabActive: activeIn.get(o.id), active: activeIn.get(o.id), drawable, rendererOn, sortingOrder: r.sortingOrder | 0, order: order.get(o.id) });
    }
    for (const s of built) s.ps.subSystems = built.map((x) => x.ps);
    for (const w of new Set(mats.shaderReport)) this.report.push({ path: '(shader)', features: [{ module: 'Material', status: 'native', note: w }] });
    for (const w of new Set(mats.errors)) this.report.push({ path: '(material)', features: [{ module: 'Material', status: 'error', note: w }] });
    // Draw order: sorting order, then hierarchy.
    built.sort((a, b) => a.sortingOrder - b.sortingOrder || a.order - b.order);
    this.systems = built;
    this.woken = false;
    // The library's preview card (ParticlePower luna-host/tools/preview-render.mjs): played as the prefab is first;
    // when that shows nothing, LPSHost.activateForPreview switches every object and renderer on and plays every system.
    if (!this._showsSomething()) {
      this.woken = true;
      for (const s of built) { s.active = true; s.ps.visible = s.drawable; s.data.renderer.enabled = true; }
      this.report.push({ path: '(library)', features: [{ module: 'GameObject', status: 'native', note: 'Nothing shows as the prefab is (inactive objects, renderers off or Play On Awake off): every object and renderer switched on and every system played, as the library\'s preview card does' }] });
    }
    this.restart();
    return this;
  }

  // Luna host restart: each root's first active system plays with its children (Unity Play(true)), then every other
  // active system with Play On Awake. Woken (see load): every system plays.
  restart() {
    this.clear();
    if (this.woken) {
      for (const s of this.systems) s.ps.start();
      return;
    }
    const started = new Set();
    const byDepth = this.systems.filter((s) => s.active).sort((a, b) => a.depth - b.depth);
    for (const root of new Set(byDepth.map((s) => s.root))) {
      const first = byDepth.find((s) => s.root === root);
      for (const s of byDepth) if (s === first || s.ancestors.includes(first.id)) started.add(s);
    }
    for (const s of byDepth) if (s.data.main.playOnAwake) started.add(s);
    for (const s of started) s.ps.start();
  }

  // Whether playing as the prefab is draws any particle within the preview card's capture (about 2 s).
  _showsSomething() {
    this.restart();
    let seen = false;
    for (let f = 1; f <= 60 && !seen; f++) {
      for (const s of this.systems) s.ps.simulation.update(1 / 30, 4e7 + f);
      seen = this.systems.some((s) => s.ps.visible && s.ps.getActiveCount() > 0);
    }
    this.clear();
    return seen;
  }

  // Every system stopped and emptied: nothing drawn until restart().
  clear() {
    for (const s of this.systems) { s.ps.stop(); s.ps.reset(); }
  }

  // Unity Stop on every system: no new particles, the live ones finish (finished turns true once they have).
  stop() {
    for (const s of this.systems) s.ps.stop();
  }

  step(dt, animationRatio) {
    for (const s of this.systems) s.ps.updateSpeed = animationRatio > 0 ? dt / (animationRatio / 60) : 0;
  }

  positions() {
    const out = [];
    for (const s of this.systems) out.push(...s.ps.getWorldPositions());
    return out;
  }

  get alive() { return this.systems.reduce((a, s) => a + s.ps.getActiveCount(), 0); }
  get finished() { return this.systems.every((s) => !s.ps.isAlive()); }

  dispose() {
    for (const s of this.systems) s.ps.dispose(false);
    this.systems = [];
    if (this.materials) this.materials.dispose();
    if (this.root) this.root.dispose();
  }
}

