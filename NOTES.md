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
- The **player's shadow banding** (concentric bands) is a known open defect, unrelated to geometry
  count. Not fixed here.

## How to measure again

`?perf=1`, or **three taps on the build stamp** (bottom-left) — the panel reports the last complete
frame: draw calls, k-vertices, k-triangles, ms, canvas size. fps is deliberately absent: a software
rasteriser draws this world at 2 fps and says nothing about a phone.

To reproduce the pixel proof: serve the folder over http (the atlas texture must load, `TEX.on`
true), fixed seed, `P.z = -dist`, `buildStatic()`, freeze the clock (`PAUSED`), hide the HUD, fix
the camera, capture, and diff. Zero difference is achievable and was achieved for r313 → r314 at
dist 100 / 300 / 600 and in fall, close and under-roof cameras.
