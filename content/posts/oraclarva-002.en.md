---
title: "Brain in a Vat 002: Body Before Brain"
date: 2026-12-05T10:00:00+09:00
tags:
  - simulation
  - brain
  - connectome
  - drosophila
  - oraclarva
  - xpbd
  - android
categories:
  - Fun
description: I planned to start with the connectome and built the body first instead. Motor-neuron-to-muscle mapping, the first closed loop, a crawling body, C++ port, and Android (PR #1–#33).
---

At the end of the [previous post](/en/posts/oraclarva-001/), I said I'd start by loading and dissecting the connectome data. I ended up building the body first.

Running a brain on its own gives you no way to tell if it's doing anything useful—plenty of spikes doesn't mean it's working. With a body, you can watch whether it crawls or turns and measure the numbers directly. So I flipped the order: build the body, drive it with a small neural circuit first, and plug in the real brain later.

This covers PRs #1–#32 merged between late August and mid-September, plus #33 when I picked the repo back up in late November.

{{< github repo="yangbooom/oraclarva" description="Connectome-driven digital Drosophila larva" >}}

---

### No hardcoded behavior

The rule from PR #1 set the constraints for everything after it. Signals only flow one way down this chain:

```text
environment -> receptors -> neurons/synapses -> motor neurons -> muscles -> body physics
```

Physics equations are fine, but `if food: turn_left()` or keyframe animation is off-limits. If the larva turns left, it has to come out of receptors, neurons, motor neurons, muscles, and body physics in that order.

That makes lesion experiments meaningful. If you silence a neuron mid-circuit, everything downstream has to stop while everything upstream keeps firing. If something downstream still moves, there's an unintended shortcut somewhere.

Every number also gets a provenance label:

| Label | Meaning |
|---|---|
| `MEASURED_PUBLISHED` | Reported as a measurement in a paper |
| `ANATOMY_DERIVED` | Inferred from anatomy (e.g., reusing A1 segment structure for A2–A6) |
| `MODEL_FITTED` | No measurement exists, so I fitted it |

Every output file carries `release_validated: false` and has never flipped to `true`. Missing measurements make the code fail closed instead of making up defaults. Progress is slower that way, but it keeps measured numbers and fitted ones separate.

### A 900µm body

The target is a newly hatched first-instar (L1) larva, since the connectome data is from an L1 larva.

The catch is that almost nobody has measured the mechanics of an L1 body. The muscle force and elasticity numbers from Sun et al. 2022 came from third-instar (L3) larvae. In #2 I kept the L3 measurements as `observed` and stored the scaled-down L1 values separately as `derived`. Body length (900µm) and max width (150µm) aren't direct measurements either, so they're marked `hypothesis`.

The body runs on XPBD (position-based physics) with a 13-point centerline. My first draft modeled the 12 segments as separate volume-preserving spheres, but a larva isn't a string of beads—it's a single fluid-filled sac. In #4 I switched to one continuous skin with a global volume constraint, and rebuilt the Three.js viewer (#3) to match.

### Mapping motor neurons to muscles

To drive the body from the brain, I needed a map from each motor neuron to its target muscle. I matched the motor neuron IDs from the supplementary tables of [Zarin et al. 2019](https://doi.org/10.7554/eLife.51781) to current public neuron names, covering 58 motor neurons (#5) and leaving 3 missing IDs unmapped. On the muscle side, I listed 358 muscle fibers across segments A1–A6 bilaterally (#6), skipping thoracic (T1–T3) and tail-end (A8) muscles for lack of source data.

For a ground-truth crawl baseline, I used [Greaney et al.'s dataset](https://doi.org/10.6084/m9.figshare.31510339.v1), which tracks contraction amplitude, speed, and duration per segment across 18 L1 larvae. I took the 10th–90th percentile band as the normal range (#6), and later split the 18 animals into 12 calibration larvae for fitting and 6 held-out larvae checked once at the end.

### 91 neurons, 15.8µm

In #8 the closed loop ran for the first time, feeding body motion back into sensory neurons:

```text
tail touch -> sensory neurons -> premotor neurons -> 58 motor neurons
  -> muscle contraction -> 358 muscle fibers -> body (13 points) -> proprioception -> back to neurons
```

With 91 neurons and 90 synapses, a single tail touch moved the body 15.8µm forward—under 2% of body length, with zero hardcoded forward logic.

![91-neuron closed-loop larva](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_closed_loop.gif)

Lesion tests matched expectations. With no stimulus there were no spikes and no motion, and silencing A4 premotor neurons halted activity from A4 forward to T3. Silencing A4 muscles directly gave the same result: A4 motor neurons still fired, but without contraction nothing reached proprioception, so the next segment didn't trigger. The contraction wave needs sensory feedback from the body to propagate forward.

The same PR added a C++17 port. Python serves as the reference, and the C++ build only passes parity if every neuron's spike count, first-spike time, and every frame's body coordinates match. Since the target is running on a phone, every later PR kept this parity check.

### Steering and 3D environments

Over the next few PRs I expanded the sensors and environment. In #9, 126 neurons added left-right steering: stimulating only the left sensor turns 2.46°, the right turns symmetrically the other way, and equal input goes straight. In #10, adding dorsal and ventral receptors (4 total, 168 neurons) let the body climb a 20% slope and steer around a ball before hitting it, purely from distance differences across the four receptors creating asymmetric muscle contraction. In #11, light, temperature, and odor became physical fields sampled at four points on the moving head surface.

![Free 3D, slope, obstacle](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_spatial_environment.gif)

Still, these circuits only borrowed structural hints from papers—most weights and wiring were hand-tuned (`ANATOMY_DERIVED` or `MODEL_FITTED`).

### Tracing one real circuit end-to-end

From #12 onward, I traced a published L1 circuit from photoreceptors down to muscles, pulling the L1 visual pathway from [Larderet et al. 2017](https://doi.org/10.7554/eLife.28387) and wiring up the downstream links from the public connectome (#13, #14).

```text
photoreceptors -> PVL09/pOLP -> LHN -> CPf (brain-to-body descending neuron)
  -> A03o (A1 premotor neuron) -> 14 A1 motor neurons
```

With brighter light on the right, each layer fires its first spike in order:

| Stage | First spike |
|---|---:|
| Photoreceptors (Rh5/Rh6) | 0.011 s |
| PVL09/pOLP | 0.029 s |
| LHN | 0.057 s |
| CPf | 0.061 s |
| A03o (A1) | 0.062 s |
| A1 motor neurons | 0.063 s |

Silencing just the two A03o neurons left 1,669 spikes firing upstream while stopping body movement completely.

Data gaps showed up here too: A03o only exists for segment A1 in the public dataset, so A2–A6 got un-ID'd stand-in neurons (#15) and A7 stayed empty. Only 146 of the 358 muscle fibers ended up connected to motor neurons, leaving the other 212 intentionally idle (#16).

![L1 visual connectome body loop](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_l1_visual_connectome.gif)

Next came per-fiber activation (#17), attachment geometry and force vectors (#18), and finally driving the body with individual muscle fibers (#20), turning off the earlier per-segment approximation.

### One touch, three crawls

In #21, segment length, stretch, and contraction velocity from A1–A6 fed back into dbd, a real A1 stretch-sensory neuron. I recorded all 7 dbd-to-motor-neuron pairs from Figure 7D of [Greaney et al. 2023](https://doi.org/10.3389/fncir.2023.1223334) and enabled the 3 pairs whose motor neurons exist in the model.

In #22, a single tail touch sent three consecutive contraction waves from tail (A6) to head (A1), with each segment's contraction triggering the next segment's stretch feedback.

After fitting on the 12 calibration larvae, a single check against the 6 held-out larvae matched cycle duration (5.0 s), distance per cycle (145.9µm), and wave speed (1.67 segments/s). Peak contraction amplitude and duty cycle missed all 6, though, so `release_validated` stayed `false`.

### Counting backward as forward

Around this point I caught two physics bugs.

First, in #25, I went in to delete a black dot on the larva's head in the GIF that looked like an eye—just a marker I had drawn—and noticed something worse. Point 0 is the head and +x points toward the tail, yet the code checked "+x motion" as forward progress. It had been scoring backward crawling as forward. In the same PR I fixed floor friction, which was only applied to the previous frame's velocity and let current-frame muscle forces slip past it.

Second, #26: after the first fix, final displacement was 300µm forward, which looked fine until I rewatched the GIF and saw the body sliding wildly back and forth. Coordinates showed backward motion in 181 of 487 frames, retreating up to 476µm (half a body length). The old test only checked the final position.

I cut muscle-force gain by 10x and gave the floor anisotropic friction so it resists backward slip (mimicking larval denticle bands). I also added per-millisecond checks requiring backward excursion under 25µm and forward ratio at least 80%.

| | Before | After |
|---|---:|---:|
| Max backward excursion | 476.2 µm | 16.6 µm |
| Final forward distance | 300.0 µm | 467.5 µm |
| Forward movement ratio | – | 83% |

![Corrected repeat crawl](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_repeat_crawl.gif)

Since these fixes happened after seeing the 6 held-out results, I didn't count the passing re-run as independent validation.

### Moving onto a phone

Because the target was running on mobile, #23 got the C++ core simulating the full repeated crawl (164 neurons, 307 synapses, 146 muscle fibers), matching every Python spike and staying within 4e-8µm on body coordinates. #24 wrapped it in a three-function C ABI (reset, step 1ms, read state) that ran 28.5x faster than real time on an ARM server in 16.8MB of RAM.

#27 moved the light field into C++: light from one side turns 3.83°, light from the other side turns -3.83°, and cutting right-side sensors stops turning. #28 built the Android app with Kotlin handling only lifecycle, touch/light UI, and OpenGL rendering. Both arm64 and x86_64 APKs built cleanly, though an x86 emulator on the ARM server failed to attach ADB after two hours so I left emulator execution unverified. In #29 I ran the UI on ReDroid (Android 13 in a container), dragging the light source and placing obstacles for over 9 minutes without a crash.

![Habitat UI on Android](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/habitat-ui-redroid.png)

### Forward, backward, and avoiding a single hinge

In mid-September I went back to Python to clean up basic locomotion. #30 added bidirectional crawling: touching the tail sends a tail-to-head wave forward, and touching the head sends a head-to-tail wave backward. The first forward cycle passed all 29 checks against the 12 calibration larvae (140.7µm/cycle, 26.4µm/s, 5.32 s/cycle).

When #31 added turning, the body bent at a single hinge between A1 and A2. Distributing the turn signal across A1–A3 and capping single-joint bend share at 35% brought it down to 28%. #32 replaced the bend shortcut formula with 17 pairs of named muscle fibers doing the actual pulling; turn angle dropped to 0.72°, but it's all real muscles now.

![Named-fiber attachment steering](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_named_fiber_steering_v1.gif)

### Back after two and a half months: fixing internal torque

After September 14 I paused the project until November 25, starting back with #33.

Through #32, pulling forces at the edge of the body were transferred onto the centerline without tracking the moment arm. That allowed internal muscles to generate net torque and rotate the whole body in empty space—physically impossible without pushing against the floor. Adding orientation to each of the 13 centerline nodes so segments can twist along the body axis brought net internal force and torque back to zero; any rotation or translation now has to come from floor contact.

---

At this point the body uses real motor neurons and muscle fibers, gets checked against real larva kinematics, passes Python/C++ parity, and runs on Android. The brain driving it, though, was still under ~200 neurons and mostly hand-wired aside from one visual pathway.

Next time, I'll load the full public L1 connectome (~3,000 neurons) and plug it in.
