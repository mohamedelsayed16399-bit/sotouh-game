# NOTES — geometry budget (r313 → r315)

One frame of this game, measured at the phone viewport (360×740, internal 443×986, texture on):

| | r313 | r315 |
|---|---|---|
| vertices submitted | 204,186 | **133,698** |
| triangles | 68,062 | **44,566** |
| draw calls | 4 | **4** |

−34.5% of the vertices and nothing visible lost. Every removal below was measured with a
before/after capture from the same camera, not eyeballed.

## What the frame actually cost (r313, 193,032 static vertices)

Counted by instrumenting the builders, not estimated:

- boxes (blocks, copings, parapets, roof clutter): 76,212 — **39%**
- windows: 54,996 — **28%**
- cylinders (tanks, drums, coops, minarets): 37,200 — **19%**
- the rest: platform surfaces, facades, plates.

Windows were not the majority. Anyone attacking this again should start from the boxes.

## What was removed, and why it cannot be seen

Each item was built as a single-change variant against r313 and diffed pixel by pixel at
360 px with the atlas texture live.

1. **Neighbour windows on the far side of a building** — the far face sits behind the block's
   own wall, so it is occluded from every camera the game has. Only the track-facing face is
   emitted now.
2. **The second winding of every window quad** — a pair of opposite windings can never both be
   front-facing; one of each pair was pure vertex cost. The winding that was actually being
   rasterised is the one kept.
3. **The window lintel band on neighbour facades** — a 0.12 m strip at 10–30 m lands inside the
   window's own pixels at 360 px. Removing it is 0 px.
4. **The bottom face of every box** — 2,124 boxes, each sitting on a roof, the ground, or another
   box. Removing all of them is 0 px, including a camera placed below roof level looking up.
5. **The duplicate winding on both cylinder caps** — same argument as (2). 0 px each.
6. **The duplicate side winding on cylinders** — two exactly coincident faces are a depth tie,
   which is a surface whose shading flips as the camera moves. One outward face now. This is the
   only change that alters the picture: 2,145 px (0.2% of the frame), all of it barrel shading.
7. **The city-block balcony band duplicate winding** — 0 px.

## Measured in isolation (against r313)

- windows (faces + windings + city fronts): −37,914
- box bottom faces: −12,006
- cylinder side duplicate: −9,600
- cylinder cap duplicates: −4,800 each
- window lintels: −2,898
- city balcony band: −372

They do not add up exactly to the final total because each was measured in its own build.

## Do not "fix" these

- **City-block side windows on the left half of the track are culled** by their winding: they are
  emitted and never rasterised. That is the current look. Correcting the winding makes windows
  appear where there were none.
- The **player's shadow banding** (concentric bands) was fixed in r316 — see "The shadow that drew
  no pixels" below. Do not put it back on the list.

## How to measure again

`?perf=1`, or **three taps on the build stamp** (bottom-left) — the panel reports the last complete
frame: draw calls, k-vertices, k-triangles, ms, canvas size. fps is deliberately absent: a software
rasteriser draws this world at 2 fps and says nothing about a phone.

To reproduce the pixel proof: serve the folder over http (the atlas texture must load, `TEX.on`
true), fixed seed, `P.z = -dist`, `buildStatic()`, freeze the clock (`PAUSED`), hide the HUD, fix
the camera, capture, and diff. Zero difference is achievable and was achieved for r313 → r314 at
dist 100 / 300 / 600 and in fall, close and under-roof cameras.


# r316 · ساعة ذهبية (the rooftop golden hour)

Unpushed when this was written: the frames go to the client first, and nothing ships until they
have been looked at.

## The shadow that drew no pixels

Asked: *why does the single fan reach no pixels?* It was three separate faults, and only the first
one was the shape of the gradient.

1. **The fan was built in the camera's basis.** `disc()` constructs its vertices from `camRight` and
   `camUp`, which makes a **vertical** plate. A vertical plate at the player's feet, seen by a camera
   that looks down the track, is edge-on: it has no area on screen. Zero pixels, whatever the alpha
   is. That is the whole of the first failure.
2. **The hand-written replacement was wound the wrong way.** `gl.enable(CULL_FACE)` with
   `cullFace(BACK)` is on for this batch, so a fan whose triangles run the other way is discarded
   before it is rasterised. `gdisc` winds (centre, p1, p2) and renders; the replacement wound
   (centre, p2, p1) and could not.
3. **`addTri` takes one alpha for all three vertices.** A soft rim is not possible through it, which
   is why the earlier attempts stacked six discs: six hard rims read as six bands. The per-vertex
   alpha is what removes the banding, and it needs its own vertex writer.

