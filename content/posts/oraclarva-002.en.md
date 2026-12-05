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
description: I said I'd start with the connectome, then built the body first. A motor-neuron-to-muscle map, the first neural closed loop, a body that crawls after a single touch, a C++ port and Android (PR #1–#33).
---

The last line of the [previous post](/en/posts/oraclarva-001/) promised that the next post would start by loading and dissecting the connectome data. I built the body first instead.

A brain running on its own gives you no way to check whether it works. Lots of spikes don't mean the brain is doing the right thing, but a body lets you watch whether it crawls and turns properly and measure how far it goes. So I changed the order: build the body, move it with a small neural circuit, and only then attach the real brain.

This post covers PRs #1–#32, merged between late August and mid-September, plus #33, which went in when I came back to the project in late November.

{{< github repo="yangbooom/oraclarva" description="Connectome-driven digital Drosophila larva" >}}

---

### No coded behavior

The rule set in the first PR (#1) shaped everything after it. Signals may only flow in this order:

```text
environment -> receptors -> neurons/synapses -> motor neurons -> muscles -> body physics
```

Physics equations are fine, but code like `if food: turn_left()` is not, and neither is moving the body with an animation. If the larva turns left, the reason has to pass through senses, neurons, motor neurons, muscles and physics in that order.

That rule makes lesion experiments possible. You switch off one neuron in the middle of the circuit and check that everything downstream stops while everything upstream carries on as before. If something downstream keeps moving, there's a shortcut somewhere that I don't know about.

Every number also carries a label for where it came from.

| Label | Meaning |
|---|---|
| `MEASURED_PUBLISHED` | Reported as a measurement in a paper |
| `ANATOMY_DERIVED` | Inferred from anatomy (e.g. reusing the A1 segment's structure for A2–A6) |
| `MODEL_FITTED` | No measurement exists, so I fitted it |

Every output file contains `release_validated: false`, meaning "not validated yet", and it has never been `true`. When a measurement is missing, the code stops instead of inventing a value (it fails closed). That slows things down, but it means I can always tell which values were measured and which ones I fitted.

### A 900µm body

The target is a newly hatched first-instar (L1) larva, because the connectome data comes from an L1 larva.

The trouble is that almost nobody has measured the mechanics of an L1 body. The muscle force and elasticity values from Sun et al. 2022, which I mentioned last time, come from third-instar (L3) larvae. So in #2 I kept the L3 measurements as they were, labelled `observed`, and recorded the values scaled down to L1 size separately as `derived`. The 900µm body length and 150µm maximum width aren't measurements either, so they're labelled `hypothesis`.

The body uses XPBD, a position-based physics method, with a centerline of 13 points. My first version made each of the 12 segments its own volume-preserving ball, but a larva isn't a string of beads. It's one continuous sac around a single body cavity, so in #4 I switched to one connected skin with a constraint that keeps the whole body's volume constant, and rebuilt the Three.js viewer (#3) to match.

### Which motor neuron reaches which muscle

For the brain to move the body, I needed a map of which muscle each motor neuron connects to. I took the motor neuron IDs from the supplementary data of [Zarin et al. 2019](https://doi.org/10.7554/eLife.51781), matched them to the neuron names in the current public dataset, and listed the target muscles of 58 motor neurons (#5). Three IDs couldn't be found in the public data, so they stay marked as not found. For the muscles, I listed 358 muscle fibers across segments A1–A6 on both sides (#6). I left out the thoracic (T1–T3) and tail-end (A8) muscles because there was no source for them.

To judge whether the body crawls correctly, I used [data published by Greaney and colleagues](https://doi.org/10.6084/m9.figshare.31510339.v1). It records how far, how fast and for how long each segment shortens while 18 L1 larvae crawl, and I took the range between the lowest 10% and highest 10% of those animals as normal (#6). Later I split the 18 into 12 calibration animals, used for fitting, and 6 test animals that I don't look at while fitting and compare against only once at the end. Data held back this way is called held-out data.

### 91 neurons, 15.8µm

In #8 the loop closed for the first time, meaning the body's movement fed back into the neurons.

```text
tail touch -> sensory neurons -> premotor neurons -> 58 motor neurons
  -> muscle contraction -> 358 muscle fibers -> body (13 points) -> body-state sensing -> back to neurons
```

With 91 neurons and 90 synapses, a single touch on the tail moved the body 15.8µm forward. That's less than 2% of its length, but nothing in the code told it to move forward.

![91-neuron closed-loop larva](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_closed_loop.gif)

The lesion experiments behaved as expected. Without a stimulus there were no spikes and no movement, and switching off the premotor neurons in segment A4 removed all motor activity from A4 forward to T3. The interesting case was switching off the A4 muscles. The A4 motor neurons still fired, but since the muscles didn't shorten, nothing reached the body-state sensors and the segment in front didn't follow. The contraction wave needs sensory feedback from the body to travel forward, and the circuit structure shows that directly.

The same PR ported everything to C++17. The Python version is the reference, and the C++ version passes only if it produces the same spike count and first-spike time for every neuron and the same body coordinates in every frame. Because the end goal is running on a phone, every later stage kept this parity check.

### Left and right, up and down, and an environment

The next few days went into adding features. In #9, 126 neurons gave the larva left-right turning: stimulating only the left sensor turns it 2.46°, stimulating only the right turns it exactly the other way, and equal input keeps it straight. In #10 I added sensors above and below for four in total and grew the circuit to 168 neurons, and the body climbed a 20% slope and steered around a ball before touching it. Nothing tells it to avoid the ball; the four sensors pick up different distances, and that difference passes through the circuit and contracts the left and right muscles unevenly. In #11, light, temperature and odor became values with physical units, read at four points on the surface of the moving head.

![Free 3D, slope, obstacle](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_spatial_environment.gif)

The circuits up to this point took structural hints from papers, but I chose most of the connections and strengths myself. By the labels, nearly everything was `ANATOMY_DERIVED` or `MODEL_FITTED`.

### Following one real circuit all the way

From #12 on, I followed one real, published L1 circuit from the light-sensing cells to the muscles. I took the L1 visual circuit data from [Larderet et al. 2017](https://doi.org/10.7554/eLife.28387) and found the downstream connections in the public connectome (#13, #14).

```text
light-sensing cells -> PVL09/pOLP -> LHN -> CPf (a neuron running from brain to body)
  -> A03o (premotor neuron in segment A1) -> 14 A1 motor neurons
```

With brighter light on the right, each stage fires its first spike in this order:

| Stage | First spike |
|---|---:|
| Light-sensing cells (Rh5/Rh6) | 0.011 s |
| PVL09/pOLP | 0.029 s |
| LHN | 0.057 s |
| CPf | 0.061 s |
| A03o (A1) | 0.062 s |
| A1 motor neurons | 0.063 s |

Switching off just the two A03o neurons left the 1,669 spikes upstream untouched, and the body didn't move at all.

The limits of the public data showed up here too. A03o exists in the public data only for segment A1, so A2–A6 got stand-in neurons without IDs (#15) and A7 was left empty. That left 146 of the 358 muscle fibers connected to motor neurons, and the other 212 stay deliberately still (#16).

![L1 visual connectome body loop](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_l1_visual_connectome.gif)

After that I computed how active each muscle fiber is (#17), set where each fiber attaches and how hard it pulls (#18), and finally made those fibers' pull move the body (#20). The per-segment approximation that had been moving the body until then was switched off.

### One touch, three crawls

In #21 the body's state went back into the senses. The length, stretch and shortening speed of segments A1–A6 are read directly from the body and received by dbd, a real sensory neuron in segment A1 that detects stretching. Figure 7D of [Greaney et al. 2023](https://doi.org/10.3389/fncir.2023.1223334) shows 7 connections between dbd and motor neurons. I recorded all 7 and ran the 3 that connect to motor neurons already in the model.

Then in #22, one touch on the tail sent a contraction wave from the tail (A6) toward the head (A1) three times. There was no repeated stimulus and no crawl command: when one segment shortens, the next segment's sensor feels it, and that makes the next segment shorten.

I fitted the values on the 12 calibration animals and compared against the 6 test animals exactly once. The time per crawl cycle (5.0 s), the distance per cycle (145.9µm) and the wave speed (1.67 segments per second) matched. How much each segment shortened and the fraction of time it stayed shortened did not match any of the 6. The speed and rhythm were right and the shape of the contraction was wrong, so `release_validated` stayed `false`.

### A bug that counted backward as forward

Around this time I found two bugs.

I fixed the first in #25. A black dot on the larva's head in the GIF looked like an eye, but it was a marker I had drawn to show where the head was, so I removed it. While looking at it, though, I found a bigger problem. In the code, point 0 is the head and the +x direction points toward the tail, yet forward progress was judged as "moved toward +x". The code was counting anatomically backward motion as forward. In the same PR I fixed floor friction, which was applied only to the previous frame's velocity and so let the current frame's muscle force slip past it.

The second was #26. After the first fix the final result was 300µm forward and I thought the problem was solved, until I watched the GIF again and saw the body sliding far back and forth. The coordinates showed it moving backward in 181 of 487 frames, with the largest retreat at 476µm, half the body length. The old check only asked whether the body ended up ahead, so it missed this.

I cut how strongly muscle force moves the body to a tenth, and changed the floor so it grips the body in one direction only, imitating the small spikes on a real larva's skin. I also added checks every 1ms that backward movement stays under 25µm and that at least 80% of the distance moved is forward.

| | Before | After |
|---|---:|---:|
| Largest backward movement | 476.2 µm | 16.6 µm |
| Final forward distance | 300.0 µm | 467.5 µm |
| Share of movement that was forward | – | 83% |

![Corrected repeat crawl](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_repeat_crawl.gif)

I made these fixes after I had already seen the results on the 6 test animals. The fixed model matched all 6 when I compared again, but it was a retake after seeing the answers, so I didn't record it as passing independent validation.

### Onto a phone

The goal from the start was to run this on a phone. In #23 the C++ core computed the whole repeated crawl by itself, at 164 neurons, 307 synapses and 146 muscle fibers, with every spike matching Python and body coordinates within 4e-8µm. #24 wrapped it in a C interface with only three operations: reset, advance 1ms and read the current state. The rendering code can read the body's state but never change it. On an ARM server it ran 28.5 times faster than real time and used 16.8MB of memory.

#27 moved the light environment into C++ as well. Light from one side turns the larva 3.83°, light from the other side turns it 3.83° the other way, and cutting the right-side sensors stops it from turning. #28 built the Android app. Kotlin handles only the app lifecycle, light and touch input, and OpenGL drawing, while the larva itself is computed in C++. The APK built for arm64 and x86_64, but when I tried an x86 emulator on the ARM server, ADB never connected in two hours, so I didn't claim the app ran on an emulator. In #29 I ran an observation screen on ReDroid, an Android 13 that runs on a server. You can drag the light around, place obstacles and pause, and it ran for more than nine minutes without crashing.

![Habitat UI on Android](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/habitat-ui-redroid.png)

### Forward, backward, and bending in more than one place

In mid-September I went back to the Python version to clean up the basics. #30 added both forward and backward crawling: touching the tail sends the wave from tail to head and the larva moves forward, and touching the head sends it the other way and the larva backs up. The first forward cycle passed all 29 comparisons against the 12 calibration animals (140.7µm per cycle, 26.4µm per second, 5.32 s per cycle).

When I added turning in #31, the body bent at a single joint between segments A1 and A2, like a hinge. Real larvae don't bend that way, so I spread the signal across A1, A2 and A3 and added a check that fails if any one joint takes more than 35% of the total bend. The result was 28%. #32 then removed the shortcut formula that had been bending the body, so that only the pull of 17 pairs of real muscle fibers bends it. The turn shrank to 0.72°, but the muscles are now the thing doing the bending.

![Named-fiber attachment steering](https://raw.githubusercontent.com/yangbooom/oraclarva/fcd6af6169f2a938257658c5159fb4db675fb1f5/docs/assets/oraclarva_named_fiber_steering_v1.gif)

### Back after two and a half months, fixing a rotation bug

After September 14 I left the project alone for a while. I picked it up again on November 25, and #33 was the first thing I merged.

The #32 body took the force of a muscle pulling on the edge of the body and moved it straight onto the centerline, throwing away how far from the center the muscle was pulling. As a result, a muscle pulling on its own body could rotate the whole body, which is physically impossible: forces inside a body can't turn the whole body unless it pushes against something outside, like the floor. So I gave each of the 13 points a direction and let each one twist around the body's axis. The forces and rotation that muscles produce inside the body now add up to zero, and from here on, if the larva turns or moves forward, it has to be because it pushed on the floor.

---

By now the body uses real motor neurons and muscle fibers, gets compared against measurements from real larvae, gives the same results in Python and C++, and runs on Android. But the brain moving it had a couple hundred neurons at most, and apart from one visual pathway taken straight from a paper, I had written that circuit myself.

The next post keeps the promise from the first one: load the entire public L1 connectome, about 3,000 neurons, and run it. At first, it didn't work at all.
