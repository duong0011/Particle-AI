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
npm run layerlib -- assemble "blue cartoon-style flame, with smoke"
npm run layerlib -- shots --assembled <name>
npm run layerlib -- refine <name> [--rounds 3] [--target 8]
npm run layerlib -- assemble "<request>" --rounds 3     # assemble, then refine
npm run layerlib -- direction [--only a,b] [--role sparks] [--live [--write]]   # where each layer's particles travel
```

1. **split** (code): every ParticleSystem of each effect becomes a layer (`src/layerlib/layers.ts` `cutLayer`): its
   object with every parent's transform baked in (`bakedMatrices`: a system in Local scaling mode keeps only its own
   scale, as Unity ignores its parents' there), its renderer's materials with programs, shaders, textures and meshes,
   and its `patch.extra` line re-keyed to the layer. Each layer runs alone in the engine headless (seeded, `dt` 1/30 s)
   and is measured: bounds, live count, lifetime, speed, direction (world), colour, loop, peak time (`cards.json`).
   Bounds count each quad as the engine draws it: size times the system scale (a scaled parent), moved by the
   renderer's pivot (Blue Fire's flame sprite, pivot y 0.4, draws 0.42 m above its particle), by its render mode:
   a billboard is a square facing the camera, a horizontal billboard lies flat, a stretched particle is a streak
   (lengthScale × size + velocityScale × speed) behind it along its velocity, a mesh particle is the ellipsoid in its
   mesh's box, scaled by its 3D size and turned as the engine turns it. Particle size (meanSize) is the longest drawn
   side. Until 2026-12-11 every mode counted as a billboard: flat rings 8–37 m "tall", streaks counted by their width;
   re-pictured, 32 of the 36 changed layers now hold what their pictures show (the 4 others: radial sparks whose
   pictures, at the burst's peak, reach past the 5–95 % box, as before).
   Layers that draw nothing in the source (renderer off, no material, grab-pass distortion) are kept but marked
   `drawable: false`.
   **Direction (flow)** (code, `split.ts` `flowOf`): in the same run, each particle's net displacement (first to last
   world position, by birth id) gives `measure.flow`: `dir` (the direction they share), `coherence` (|Σ d̂| / N: 1 all one
   way, near 0 every way), the shares going `down` / `up` / `level` (d̂.y below −0.5, above 0.5, between), `travelM`
   (median |d|) and a `label`: `still` (travel under 0.2 × particle size, or 2 cm), `falls` / `rises` (60 % or more go
   down / up), `spreads` (coherence under 0.4), `sideways` (60 % level and coherence 0.6 or more), else `mixed`.
   `meanDirection` (the mean unit velocity) stays, but is not where a layer goes: a near-even burst read as its slight
   lean (c4e2cfe824cf firecurve: "down", flow: spreads). On the 2026-12-11 library (224 layers): flames, smoke and
   embers mostly rise, sparks spread, ice debris and confetti fall, the flamethrower goes sideways; most flame sprites,
   glows, flashes and shockwaves are still (their texture draws the motion). `direction --live --write` adds flow to
   cards measured before it, without a new split (which would drop `visible`).
2. **shots** (code): one still per drawable layer in the viewer (`layerlib.html?layer=<id>&t=<s>`), framed to its
   measured bounds.
   **visible** (code, `src/layerlib/visible.ts`): three stills per layer (a steady loop at 1.0, 1.9 and 2.8 s; a burst, a
   one-shot or a loop that repeats a burst (empty over a third of the time) at its peak and a third and two thirds of the way to when the peak's particles die, `visibleTimes`); the pixels clearly off the grey background
   (2 % cut at each end), mapped back to metres through the viewer's camera, is `card.visible`. Bounds count every quad whole; a
   soft halo shows about half of it. The pipeline judges sizes and places by the visible spans (`visibleMeasure`, laid
   on a tuned layer's bounds as fractions).
3. **tag** (model + code): one call per source effect with every layer's measurements and picture, and the knowledge
   base: for each role (`src/layerlib/roles.ts` `ROLES`: the layer types of `knowledge/layer-types.md` plus `glow`,
   without `stream`, which is how a layer emits, not what it does) the "Use for" and "Principle" of its entries in
   `knowledge/layer-types.md` and the sustained-fire entries of `knowledge/sustained-fire.md`. Code first reads a role
   from the measurements by those entries' numbers (`roleHint`: still 1–2 quads → glow, small and fast → sparks, small
   and slower → embers, faint lasting alpha → smoke; sizes relative to F, the source's flame particle) and gives it to
   the model as `codeReads`. The model gives role and `evidence` (which measured numbers match which entry; when it
   differs from `codeReads`, what overrides it: texture, shader, picture), element, style, colours, shape, motion,
   keywords, an English description and standalone strength. Cards keep `roleHint`, so a disagreement stays visible
   (the viewer marks it "code: …"). A layer identical to one already listed (an effect saved twice) is tagged once and
   copies the tags (`tagsFrom`).
4. **assemble** (model + code): the model reads the tagged layers and the request and answers layers with scale,
   offset and draw order; a second call (**tune**) gets, per picked layer, its role's knowledge entries and its numbers
   once scaled, checks the scales and tunes each layer's particle system where it is off for its role or the request
   (`src/layerlib/tune.ts`: × lifetime, speed, particle size, rate, opacity, tint; + gravity up; texture, material and
   shader stay). Code refuses values out of range, measures every tuned layer again in the same headless run as split
   (`split.ts` `measureTuned`, at the layer's scale: gravity does not grow with a layer, so a falling or rising
   layer's numbers × scale were up to 2–7× off, e.g. dirt clods at ×0.4) and writes `assembled/<name>.json` (pointers, placements and tunes). `layers.ts`
   `composeLayers` applies the tunes to copies of the DTOs when it builds the effect.
   **Direction.** The blueprint gives each slot a `direction` (down: rain, snow, leaves, landing debris; up: flames,
   smoke, rising embers; outward: a burst, a hit's sparks, a splash; sideways: wind-blown streaks; any). No step can
   turn a layer round (placement is scale, offset and draw order; tune's speed is never negative), so the pick keeps a
   layer that travels another way out of a slot (`expect.ts` `directionFits`): the slot's own role list holds only layers
   whose flow fits (whole when none does), every candidate shows its flow, and a "Direction" section lists the layers
   that travel each slot's way. A `still` layer fits any direction (it goes no wrong way). A pick that still goes against
   its slot is moved to generate (the missing step rebuilds it, and can turn its shape and set its gravity and
   velocity) while generate has room, else noted; after tune, compare gets a `direction:` flag for a layer whose flow at
   its scale and tune goes against its slot (a negative gravityUp can make rain rise).

5. **refine** (model + code): a self-correcting loop. Each round the model sees the effect's two pictures, the recipe
   with where each layer draws once placed (metres) and the library; it scores the effect against the request (1–10),
   lists the flaws and answers a revised layer list (swap, add or drop layers; change scale, offset, draw order).
   Code saves it as `<name>-r<n>` (with `parent`, `round`, `changes`), takes its pictures, and the next round reviews
   those. It stops when the model says done, the score reaches `--target`, or the rounds run out; every reviewed
   recipe keeps its `review`. The score is the model judging its own work: a hint, not a measurement.

## In the preview page (Vibe)

The prompt panel of the preview page (`/?recipe=…`) only assembles (the modes where the model wrote a recipe were
removed): a request becomes a playground turn of kind `assemble` (`src/harness/playground.ts` `assembleTurn`) running
`assemble.ts` `pickLayers`, four model calls (about 1.5–2 minutes; 5–8 when a layer must be built, step 5):

1. **Blueprint** (`expect.ts`): the model reads the request with the knowledge's layer stacks
   (`fire.sustained-vs-explosion`, `fire.sustained-stack`, `fire.layer-stack`, `quality.style-consistency`) into
   what the effect needs: kind (sustained or one-shot), style, look (silhouette, shape of the tongues, motion,
   density), colours, height and slots (role, job, the look its layer should have, required or not). "a flame" alone
   still gets smoke, glow, flame and embers.
2. **Pick**: no library effect is a template. The main flame is the library flame whose look best matches the
   blueprint's (silhouette, tongue shape and motion first, then style and kind); the flames are listed one per look
   (`expect.ts` `mainFlames`: colour variants of one effect, a pack's Blue/Red/Purple or the same prefab imported
   twice, are one look by `sameLook`). Every other slot takes the library layer (listed by role) whose shape, motion
   and size best match that slot's look, from any source; a layer of the main flame's source is one candidate among
   the others. Colour does not decide (recolour follows). Code keeps the main flame's source's layers on one scale.
3. **Tune**: fits the layers to each other and to the request: scale first (proportions from the knowledge: smoke
   2–3.5 F, glow about 1.1 F…), then only what the request or a slot's look asks that the layer does not do. Each
   layer was picked for its look, so code holds its lifetime, speed, size and rate within ×0.5–2. Layers of one source
   that play one role (a flame's tongues and the sprite behind them) share lifetime, speed, size, rate, gravityUp and
   recolour: the main flame layer's, or the group's first (`shareSourceTune`). A relay (one quad born as the last
   dies, each cycle: Blue Fire's BackgroundFire and Glow; `relaysCycle`) keeps lifetime and rate at ×1 whoever set them
   (`holdRelay`): ×0.5 rate and ×1.8 life left Blue Fire's BackgroundFire with nothing drawn 0.2 s every 2 s. After the
   last measure, a looping layer that never empties in its source but does once tuned is listed in problems
   (`loopGaps`, from the measure's `emptySec`). **Recolour**: the
   model names the colour each layer should show (`recolorTo`, a hex, from the blueprint's colours); code measures
   the colour the layer shows in its picture (`colour.ts`: texture, material and particle colour together) and works
   out a hue shift and saturation factor, which `tune.ts recolourFragment` applies at the end of a copy of the
   layer's fragment shader (HSV), so an orange texture turns pink. A grey layer has no hue and is tinted instead. The
   model never does hue arithmetic.
4. **Compare** (`expect.ts`): checks the result against the blueprint. Code measures it per role (layers, particle
   size in metres and in F, width in W, span in H from the flame's foot, speed, life, particles alive) and flags a
   required slot no layer serves, a layer no slot asks for (`slotFlags`) and a layer that swamps the flame or sits
   apart from it (`layoutFlags`, bands in `LAYOUT`: smoke over 1.6 W or 2.2 H, starting under 0.45 H or above 0.9 H;
   a glow off the flame's width or with its middle outside 0.1–0.5 H; embers starting outside −0.1–0.4 H or not rising
   past 1 H; set on 16 fires a Codex review scored). Code also places glow, smoke, embers and sparks that are off
   (`placeLayers`: glow's middle to 0.25 H at about 1 W, smoke from 0.7 H within 1.3 W and 1.5 H, embers from the
   foot), after tune and after each compare: on those 16 fires the compare model left 9 with layout flags. A one-shot
   whose flame is drawn all round its source (`blastCentre`: the source at 0.3–0.75 H, an explosion or a nova) has no
   foot: its bottom edge is the ball's. Its layers are judged and placed on that centre instead (`BLAST`: glow's middle
   within 0.15 H of it, smoke and rising sparks or embers starting there, a burst of sparks with its source on it),
   and the tune and compare prompts say so (`placeWords`). On s-20261211-041933-5d1c the foot rule had moved rising
   sparks 1.9 m down to the ball's bottom edge. After compare, with a dev
   server, code pictures the result and measures its white share (`src/layerlib/light.ts`: lit pixels near white;
   over 10 % matched 7 of the 8 cores a Codex review called blown out): while over, unless the request asks for white,
   it dims the additive glow, then dims the core a little and tints it toward the flame's colour (a recolour cannot
   colour a texture's white-hot centre; a tint can), up to three steps, each pictured again. (Tried and
   dropped: keeping Blue Fire's own glow for its split core; a Codex review of 6 pairs found it split 6 of 6 still,
   its glow a separate low patch, scores 6.5 → 5.7.) With a
   dev server the result is pictured (`layerlib.html?file=`, under `public/layerlib/runs/vibe-*`). The model gets the
   picture, the numbers and the flags (every code flag is a fault to fix), names each fault against the blueprint
   (look, each slot's look, proportions, place, colour, one style) with its cause and fix, and answers the revised
   layers, with scale, `offsetY` (a vertical move, which tune also gives) and tune; code applies them and measures
   again, and runs a second compare while code still flags the result. Its `colorShown` is each layer's colour after
   its recolour; a `recolorTo` that copies the library colour back onto a recoloured layer, or is no colour at all, keeps the colour the layer has. If compare leaves a slot of the blueprint empty, code
   puts back the layers it had (`assemble.ts keepThroughCompare`), as it does for a layer the user edited.
5. **Missing** (`src/layerlib/missing.ts`): a slot no library layer can draw, by its shape (petals, leaves,
   raindrops…) or its motion, is built by the AI. Pick still takes, for that slot, the layer that emits and moves most
   like it, and lists it in `generate` (slot, the frame's layerId, the look to build, why; at most 2, `MAX_GENERATE`;
   a colour is never a reason, recolour does that). After the first compare, the layer-edit agent (`editLayer` with
   `generatedFor`, contract section "Building a new layer") rebuilds each frame, side by side, into the layer its slot
   needs: a texture made with its image tool, a material and shader if the look needs them, and every particle
   setting, measured with `edit-check`. The layer then carries the pack as `edit` (`generatedFor`: the slot): tune
   leaves it, compare keeps it and judges the others against it in a second round. An agent that still fails after
   its fix rounds leaves the stand-in, with a problem in the chat. Outside the playground (refine, CLI assemble) the
   stand-in stays and a problem says which slots lacked a layer. A blueprint without an energy-core slot (an effect
   that is no fire) has no main flame to pick, and every source's layers are candidates, not only a flame's.

The chat shows the result, what still needs changing and the problems code found; the saved recipe keeps the
blueprint, the layers and tunes, each fault with its cause and fix, and the numbers per role before and after. A
follow-up keeps the blueprint and the tunes of the layers it keeps. With "Remember history" on, the conversation's
current assembled effect goes along, so "thicker smoke", "twice as big" change it. The turn writes `turns/<nn>/assembled.json` and
`public/recipes/playground/<session>/t<nn>.json` (format `layerlib/assembled`: pointers, placements, blueprint and
comparison); the page plays the layers from the library in its own scene (`src/layerlib/play.ts`). The dev server
passes its address to the turn (`LAYERLIB_BASE`) for the pictures; without it the comparison uses numbers only.

### Editing one layer

The panel's layer card lists the effect's layers. **Edit** opens that layer's own chat (a tab above the messages) and
the layer view: the whole effect on the left, the layer alone on the right, replayed together (`src/main.ts`,
`layer=<key>`). A request there is a `layer-edit` turn (`src/layerlib/edit-turn.ts`), about 2–6 minutes:

1. Code writes the layer as files in `turns/<nn>/layer/` (`edit.ts`): `layer.json` (the ParticleSystem by field name,
   `layer-doc.ts`, its renderer and patch settings), `material.json`, `shaders/<folder>/` (program.json, vertex and
   fragment GLSL), `textures/`, plus `context.md` (`edit-context.ts`: the whole effect, this layer's role, job,
   placement and numbers, every other layer's numbers; no knowledge base), `CONTRACT.md` (`edit-contract.md`), two
   pictures and two small shader templates.
2. The agent (Codex `workspace-write`, `model.ts callAgent`) changes those files as asked, may generate textures with
   its image tool, and runs `npm run layerlib -- edit-check <dir>` until it says OK. The check is also its measuring
   tool: once the files are valid it runs the layer headless and prints particle size, speed, lifetime, alive count,
   height, width and particle colour before → after, as the effect draws it (placement scale applied), so the agent
   can verify "slower", "bigger" or "denser" before it finishes.
3. Code reads the files back and checks them, measures the layer in the headless engine (`split.ts measurePack`),
   publishes the pack, writes the effect with only this layer changed (the others compared for equality) and pictures
   it, which compiles the shaders; an error goes back to the agent, at most twice.

The chat shows what changed, the files and the numbers before → after. **Before / After** plays the effect before the
edit in both views; **Undo** (`layer-revert`) takes the layer back to the library layer with its tune; **Hide** takes
a layer out of the whole view. **+ Add layer** (`layer-add`, code only, `edit-turn.ts addLayer`) opens a picker of
the library's drawable, tagged layers (search, role, optional scale) and adds the one picked after the others, at its
source position: scale as typed, else that of a layer from the same source, else the effect's median; draw order by
role (smoke −2, glow −1, sparks/embers/glints 1). The turn goes to the new layer's chat, so Before / After shows the
effect with and without it, and Edit works on it like any other layer. **Remove** (`layer-remove`, code only,
`edit-turn.ts removeLayer`) takes a layer out (an effect keeps at least one); the layers left keep their keys (a
repeated layer's key is written down so it does not shift), and the turn stays in the effect's chat, where Before / After
shows the effect with and without the layer. A later request for the whole effect keeps the edited layer unless it asks to replace it:
pick is told so, tune does not touch it, and if compare drops it code puts it back (with a note in the chat).

### References (pictures, video)

A request in either chat can carry up to 6 references: 📎, paste (Cmd+V) or drop on the composer. The page shrinks a
picture (at most 1600 px, PNG or JPEG) and samples a video into 2–8 frames spread over its length (at most 1024 px);
the video itself is not uploaded, so a format the browser cannot play cannot be used. On send they are stored in
`evals/playground/<session>/refs/<ref>/` (`meta.json`, `fNN.png|jpg`) and the turn takes their ids (`refs`).

- Whole effect (`assemble`): first a model with pictures (`src/layerlib/reference.ts`, run.ts SETTINGS, about 20 s)
  reads them as a VFX artist would: effect, kind, style, colours with hex, shape, motion and timing, parts by role,
  what to leave out. That reading goes with the request to blueprint, pick, tune and compare, and with later
  follow-ups (`turn.refNote`); the chat shows its English summary. Colour still comes from the library layers
  (pick chooses layers whose colours match; only an edit recolours).
- One layer (`layer-edit`): the agent gets the reference pictures after the two pictures of the effect, with a line per
  picture (still, or a video frame and its time), and is told to match the part the request is about.

A request with references and no words becomes "Make an effect like the attached reference." (or the layer's version).

Viewer: `/layerlib.html` lists sources, layers (with tags) and assembled effects; `?ps=`, `?layer=`, `?assembled=`,
`?file=/recipes/playground/<s>/t<nn>.json` (a playground turn, edited layers included) and `&only=<key>`.
Opening a layer shows its role, the model's evidence and what code read from the numbers.

**Who sets roles.** The AI does. The tag step gives each layer a role from the knowledge, the numbers and the picture;
code reads a role from the numbers alone. Where the two disagree, the resolve step (`src/layerlib/resolve.ts`, run at
the end of `tag` or alone with `npm run layerlib -- resolve`) gives the AI both arguments, the picture and the
knowledge entries of both roles, has it compare the numbers with each entry and settle the role (`review.by: "ai"`,
with its reason in `review.note`). A person can still override on the page: "✓ Correct" confirms, the role menu fixes,
↺ takes the fix back and the AI's role returns (`src/layerlib/review.ts`, `POST /layerlib-api/review`). A person's
role wins over every later `tag` or `resolve` run. `tags.role` always carries the settled role, so assemble and tune
use it. The filter on the page shows the layers the AI settled and those a person fixed.

## Known limits

- The missing step builds a layer from a frame of the library: every module exists on each library layer (checked
  2026-12-11 on 207 layers), but sub emitters and meshes cannot be added. A built layer is new work of the AI, not
  measured against a reference: its look is judged by compare's picture only.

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
