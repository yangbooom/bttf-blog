---
title: "Brain in a Vat 003: Switching On 3,066 Neurons"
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
description: I loaded the entire public L1 larva connectome and ran it as a spiking neural network. At first it either did nothing or ran out of control. After fitting, it learned to associate an odor with sugar (PR #34–#41).
---

The body from the [previous post](/en/posts/oraclarva-002/) crawls and turns with real motor neurons and muscle fibers, and it runs on a phone, but the brain moving it was a circuit of a couple hundred neurons that I wrote myself. This post keeps the promise from the [first post](/en/posts/oraclarva-001/) and loads the whole connectome. It covers PRs #34–#41, merged over two days on November 26 and 27.

---

### Downloading 5,013 neurons

The L1 larva connectome from [Winding et al. 2023](https://doi.org/10.1126/science.add9330) is hosted on a public [Virtual Fly Brain](https://www.virtualflybrain.org/) server. I downloaded the names, descriptions, connections and licenses of all 5,013 public neurons (#34).

Since it's someone else's server, I limited the script to four requests at a time and cached everything on disk so an interrupted run could pick up where it left off. I also checked every neuron's license, and as of November 25, 2026 all 5,013 were CC BY 4.0. Licenses can change later, though, so the data itself stays in `data/local/` on my machine and never goes into the repository. The repo only holds the download method and the file's SHA-256 hash.

I then compiled the download into a neuron-level connectome (#35). In the table below, a connection means one link from neuron A to neuron B, and a contact means one actual synapse. Two neurons can share several synapses, which is why there are more contacts than connections.

| | Connections | Contacts |
|---|---:|---:|
| All public neurons | 137,247 | 428,975 |
| Between brain neurons | 112,371 | 355,382 |

I checked every connection against both the sending neuron's record and the receiving neuron's record, and none disagreed. Of the 5,013 neurons, 3,066 are labelled as Winding et al. brain neurons (the first post used the paper's figure of 3,016), and the remaining 1,566 are partially reconstructed ventral nerve cord (VNC) neurons and others.

One number didn't add up. The first post said the larva has 548,000 synapses, but I counted about 355,000 contacts inside the brain. Rereading the paper (#36), I found that 548,000 is the number of locations where synapses were found, and only about 75% of those have been assigned to a neuron. I then counted only the contacts between brain neurons, so the smaller number is expected.

### Nobody knows which connections excite and which inhibit

Electron microscope images show which neuron connects to which, but not whether a connection excites or inhibits the next neuron. That depends on the neurotransmitter, which doesn't show up in the images. In this post I'll call excitatory or inhibitory the connection's sign.

I assigned signs in steps (#34). If the data names a neurotransmitter, I use it; if not, I use what most neurons from the same lineage use (based only on this dataset); failing that, I apply a known rule for the cell type; and otherwise the sign stays unknown. That gave a sign to only 21.9% of brain neurons, leaving close to 80% unknown. For the adult fly, [Eckstein et al. 2024](https://doi.org/10.1016/j.cell.2024.03.016) predicted neurotransmitters from electron microscope images, but I couldn't find a similar prediction for the L1 larva data (#36).

I also found a gap between reality and the plan I wrote in March. The plan said the larva connectome includes both the brain and the nerve cord, so the full path from senses to movement would be there. In fact the public nerve cord data covers little more than segment A1, and 85% of the output contacts of neurons running from the brain down to the nerve cord land on fragments nobody has reconstructed yet. The connections inside the brain are all there, but most of the path from brain to body is missing, and that problem comes back in the next post.

### Either nothing happens or everything fires

Each neuron is computed with a LIF model: input raises the neuron's voltage, and when it crosses a threshold the neuron fires a spike and resets. I took the parameter values that [Shiu et al. 2024](https://doi.org/10.1038/s41586-024-07763-9) used for the adult fly brain as they were (#37). For neurons with unknown sign, the code has to be told explicitly to treat them all as excitatory, to switch them all off, or to assign signs at random per seed. A seed is the starting point for random number generation, so a different seed gives a different random set of signs.

When I varied a single synapse strength, `w_syn`, nothing spread at 0.7mV or below, even with input. At 1.0mV and above, nearly every neuron fired nonstop and the activity grew without limit, even with all unknown-sign neurons switched off. Between 0.7 and 0.9mV the network switched from one behavior to the other, but exactly where depended on the seed. With one strength for every synapse, I couldn't find a value where activity spread at a reasonable level and the reward neurons (dopamine neurons) also responded to sugar.

### Finding the neurons that cause runaway activity

With `w_syn` near that boundary, 57% of 60 seeds ran away (#38). I ranked the unknown-sign neurons by how much they contributed to the runaway. Making the top 30 inhibitory stopped 14 of 15 runaway runs, while making 30 randomly chosen neurons inhibitory stopped only 1, so the ranking means something.

Next I fitted a separate synapse strength for each cell type. I wrote [CMA-ES](https://en.wikipedia.org/wiki/CMA-ES), an optimization method that tries many random variations of the values and gradually moves toward better ones, in numpy and used it to fit 14 values: strengths for 13 cell types plus one overall strength for inhibitory connections. The targets came from L1 larva papers. When the larva smells an odor, Kenyon cells (KCs) in the mushroom body, the learning center, should respond only on the side where the odor was smelled ([Zimmerman et al. 2026](https://doi.org/10.1126/sciadv.aeg1229)), and sugar should activate the pPAM dopamine neurons ([Weber et al. 2023](https://doi.org/10.7554/eLife.91387)). I also asked for only about 7% of KCs to respond, but that number comes from adult flies, so it got a low weight.

On the 8 training seeds used for fitting, all 8 met the targets. On 10 test seeds that were never used for fitting, with the odor presented on the opposite side, 6 met the targets and 1 ran away.

In #39 I let CMA-ES fit the signs of those top 30 neurons as well, and runaway on the test seeds dropped from 3 in 10 to none. Some left and right copies of the same neuron ended up with different signs, though, which is unlikely in a real animal. So the docs say plainly that these signs are values that stabilize the network, not the animal's actual signs.

### Remembering an odor with sugar

Larvae learn in the mushroom body. An odor activates KCs, and the KCs signal to output neurons called MBONs. If a reward or punishment arrives at the same time, dopamine neurons (DANs) weaken the connections between those KCs and the MBONs. In #39 I added that rule: only when dopamine is present, the connections between currently active KCs and MBONs get weaker.

I didn't inject a reward signal directly. I stimulated only the four sensory neurons that detect sugar, and the connectome's real wiring carries that signal to the dopamine neurons. The connections from dopamine neurons to MBONs also use only measured contacts.

I measured learning with a learning index (LI). A positive LI means the larva moves toward the odor, a negative one means it avoids the odor, and zero means no preference. The evaluation used 10 test seeds (100–109) that weren't used to choose any values.

| Condition | Mean LI ± SD | Seeds with positive LI | p |
|---|---:|---:|---:|
| Odor paired with sugar | +0.94 ± 0.50 | 10/10 | 0.002 |
| Odor and sugar given separately | +0.02 ± 0.22 | 6/10 | 0.63 |
| Learning rule switched off | 0 | 0/10 | – |
| Odor paired with punishment dopamine neurons | −1.29 ± 0.26 | 0/10 | 0.002 |

Pairing the odor with sugar made the larva prefer it, giving them separately changed nothing, and pairing it with punishment made the larva avoid it. A virtual brain of 3,066 neurons did associative conditioning, the same kind of learning as Pavlov's dogs.

Whoa…

### Is that the connectome, though?

I had to check whether this came from the real wiring, or whether any 3,000 randomly connected neurons would do the same once CMA-ES had tuned them enough. So in #40 I built shuffle controls: fake connectomes that keep each neuron's number of connections and the number of connections between each pair of cell types, but scramble who connects to whom. I then fitted them exactly the same way as the real connectome.

| Network | Test seeds meeting targets | Punishment LI | Sugar LI |
|---|---:|---:|---:|
| Real connectome | 8/10 | −0.60 | +0.26 |
| 3 shuffles keeping cell types | 2, 0, 0 /10 | −0.08 … +0.12 | −0.15 … −0.05 |
| Fully shuffled | 0/10 | +0.02 | +0.00 |

The shuffled networks missed the targets and didn't learn, so learning needs the real wiring. A different set of values that met the targets just as well gave a much lower sugar LI, though, which means the current targets don't determine how strong learning will be.

The same PR rewrote the simulation with numba and made it 11 times faster. One second of all 3,066 neurons now takes 0.057 s to compute, and each neuron's firing rate matches the old code with a correlation of 0.998.

### Connecting the brain to the body

In #40 the brain was finally connected to the body, at a single point. The brain has four MDN neurons, two on each side, and their spikes go into the MDN input of the body's circuit. MDN neurons make the larva move backward.

Stimulating the neurons upstream of MDN made the body crawl 175µm backward in 5 out of 5 runs, and with no input to the brain or with the brain-body link cut, it didn't move. The signal did travel from brain to body, but I had to write this in the docs: "In the fitted brain, MDNs barely respond to real sensory input. The connection works, but the brain doesn't decide to move on its own." That was to be expected, since none of the targets so far had said anything about movement.

### Getting the brain to move the body

#41 added targets for movement output. Touching the head should make MDN fire at least 15 times a second, odor or sugar should keep it at 2 or below, and with no input it should stay at 3 or below. I also connected brain neurons that run down to the tail-end segments (A8/A9) to A27h, the neuron in segment A6 that starts forward crawling.

The best result was that the resting brain, with no stimulus at all, made the body crawl forward in 8 of 10 runs. Each crawl cycle took 5.05 s, inside the range for real L1 larvae (4.10–5.38 s), and with the brain-body link cut the body never crawled. The speed was only 12µm per second, though, far below the 26–38µm per second of real L1 larvae.

Everything else failed. Touching the head made the body back up in 0 of 8 runs. It moved toward an odor in 5 of 10 runs, no better than chance (p = 0.85); the brain could tell which side the odor was on, but the difference was too small to turn the body. Adding the movement targets and refitting wiped out sugar learning and left only punishment learning. And the shuffled networks met the "touching the head makes MDN respond" target more easily than the real one did, so that target doesn't need the real connectome at all.

---

Three problems were left. I couldn't get a brain that learns and a brain that moves the body out of one set of values, touching the head doesn't make it back up, and it can't follow an odor.

The next post works through those problems one by one and builds a scorecard that checks, for each behavior, whether it needs the real connectome. Many of the results there are failures.