`gfan(cx,cy,cz,rx,rz,col,aIn,seg,ang)` is that writer: horizontal in world x/z, wound like `gdisc`,
alpha `aIn` at the centre and 0 at the rim. Proof that it rasterises: paint it `[255,0,0]` at 0.95
and it is an unmistakable red ellipse on the roof (that frame was the diagnostic, not the fix).

**Length is the part that grounds him.** With the sun at 21 deg, a 1.8 m runner throws a 5 m
shadow, not a 0.3 m blob. The shadow is now a fan `slen` long along the shadow axis, `slen` computed
from `LIGHT`'s own elevation, and clipped to the roof he is standing on so it can never hang over a
gap. A second short fan at the feet keeps the contact.

**The sun in the sky and the shadows now agree.** `SH_AZ` was a hand-written `PI*0.86`, 180 deg from
the light vector: prop shadows fell toward the sun drawn in the sky. `SH_AZ` is now derived from
`LIGHT`, and theme 5 draws its sun on the side the light comes from (`sunX` 0.30, not 0.72).

## ساعة ذهبية

`THEMES[5]` was `ضهر` — midday. `W.themeIdx` starts at 5, which is why the game opened on a blue
sky even after the other themes were warm. Theme 5 is now `ساعة ذهبية`: `skyTop` [26,36,88],
`skyHor` [255,170,96], `sunCol` [255,148,64], `sunX` 0.30, `sunY` 0.60, `fogCol` [230,176,134],
`fogS` 120, `fogE` 300, warmer floor and wall palettes, `winLit:1`.

- `LIGHT` is `[-0.80,0.34,0.42]`: 21 deg of elevation instead of 33.
- **Shading:** `f = 0.58 + 0.66*lit + 0.10*max(-d,0)`, and the channels are weighted
  `r*(0.86+0.42*lit)`, `g*(0.90+0.20*lit)`, `b*(1.06-0.42*lit)`. Sunlit faces warm toward amber,
  shaded faces cool toward blue. At `lit = 0.34` (a roof) that is r 1.00 / b 0.92 — the roof reads
  golden rather than merely dim. Dropping `LIGHT[1]` alone made every roof 17% darker and muddy;
  the warm channel weight is what fixed it.
- **Lit windows:** the six window sites were gated on `th.stars`, so only night themes had lit
  windows. They now take `(th.stars||th.winLit)`: a third lit at golden hour, all of them at night,
  none by day.

## The bare roof was a rule, not a budget

`pushClutter` rejects anything with `|x| < 2.95` (the runnable band), and the parapet band sits at
`halfW - 0.72`. Roof half-widths are 3.2–4.2, so on a 3.2 m roof the parapet is at 2.48 and **every
parapet cluster was rejected**. The narrow roofs — including the one the game opens on — were bare
by construction. The parapet is also the one line of a roof that is always against the sky.

Dishes now perch on the parapet cap (`x = +-(halfW-0.18)`, `y = p.y + phh`), where they cannot be in
the runnable band at all. Neighbour roofs carry 10–13 objects instead of 6–8, and dishes take three
of seven slots instead of one of five.

## Minarets and a dome

`drawLandmarks` runs inside `buildStatic`, so it costs no draw call: a world-anchored grid every
46 m places a minaret (shaft, gallery, thin upper shaft, green dome, gold finial) or, one in four, a
mosque dome on a block. They are only placed 70–190 m ahead and 10–12 m off the run, because that is
where the 360 px frame can hold them: at 40 m the frame's half-width is 8 m and a minaret beside the
track would be outside it.

## Numbers (theme 5, opening frame, 360x800, fixed seed)

| | r315 live | r316 |
|---|---|---|
| draw calls | 4 | 4 |
| triangles | 44,566 | 51,526 |
| prop instances | 42 | 173 |

The +6,960 is dishes on the parapet and on the neighbour roofs, and the two landmarks in view. The
dish model is cheap: 131 extra instances cost about 1.5 k triangles.

## The run still completes

`__TEST.sim(60, 12345)` — the AI plays 60 s of real physics with no rendering:
**r315: 829 m, 0 deaths. r316: 829 m, 0 deaths.** `__TEST.validate()` returns `[]` in both. Same
seed, same distance: the world generator and the difficulty curve are untouched by this round.

## Still true, and worth knowing

- The golden hour is the **opening 26 s**. After that the game still rotates through the other five
  moods (مغرب, ليل, غبار, فجر, عجقة) as it always did. The new shading, the derived shadow azimuth
  and the long player shadow apply in every theme; only the sky and palettes rotate.
- The runnable roof is 6.4–8.4 m wide with a 4.7 m runnable band. On a 3.2 m roof there is no floor
  space for clutter — the density has to live on the parapets and the neighbouring roofs, which is
  where this round put it.


