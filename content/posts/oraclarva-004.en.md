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
description: I built a scorecard that checks whether each behavior needs the real connectome. Learning and memory did; crawling and head casting didn't. Following an odor still doesn't work (PR #42–#52).
---

The [previous post](/en/posts/oraclarva-003/) ended with three open problems: I couldn't get a brain that learns and a brain that moves the body from one set of values, touching the head didn't make the larva back up, and it couldn't follow an odor. A fourth problem bothered me more: I didn't know which of the working behaviors actually came from the connectome.

This post covers PRs #42–#52, merged over six days from November 27 to December 2. The last three of the eleven have `negative` (a failed result) in their titles.

A few terms come up repeatedly. A shuffled network is a fake connectome made by randomly rearranging the real one's connections, while keeping each neuron's number of connections and the number of connections between each pair of cell types; I compare against three of them. Training seeds (0–3) are used for fitting and test seeds (100–109) only for evaluation. PDM-DN is a brain neuron that fires when an odor gets weaker and makes the larva stop. Head casting is what a larva does after stopping: it sweeps its head left and right to find where the odor is stronger.

---

### Building a scorecard

#42 fixed two tests that only failed on macOS, so I'll skip it.

#43 dealt with the conflict between learning and movement. I froze the values for everything involved in learning (sensory neurons, KCs, MBONs, dopamine neurons) and refitted only the output side that moves the body. In this version, v4, sugar learning came back (learning index +1.30, positive on all 10 seeds). The same PR added the stop circuit described by [Tastekin et al. 2018](https://doi.org/10.7554/eLife.38740), PDM-DN → SEZ-DN1 → A27h. With PDM-DN switched on in the brain, crawling started within 5 s on 0 of 10 seeds, compared with 9 of 10 when it was off.

#44 built the L1 scorecard. For each behavior it records whether the result falls inside the range reported in L1 larva papers, and whether the three shuffled networks produce the same result. If a shuffled network can do it too, the behavior came from the body or the fitting rather than the connectome, so the second column matters more.

The first scorecard showed 7 passes, 5 failures and 2 rows not yet built. The comparison with the shuffled networks surprised me. Sugar and punishment learning didn't appear in the shuffled networks, but crawling, stopping via PDM-DN and the neuron-response targets all worked there just as well.

### A shuffle control for every experiment

So from #45 on, every experiment runs identically on the real connectome and the three shuffled networks, with values fitted on the training seeds and evaluation on the test seeds.

This is where a neuron-response target first separated the real connectome from the shuffles. I tightened the requirement that KCs respond only on the side where the odor was smelled, so that the response on the other side had to be at most 20% of the same-side response ([Zimmerman et al. 2026](https://doi.org/10.1126/sciadv.aeg1229)). The real connectome passed on all 10 test seeds, while the shuffled networks passed on 0–4 of 10 even when refitted specifically for this target.

| v5 (test seeds) | Real | Shuffle 1 | Shuffle 2 | Shuffle 3 |
|---|---:|---:|---:|---:|
| Distance from targets (lower is better) | 7.43 | 25.61 | 12.45 | 11.97 |
| Seeds where KCs responded on the same side only | 10/10 | 3/10 | 2/10 | 0/10 |
| Sugar learning index | +1.15 | −0.05 | +0.05 | −0.01 |
| Punishment learning index | −1.84 | −0.14 | +0.05 | −0.01 |
| Crawl speed (µm/s) | 26.7 | 26.8 | 26.2 | 26.7 |

Only the real connectome did well on the top four rows, but crawl speed was about the same on all four networks.

I fixed the speed around this time too. The 12µm per second from last post rose to 16.5 in #43. In #44 I broke down the gap to the real L1 figure of 31.2µm per second: about 5µm came from how speed was measured, 5µm from the brain sending too much signal to segment A6, and 4.4µm from how long each crawl cycle took. In #45, GVLI, a known inhibitory neuron ([Itakura et al. 2015](https://doi.org/10.1371/journal.pone.0136660)), blocked the extra signal to A6, which brought speed to 26.8µm per second and the distance per cycle to 143.5µm, both inside the L1 range. I also tried shortening the crawl cycle, but that dropped the comparisons against real larva data from 29 of 29 passing to 24, so I dropped it.

### Why touching the head doesn't make it back up

v6, built in #46, also fitted the signs of 40 neurons that feed into MDN and 80 neurons on the head-touch pathway. It had the smallest distance from the targets so far, and turning toward a stronger odor became a behavior only the real connectome produced (8 of 10 runs, versus 6, 6 and 4 for the shuffles).

Backing up after a head touch still failed. The body needs MDN to fire about 15 times a second to back up, the real connectome's brain only reached about 4, and the shuffled networks actually managed 9–16.

The cause turned out not to be the fitting. [Omamiuda-Ishikawa et al. 2020](https://doi.org/10.1371/journal.pgen.1009120) showed that a light touch to a larva's head is sensed by C3da neurons in the skin, and that backing up in response needs MDN but not the AMB neurons that relay noxious input to MDN. The paper doesn't trace the exact route, but since the skin's sensory neurons project into the nerve cord, I'm assuming the signal reaches MDN through it. The public brain data barely contains such a route. Of the 1,183 input contacts MDN receives, only 4 come from neurons rising from the nerve cord. The shuffled networks did better because rearranging the connections spread the touch signal around and some of it happened to reach MDN. This is the missing path from brain to body I mentioned last time.

In #47 I switched on the C3da → MDN route that already existed in the body's circuit. Touching the head then made the larva back up in 10 of 10 runs, and switching off MDN stopped it completely. But because that route lives in the body rather than the brain, every shuffled network backed up too, and I recorded in the docs that this behavior doesn't depend on the connectome. The larva also failed to crawl forward again after backing up, which I fixed by setting the time constant of the Pair1 neuron's signal to 2 s (8 of 10 runs resumed).

### Detecting that an odor is fading

A larva follows an odor by noticing the moment it gets weaker. PDM-DN fires, the larva stops, and it casts its head to find where the odor is stronger. In the model, though, PDM-DN didn't react when the odor weakened.

The cause was simple. The odor-sensing neurons (ORNs) fired only 0.36 times a second when there was no odor. Already that close to zero, their firing had nowhere to drop when the odor faded, so no "odor is fading" signal could form. In #47 I set that rate to the measured 7.6 times a second (reported by [Hoare et al. 2011](https://doi.org/10.1371/journal.pone.0022996), in third-instar larvae), and ORN firing now actually drops when an odor fades. PDM-DN responded on only 3 of 10 seeds, though, up from 0, so this was still a failure. This version is v7.

### A body that couldn't cast its head

One target, called M4, asks whether a learned odor preference changes where the larva actually goes. If it passes, I can say that a brain which learned to associate an odor with sugar crawls toward that odor.

The first test in #47 failed, with v6 at 5 of 10 runs and v7 at 6. Learning didn't change the activity of the neurons that turn the larva, and the cause was in the body. This body could only turn by comparing left and right sensors at the same moment, while a real larva compares the odor over time by sweeping its head from side to side. When I checked how far a stationary body could sweep its head, the answer was 4° at most. Real L1 larvae sweep well past 45°.

The muscle model was the problem. A single motor neuron spike kept one side's muscles contracted for about 1.8 s, so the body couldn't bend the other way. In #48 I made a contraction on one side relax the muscles on the other side, and added a small circuit to the nerve cord that produces head casting: two neurons that inhibit each other and take turns firing, active only while PDM-DN is on. I tuned how far the body bends so that head sweeps reach 53–57°.

| Test | Real connectome | Shuffled networks |
|---|---|---|
| Switching on PDM-DN produces alternating head casts | 10/10, peak 44.7° | 10/10 (not specific to the connectome) |
| Turns toward the odor | 8 of 10 runs, p = 0.014 | 4, 4, 1 |
| M4: learning changes where it goes | 10 of 10 runs, p = 0.002 | 6, 1, 4 |

M4 passed, and the scorecard reached 16 passes, 1 failure and nothing left unbuilt. Here is what I wrote in the docs anyway:

> M4 passes because the body bends further, not because of head casting. PDM-DN barely fires during the odor runs, so the casting circuit hardly runs. In real larvae, memory affects which way the larva goes after a head cast ([Schleyer et al. 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4408773)), and the model doesn't reproduce that.

### Revoking a pass

#49 added an analysis that compares the model with movement statistics from real larvae. Larvae alternate between crawling straight and turning, and the analysis compares how often and how sharply each happens.

Along the way I found that the turning circuit didn't only bend the body but also pushed it forward. Driving one side's circuit hard made the body go faster, an effect that shouldn't exist. Making the left and right circuits inhibit each other cut that effect in half, from 83µm to 43µm per second. When I reran M4 on the corrected body, it passed in only 4 of 10 runs. Much of the earlier M4 pass had come from that faulty effect, so I revoked it.

Following an odor gradient (chemotaxis) failed as well. The larva simply kept going in its starting direction. In real L3 larvae, 81.6% of turns start while the larva is heading toward weaker odor; in the model it was 57%, barely different from the 50% you'd get by chance. The larva should turn more often when the odor weakens, and it doesn't.

The scorecard grew to 24 rows, and 18 passed. Most of the new rows are about whether movement looks natural, such as how often the larva turns, how much of the time its body is bent, and how far it sweeps its head, and most of them passed. The shuffled networks passed them too, though, so this movement comes from the body and the head-casting circuit rather than from the connectome.

### Falling short of a criterion set in advance

The last three PRs (#50–#52) were all attempts to get odor following to work, and all three failed.

From this point on I also changed how experiments run. Before running anything, I write down which settings to try and what counts as a pass, and if a setting misses the bar it gets dropped, however tempting. The bar is a mean navigation index above 0.15, where the navigation index measures how far the larva moved toward the odor and 0 means its movement had nothing to do with the odor.

In #50 I made the sensory neurons respond to how fast the odor changes rather than how much odor there is, and multiplied PDM-DN's input by eight. For the first time the brain reacted the way it should: PDM-DN fired 1.9 times a second when the odor weakened and 0.2 times a second when it strengthened. The body still didn't move toward the odor, though, and the best navigation index was 0.10, so I didn't adopt it.

#51 found one more problem. Floor friction applied only to the previous frame's velocity, so the body met no friction at all while bending and straightening. It swung around like a rod in mid-air, and bending barely changed its direction. Stopping the body from sliding sideways roughly doubled the change in direction per turn to 16–32°, but the navigation index stayed at 0.06 or below, so I didn't adopt this either.

In #52 I looked at how the larva picks a direction after a head cast, and also tried a longer 180 s experiment and a setting where it stops while casting. The odor change during a head sweep did reach PDM-DN. Sweeping toward the sharpest increase in odor gave 4.3 spikes a second and sweeping toward the sharpest decrease gave 6.2, and the larva resumed crawling after 70% and 41% of those sweeps respectively, which is the right direction. In between, though, the pattern wasn't consistent, and the navigation index stayed at 0.06 or below, so this wasn't adopted.

One thing did come out of it. With the stop circuit's strength at 9e-10 and the floor that resists sideways sliding, all four movement rows measured without odor fall inside the range for real larvae. That's the most natural-moving setup so far.

---

### How the scorecard changed

| PR | Version | Pass / fail / not built |
|---|---|---|
| #44 | v4 | 7 / 5 / 2 |
| #45 | v5 | 10 / 3 / 2 |
| #46 | v6 | 11 / 2 / 2 |
| #47 | v7 | 14 / 2 / 1 |
| #48 | v7 + head-casting body | 16 / 1 / 0 |
| #49 | v7 + movement statistics rows (24 in total) | 18 of 24 pass |

Five rows currently pass on the real connectome and fail on the shuffled networks: KCs responding only on the side of the odor, remembering an odor with sugar, remembering an odor with punishment, PDM-DN firing when an odor fades (barely, on 5 of 10 seeds), and crawl speed. In v5 the shuffled networks crawled at the same speed, but in v7 their average was 22.4µm per second, below the real L1 range of 25.7–38.2µm per second, so only the real connectome passed.

Without the shuffled networks I would have drawn the wrong conclusion. Crawling, stopping, head casting and backing up all look like a real larva on video, but they work just as well with scrambled wiring, which means the body and the circuits I added produced them. What the connectome clearly does for now is learning and memory, plus keeping odor information separated between left and right.

M4 passed at 10 of 10 and then fell to 4 once I fixed a faulty effect in the body, which taught me to find out why a score went up before trusting it. Sticking to a criterion set in advance was harder than I expected. A navigation index of 0.10 is clearly above zero and I didn't want to throw it away, but having written down 0.15 beforehand, I had to. Otherwise I'd end up keeping only the results I wanted to see.

Odor following is next. The brain now notices when an odor fades and the body can cast its head, but the two don't work together yet.
