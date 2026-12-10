# Layer library (prototype)

A different way to make effects: instead of a model writing every parameter, it **picks layers from effects the team
already likes and puts them together**. Each layer keeps its own texture, material and shader from the source effect.

## Where the effects come from

The Particles Library app (ParticlePower) serves a read-only local API at `http://127.0.0.1:47900` (no key; the app must
be open and signed in to the cloud library). Nothing of an effect is copied into this repo: every effect, the DTO
schema and every texture is queried when needed (`src/layerlib/library.ts`). What this prototype saves is its own work:
pointers to layers (`psId` + the object's id in the prefab), measurements, tags, pictures and assembled recipes, under
`public/layerlib/` (git-ignored while this is a prototype).

| Route | What |
|---|---|
| `GET /v1/ps/<psId>/luna` | the whole effect (pp-luna bundle: objects, ParticleSystem DTOs, renderers, materials, shaders, GLSL programs, textures, patch) |
| `GET /v1/luna/schema` | field indices of the DTOs |
| `GET /v1/files/<oid>` | a texture |
| `GET /v1/ps?kind&repo&limit` · `POST /v1/search {query}` | catalogue rows with labels · natural-language search |
| `GET /v1/previews/<psId>.jpg\|.webp` | the library's preview |

The dev server proxies `/pp` to the API (`vite.config.ts`), so the viewer reads it live too. The API accepts only its
own host and no browser origin it was not told about: the proxy sends `Host: 127.0.0.1:47900` and drops `Origin`.

Favourites: the app keeps them in `~/Library/Application Support/ParticlePower/shelves.json` (`favorite: true`); the API
does not list them.

## Steps

```bash
npm run layerlib -- split [--ids a,b,c]          # default: the app's favourites; keeps tags/reviews, other effects stay
npm run layerlib -- shots --base http://localhost:5173
npm run layerlib -- tag
npm run layerlib -- assemble "ngọn lửa xanh dương kiểu cartoon, có khói"
npm run layerlib -- shots --assembled <name>
npm run layerlib -- refine <name> [--rounds 3] [--target 8]
npm run layerlib -- assemble "<request>" --rounds 3     # assemble, then refine
```

1. **split** (code): every ParticleSystem of each effect becomes a layer (`src/layerlib/layers.ts` `cutLayer`): its
   object with every parent's transform baked in, its renderer's materials with programs, shaders, textures and meshes,
   and its `patch.extra` line re-keyed to the layer. Each layer runs alone in the engine headless (seeded, `dt` 1/30 s)
   and is measured: bounds, live count, lifetime, speed, direction, colour, loop, peak time (`cards.json`).
   Layers that draw nothing in the source (renderer off, no material, grab-pass distortion) are kept but marked
   `drawable: false`.
2. **shots** (code): one still per drawable layer in the viewer (`layerlib.html?layer=<id>&t=<s>`), framed to its
   measured bounds.
3. **tag** (model + code): one call per source effect with every layer's measurements and picture, and the knowledge
   base: for each role (`src/layerlib/roles.ts` `ROLES`: the layer types of `knowledge/layer-types.md` plus `glow`,
   without `stream`, which is how a layer emits, not what it does) the "Use for" and "Principle" of its entries in
   `knowledge/layer-types.md` and the sustained-fire entries of `knowledge/sustained-fire.md`. Code first reads a role
   from the measurements by those entries' numbers (`roleHint`: still 1–2 quads → glow, small and fast → sparks, small
   and slower → embers, faint lasting alpha → smoke; sizes relative to F, the source's flame particle) and gives it to
   the model as `codeReads`. The model gives role and `evidence` (which measured numbers match which entry; when it
   differs from `codeReads`, what overrides it: texture, shader, picture), element, style, colours, shape, motion,
   keywords, a Vietnamese description and standalone strength. Cards keep `roleHint`, so a disagreement stays visible
   (the viewer marks it "code: …"). A layer identical to one already listed (an effect saved twice) is tagged once and
   copies the tags (`tagsFrom`).
4. **assemble** (model + code): the model reads the tagged layers and the request and answers layers with scale,
   offset and draw order; a second call (**tune**) gets, per picked layer, its role's knowledge entries and its numbers
   once scaled, checks the scales and tunes each layer's particle system where it is off for its role or the request
   (`src/layerlib/tune.ts`: × lifetime, speed, particle size, rate, opacity, tint; + gravity up; texture, material and
   shader stay). Code refuses values out of range, measures every tuned layer again in the same headless run as split
   (`split.ts` `measureTuned`) and writes `assembled/<name>.json` (pointers, placements and tunes). `layers.ts`
   `composeLayers` applies the tunes to copies of the DTOs when it builds the effect.

5. **refine** (model + code): a self-correcting loop. Each round the model sees the effect's two pictures, the recipe
   with where each layer draws once placed (metres) and the library; it scores the effect against the request (1–10),
   lists the flaws and answers a revised layer list (swap, add or drop layers; change scale, offset, draw order).
   Code saves it as `<name>-r<n>` (with `parent`, `round`, `changes`), takes its pictures, and the next round reviews
   those. It stops when the model says done, the score reaches `--target`, or the rounds run out; every reviewed
   recipe keeps its `review`. The score is the model judging its own work: a hint, not a measurement.

## In the preview page (Vibe)

The prompt panel of the preview page (`/?recipe=…`) only assembles (the modes where the model wrote a recipe were
removed): a request becomes a playground turn of kind `assemble` (`src/harness/playground.ts` `assembleTurn`) running
`assemble.ts` `pickLayers`, four model calls (about 1.5–2 minutes):

1. **Blueprint** (`expect.ts`): from the request and the knowledge's layer stacks (`fire.sustained-vs-explosion`,
   `fire.sustained-stack`, `fire.layer-stack`, `quality.style-consistency`), what a good effect of this kind needs:
   kind (sustained or one-shot), style, colours, height and slots (role, job, required or not). "ngọn lửa" alone
   still gets smoke, glow, flame and embers.
