# 3D Overlays: bone names that dance

A cheat sheet for building rigged `.glb` models for Open Media Explorer's
3D Overlays. Name a bone after one of the parts below and the live driver
moves it to the music: on the beat, the kick, the snare, the bass and the
highs, and differently in a build-up, a drop and a breakdown. Bodies, skulls,
machines, props and creatures can all be mixed in one model.

## 1. The file

| Rule | Why |
| --- | --- |
| glTF 2.0 binary (`.glb`), Y up, the model facing `+Z` (toward the viewer) | The driver's axes assume it. Blender's glTF exporter does this with "+Y Up" on. |
| The model's left side at `+X` | A bone ending in `_l` is the left one. |
| One skin, with inverse bind matrices | The bones are read from the skin. |
| At most 32 bones in the skin | The shader holds 32 bone matrices. A bigger rig stays in its bind pose. |
| Optional: a baked animation | The first clip plays in the "Baked clip" and "Blended" modes. A rig with none of the names below plays its clip in the live modes too. |
| Any size, anywhere | The model is centered and scaled to a radius of 1, so shifts below are in model radii. |

Rest pose and bone axes: each part turns about its own axes. Give the
parts below a rest rotation that lines up with the model (X to the model's
left, Y up, Z toward the viewer). In Blender: point the bone straight up
(+Z) with a roll of 0. A body stands upright with its arms hanging at its
sides and its legs straight.

## 2. How a name is read

- Case does not matter. Spaces, dots and dashes count as underscores:
  `Eye.L`, `eye-l` and `EYE_L` are all `eye_l`.
- Anything before the last `:` is dropped (`mixamorig:Head` is `head`),
  except a performer prefix (below).
- The name only has to start with the part as a word (followed by `_`, a
  number or the end): `jaw`, `jaw_bone`, `jaw_01`, `ear_l` and `ears` all
  work, while unrelated words such as `earring`, `orbit`, `firearm` or
  `submesh` stay still.
- Sides: `_l`, `_left`, `_r`, `_right` at the end, or `left_` / `right_` in
  front (`left_eye`, `right_wing`, `left_upper_arm`). A side glued on with no
  underscore works for every part except a body's limbs: `LeftEye` and
  `RightWing` move, Mixamo's `LeftArm` does not.
- Numbers: `gear_1` and `gear_2`, `leg_1_l` and `leg_2_l`, and chains such
  as `tongue_1`, `tongue_2`, `tongue_3` (from the root out).
- Strands take two numbers, strand then link: `hair_1_1`, `hair_1_2`,
  `hair_2_1`. Each strand waves out of step with the others.
- Bones with other names stay still and carry whatever hangs from them.

## 3. Humanoid bones

| Name | Part |
| --- | --- |
| `hips` or `pelvis` | the root of the body: squats, sways and jumps |
| `spine`, `spine1`, `spine2` | spine |
| `chest` or `upper_chest` | chest |
| `neck` | neck |
| `head` | head (on a rig with arms or legs it dances with the body) |
| `jaw` | jaw: chomps on the kick, the snare and the mids |
| `shoulder_l`, `shoulder_r` | shoulders (shrug with the arms) |
| `upper_arm_l` / `arm_l` | upper arms |
| `forearm_l` / `lower_arm_l` | forearms |
| `hand_l`, `hand_r` | hands |
| `thigh_l` / `upper_leg_l` | thighs |
| `shin_l` / `lower_leg_l` / `calf_l` | shins |
| `foot_l`, `foot_r` | feet (they stay on the floor) |
| `antenna_l`, `antenna_r` | antennae bob with the dance |

Sixteen routines (Fist-Pump, Robot, Melbourne Shuffle, Jumpstyle, Floss,
Running Man, Can-Can and more) take turns every 16 beats. The feet are kept
on the floor.

More than one dancer in one model: give each performer a prefix, as a
namespace or in front of the name.

```
g1:hips   g1:spine   g1:head   g1:upper_arm_l ...
g2:hips   g2:spine   g2:head   g2:upper_arm_l ...
g3:hips   ...
```

`p1_`, `dancer2_`, `char_2_` and `person3_` work too. Each performer dances
a different routine on the same beat and stands on its own feet. Parts
without a prefix move with the performer they hang from.

## 4. Face and skull bones

| Name | What it does |
| --- | --- |
| `head` | on a skull or creature with no limbs: nods and looks round, tips back on the drop |
| `jaw` | chomps and sings on the kick, the snare and the mids, roars wide on the drop |
| `eye_l`, `eye_r` (or `eyeball_`, `pupil_`, `iris_`) | both eyes glance together: a held look every two beats round a slow scan, flicks on the snare and hats; drawn to the center and trembling in a build, a fixed stare on the drop, a slow dreamy look in a breakdown. Never more than 0.45 rad up or down, 0.55 rad sideways |
| `eyelid_l`, `eyelid_r` (or `lid_`) | a quick blink every 8 beats, open the rest of the time; narrows on heavy kicks and bass, wide open in a build and on the drop, heavy-lidded in a breakdown |
| `eyelid_top_l`, `eyelid_bot_l` (also `_bottom_`, `_lower_`, `lower_eyelid_l`) | upper and lower lids: an upper lid closes downward (`+X` turn), a lower lid upward (`-X` turn) |
| `brow_l`, `brow_r` (or `eyebrow_`) | arch up on the snare, the highs and the backbeat, knit hard on kicks and the drop |
| `ear_l`, `ear_r` | perk on the beat, flick on the hats, flare on the bass; pricked up in a build, pumping on the drop |
| `horn_l`, `horn_r` | move as ears do (a small flare) |
| `tongue_1`, `tongue_2`, ... | a wave rolls down the tongue, licking out on kicks, the mids and the drop |