# r317 · the runner

## Three silent no-ops in a row

1. **`charDress()` had never run.** It paints the body by height bands and returns early when the
   geometry has no `color` attribute. This model has none — it is one texture atlas — so the
   function had been dead since it was written. It looked like the character was dressed by design.
2. **The kit call read `ms[ms.length]`.** It sat after the material loop and used the loop variable,
   which is `var`-scoped, so it was `undefined` by then and `charKit()` returned on its first line.
   Two attempts produced identical frames before I read the code instead of the picture.
3. **A texture cannot be multiplied into a colour it does not have.** The shirt is red in the
   atlas; multiplying by cream keeps it red. The bands had to go into the material, not the geometry.

The fix is `onBeforeCompile` on the skinned mesh's material: bind-pose height picks the band, and
the fragment mixes the atlas colour toward the kit. Head and hands are above the top band and keep
their own colours, which is why the face survived.

## What the eye actually needed

The first kit was a light top on a light roof, and it made the player **less** readable than the
red t-shirt he came with: same value as the surface he stands on. He is now a deep teal top, light
warm shorts, light shoes. Teal is nowhere else in this palette at that value, and the top sits well
below the roof's value, so he is the darkest, most saturated thing in the frame.

## Arms

The retargeted mascot Run clip does swing the arms, but barely. `charArms()` post-multiplies a swing
onto the upper arms and elbows on the clip's own cadence (so it cannot drift out of step with the
legs), 0.45 rad of upper arm, 0.35 of elbow.

## Feather the bands

A hard band boundary draws a line across a limb. The shorts boundary at hk=0.325 crossed the leg and
read as a knee pad. All three bands are `smoothstep` pairs now, 4% of body height wide.

Cost: none. The kit is a shader, the arms are bone rotations: 4 draw calls, ~51.5 k triangles, same
as r316.


# r318 · the roof surface, and the six moods

## The roof surface

The runnable roof is 6.4-8.4 m wide and the band the player uses is 4.7 m of it, so the slab is the
largest surface in the frame and it was one flat value. What went on it is tone and thin quads, not
geometry:

- a painted line down one side with a worn gap where the roof was repaired
- two tar seams, three segments each, kinked rather than straight across
- a drain at the low corner, and two cracks running off it in kinked 0.45-0.8 m segments
- gravel and dust banded along the parapet foot, 0.55 m on one side and 0.42 m on the other

Ten to twelve extra plates per roof. The slab's own cell grid (0.55 m cells, per-cell grain and 3-4 m
patch tone) already carried the concrete; these are the marks that say a person uses this roof.

## «الفجر كان الضهر القديم تاني»

The audit of the other five moods found two that still looked like the midday the golden-hour round
replaced. Neither was a palette problem.

**فجر** had `fogS:100, fogE:250` and a pale lilac sky: every building past 100 m washed to the same
value as the sky behind it, so the frame had no range from roof to sky. **عجقة** had `fogS:88` and a
big white sun at `sunY:0.72` — bleached, and with nothing shaded.

Both fixes were the same shape: push the fog out (فجر 100-250 → 130-330, عجقة 88-215 → 120-300),
deepen the sky top, and drop the sun so it casts instead of sitting overhead (فجر 0.74 → 0.66,
عجقة 0.72 → 0.64). The palette barely moved.

That is the third time this project has been bitten by the same class of fault: the thing that was
wrong was not the thing anyone was looking at. The shadow was not a gradient, it was a vertical
plate. The kit was not a colour, it was a `var` out of scope. The flatness was not the palette, it
was the fog's near plane.

Cost: 4 draw calls, 53.6 k triangles. Nothing here adds a draw call.

---

# NOTES — the teaching zone (r319)

The first thing that killed a new player was not an obstacle. It was the first roof edge: the
first roof was 26 m, so at the starting speed the edge arrived 2.2 s in, while the tutorial line
was still on screen. Measured with no input: death at 24-56 m, before anything had been taught.

What changed:

- **The lane strip.** The lane mechanic existed (a 34 px horizontal swipe) with nothing on the
  screen saying so, while the menu promised it. Three cells between jump and slide: the lane you
  are in is solid gold with a ring, the other two carry arrows toward the lane they take you to,
  and every cell is tappable. `#lanes` is `direction:ltr` on purpose: the page is RTL and a flex
  row would otherwise lay the strip out right-to-left, putting "move left" under the right arrow.
- **The first roof is 58 m** (5 s of runway instead of 2.2 s), and the edge explains itself
  ("اسحب لفوق تنط الفراغ") every time it comes up until the player has actually jumped once.
