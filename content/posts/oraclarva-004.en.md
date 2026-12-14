---
title: "Brain in a Vat 004: The Scorecard and the Failures"
date: 2026-12-05T12:00:00+09:00
tags:
  - simulation
  - brain
  - connectome
  - drosophila
  - oraclarva
  - chemotaxis
  - negative-results
categories:
  - Fun
description: Building an L1 behavioral scorecard against shuffled-wiring controls. Conditioning and lateralized odor coding required the real connectome; crawling and head casting didn't; chemotaxis still fails (PR #42–#52).
---

At the end of the [previous post](/en/posts/oraclarva-003/), three problems were open: one parameter set couldn't keep both learning and crawling, touching the head wouldn't back up, and the larva couldn't track an odor. On top of that, I still didn't know which working behaviors actually came from the connectome.

This covers PRs #42–#52 merged between November 27 and December 2—the last three literally have `negative` in their titles.

---

### Building the L1 scorecard

#42 fixed two macOS-only test failures, so skipping it.

#43 solved the learning-vs-crawling interference by freezing learning parameters (sensory neurons, KCs, MBONs, DANs) and refitting only the motor output weights (v4). Sugar conditioning came back (+1.30 LI, positive on 10/10 seeds). The same PR added the [Tastekin et al. 2018](https://doi.org/10.7554/eLife.38740) stop pathway (PDM-DN → SEZ-DN1 → A27h), where PDM-DN is the brain neuron that fires on odor decrease to halt crawling. Activating PDM-DN kept forward-crawl initiation within 5 s at 0/10 seeds, compared to 9/10 when off.

#44 put together the L1 scorecard: for every behavior, whether it lands inside published L1 ranges and whether three degree- and cell-type-preserving shuffled networks match it. If a shuffled graph passes too, the behavior belongs to the body or optimization rather than the connectome.

The first scorecard had 7 passes, 5 failures, and 2 rows unbuilt. Sugar and punishment conditioning never appeared in shuffled controls, while crawling, PDM-DN stopping, and the neural-response targets all worked just fine in shuffled graphs.

### Adding shuffle controls to every experiment

From #45 onward, every experiment runs identically on the real connectome and three shuffled controls, fitted on training seeds (0–3) and evaluated on test seeds (100–109).

