---
title: "Brain in a Vat 003: Turning On 3,066 Neurons"
date: 2026-12-05T11:00:00+09:00
tags:
  - simulation
  - brain
  - connectome
  - drosophila
  - oraclarva
  - snn
  - cma-es
categories:
  - Fun
description: Loading the entire public L1 larva connectome into a spiking neural network. Getting past silence and runaway firing, then reproducing odor-sugar associative learning (PR #34–#41).
---

The body from the [previous post](/en/posts/oraclarva-002/) crawls and turns with real motor neurons and muscle fibers and runs on Android, but the brain driving it was a ~200-neuron hand-wired circuit. Keeping the promise from the [first post](/en/posts/oraclarva-001/), this one loads the whole L1 connectome. It covers PRs #34–#41, merged over November 26 and 27.

---

### Downloading 5,013 neurons

The L1 larva connectome from [Winding et al. 2023](https://doi.org/10.1126/science.add9330) lives on a public [Virtual Fly Brain](https://www.virtualflybrain.org/) server. I downloaded the names, metadata, connectivity, and licenses for all 5,013 public neurons (#34).

Since it's someone else's server, I capped concurrency at 4 requests and cached responses on disk to resume interrupted runs. All 5,013 neurons were licensed CC BY 4.0 as of November 25, 2026. Because licenses can change, the raw data stays in `data/local/` outside git, while the repo holds only the fetch script and SHA-256 checksums.

I compiled the dump into a neuron-level graph (#35). Below, a connection is a directed A→B edge and a contact is an individual synapse (two neurons often share multiple contacts).

| | Connections | Contacts |
|---|---:|---:|
| All public neurons | 137,247 | 428,975 |
| Between brain neurons | 112,371 | 355,382 |

I cross-checked every edge between presynaptic and postsynaptic records with zero mismatches. Of the 5,013 neurons, 3,066 are labeled as Winding et al. brain neurons (the first post cited the paper's 3,016 count); the other 1,566 are mostly partially reconstructed ventral nerve cord (VNC) neurons.

One discrepancy worth noting: the first post cited 548,000 synapses, whereas my brain-only count came out around 355,000 contacts. Re-checking the paper (#36), 548,000 is total synaptic sites, of which ~75% are assigned to reconstructed neurons, and filtering down to brain-to-brain contacts explains the lower count.

### Excitatory or inhibitory is mostly unknown

EM reconstruction tells you who connects to whom, not whether a synapse excites or inhibits its target—neurotransmitters don't show up in the imagery.

I assigned signs in stages (#34): annotated neurotransmitter first, then lineage majority vote (within this dataset only), then known cell-type rules, leaving the rest unknown. That covered only 21.9% of brain neurons, leaving nearly 80% unknown. While [Eckstein et al. 2024](https://doi.org/10.1016/j.cell.2024.03.016) predicted neurotransmitters from EM in the adult fly, no equivalent predictions existed for the L1 dataset (#36).

I also hit a mismatch with my March plan, which assumed the connectome included a complete path from sensory input to motor output. In reality, the public VNC stops mostly around segment A1, and 85% of descending brain-to-VNC output contacts terminate on unreconstructed fragments. The brain graph is complete, while the bridge down to the body is mostly missing—something that keeps biting in the next post.

### Between silence and runaway firing

Each neuron runs a LIF model using the adult brain parameters from [Shiu et al. 2024](https://doi.org/10.1038/s41586-024-07763-9) verbatim (#37). Unknown-sign neurons have to be explicitly set to all-excitatory, silenced, or randomly signed per seed.

Sweeping a uniform synapse weight `w_syn`, nothing propagated at 0.7mV or below, while at 1.0mV or above nearly the entire brain saturated in runaway firing—even with all unknown-sign neurons silenced. The transition sits between 0.7 and 0.9mV depending on the seed, and no single uniform weight let activity propagate stably while still getting dopamine reward neurons to respond to sugar.

### Isolating the neurons driving runaway

Sitting near the threshold at `w_syn`, 57% of 60 random seeds blew up (#38). Ranking unknown-sign neurons by how much they contributed to runaway and flipping the top 30 inhibitory stopped 14 of 15 blowing-up seeds, compared to 1 of 15 when flipping 30 random neurons.

Next I wrote CMA-ES in numpy to fit 14 parameters: 13 cell-type synaptic weights plus one shared inhibitory weight. Targets came from L1 literature: odor input should activate Kenyon cells (KCs) on the ipsilateral side only ([Zimmerman et al. 2026](https://doi.org/10.1126/sciadv.aeg1229)), and sugar input should drive pPAM dopamine neurons ([Weber et al. 2023](https://doi.org/10.7554/eLife.91387)). I added a weak penalty aiming for ~7% KC sparsity, borrowed from adult fly data.

All 8 training seeds passed; on 10 held-out test seeds with odor switched to the opposite side, 6 passed and 1 blew up. In #39 I let CMA-ES tune the signs of those top 30 neurons as well, dropping test-seed runaway from 3/10 to 0/10. Because left-right pairs occasionally took opposite signs—unlikely biologically—the docs mark those fitted signs purely as stabilization parameters rather than inferred biology.

### Odor-sugar conditioning

Larval associative learning happens in the mushroom body: odors activate KCs, which drive MBON output neurons, and coincident dopamine (DAN) activity depresses active KC→MBON synapses. I added that plasticity rule in #39.

Instead of injecting a synthetic reward flag, I stimulated only the four sugar-sensing neurons and let real connectome wiring carry the signal to pPAM DANs, using only measured DAN→MBON contacts.

Learning index (LI) is positive for attraction, negative for avoidance, and zero for neutral. Evaluated across 10 untouched test seeds (100–109):

| Condition | Mean LI ± SD | Seeds with positive LI | p |
|---|---:|---:|---:|
| Odor paired with sugar | +0.94 ± 0.50 | 10/10 | 0.002 |
| Odor and sugar given separately | +0.02 ± 0.22 | 6/10 | 0.63 |
| Learning rule switched off | 0 | 0/10 | – |
| Odor paired with punishment dopamine neurons | −1.29 ± 0.26 | 0/10 | 0.002 |

Odor paired with sugar produces attraction, unpaired gives nothing, and pairing with punishment DANs produces avoidance—classical conditioning emerging out of the 3,066-neuron connectome graph.

### Checking if the connectome actually matters

To verify this depended on real wiring rather than CMA-ES tuning any 3,000-neuron graph, #40 built shuffle controls that preserve per-neuron degrees and cell-type-to-cell-type edge counts while rewiring individual partners, then ran the exact same fitting pipeline.

| Network | Test seeds meeting targets | Punishment LI | Sugar LI |
|---|---:|---:|---:|
| Real connectome | 8/10 | −0.60 | +0.26 |
| 3 shuffles keeping cell types | 2, 0, 0 /10 | −0.08 … +0.12 | −0.15 … −0.05 |
| Fully shuffled | 0/10 | +0.02 | +0.00 |

The shuffled networks failed both the response targets and conditioning. Another fitted parameter set with similar target loss gave weaker sugar LI, though, showing the current targets don't fully constrain learning strength.

The same PR rewrote the SNN loop in numba for an 11x speedup: 1 s of 3,066 neurons now runs in 0.057 s with a 0.998 firing-rate correlation to the original code.

### Wiring the brain to the body

#40 connected brain and body at a single interface: spikes from the brain's four MDN neurons (two per side) feed the MDN backward-crawl input in the body circuit.

Stimulating upstream of MDN drove 175µm of backward crawling in 5 of 5 runs, while no input or cutting the link produced zero motion. Under normal sensory input, though, MDNs stayed silent—the connection worked, but the brain never chose to fire them on its own since no movement targets had been included yet.

### Adding movement targets

#41 added motor targets: head touch should drive MDN ≥ 15 Hz, odor or sugar ≤ 2 Hz, and baseline ≤ 3 Hz. I also wired descending brain neurons targeting A8/A9 into A27h in A6 to trigger forward crawling.

Unexpectedly, the unstimulated resting brain got the body crawling forward in 8 of 10 runs, with a 5.05 s cycle duration inside the real L1 range (4.10–5.38 s), and 0 of 10 when severed. Speed was only 12µm/s, though, well short of the real 26–38µm/s.

Everything else failed: head touch triggered backward crawling in 0 of 8 runs, and chemotaxis hit only 5 of 10 toward odor (p = 0.85)—the brain separated left vs. right odor, just not strongly enough to steer. Refitting with movement targets also broke sugar learning (leaving only punishment learning), and shuffled graphs hit the head-touch MDN target even more easily than the real connectome.

---

Three gaps remained: one parameter set couldn't preserve both learning and movement, head touch wouldn't back up, and the larva couldn't track odor. Next, I built a scorecard to test which behaviors actually require the real connectome.