Put the eye and lid pivots at the center of the eyeball, and the brow pivot
at the middle of the brow. Brows also lift a little (shift along Y).

## 5. Creature and organic bones

| Name | What it does |
| --- | --- |
| `wing_l` / `wing_inner_l`, `wing_outer_l` | wide soaring flaps lifted by bass and kick; tucked in a build, blasted open on the drop. A wing reaches out along X |
| `tail_1`, `tail_2`, ... or `tentacle_1_1`, `tentacle_1_2`, ... | a wave rolls along the chain |
| `fin_l`, `fin_r` | a paddle with the mids |
| `antenna_l`, `antenna_r` | bob and sway |
| `claw_l`, `claw_r` (or `pincer_`, `mandible_`) | snap shut on kicks and snares, snap on every beat in the drop, open wide in a build. Left and right close toward each other (a turn about Y) |
| `spider_leg_1_l` ... or `leg_1_l`, `leg_2_r` ... (also `bug_leg_`, `insect_leg_`, `mech_leg_`, `crawler_`) | a scurrying tripod gait: leg 1 left, leg 2 right, leg 3 left step together, then the others; crouch in a build, stomp on the drop. A leg reaches out sideways along X. (`upper_leg` and `lower_leg` stay a body's legs) |
| `petal_1`, `petal_2`, ... | open and close with the bass |
| `hair_1_1`, `cape_1`, `ribbon_2_3`, `flame_1_2`, `cloth_`, `strand_`, `chain_`, `banner_`, `fire_` | flowing waves along each strand, fluttering with the highs, whipping on the drop, drifting in a breakdown |

## 6. Mechanical and prop bones

| Name | What it does |
| --- | --- |
| `gear_1`, `gear_2` (or `cog_`, `disc_`, `vinyl`, `turntable`, `propeller_`, `blade_`, `spinner_`) | spins on and on about its own Z (face-on, like a clock). Odd and even numbers turn opposite ways, so meshing gears counter-turn; `_l` and `_r` do too. Faster on kicks, builds and drops, slower in a breakdown |
| `wheel_l`, `wheel_r` | rolls forward about its own X |
| `rotor_1` (helicopter blades, halos, carousels) | spins about its own Y; odd and even numbers counter-turn |
| `ring_1`, `ring_2` | gyroscope rings: ring 1 about X, ring 2 about Y, counter-turning |
| `piston_1`, ... | pumps up on the kick |
| `speaker_1`, `woofer`, `subwoofer`, `cone_l`, `sub`, `sub_1` | the cone pumps out toward the viewer (`+Z`) on the bass, the kick and the thump; tighter in a build, slamming on the drop |
| `orb_1`, `crystal_`, `gem_`, `rune_`, `shard_`, `floater_`, `hover_` | levitates: bobs on the bass (each number a little later), tilts and sways round slowly; rises in a build, pulses on the drop |

## 7. Starter recipes

### Talking skull with moving eyes

```
head                      (root)
  jaw                     (pivot at the hinge)
    tongue_1
      tongue_2
  eye_l      eye_r        (pivot at each eyeball's center)
  eyelid_top_l  eyelid_bot_l
  eyelid_top_r  eyelid_bot_r
  brow_l     brow_r
  horn_l     horn_r       (or ear_l, ear_r)
```

14 bones. Skin each eyeball to its eye bone and each lid to its lid bone.

### Floating boombox / DJ turntable

```
root
  orb_1                   (the body floats)
    speaker_l  speaker_r  (skin only the cones)
    vinyl_1               (the platter, spinning)
    gear_1  gear_2        (counter-turning)
    rotor_1               (a halo on top)
    flame_1_1
      flame_1_2           (a flame on the top)
```

### Multi-legged mech / dragon

```
hips
  spine
    chest
      neck
        head
          jaw
          eye_l  eye_r
          horn_l  horn_r
      wing_l  wing_r        (or wing_inner_l, wing_outer_l)
  leg_1_l  leg_1_r
  leg_2_l  leg_2_r
  leg_3_l  leg_3_r
  tail_1
    tail_2
      tail_3
```

Use `leg_N` (not `thigh` or `upper_leg`) for the legs of a crawler: a body
with `thigh` and `shin` bones dances the humanoid routines instead. A
dancer can wear any of these parts too (a demon with wings, horns, a tail,
moving eyes and a chomping jaw): the body dances its routine and the parts
move live on top, with the feet still on the floor.

## 8. Checking a name

`rigBonePart(name)` in `src/visualizer/model3d-rig.js` tells what a name
becomes: its part (`''` for none), its side (1 left or none, -1 right),
its performer and, for an eyelid, whether it is a lower one.
