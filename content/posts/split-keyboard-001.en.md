---
title: Why I'm Building My Own Split Keyboard
date: 2026-04-03
tags:
  - hardware
  - keyboard
  - split-keyboard
  - ZMK
  - NUCODE
  - 누코드
  - NU40 DK
  - MCU
categories:
  - hardware
description: Why I decided to design a thinner, wireless split TKL keyboard after using the Keychron Q11, along with the target spec and architecture.
---

# EP.01: Why I'm Building My Own Split Keyboard

## What bugs me about the Q11

I currently use a Keychron Q11 as my main keyboard. I like the split TKL layout itself—once you get used to typing with your hands shoulder-width apart, going back to a single-piece board feels cramped.

The issue is thickness. The Q11 has a solid aluminum unibody and a gasket mount, which makes it sturdy, but also tall. With a front height around 22mm, typing without a wrist rest bends my wrists more than I'd like, and the board takes up a lot of visual space on the desk.

The look is also pretty plain. It's practical enough, just generic in the way mass-produced boards tend to be. Since I spend over eight hours a day looking at it, I'd rather have something I actually enjoy seeing on my desk.

So the goals are straightforward: keep the split TKL layout, cut down the height, and design the case the way I want.

## Nothing on the market fits

If you look for a thin split TKL, there are almost no options.

Low-profile split keyboards exist, mostly 40-to-60-key minimal layouts like the Corne, Lily58, or Sofle. Those rely heavily on layers, which doesn't work well for me—I want physical function keys and physical arrow keys.

True split TKL boards, on the other hand, barely exist outside the Q11, and the ones that do are all thick. Using standard MX switches makes it hard to get below a certain height without squeezing every millimeter out of the case.

At that point it made more sense to just build one myself. By trimming unnecessary margins on the PCB and tightening internal clearances inside a CNC aluminum case, I should be able to get the profile noticeably thinner than the Q11 while keeping the stiffness and choosing the finish I want.

While I'm at it, I'm making it wireless too. Getting rid of the USB-C cable between the two halves will clean up the desk.

## Project Spec

The plan is to keep what worked on the Q11 and fix what didn't.

### What Changes Compared to the Q11

| Item | Keychron Q11 | This project |
|------|---------------|--------------|
| Layout | Split TKL (89 keys) | Split TKL (~87 keys) |
| Front height | ~22mm | Target: 15mm or less |
| Left/right connection | USB-C cable | BLE 5.0 wireless |
| PC connection | Wired USB-C | BLE / USB hybrid |
| Case | Production CNC aluminum | Custom CNC aluminum |
| Switches | MX hotswap | MX hotswap (same) |
| Firmware | QMK (VIA) | ZMK |
| Weight | About 2kg total | As light as possible |

### Hardware

| Item | Choice | Notes |
|------|--------|-------|
| Controller | NUCODE NU40 DK | Based on nRF52840 |
| Switch mounting | MX-compatible hotswap sockets | Kailh or Gateron |
| Diodes | 1N4148W (SOD-123) | SMD, one per key |
| Case | CNC aluminum 6061 | Three-piece top + bottom + plate |
| Battery | 3.7V LiPo | One per half |
| PCB | 2-layer, 1.6mm | FR-4 |

### Software & Fabrication

| Item | Choice |
|------|--------|
| Firmware | ZMK (Zephyr-based, BLE-native) |
| Schematic design | KiCad 9 + marbastlib |
| Case design | Fusion 360 |
| PCB/CNC manufacturing | PCBWay |

## Why NUCODE NU40 DK

The usual controller for wireless custom keyboards is the nice!nano, which puts an nRF52840 on a Pro Micro footprint so you can use ZMK out of the box. For this build, I went with the NUCODE NU40 DK instead.

The main reason is GPIO count. Wiring an 87-key TKL matrix requires at least 14 pins per half (6 rows and 8 columns). A Pro Micro form factor leaves very little pin headroom, whereas the NU40 DK breaks out nearly every GPIO on the nRF52840.

NUCODE is also a Seoul-based official Nordic Semiconductor partner, which makes local sourcing easy and means I can get support in Korean if needed. Since ZMK runs on Zephyr, native Zephyr support on the board is a plus, and I can still use the Arduino IDE for quick hardware checks.

The downside is that it doesn't share the Pro Micro footprint, so I have to design the PCB from scratch and write a custom board definition for ZMK. Then again, there's no off-the-shelf split TKL PCB anyway, so I'd be starting from scratch either way.

## Overall Architecture

