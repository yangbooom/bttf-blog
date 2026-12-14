---
title: Starting This Blog
date: 2026-03-15
tags:
  - hardware
  - nudk40
  - meetup
categories:
  - hardware
---

> If you don't say anything, no one will hear you.

This quote has been stuck in my head lately. So I decided to start writing.

## The Beginning

Through an introduction from the founder of [nucode](https://nuworks.io), I'm starting technical writing on hardware. I'll begin by building something on the NU40 DK, and use this blog to jot down whatever else I feel like making.

Paprika Data Lab, Walla, and whatever I'm working on right now in this chaotic AI era—I want to keep a record of it.

## Nucode Technical Writers Meetup

We held a meetup on March 7th. It was the push I needed to finally start writing, something I'd only been thinking about.

People from all kinds of backgrounds showed up, which was great. The only real problem was having way too many ideas for what to build.

#### Things I Want to Build
1. **Wireless split keyboard**
2. **Board game simulator** — hardware-based
3. **NUDK40 simulator**
4. **Flipper Zero expansion kit**

The **wireless split keyboard**—existing ones were either too pricey or just didn't look great.

The **NUDK40 simulator** was an idea inspired by the Arduino emulator [Velxio](https://velxio.dev/). My current thinking is to use `nrf52840` from the repo below to emulate a virtual NUDK40 with [Renode](https://renode.io).

{{< github repo="antmicro/renode-zephyr-nrf52840" description="Renode simulation of Zephyr RTOS on nRF52840" >}}

[Flipper Zero](https://flipper.net)... It's been about two years since I bought it all excited, and I still haven't found a real use for it. Access cards and TV remotes, mostly.

I haven't decided yet, so nothing's moving forward. I should ask the other writers in the group what looks interesting to them.

Hopefully by the next post, I'll have picked a topic.