- **The first 200 m are a classroom:** flat roofs, gaps capped at 20% of the jump range, and no
  obstacles until 200 m. The first obstacle is always a single lane, with the lane hint 34 m out.
- **Ledge grabs: three inside the classroom, one for the rest of the run.** A jump that comes up
  short is caught on the far edge instead of ending the run. Measured on the player who jumps as
  soon as the edge is visible: 92-170 m on r318, 171-192 m with the short gaps alone, 189-218 m
  with two grabs (3 of 5 runs past 200), 207-224 m with three (all 5 past 200). A player who lands
  their jumps never triggers one. No physics were changed for this: the 15% longer classroom jump
  was considered and rejected because it gives the game different rules for its first 20 seconds.

Open: **no input at all now reaches 232-339 m** on some seeds and ~230 on others. The variance is
not the classroom: past 200 m a roof can sit lower than the one before it, and a player who walks
off the edge falls onto the lower roof and keeps running. It looks like a lucky run rather than a
death, and it is not fixed here.

---

# NOTES — the character rig, and the error that was not one (r322)

The rigged runner (models/*.glb, 537 KB, 1,854 triangles, 31 bones, 12 animations) **does draw**.
Screenshots from the live build show him standing on the roofs at golden hour with the teal kit.
What changes between captures is *when* the GLB has finished loading: before `CHAR.ready` the game
draws the box man instead. So a capture taken too early looks like "the rig does not render".

**The 1282 was never a rig problem.** It does not appear over http at all. The only GL error seen
here is `texImage2D` at the atlas loader, and only on `file://`, where the image taints the canvas.
The earlier diagnosis ("the geometry inside the file") was reading a file-protocol artefact as a
model defect. Close that item.

The ledge-grab overlay uses `window.__MVP`, exported from `render()` after `mul4(mvp,proj,view)`,
so it is placed with the same matrix that drew the frame. No guessed screen position.

---

# NOTES — the save mark, and the safe-area gate (r323)

**The grab mark was never a projection failure.** The suspicion was that the roof edge sits off
screen during a save, so the projected point came back null. Measured on the real grab path
(360x800, dpr 2): the edge projects to ndc (-0.107, -0.033) with clip w = 31.3, and the runner to
(-0.107, 0.020) with w = 31.5. Both in frame, both fine. The old hand was drawn at the edge, and
the edge is 0.30 m in front of the runner's own feet, so the hand landed **inside his body** and
read as nothing. The bug was overlap, not projection.

What is drawn now: a gold ring that pops around the runner, the word **مسكتك** above his head, and
a thin flash along the edge. Anchored to the runner because he is the one point the chase camera
always keeps in frame. 250 ms, then gone. If the projection ever refuses, nothing is drawn; there
is no fallback coordinate pretending a save happened somewhere.

**The safe-area gate** (`qa/safearea.js`, in `qa/run-all.sh`): every control has to sit at least
48 px above the bottom edge and at least 32 px in from the left, right and top edges at 360x800,
because a thumb reaching closer than that starts an Android gesture instead of a tap. The gate
measures the list the game publishes in `window.__CTRLS`, and a visible button that is **not** in
that list fails too, so a control added later cannot pass unmeasured. Exit 2 when the registry is
missing: nothing measured is not a pass. `--selftest` moves a control to left 12 px and expects
the gate to catch it, which is how the gate itself is checked.

Current result: 42 placements across 7 screens, all inside the rule. Smallest inset is 32 px
(`btnJump` left, `btnSlide` right). Warning, not a failure: 16 placements are under 44x44 - the
menu ghost buttons are 42 px tall and the shop buy buttons are 31 px tall.

---

# NOTES — the first second: the rig, not the box (r325)

A player who opens the game on a moving cardboard box does not open it again. The box was never a
loading bug: `render()` drew the stand-in whenever `CHAR.ready` was false, and a play tap only waited
for the world (`READY`), never for the 537 KB model.

Now a play tap waits for the rig too, and the button says «لحظة…» while it does. Measured on ten
clean opens with the cache disabled: **0 of 10 runs showed the stand-in**. When the rig was not ready
at the moment of the tap (5 of 10), the run started **103-116 ms** later; when it was ready (5 of 10),
**3-6 ms**.

Two seconds is the deadline. If the model is still missing then, something is wrong (a bad response,
a blocked request), and the run starts with the stand-in drawn as **one flat dark silhouette** with
no outline pass, which reads as the runner's own shadow instead of a coloured box with a face.
Verified by blocking `models/citizen.glb` outright: the run starts at 2.09-2.12 s and the silhouette
draws. That path is the emergency, not the normal one.