```text
┌─────────────────────────────┐     BLE 5.0     ┌─────────────────────────────┐
│        Left (Central)       │ ◄──────────────► │      Right (Peripheral)     │
│                             │                  │                             │
│  ┌─────────┐  ┌──────────┐ │                  │ ┌──────────┐  ┌─────────┐  │
│  │NU40 DK  │──│Key matrix│ │                  │ │Key matrix│──│NU40 DK  │  │
│  │         │  │  44 keys  │ │                  │ │  43 keys  │  │         │  │
│  └────┬────┘  └──────────┘ │                  │ └──────────┘  └────┬────┘  │
│       │                     │                  │                    │       │
│  ┌────┴────┐  ┌──────────┐ │                  │ ┌──────────┐  ┌───┴─────┐ │
│  │ USB-C   │  │ Battery  │ │                  │ │ Battery  │  │ USB-C   │ │
│  │(charge/ │  │ 3.7V LiPo│ │                  │ │ 3.7V LiPo│  │(charge) │ │
│  │ wired)  │  └──────────┘ │                  │ └──────────┘  └─────────┘ │
│  └────┬────┘               │                  │                            │
└───────┼─────────────────────┘                  └────────────────────────────┘
        │ BLE 5.0 / USB
        ▼
   ┌─────────┐
   │   PC    │
   └─────────┘
```

The left half acts as the central unit, collecting key presses from the right half over BLE and sending everything to the PC. Plugging in USB-C switches it to wired mode and charges the battery.

## Cutting down the height

Getting the front height under 15mm with standard MX switches is the hardest part of this build. Here is roughly how the vertical stack breaks down:

```text
     ┌──────────┐
     │ Keycap   │  ~6.5mm
     └────┬─────┘
     ┌────┴─────┐
     │ Switch   │  ~5mm (above plate)
─────┤ Plate    ├───── ← reference line
     │ Switch   │  ~5mm (below plate)
     └────┬─────┘
     ┌────┴─────┐
     │ PCB      │  ~1.6mm
     └────┬─────┘
          │ Hotswap socket  ~2mm
     ┌────┴─────┐
     │ Bottom   │  ~2mm (case wall)
     └──────────┘
```

Everything above the plate is fixed by MX switch and keycap dimensions, so any height savings have to come from below the plate:

- PCB-to-plate spacing is normally around 5mm, which might come down to 3.5mm as long as the hotswap sockets clear.
- The bottom case interior will leave just enough height for rear-side components and the battery.
- A bottom wall thickness of 1.5–2mm should hold up fine in CNC aluminum.

Shaving the Q11's ~22mm front height down to ~15mm means finding about 7mm. I'll go through the actual cross-sections in the case episode.

## BOM and Estimated Cost

| Item | Qty | Estimated unit price | Subtotal |
|------|-----|----------------------|----------|
| NUCODE NU40 DK | 2 | ~₩30,000 | ₩60,000 |
| Hotswap sockets (Kailh) | 90 | ~₩150 | ₩13,500 |
| 1N4148W diodes | 90 | ~₩30 | ₩2,700 |
| PCB fabrication (PCBWay) | 5 left/right sets | ~$15 | ₩20,000 |
| PCBA (SMT assembly) | 5 left/right sets | ~$30 | ₩40,000 |
| CNC case (aluminum) | 1 left/right set | ~$150 | ₩200,000 |
| Anodizing | 1 set | ~$30 | ₩40,000 |
| LiPo battery | 2 | ~₩5,000 | ₩10,000 |
| USB-C connector and misc. parts | - | - | ₩15,000 |
| Switches / keycaps | - | - | Using parts I already own |
| **Total** |  |  | **About ₩400,000** |

These are rough estimates, and CNC machining costs in particular swing a lot with geometry. I'll share the actual numbers once I place the order. The Q11 launched around $200, so this costs roughly twice as much, which feels fine for getting the exact thickness and layout I want.

## Series Roadmap

| Episode | Topic | Core content |
|---------|-------|--------------|
| **EP.01** | Why build it myself? | The post you're reading now |
| **EP.02** | Layout design and key matrix | KLE, matrix basics, GPIO pin mapping |
| **EP.03** | Schematic and PCB design in KiCad | Schematic, PCB layout, Gerber generation |
| **EP.04** | Case design in Fusion 360 | CNC modeling for a slim profile |
| **EP.05** | PCBWay ordering guide | One-stop PCB + CNC ordering |
| **EP.06** | Building the ZMK firmware | NU40 DK board definition, keymap, build |
| **EP.07** | Assembly, testing, and retrospective | Final build and comparison with the Q11 |

I plan to publish the schematics, firmware, and 3D case files on GitHub as the build progresses.

## References

If you're new to keyboard PCB design, ai03's [PCB Design Guide](https://wiki.ai03.com/books/pcb-design) is a good place to start, and ebastler's [ZMK Hardware Design Guide](https://github.com/ebastler/zmk-designguide) covers nRF52840 wireless details well.

- [Keychron Q11 product page](https://www.keychron.com/products/keychron-q11-qmk-custom-mechanical-keyboard)
- [NUCODE official site](https://nuworks.io/)
- [ZMK Firmware documentation](https://zmk.dev/docs)
- [ebastler/zmk-designguide](https://github.com/ebastler/zmk-designguide)

Next time, I'll finalize the layout in Keyboard Layout Editor and work out the key matrix and nRF52840 GPIO pin mapping.