Here we got the first neural-response target separating real from shuffled wiring: tightening ipsilateral KC specificity so contralateral response stays at most 20% of ipsilateral ([Zimmerman et al. 2026](https://doi.org/10.1126/sciadv.aeg1229)). The real connectome passed 10/10 test seeds, while shuffled graphs topped out at 0–4/10 even when refitted specifically for it.

| v5 (test seeds) | Real | Shuffle 1 | Shuffle 2 | Shuffle 3 |
|---|---:|---:|---:|---:|
| Target loss (lower is better) | 7.43 | 25.61 | 12.45 | 11.97 |
| Ipsilateral-only KC seeds | 10/10 | 3/10 | 2/10 | 0/10 |
| Sugar learning index | +1.15 | −0.05 | +0.05 | −0.01 |
| Punishment learning index | −1.84 | −0.14 | +0.05 | −0.01 |
| Crawl speed (µm/s) | 26.7 | 26.8 | 26.2 | 26.7 |

The first four rows separated cleanly; crawl speed was identical across all four.

I also fixed crawl speed here. The 12µm/s from last post bumped to 16.5 in #43, and #44 decomposed the gap to the 31.2µm/s L1 baseline: ~5µm from speed measurement definition, 5µm from over-driving A6, and 4.4µm from cycle duration. Adding the known inhibitory interneuron GVLI ([Itakura et al. 2015](https://doi.org/10.1371/journal.pone.0136660)) in #45 damped the excess A6 drive, reaching 26.8µm/s and 143.5µm/cycle—both inside L1 ranges. Shortening cycle duration directly dropped real-larva kinematic passes from 29/29 to 24/29, so I reverted it.

### Why head touch wouldn't trigger backing up

v6 (#46) added sign fitting for 40 MDN-input neurons and 80 head-touch pathway neurons. It gave the lowest target loss yet and made turning toward stronger odor real-connectome-specific (8/10 vs. 6, 6, 4/10 for shuffles).

Head-touch reversal still failed: backing up needs ~15 Hz on MDN, the real brain hit ~4 Hz, and shuffled graphs hit 9–16 Hz.

Digging in showed this wasn't an optimization failure. [Omamiuda-Ishikawa et al. 2020](https://doi.org/10.1371/journal.pgen.1009120) showed light head touch is sensed by skin C3da neurons and needs MDN, not the nociceptive AMB relay—so the signal likely routes through the VNC. The public brain dataset barely has that pathway: out of 1,183 MDN input contacts, only 4 come from VNC ascending neurons. Shuffled graphs scored higher simply because rewiring leaked touch inputs onto MDN by chance. That missing brain-VNC bridge from the last post bit right here.

In #47 I enabled the C3da → MDN link already sitting in the body circuit. Head touch backed up 10/10 times and silencing MDN stopped it, though every shuffled graph backed up too since the route sits in the body rather than the connectome. Failure to resume forward crawling afterward was fixed by setting Pair1's decay time constant to 2 s (8/10 resumed).

### Detecting odor decrease

Chemotaxis depends on noticing when odor weakens so PDM-DN fires, halts crawling, and lets the larva sweep its head left and right (head casting) to sample the gradient. In our model, PDM-DN stayed flat.

Checking ORN baseline activity explained why: odor receptors were firing at just 0.36 Hz at zero odor, leaving almost nothing to drop below when concentration fell. Setting baseline ORN rate in #47 to the published 7.6 Hz ([Hoare et al. 2011](https://doi.org/10.1371/journal.pone.0022996), measured in L3) got ORN rates dropping on negative gradients, though PDM-DN fired on only 3/10 seeds—still a fail (v7).

### A body that couldn't cast its head

Target M4 tests whether learned odor preference steers actual crawling direction—necessary to claim a conditioned brain navigates toward a rewarded odor.

Initial tests in #47 failed (v6 5/10, v7 6/10). Learning didn't shift steering neuron output, and the body turned out to be the bottleneck: it could only steer by instantaneous left-right gradient difference, and stationary head-sweep range maxed out at 4° versus well over 45° in real L1 larvae.

One motor-neuron spike kept one side's muscles contracted for ~1.8 s, locking the body against bending the other way. #48 added reciprocal contralateral relaxation plus a VNC head-cast oscillator (two mutually inhibiting neurons active only while PDM-DN is on), tuned to 53–57° sweeps.

| Test | Real connectome | Shuffled networks |
|---|---|---|
| Switching on PDM-DN produces alternating head casts | 10/10, peak 44.7° | 10/10 (not specific to the connectome) |
| Turns toward the odor | 8/10, p = 0.014 | 4, 4, 1/10 |
| M4: learning changes where it goes | 10/10, p = 0.002 | 6, 1, 4/10 |

M4 passed and the scorecard hit 16/1/0, though I added a caveat in the docs:

> M4 passes because bending amplitude increased, not because of head casting. PDM-DN barely fires during odor runs, so the casting oscillator stays mostly idle. Real larvae bias post-cast turn acceptance using memory ([Schleyer et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4408773)), which isn't reproduced here.

### Revoking the M4 pass

#49 added kinematic comparisons against real larva turn frequency and bend statistics.

That turned up a bug: the steering circuit wasn't just bending the body, it was generating forward thrust—driving one side hard sped up crawling. Adding mutual left-right inhibition cut that spurious thrust in half (83 to 43µm/s), and rerunning M4 dropped it from 10/10 to 4/10. I revoked the M4 pass.

Chemotaxis itself still failed, with the larva mostly continuing along its initial heading. In real L3 larvae, 81.6% of turns initiate while heading down-gradient; our model sat at 57% versus 50% chance.

The scorecard expanded to 24 rows with 18 passing. New rows for turn rate, bend duty cycle, and cast angle mostly passed, but passed in shuffled controls too, putting them on the body and casting oscillator rather than the connectome.

### Attempts that missed the pre-registered bar

The final three PRs (#50–#52) tried to rescue chemotaxis and all three failed.

From here on I pre-registered settings and pass criteria beforehand (mean navigation index > 0.15, where 0 means movement unrelated to odor) and dropped anything falling short.

#50 switched ORNs to respond to temporal derivative instead of absolute concentration and boosted PDM-DN input 8x. For the first time PDM-DN behaved as expected (1.9 Hz on odor decrease vs. 0.2 Hz on increase), yet navigation index peaked at 0.10—rejected.

#51 caught another floor-friction bug: friction acted only on prior-frame velocity, leaving lateral bending unresisted like a rod in air. Resisting sideways slip doubled turn angles to 16–32°, but navigation index stayed ≤ 0.06—rejected.

#52 inspected post-cast run selection with 180 s runs and pause-during-cast modes. Odor gradients during sweeps did reach PDM-DN (4.3 Hz on peak up-gradient vs. 6.2 Hz down-gradient, with 70% vs. 41% crawl resumption), yet intermediate angles stayed noisy and navigation index stayed ≤ 0.06—rejected.

One useful result came out of #52: combining stop-circuit gain `9e-10` with the sideways-slip-resisting floor puts all four odor-free movement rows inside real larva ranges.

---

### Scorecard progression

| PR | Version | Pass / fail / not built |
|---|---|---|
| #44 | v4 | 7 / 5 / 2 |
| #45 | v5 | 10 / 3 / 2 |
| #46 | v6 | 11 / 2 / 2 |
| #47 | v7 | 14 / 2 / 1 |
| #48 | v7 + head-casting body | 16 / 1 / 0 |
| #49 | v7 + movement statistics rows (24 in total) | 18 of 24 pass |

Right now five rows pass on the real connectome and fail on shuffled controls: ipsilateral KC response, sugar learning, punishment learning, PDM-DN firing on odor decrease (barely passing at 5/10 seeds), and crawl speed (shuffles matched in v5, then dropped to 22.4µm/s in v7 below the 25.7–38.2µm/s L1 range).

Without shuffle controls, watching video alone would make crawling, stopping, casting, and backing up look connectome-driven when most of that comes from the body and hand-added circuits. For now, the connectome itself is cleanly driving conditioning and left-right odor separation. Throwing out M4 after catching the thrust bug and dropping the 0.10 navigation index runs against the 0.15 bar kept the scorecard honest.

Next up is chemotaxis: the brain detects fading odors and the body can sweep its head, but the two aren't closing the loop together yet.
