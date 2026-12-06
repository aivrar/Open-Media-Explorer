# Visualizer

The Visualizer tab requires v0.1.11 or newer. The scene families listed under
**Scene** below, the extra looks of the labs, **Palette Map**, **Strobe**,
**Slow drift**, **Very high** quality and the folding sections of the settings
panel require v0.1.12 or newer. The scenes DIFS Tunnel Flight, Quaternion Julia
Flight, Fourier Epicycles and 4D Polytopes, the overlays Ripples, Fireflies and
Orbits, the **Lighten** and **Color** blends, **Extra glow** and the setting
that shows the Visualizer behind the Tuner require v0.1.13 or newer. The
**Visualizer:** control on the Tuner tab, which sets how strongly it shows there,
requires v0.1.16 or newer. Song structure, scene dissolves, **Color travel**
and the brighter DIFS Tunnel Flight require v0.1.17 or newer. **Clip Scenes**,
**3D Overlays**, the overlays' **Motion** and the sub-bass thump require
v0.2.16 or newer.

In v0.2.17 the Visualizer has 139 scenes, 59 post-effects and 55 overlays,
plus Clip Scenes (video clips mixed or blended with the scenes) and 3D
Overlays with 11 looks, 17 dances and 6 morphs.

![The Visualizer with 3D Overlays and overlays moving with the music](<../../screenshots/v0.2.17/demo-visualizer.gif>)

