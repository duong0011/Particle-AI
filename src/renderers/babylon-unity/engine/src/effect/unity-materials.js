// The materials of a Particles Library PS (pp-luna bundle) for Babylon's UnityParticleSystem: textures loaded the way
// the library preview samples them, the material's shader variant as the API sends it (GLSL in `programs`), then
// UnityParticleMaterialFromUnity.
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { UnityParticleMaterialFromUnity } from '../unity/unityParticleMaterial';
import { UnityParticleShader } from '../unity/unityParticleShader';
// Unity's built-in meshes as the preview draws them: the library bundle names them ({ builtin: 'Plane' }) without
// geometry, and luna-host/mesh-assets.js builds them with Luna's GameObject.CreatePrimitive (captured by
// tools/luna-primitives.js). name → { positions, normals, uvs, indices }.
import LUNA_PRIMITIVES from './luna-primitives.json';

// Unity built-in materials the preview rebuilds: Mobile/Particles/Alpha Blended (the API's program for the material)
// with a built-in texture.
const BUILTIN_SHADER = 'Mobile/Particles/Alpha Blended';
const BUILTIN_MATERIAL_TEXTURE = { 10301: 'Default-Particle', 10308: 'Default-ParticleSystem', 10306: 'Default-Particle' };

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image ' + url.slice(0, 80)));
    img.src = url;
  });
}

// The importer's Alpha Source: 0 None → opaque, 2 From Gray Scale → mean of RGB, 1 → the image's own.
function importAlpha(img, usage) {
  if (usage === 1 || usage === undefined || usage === null) return img.src;
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) d[i + 3] = usage === 2 ? Math.round((d[i] + d[i + 1] + d[i + 2]) / 3) : 255;
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}


const pot = (n) => n > 0 && (n & (n - 1)) === 0;

// A Babylon texture sampled like the preview's: repeat, linear with the nearest mip level (LINEAR_MIPMAP_NEAREST); mip
// maps only when wanted and both sides are powers of two (the preview's NPOT rule); embedded textures keep their own
// wrap / filter and have none.
function makeTexture(scene, url, img, { mipmaps, wrapU = 0, wrapV = 0, filter = 1 }) {
  const mips = mipmaps && pot(img.width) && pot(img.height);
  const sampling = filter === 0 ? Texture.NEAREST_SAMPLINGMODE : mips ? Texture.LINEAR_LINEAR_MIPNEAREST : Texture.LINEAR_LINEAR;
  return new Promise((resolve) => {
    const tex = new Texture(url, scene, !mips, true, sampling, () => resolve(tex), () => resolve(null));
    tex.wrapU = wrapU === 0 ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = wrapV === 0 ? Texture.WRAP_ADDRESSMODE : Texture.CLAMP_ADDRESSMODE;
    // The preview has no anisotropic filtering (Babylon's default is 4).
    tex.anisotropicFilteringLevel = 1;
  });
}

/**
 * Builds the materials of one bundle. textures: { textureUrl(t) → url of a bundle texture that is not embedded (t.url is
 * the API's /v1/files/… path, or what an export rewrote it to), builtinTextureUrl(name) → Promise of the url of a Unity
 * built-in texture (Default-Particle…) or null }.
 */
export class UnityMaterials {
  constructor(bundle, scene, textures) {
    if (!textures || !textures.textureUrl || !textures.builtinTextureUrl) throw new Error('UnityMaterials: textures.textureUrl and textures.builtinTextureUrl are required');
    this.bundle = bundle;
    this.scene = scene;
    this.textureUrl = textures.textureUrl;
    this.builtinTextureUrl = textures.builtinTextureUrl;
    // What cannot be drawn as the library preview draws it (missing material / texture / mesh / shader source, a
    // failed translation, Shader Graph nodes not generated): the review page shows these as errors.
    this.errors = [];
    this.textures = [];
    this._textures = new Map();
    this._materials = new Map();
    this._shaders = new Map();
    // Programs used.
    this.shaderReport = [];
  }

  /**
   * The Babylon shader of a material: its program in the bundle (the shader variant its keywords pick, translated to
   * GLSL by the API). Null without one: the API says why in `warnings`.
   */
  shader(m) {
    const key = m.program;
    const program = key && this.bundle.programs && this.bundle.programs[key];
    if (!program) {
      const sh = m.shader && this.bundle.shaders && this.bundle.shaders[m.shader];
      this.errors.push(`${m.name}: no GLSL program for shader ${(sh && sh.name) || m.shader || '(none)'} (see the API warnings)`);
      return null;
    }
    if (!this._shaders.has(key)) {
      this._shaders.set(key, new UnityParticleShader(program));
      this.shaderReport.push(`${program.shaderName}${program.keywords.length ? ' [' + program.keywords.join(' ') + ']' : ''}: GLSL from the API (${program.source})`);
    }
    return this._shaders.get(key);
  }