2. **Pick**: the reference, the library's source effect that matches the request and fills the most required slots,
   is the expectation; then library layers for every slot, the reference's first. Code adds a required slot the pick
   left empty when the reference has it, and keeps the reference's layers on one scale.
3. **Tune**: only what the request asks to differ from the reference, or a layer from another source that does not
   fit. Knowledge numbers serve as proportions between layers, never as targets for a reference layer; code holds a
   reference layer's lifetime, speed, size and rate within ×0.5–2.
4. **Compare** (`expect.ts`): code measures the result and the reference per role at the same scale (layers,
   particle size, speed, life, particles alive, height) and flags differences beyond ×1.5; with a dev server, both
   are pictured at the same moment (`layerlib.html?ps=` and `?file=`, under `public/layerlib/runs/vibe-*`). The model
   gets the pictures, the table and the flags, names each difference's cause (an asked-for difference is not a
   fault) and answers the revised layers; code applies them and measures again. A role of the blueprint that the
   reference lacks (smoke over a fire whose reference has none) is asked for: it is not flagged as extra, and if
   compare leaves its slot empty code puts back the layers it had (`assemble.ts keepThroughCompare`), as it does for
   a layer the user edited.

The chat shows the blueprint, the reference, the layers and tunes, each difference with its cause and fix, the final
table (reference | result) and what still differs. A follow-up keeps the blueprint, the reference and the tunes of
the layers it keeps. With "Nhớ lịch sử" on, the conversation's current assembled effect goes along, so "khói dày
hơn", "to gấp đôi" change it. The turn writes `turns/<nn>/assembled.json` and
`public/recipes/playground/<session>/t<nn>.json` (format `layerlib/assembled`: pointers, placements, blueprint and
comparison); the page plays the layers from the library in its own scene (`src/layerlib/play.ts`). The dev server
passes its address to the turn (`LAYERLIB_BASE`) for the pictures; without it the comparison uses numbers only.

### Editing one layer