The Visualizer shows pictures that move with the sound of whatever is playing.
It is the tab between **Now Playing** and **About**. It is ported from [Psychedelia
Studio](https://github.com/aivrar/psychedelia-studio), the author's own project.

## Please read first: moving and flashing pictures

The Visualizer shows moving, pulsing and color-changing patterns that follow
the music. If you, or anyone watching, may be sensitive to flashing lights or
patterns (photosensitive epilepsy), please use discretion.

- The first time you open the tab, a notice called **Before the picture moves**
  comes first. Nothing is loaded and nothing moves until you press
  **Continue**. **Not now** leaves the picture still, with a **Start the
  Visualizer** button.
- You can read the notice again at any time with **About flashing and
  photosensitivity**, at the bottom of the settings panel. The picture behind it
  pauses while it is open.
- A flash limiter is always on. It keeps light pulses to at most three a second
  and fades between scenes. It cannot rule out every risk. There is no switch
  to turn it off.

## Open the Visualizer

1. Start something playing, for example a radio station.
2. Open the **Visualizer** tab. Accept the notice the first time.
3. The picture moves with the sound. Use the buttons over the picture, or the
   settings button, to change it.

While nothing can be heard (playback is paused or stopped, the sound is muted,
or the volume is at zero), the picture keeps moving slowly for about 20
seconds, then holds still. Nothing is drawn after that until sound comes back.
It also stays still when Windows is set to show fewer animations, and nothing
is drawn while the window is minimized or hidden.

The Visualizer reads the sound in the same way as the sound meter in the player
bar (see [Playback, EQ, downloads, and
recording](04-playback-eq-downloads-recording.md)). It only listens: it never
changes what you hear, what the EQ does, or what is recorded. If the meter is
flat while you can hear the station, the picture has no sound to follow either.

## The buttons over the picture

A few small buttons sit over the picture. They fade away after about three
seconds without mouse movement and come back when you move the mouse, touch the
screen or press any key.

| Button | What it does |
|---|---|
| **Previous scene** and **Next scene** | Move through the scene list in its order. With the shuffle on, they walk back through the scenes it showed (up to 50) and forward to a new pick. |
| **Shuffle scenes** | Turns the scene shuffle on or off. |
| **Add to favorites** (a star) | Keeps what you see now. Press it again to remove it. See **Favorites** below. |
| **Visualizer settings** (three lines) | Opens or closes the settings panel. **Escape** closes it. |

Scenes fade into each other. They never cut hard, except when Windows is set
to show fewer animations.

## The settings panel

The panel opens on the right. It remembers whether it was open. It has seven
sections, from the top: **Scene**, **Clip Scenes**, **Shuffle**, **Effects**,
**Overlays**, **3D Overlays** and **Picture**. **Clip Scenes** and **3D
Overlays** have their own parts of this page below.

![The settings panel with the Effects list](<../../screenshots/v0.2.17/visualizer-panel.png>)

Each section starts with a title bar: an arrow, the section's name and, at the
right, what is set, so a folded section still tells you its state:

| Section | Says at the right |
|---|---|
| **Scene** | nothing (the scene button below shows the scene) |
| **Shuffle** | **Off**, **All scenes** or **Favorites only** |
| **Effects** | **On** or **Off** |
| **Overlays** | **On** or **Off** |
| **Picture** | the quality and frame rate, for example **Medium, 30 fps** |

Click a title bar, or press Enter or Space on it, to fold the section or open
it again. Every section is open at first, and the sections you fold stay
folded the next time. In **Effects** and **Overlays**, the **Effects on** and
**Overlays on** switches are always shown; their other controls show only
while the switch is on.

### Scene

The scene button shows the scene's name and badge. Press it to open the list.

- There are 139 scenes, grouped by category: Color, Cosmic, Demoscene,
  Distortion, Endless Scenes, Fractals, Geometry, Math, Nature, Noise,
  Patterns, Psychedelic, Retro, Simulation and Sound Shapes. Some are flat
  patterns, such as Plasma, Tunnel and Starfield. Others are 3D scenes you fly
  through, such as Mandelbulb Flight, Menger Citadel and Planet Sunrise.
- Each scene has a badge that says how hard it works the graphics card.
  **Light** needs little. **Medium** works it moderately. **Heavy** is hard
  on it, and its quality may be lowered on a weaker computer.
- Type in the **Search scenes** box to filter by name, category or badge word.
  Press **Up** or **Down** to move through the list, **Enter** to pick, and
  **Escape** to close it.
- **Favorites** at the top of the list shows only the scenes you starred.
- **Slow drift** (on by default) lets the scene change slowly by itself. See
  **Slow drift** below.

Among the scenes are these families:

- **Line drawings:** Fourier Epicycles, Hopf Fibration, Knots & Surfaces,
  Lissajous, Attractor Ribbons, 4D Polytopes and Spirograph (in Math). Curves,
  knots, rings, spinning circles and four-dimensional solids drawn as glowing
  lines.
- **Simulations:** Curl-Noise Silk, Fluid Ink, Lenia, Physarum and
  Reaction-Diffusion (in Simulation), and Feedback Loop (in Distortion).
  Pictures that grow and flow from one frame to the next, such as ink stirred
  in water, a network of glowing veins, or soft creatures that glide and
  divide.
- **Flights:** Apollonian Foam Flight, Folded Box Variants Flight, Mandelbox
  Flight, Triplex Mutation Flight, Glass Fractal DE Flight, DIFS Tunnel Flight
  and Quaternion Julia Flight (in Fractals). Journeys through 3D fractal
  shapes. DIFS Tunnel Flight is brighter in this release.
- **Buddhabrot Lab** (in Fractals): a still picture that builds up point by
  point within about a minute, then stays as it is until you change the
  look. It takes no post effects.
- **Labs:** 2D Formula Lab, Analytic Field Lab, Procedural Field Lab and
  Fractal Flame Lab (in Fractals). Each draws moving pictures from a whole
  family of formulas. Three of them also have extra looks, one for each
  formula that none of their ready-made looks shows, 28 in all: 2D Formula Lab
  16 (such as Multibrot, Burning Ship, Phoenix, Magnet II and Nova), Analytic
  Field Lab 2 (Pentagrid Loom and Arnold Tongue Map) and Fractal Flame Lab 10
  (pairs of variations, such as Heart + Spherical and Swirl + Julia). They come
  after the others when you step through **Look**.
- Also **Cymatics** (in Math), sand gathering on the still lines of a
  vibrating plate, and **Robot Foundry** (in Endless Scenes), a flight past a
  procession of dancing robots.
- **World Media's own scenes:** Band Ridgelines, Sound Ring and Petal Bloom
  (in Sound Shapes), and Hex Weave and Contour Lines (in Patterns), written
  for this app. The scenes themselves move their shapes with the music. Each
  has four looks, and **Color travel** can shift the palette.

The line drawings, simulations, flights, Buddhabrot Lab, Fractal Flame Lab,
2D Formula Lab and Robot Foundry are all **Heavy**. Some scenes need graphics
features that not every computer has, such as the simulations; where they are
missing, those scenes are not in the list.

FLAM3 Density Lab, IFS / L-System Lab, Attractor Density Lab and Hypercomplex
Slice Flight remain held back and are not offered in the scene list.

Names that come from the copied code are shown in American spelling, for
example **Complex Domain Coloring** and the **Watercolor** effect.

**Look:** a scene with ready-made color schemes shows **Look** with two arrows.
Press them to step through the looks. Your choice is remembered for each scene.
A scene without looks does not show it.

### Shuffle

- **Shuffle:** **Off**, **All scenes** or **Favorites only**. The same switch
  is the shuffle button over the picture.
- **Scenes:** how heavy the shuffled scenes may be. **Light only**, **Light and
  medium** (the default) or **All, heavy too**. With **Processor use** set to
  **Balanced** or **High** (in Settings), the default **Light and medium**
  takes heavy scenes too, and a line under it says so: "Processor use is set to
  Balanced: heavy scenes are included too." A choice you make here by hand is
  always kept as it is, at every Processor use level.
- **Change every:** **8 bars**, **16 bars** (the default) or **32 bars** of the
  music. The change comes on a bar line when the Visualizer is sure of the
  tempo. A change comes no sooner than 20 seconds and no later than two minutes
  after the last one.

The shuffle shows every scene once before it shows one again, avoids the same
category three times in a row, and leans toward calm scenes for calm music and
lively scenes for lively music. It prepares the next scene ahead so the change
is quick. Shuffle listens for builds and breaks. A drop after either can
bring the next scene forward within the existing interval. Scenes usually
dissolve in about one second, with the picture bending as it changes. If you
pick a scene by hand just after another change and the flash limiter is
full, the dissolve takes about 2.5 seconds. With reduced motion, the still
picture changes at once.

The line **Music** under it says what the Visualizer hears: **calm**, **steady**
or **energetic**. It reads the sound's spectrum: how often new sounds start,
how busy the high sounds such as hi-hats and cymbals are, how regular the beat
is, and how bright the sound is. It does not depend on how loud the sound is,
and it changes little with the frame rate; at 15 frames a second a very fast,
dense beat can read as steady.

- **calm:** sound that glides along with few new starts, such as pads, drones
  and strings, or almost no sound;
- **energetic:** new sounds starting often, with busy hi-hats, as in dance
  music, or a bright, even wall of sound with some movement in it, as in metal
  or trance;
- **steady:** anything in between. It starts as steady.

A new mood must last a few seconds before the line changes, and it changes at
most every ten seconds. Almost no sound for five seconds reads as calm at once.
After another station, a pause, or a gap in the sound, the reading starts
afresh, and the line keeps its last word until the first new reading is ready,
about three seconds of sound later; that reading takes effect at once. A screen
reader reads the line once when the panel opens, not at every change. Besides
the shuffle's leaning, the mood makes the picture's reaction to the beat a
little gentler for calm music and a little stronger for energetic music, always
inside the flash limiter. The **Strobe** overlay is picked by the shuffle only
while the music is energetic.

If **Favorites only** has nothing to show, a line says why: "No favorites yet.
Star a scene to use this." or "None of your favorites is in the Scenes choice
below."

### Effects

Post effects change the whole picture: mirror, swirl, glitch, bloom, CRT and so
on. They are off by default.

- **Effects on:** the master switch, always shown. The effects' library is
  loaded the first time you turn it on. The controls below show only while it
  is on.
- **Color travel** lets the palette shift slowly with the music. The app
  remembers this switch.
- **Shuffle effects:** on by default. The Visualizer picks the effects.
  **New effects now** picks a new set at once.
- **Change effects:** **With the scene** (the default), or **Every 4, 8 or 16
  bars**.
- **Strength:** **Subtle**, **Normal** (the default) or **Strong**. It sets how
  much the effects change the picture.
- **Beat flash (limited):** off by default. A short brightening on kick and
  snare hits, kept inside the flash limiter.
- **The list:** 59 effects in groups such as Distort, Feedback, Color,
  Stylize, Glow & Blur and Lens & Retro. With **Shuffle effects**
  off, tick the ones you want. Point at an effect to see its group and how
  heavy it is.
- **Palette Map** (in Color) recolors the whole picture with one of the color
  schemes, slowly moving through it. It is one of the livelier effects, so it
  is not shown with the scenes that take only calm effects, and it is never
  shown together with Halftone or Fisheye.

At most three effects work at once, and two when **Quality** is Low. Some
scenes are easily pushed into flicker by effects. For those scenes, the
shuffle keeps to the calmer effects, at most two, and the panel grays out the
others with the note "Grayed effects are not shown with this scene: it would
flicker." A scene can also gray a single effect for the same reason, with the
same note: Voronoi Cells does not take Mirror. A few pairs of effects are never
shown together; when you tick one of them, the other is grayed with the note
"Grayed effects are not shown together with another one chosen: they would
flicker."

### Overlays

Overlays are drawn over the picture: lasers, stage lights, fireworks,
particles, matrix rain, spectrum bars, shapes and more. They are off by
default.

![The Overlays section with Neon Frame and Matrix Rain on](<../../screenshots/v0.2.17/visualizer-overlays.png>)

- **Overlays on** (always shown), **Shuffle overlays** (on by default) and
  **New overlays now** work like the effects' switches. The controls below
  **Overlays on** show only while it is on.
- **Extra glow (Medium and High quality):** off by default, and shown under
  **Shuffle overlays**. It spreads some of the overlays' light into a soft glow
  around them. It works at Medium quality and above and does nothing at Low.
- **The list:** 55 overlays in groups such as Light show, Shapes,
  Atmosphere, Audio and Ours (written for World Media, among them the calm
  Ripples, Fireflies and Orbits). Up to three work at once, and two
  when **Quality** is Low. Lightning is only used when you tick it by hand.
  Point at an overlay to see its group and how heavy it is.
- **Strobe** (in Light show) is a soft colored pulse on the beat, kept inside
  the flash limiter. The shuffle picks it only while the music is energetic;
  you can tick it by hand at any time. When it is chosen, its row has a
  **Style** choice: **From the center**, **From the edges**, **Sweep**,
  **Halves**, or **Any** (one is picked for you). The style you pick is kept
  with your Visualizer settings. With **Scene colors** it takes the scene's
  colors but never turns plain white.
- **Blend-ins:** one chosen overlay at a time can be blended into the picture
  instead of just lying on top. Each chosen overlay has a row of choices:
  - **Blend:** Add (plain, on top), Screen, Multiply, Soft light, Difference,
    Lighten or Color. If a choice in this row blends the overlay in and so sets
    another one back to plain, a line under **Blend** says "Only one overlay can
    be blended in at a time." The line goes away at the next change.
  - **Show:** **Everywhere**, **In bright areas** or **In dark areas** of the
    scene.
  - **Under the effects:** the overlay goes under the effects, so they change
    it too. Fireworks, Lasers, Stage Lights, Lightning, Spectrum and Cinematic
    always stay over the effects; for them the box is grayed, and its hint
    reads "Not available for this overlay."
  - **Scene colors:** the overlay takes the scene's colors.
  - **Bend the scene:** the overlay's light moves the scene's picture a little.
  - **Style:** for overlays that have styles, such as Strobe.

A few scenes cannot take every blend without flickering. The panel then says
"Grayed blends are not used with this scene: they would flicker."

#### Cinematic Motion and the sub-bass thump

The Overlays section has a **Motion** choice that moves the whole overlay
layer like a camera: **Cinematic Zoom**, **Orbit Drift**, **Dutch Roll**,
**Bass Push**, **Gentle**, or **Shuffle**. A separate sub-bass detector
listens for the deepest kick and gives the overlays a short thump on it, kept
inside the flash limiter.

### Clip Scenes (VJ mode)

**Clip Scenes** brings real video clips into the Visualizer, like a VJ
mixing footage with the visuals. The clips are muted and styled by the music.

![The Clip Scenes section of the settings panel](<../../screenshots/v0.2.17/visualizer-clips.png>)

- **Scene source:** **Scenes** shows the scenes only (the default). **Clips**
  shows video clips only. **Mix** lets clips take turns with the scenes.
  **Blend** lays a styled clip over the live scene.
- **Blend:** how the clip is laid over the scene, as in a video editor. There
  are 8 modes: **Screen** and **Add** brighten, **Overlay** adds contrast,
  **Multiply** and **Darken** darken, **Difference** inverts, **Lighten**
  keeps the brighter, and **Normal** fades the clip over the scene.
  **Shuffle** picks a new one at every clip. **Clip strength** sets how
  strongly the clip shows.
- **Look:** 6 stylized looks, or **Shuffle**.
- **Framing:** **Fill window**, **Mirror fill** (the whole clip in the
  middle, the rest filled with its mirror) or **Fit whole clip**, or
  **Shuffle**.
- **Search in:** Internet Archive, NASA, Wikimedia Commons, PeerTube and, if
  you want, your own Computer videos. At least one source stays on.
- **Search clips** with your own words or a quick search. **Play** shows a
  clip now, and **+ Add** keeps it in **My Clips**.
- **Play from:** **Free-Flow** (clips from your last search) or **My Clips**
  (only the clips you added). **Change every** 8, 16 or 32 bars, timed apart
  from the scene changes. **Hide** never shows a clip again.

![Clip Scenes in Blend mode](<../../screenshots/v0.2.17/demo-clip-blend.gif>)

### 3D Overlays

**3D Overlays** shows a 3D model over the picture that spins, dances and
morphs with the music. It is drawn by the app itself with WebGL and needs no
extra program or download.

![The 3D Overlays section of the settings panel](<../../screenshots/v0.2.17/visualizer-3d-panel.png>)

- **3D Overlays on** turns it on. It is off by default.
- **Models:** 6 built-in forms, including **Live Album Art 3D**, a
  medallion that carries the cover of what is playing. **Search in** Built-in, Internet Archive
  (`.glb`), Wikimedia Commons (`.stl`) and Poly Haven (`.glb` / `.gltf`), or
  use **Open .glb / .stl** to show a model from your computer. **+ Add** keeps
  a model in **My 3D Models**, and **Play from** chooses **Free-Flow** or **My
  3D Models**.
- **Look:** 11 GPU looks: Iridescent Chrome, Neon Wireframe, Hologram,
  Thermal, Liquid Glass, Synthwave Sunset, Molten Gold, Neon X-Ray, Comic Ink,
  Cosmic Plasma and Original Color, or **Shuffle**.

  ![3D Overlays: the GPU looks](<../../screenshots/v0.2.17/visualizer-3d-looks.jpg>)

- **Dance:** 17 tempo-driven motions, or **Shuffle** (the default): centered
  dances, sweeps and bounces across the screen, deep-space zooms, fly-bys that
  rush toward you and off the sides, and formations of several dancers at
  once, drawn together in one pass.

  ![3D Overlays: a multi-dancer formation](<../../screenshots/v0.2.17/visualizer-3d-formations.jpg>)

- **Morph:** 6 ways the model's shape reacts to the sound, or **Shuffle**.
- **Change every** 8, 16 or 32 bars, and **Strength** from 30 to 100.

![3D Overlays with formations and fly-bys](<../../screenshots/v0.2.17/demo-3d-overlays.gif>)

### Picture

- **Quality:** **Low**, **Medium** (the default) or **High**. It sets how sharp
  the picture is. Low draws it with half as many pixels across and down as the
  tab has, Medium with three quarters, and High with all of them (with a limit
  on very big screens). The picture is stretched to fill the tab at every
  quality. With **Processor use** at Balanced or High (in Settings) there is
  also **Very high**: every pixel on bigger screens too, such as 2560 x 1440
  (up to twice High's limit). On a screen up to about 1920 x 1080, High already
  draws every pixel, so Very high looks the same there. Heavy scenes still draw
  at High there, except Mandelbox Flight and the simulations Curl-Noise Silk,
  Fluid Ink, Lenia and Physarum, and a line under the choice says "This scene
  draws at High". At Low a saved Very high draws as High and is kept for when
  the level is raised again. At **High** Processor use, Curl-Noise Silk, Fluid
  Ink and Physarum also start at a larger size (more particles or a finer
  grid) when **Quality** is High or Very high. Overlay lines and particles are
  drawn at the same size on the screen at every quality whose picture is at
  least 720 pixels tall; a shorter picture draws them larger.
- **Frame rate:** **15**, **30** (the default) or **60** pictures a second while
  sound plays.
- **Brightness:** from 30% to 100%, in steps of 5. It dims the whole picture and
  costs nothing.
- **Show measured fps:** shows the frame rate the Visualizer really gets, at the
  top left of the picture. It is off by default.

## Scene gallery

Eight of the 139 scenes, some with effects on:

| | |
|---|---|
| ![Black Hole](<../../screenshots/v0.2.17/visualizer-black-hole.jpg>) | ![Synthwave Grid](<../../screenshots/v0.2.17/visualizer-synthwave.jpg>) |
| Black Hole | Synthwave Grid |
| ![Kleinian Group](<../../screenshots/v0.2.17/visualizer-kleinian.jpg>) | ![Hyperbolic Tiling](<../../screenshots/v0.2.17/visualizer-hyperbolic.jpg>) |
| Kleinian Group | Hyperbolic Tiling |
| ![Mandelbrot Deep with Stained Glass](<../../screenshots/v0.2.17/visualizer-stained-glass.jpg>) | ![Flow Field with Oil Paint](<../../screenshots/v0.2.17/visualizer-flow-field.jpg>) |
| Mandelbrot Deep with Stained Glass | Flow Field with Oil Paint |
| ![Physarum](<../../screenshots/v0.2.17/visualizer-physarum.jpg>) | ![Aurora](<../../screenshots/v0.2.17/visualizer-aurora.jpg>) |
| Physarum | Aurora |

## Slow drift

**Slow drift** is in the Scene section and is on by default. While a scene is
shown, a few of its settings, and of the effects on it, move slowly back and
forth, in time with the bars of the music. They move further when the music
swells and less in quiet passages. Drift changes shapes, sizes and color mixes,
never brightness, and every scene shows the same drift each time it comes back.
A few scenes drift less, or not at all, because drifting would make them
flicker.

With **Slow drift** on, the overlays also move slowly: they turn a little,
breathe (grow and shrink a little) and sway, in time with the bars. Overlays
drawn along the edges of the screen or along its horizontal lines hold still,
and so do the overlays drawn on the same layer with them. The size or spread
of some overlays, such as Figures, Plexus, Spectrum and Petal Mandala, also
drifts a little, even where the overlay itself holds still. An overlay's colors
and brightness never drift. Turning **Slow drift** off stops all of this.

## Favorites

The Visualizer's favorites are not your station favorites. They are kept
separately, and they keep the way the picture looks, not a station.

- Press the star over the picture to keep the scene you see, with its look and
  the effects and overlays chosen for it. That includes any the automatic
  step-down is holding back for the moment. Effects that the scene leaves out
  because they would flicker are not kept. The star is filled when that exact
  combination is kept. Press it again to remove it. Up to 128 are kept.
- In the scene list, **Favorites** shows only the starred scenes. Picking one
  brings back what was starred with it. Picking the same scene again steps
  through its other favorites.
- With **Shuffle** on **Favorites only**, the shuffle goes through your
  favorites, with the look, effects and overlays each one keeps.

## The Visualizer behind the Tuner

**Settings > Appearance > Show the Visualizer behind the Tuner** is off by
default. When it is on, the Visualizer is drawn behind the Tuner during
music, TV and video playback. Spoken-word audio, such as talk radio,
audio podcasts and audiobooks, is skipped when identified. Accept the
flashing notice in the Visualizer tab first.

The background shares the Visualizer's scene, look, effects, overlays and
quality settings. You can switch between the Visualizer tab and the Tuner
without restarting the scene. The background draws at up to 30 frames a
second and uses the same flash limiter. It stops a few seconds after
playback stops.

The **Visualizer:** control in the Tuner bar sets the background opacity
from 0 to 100. The default, 8, is faint. Set it to 0 to turn the background
off. Press up from 0 to turn it on. Turning it off in Settings keeps the
level for the next time you turn it on.

## Keep it light on a weak computer

The Visualizer costs nothing while its tab is closed, apart from the picture
behind the Tuner if you turned that on. When the Visualizer closes, it
stops timers and frames, drops the sound subscription and releases the
graphics resources. These choices reduce the work while it runs:

- Set **Quality** to Low.
- Set **Frame rate** to 15 or 30.
- Choose **Light** scenes. With the shuffle, set **Scenes** to **Light only**.
  The line drawings, simulations and flights are all Heavy.
- Keep **Processor use** (in Settings) at **Low**, the default.
- Keep effects and overlays off, or tick only one or two. They are off by
  default.
- Use **Show measured fps** to see what you really get.

Brightness does not change the load.

## The automatic step-down

When the computer cannot keep up with a scene, the Visualizer lowers the load
for that scene by itself. It measures how often it can draw a picture. When the
pictures come in at less than about 80% of the chosen frame rate (or of what
the display can show, if that is lower) for a few seconds, twice in a row, it
takes one step. A short hitch does not count.

The steps come in this order:

1. Fewer effects, down to one, then none.
2. Fewer overlays, down to one, then none.
3. Lower quality: Very high, then High, then Medium, then Low.
4. At Low, a lower frame rate: 60, then 30, then 15.

A note at the bottom right says what changed: "Fewer effects to keep this scene
smooth", "Fewer overlays to keep this scene smooth", "Fewer effects and overlays
to keep this scene smooth" or "Lowered quality to keep this scene smooth".

Your choices stay as they were. Effects and overlays that were held back stay
ticked, and the saved quality and frame rate do not change. The next scene
starts with all your effects and overlays and at the quality you chose again,
unless it needed less earlier in the same visit. In that case it starts at what
it needed, so a heavy scene does not slow down again each time. With
**Processor use** at **Low** (the default), a scene never steps back up by
itself. At **Balanced** and **High**, the Visualizer also steps down when the
app uses more of the processor than the limit you set, and steps back up
slowly when there is plenty of room; see **Processor use** in [Using the
application](02-using-the-application.md#processor-use). After the quality or the frame rate was lowered, the
shuffle also keeps to scenes one class lighter than the one that needed it.

Choosing a **Quality** or a **Frame rate** by hand clears the step-down, and so
does closing the tab.

## Notes and messages

- **Preparing scene...** shows at the bottom right when a scene takes a moment
  to load. The scene before it keeps moving.
- "The visualizer needs WebGL graphics, which are not available on this computer
  right now." means the graphics could not be started. See
  [Troubleshooting](06-troubleshooting.md).
- "The graphics driver was reset. The picture comes back by itself when it is
  ready." shows after a graphics driver reset.
- "Windows is set to reduce animations, so the picture stays still." shows when
  Windows is set to show fewer animations.
- With **Show measured fps** on, the top left corner reads a number such as
  "30 fps", or "Still picture, no sound playing" or "Not drawing, window not in
  view".

## Where its choices are saved

The Visualizer's choices (scene, looks, shuffle, effects, overlays and their
styles, Extra glow, Slow drift, Color travel, quality, frame rate, brightness,
favorites, the panel's folded sections and whether you accepted the notice) are
stored inside your settings in the browser profile. They are not a separate
file. **Clear local cache** resets them with the rest of your settings, so the
notice comes back too. See [Data, cache, and
portability](05-data-cache-and-portability.md).

## Credits

Some of the shader code in the scenes is borrowed from others and keeps its own
license. It is credited under **Visualizer credits** on the About page (open
**Borrowed shader code** to read each piece), in
[CREDITS.md](../../CREDITS.md) and in the packaged third-party notices at
`/THIRD_PARTY_NOTICES.txt`.