  /** Babylon texture for a bundle texture key (cached), with its image size. */
  texture(key) {
    if (!key) return Promise.resolve(null);
    if (!this._textures.has(key)) {
      this._textures.set(key, (async () => {
        const t = this.bundle.textures[key];
        if (!t) { this.errors.push('texture not in bundle: ' + key); return null; }
        const imp = t.importer || {};
        let url, opts;
        if (t.builtin) {
          url = await this.builtinTextureUrl(t.builtin);
          if (!url) { this.errors.push('built-in texture not in the template: ' + t.builtin); return null; }
          opts = { mipmaps: true };
        } else if (t.url) {
          const embedded = t.url.startsWith('data:');
          url = embedded ? t.url : this.textureUrl(t);
          opts = embedded ? { mipmaps: false, wrapU: imp.wrapU ?? 0, wrapV: imp.wrapV ?? 0, filter: imp.filterMode ?? 1 } : { mipmaps: imp.mipmaps !== false };
        } else return null;
        const img = await loadImage(url);
        const src = t.builtin || (t.url && t.url.startsWith('data:')) ? url : importAlpha(img, imp.alphaUsage);
        const tex = await makeTexture(this.scene, src, img, opts);
        if (tex) this.textures.push(tex);
        return tex ? { texture: tex, width: img.width, height: img.height } : null;
      })().catch((e) => { this.errors.push(`texture ${key}: ${e.message}`); return null; }));
    }
    return this._textures.get(key);
  }

  /**
   * UnityParticleMaterial for a bundle material key, or null (no material: the preview draws nothing either).
   * sprites: the system's Texture Sheet Animation sprites; their texture replaces the main texture.
   * Resolves to { material, mainSize } (mainSize: the main texture's pixel size, for sprite rects).
   */
  material(key, sprites = null) {
    if (!key) return Promise.resolve(null);
    const id = key + (sprites && sprites.texture ? '|' + sprites.texture : '');
    if (!this._materials.has(id)) {
      this._materials.set(id, this._build(key, sprites && sprites.texture ? sprites : null).catch((e) => { this.errors.push(`material ${key}: ${e.message}`); return null; }));
    }
    return this._materials.get(id);
  }

  async _build(key, sprites) {
    const m = this.bundle.materials[key];
    if (!m) { this.errors.push('material not in bundle: ' + key); return null; }
    const spriteTex = sprites ? await this.texture(sprites.texture) : null;
    if (m.builtin) {
      const fileID = Number(String(key).split(':').pop());
      const name = BUILTIN_MATERIAL_TEXTURE[fileID];
      let main = spriteTex;
      if (!main && name) {
        const url = await this.builtinTextureUrl(name);
        const img = url && await loadImage(url);
        const tex = img && await makeTexture(this.scene, url, img, { mipmaps: true });
        if (tex) this.textures.push(tex);
        main = tex ? { texture: tex, width: img.width, height: img.height } : null;
      }
      const shader = this.shader(m);
      const material = UnityParticleMaterialFromUnity({ name: m.name, shaderName: BUILTIN_SHADER, floats: {}, colors: {},
        textures: { _MainTex: { texture: main && main.texture, st: [1, 1, 0, 0] } } }, shader);
      return { material, mainSize: main };
    }
    const textures = {};
    let mainSize = null;
    await Promise.all(Object.entries(m.textures || {}).map(async ([slot, t]) => {
      const loaded = t && t.texture ? await this.texture(t.texture) : null;
      textures[slot] = { texture: loaded && loaded.texture, st: (t && t.st) || [1, 1, 0, 0] };
    }));
    if (spriteTex) {
      // Sprites mode: the sprites' texture is the main texture (also as _BaseMap).
      textures._MainTex = { texture: spriteTex.texture, st: [1, 1, 0, 0] };
      if (textures._BaseMap) textures._BaseMap = { texture: spriteTex.texture, st: textures._BaseMap.st };
      mainSize = spriteTex;
    }
    // YAML infinities arrive as null.
    const colors = {};
    for (const [k, c] of Object.entries(m.colors || {})) colors[k] = c.map((v) => (v === null ? Infinity : v));
    const floats = {};
    for (const [k, v] of Object.entries(m.floats || {})) floats[k] = v === null ? Infinity : v;
    const shaderEntry = m.shader && this.bundle.shaders && this.bundle.shaders[m.shader];
    const shaderName = (shaderEntry && shaderEntry.name) || '';
    const shader = this.shader(m);
    const material = UnityParticleMaterialFromUnity({ name: m.name, shaderName, floats, colors, textures, renderQueue: m.renderQueue }, shader);
    return { material, mainSize };
  }

  /** Mesh for the Mesh render mode from the bundle's geometry (Unity-normalized), or the preview's copy of a built-in. */
  mesh(key) {
    const g = key && this.bundle.meshes && this.bundle.meshes[key];
    if (g && g.builtin) {
      const m = LUNA_PRIMITIVES[g.builtin];
      if (!m) this.errors.push('built-in mesh Luna has no primitive for: ' + g.builtin);
      return m ? { positions: m.positions, normals: m.normals, uvs: m.uvs, colors: null, indices: m.indices } : null;
    }
    if (!g || !g.vertices || !g.vertices.length) return null;
    const flat = (list) => (list || []).flatMap((v) => (typeof v === 'number' ? [v] : Array.isArray(v) ? v : [v.x, v.y, v.z, ...(v.w !== undefined ? [v.w] : [])]));
    const uv = g.uv || g.uvs || g.uv0;
    const colors = g.colors ? g.colors.flatMap((c) => (Array.isArray(c) ? c : [c.r, c.g, c.b, c.a])) : null;
    return { positions: flat(g.vertices), normals: g.normals ? flat(g.normals) : null,
      uvs: uv ? uv.flatMap((v) => (Array.isArray(v) ? v.slice(0, 2) : [v.x, v.y])) : null, colors, indices: g.triangles || [] };
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    this.textures = [];
  }
}