The panel's layer card lists the effect's layers. **Sửa** opens that layer's own chat (a tab above the messages) and
the layer view: the whole effect on the left, the layer alone on the right, replayed together (`src/main.ts`,
`layer=<key>`). A request there is a `layer-edit` turn (`src/layerlib/edit-turn.ts`), about 2–6 minutes:

1. Code writes the layer as files in `turns/<nn>/layer/` (`edit.ts`): `layer.json` (the ParticleSystem by field name,
   `layer-doc.ts`, its renderer and patch settings), `material.json`, `shaders/<folder>/` (program.json, vertex and
   fragment GLSL), `textures/`, plus `context.md` (`edit-context.ts`: the whole effect, this layer's role, job,
   placement and numbers, every other layer's numbers; no knowledge base), `CONTRACT.md` (`edit-contract.md`), two
   pictures and two small shader templates.
2. The agent (Codex `workspace-write`, `model.ts callAgent`) changes those files as asked, may generate textures with
   its image tool, and runs `npm run layerlib -- edit-check <dir>` until it says OK.
3. Code reads the files back and checks them, measures the layer in the headless engine (`split.ts measurePack`),
   publishes the pack, writes the effect with only this layer changed (the others compared for equality) and pictures
   it, which compiles the shaders; an error goes back to the agent, at most twice.

The chat shows what changed, the files and the numbers before → after. **Trước / Sau** plays the effect before the
edit in both views; **Hoàn tác** (`layer-revert`) takes the layer back to the library layer with its tune; **Ẩn** takes
a layer out of the whole view. A later request for the whole effect keeps the edited layer unless it asks to replace it:
pick is told so, tune does not touch it, and if compare drops it code puts it back (with a note in the chat).

Viewer: `/layerlib.html` lists sources, layers (with tags) and assembled effects; `?ps=`, `?layer=`, `?assembled=`,
`?file=/recipes/playground/<s>/t<nn>.json` (a playground turn, edited layers included) and `&only=<key>`.
Opening a layer shows its role, the model's evidence and what code read from the numbers.

**Who sets roles.** The AI does. The tag step gives each layer a role from the knowledge, the numbers and the picture;
code reads a role from the numbers alone. Where the two disagree, the resolve step (`src/layerlib/resolve.ts`, run at
the end of `tag` or alone with `npm run layerlib -- resolve`) gives the AI both arguments, the picture and the
knowledge entries of both roles, has it compare the numbers with each entry and settle the role (`review.by: "ai"`,
with its reason in `review.note`). A person can still override on the page: "✓ Đúng" confirms, the role menu fixes,
↺ takes the fix back and the AI's role returns (`src/layerlib/review.ts`, `POST /layerlib-api/review`). A person's
role wins over every later `tag` or `resolve` run. `tags.role` always carries the settled role, so assemble and tune
use it. The filter on the page shows the layers the AI settled and those a person fixed.

## Known limits

- When assembling, a layer's look cannot change: tint only filters the particle colour (it darkens or takes colour out;
  an orange texture does not turn blue). A request for a colour the library lacks gets the closest layer; a layer edit
  can then recolour it, give it a new texture or a new shader.
- A layer edit cannot add a module the source layer lacks (a `null` module), sub emitters or meshes, and does not
  change the layer's scale or place in the effect (the effect-level chat does). Shaders are checked by rules in Node
  and compiled only when the pictures are taken: without the dev server (`LAYERLIB_BASE`) a broken shader is not caught
  until the page draws it.
- Tune scales start speed only: velocity and force over lifetime are not scaled. Gravity can be shifted only when the
  layer's gravity is a constant.
- `roleHint` is a rule over numbers and cannot see textures or shaders (a flame drawn by the shader on one still quad
  reads as glow); the model's role with its evidence is the one used.
- Sub emitters are not carried with a layer (none of the 13 favourites uses one); the card says so when it happens.
- Scale goes on the layer's object: right for scaling mode Hierarchy and Local (all 60 layers of the favourites), not
  for Shape.
- Screen distortion (grab pass) is not drawn by the engine, so those layers are not offered.
