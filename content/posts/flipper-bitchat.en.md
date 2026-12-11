---
title: Building bitchat for Flipper Zero — From Access Card Cloner to Offline BLE Mesh Node
date: 2026-12-12
description: Swapping to ST's full BLE stack and writing a C bitchat client for Flipper Zero with public mesh chat, Noise XX encrypted DMs, and dual-link relaying
images:
  - /img/flipper-bitchat/mesh.png
tags:
  - hardware
  - flipper-zero
  - ble
  - bitchat
  - noise-protocol
  - c
categories:
  - hardware
---

As I mentioned in [Starting This Blog](/en/posts/starting-journey/), I'd owned a Flipper Zero for nearly two years and barely used it for anything beyond access cards and TV remotes. I'd actually known about [bitchat](https://github.com/permissionlesstech/bitchat) — a decentralized chat app that runs over Bluetooth LE with no internet and no cell network — since it first came out. With an STM32WB55 radio sitting inside the Flipper, turning it into a mesh node had been in the back of my mind for a while, and after putting it off over and over, I finally got around to building it.

Long story short, I built it. As of `v0.7`, the Flipper Zero joins the bitchat mesh as a full peer:

- **Public `#mesh` chat**: reads and sends broadcast messages with nearby bitchat devices
- **End-to-end encrypted 1:1 DMs**: `Noise XX` handshakes and encrypted chats compatible with iOS/macOS bitchat
- **Dual-link mesh relay**: bridges two bitchat devices (like an iPhone and a Mac) that can't reach each other directly

{{< github repo="yangbooom/flipper-bitchat" description="bitchat BLE mesh client for Flipper Zero (public #mesh, Noise XX DMs, dual-link relay)" >}}

{{< github repo="permissionlesstech/bitchat" description="Decentralized Bluetooth LE mesh chat" >}}

Of course, none of this worked on stock firmware. The radio stack stopped me right at the door.

---

## Prerequisite: A Stock Flipper Cannot Scan BLE

The Flipper Zero's Bluetooth runs on the second core of its STM32WB55 using ST's radio stack. The catch is that stock firmware — official, Momentum, and Unleashed alike — ships ST's **light** BLE stack, which is peripheral-only. In ST's own words, it *"is not able to scan."*

No user-space app can bypass a radio stack limitation, so I first built `flipper-ble-scanner` to unlock the hardware:

1. Swapped the radio for ST's **full** BLE stack v1.20 (`0x080CE000`, leaving roughly 5 KB of flash headroom), along with updated option bytes (`ob_full.data`) matching the full stack's secure flash/SRAM layout.
2. Patched [Momentum firmware](https://github.com/Next-Flip/Momentum-Firmware) (`d3f89dfe`, API 87.1 → 87.2) to initialize the observer and central GAP roles and export `furi_hal_bt_start_scan`, `furi_hal_bt_stop_scan`, and `furi_hal_bt_hci_command`.

{{< github repo="yangbooom/flipper-ble-scanner" description="Full BLE stack + Momentum firmware patch for scanning and raw HCI/ACI on Flipper Zero" >}}

With that foundation in place, `flipper-bitchat` could drive both Peripheral and Central BLE roles from app space without any further firmware patches.

---

## Flipping the Architecture: From Radar to GATT Peripheral (Milestones 1 → 2)

Milestone 1 started as a simple BLE radar: scan with the full stack and list nearby phones advertising bitchat's 128-bit service UUID (`F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C`).

Reading through the bitchat iOS v2.2.1 source quickly changed that plan. **A backgrounded iPhone hides its service UUID inside Apple's proprietary overflow bitmask**, meaning a scanner only sees iPhones that have the app in the foreground. Meanwhile, iOS can scan for a service UUID from the background without issues.

So I flipped the milestones and made the Flipper a **GATT Peripheral** first, documenting a minimal C interop spec (`docs/PROTOCOL.md`) straight from the iOS codebase with `file:line` citations. (Reading the actual implementation also caught doc drift early — e.g., a stale comment in `BinaryProtocol.swift` claiming compression starts at `> 256` bytes while the code actually compresses at `>= 100` bytes.)

Setting up the custom GATT service in `svc.c` (characteristic `A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D`, Write / Write Without Response / Notify, no pairing) immediately surfaced two real-hardware bugs:

- **Advertising error `0x92`**: Flags (3 B) + 128-bit UUID (18 B) + the local device name overflowed the 31-byte legacy ADV PDU. iOS filters purely by service UUID anyway, so dropping the local name fixed it. I also shifted one byte of the MAC address (`mac[2] += 2`) so iOS wouldn't reuse its cached GATT table from the stock Flipper profile.
- **BLE thread stack overflow**: As soon as a few iPhone frames arrived, the Flipper crashed. `on_svc` had allocated a 516-byte `RxItem` directly on `BleEventWorker`'s 1280-byte stack. Moving the staging buffer to the heap and copying into the message queue fixed the crash.

Once the link stabilized, iOS and the Flipper's full BLE stack settled on an ATT MTU of **414 bytes** (`CFG_BLE_MAX_ATT_MTU`), meaning a minimal Flipper announce (~164 B) fits inside a single GATT notification.

---

## Identity, UTC Clock, and the First Announce (Milestones 3 & 4)

Receiving frames was only half the battle. bitchat drops unsigned announces and messages, and derives peer IDs directly from cryptographic keys.

For crypto, I vendored **Monocypher 4.0.3** (`fap_private_libs` for X25519 and SHA-512 Ed25519) and linked the firmware's `mbedtls` for SHA-256.

### Enclave-Bound Identity (`ident.c`)

In bitchat, `peer_id` is `SHA-256(noise_pk)[0..8]`, and iOS TOFU-pins `peer_id → ed25519_pk` in persistent storage on the first verified announce. Regenerating keys silently would cause the iPhone to reject the Flipper permanently.

`ident.c` encrypts the 64-byte secret (`X25519 secret || Ed25519 seed`) using the Flipper's device-unique hardware enclave key (`FURI_HAL_CRYPTO_ENCLAVE_UNIQUE_KEY_SLOT`) and stores it in `/ext/apps_data/bitchat/identity` alongside the `peer_id`. Copying the SD card to another Flipper fails decryption and is caught by the `peer_id` check; unreadable files are quarantined as `identity.bad` rather than overwritten.

### UTC Clock Offset and Legacy Signing Preimage

iOS enforces a hard **±120-second UTC clock-skew gate** on every live packet. Since the Flipper's RTC only holds local time with no timezone, `ident.c` learns the UTC offset from the first **signature-verified** frame and saves it to `/ext/apps_data/bitchat/clock`. Until the clock is learned on first boot, `clk?` appears in the title bar and sending is disabled.

The Ed25519 signature preimage also has a specific quirk: announce and message packets are sent **unpadded** on the wire, yet the signing preimage zeroes TTL, clears the signature flag, and applies a legacy PKCS#7 bucket pad (`256/512/1024/2048` — first bucket `>= n + 16`, padded only when `1 <= p <= 255`).

With all of that wired up, the Flipper sent its signed TTL-7 announce, iOS verified it, added the Flipper to the people list, and answered with `REQUEST_SYNC`.

---

## Public `#mesh` Chat, Inflate Fuzzing, and Spam Limits (Milestone 5)

![#mesh public chat on Flipper Zero](/img/flipper-bitchat/mesh.png)
*Public `#mesh` chat. `linked` in the top-right shows an active iPhone connection.*

Supporting two-way public chat required two more pieces on RX:

1. **Raw DEFLATE inflation**: iOS compresses payloads `>= 100` bytes (when compressible) using **raw DEFLATE (RFC 1951)** with no zlib header or Adler-32 checksum.
2. **Fragment reassembly (`0x20`)**: iOS fragments frames using the minimum `MTU - 3` across all its active links. Live testing against macOS bitchat confirmed 120-char and 520-char messages arrived compressed (`flags 0x06`), while a 659-char message arrived split across two fragments.

I vendored `uzlib` from the firmware tree for raw DEFLATE and ran a **1,000,000-round ASAN/UBSan fuzz test** against `bc_inflate` on my host machine. It uncovered an out-of-bounds read (`dist_bits[-3]`) on malformed Huffman trees, which I patched and locked into the host regression suite.

### Keyboard Input and iOS Spam Limits

![Flipper keyboard with preset text](/img/flipper-bitchat/keyboard.png)
*Pressing OK opens the keyboard prefilled with the selected preset. Since Flipper's keyboard lacks a space key, `_` is converted to space on send.*

For input, I structured the app around a `ViewDispatcher` switching between the chat view and Flipper's `TextInput` keyboard. `Left`/`Right` cycles through presets, and pressing `OK` opens the keyboard prefilled with the preset (so pressing `OK` again sends it immediately, or you can type over it). Because Flipper's keyboard has no spacebar, `_` maps to a space when sent.

One puzzling issue during testing was that rapid bursts of test messages seemed to vanish on the iPhone. They weren't dropped over BLE — **iOS silently hides public messages that exceed its spam limits** (a burst of 5–6 per sender then 1 every 10 s, and identical 10+ char text at most twice per 10 minutes). Mirroring those exact limits on the Flipper (`BURST 5`, `REFILL_MS 10000`, `REPEAT_MS 10m`) lets the screen tell you how long to wait instead.

---

## End-to-End Encrypted DMs with Noise XX (Milestone 6)

![Private encrypted chat over Noise XX](/img/flipper-bitchat/dm.png)
*Noise XX encrypted 1:1 DM. Sent lines start as `me.` and turn into `me:` once the delivery ack arrives.*

Next up was 1:1 private chat, which bitchat secures using **`Noise_XX_25519_ChaChaPoly_SHA256`**.

I implemented both initiator and responder roles in `noise.c` (222 lines) using Monocypher's `crypto_x25519` and RFC 8439 `crypto_aead_init_ietf` (importantly *not* `crypto_aead_lock`, which is XChaCha20) alongside `mbedtls` SHA-256/HMAC.

Because the official `NoiseTestVectors.json` only tests the Noise state machine and not bitchat's wire transport framing (4-byte big-endian nonce prefix, empty AD, `0x10`/`0x11` headers, `privateMessage` TLV, `delivered` acks), I first matched the official Noise vectors byte-for-byte in `tools/noise_test.c`, then wrote an independent stdlib-only Python reference (`tools/noise_ref.py`) to derive full transport test vectors for `tools/dm_test.c`.

In `dm.c`, I added multi-peer session management and hardening:

- **Up to 4 concurrent sessions**, initiated from either side
- **Crossed `msg1` tie-breaking**: the lower `peer_id` stays initiator, matching iOS
- **64-message replay window**
- Strangers without a verified announce cannot take session slots, and a forged `msg1` cannot tear down an established session (transport keys swap only after `msg3` verifies)

In live testing, a Flipper-initiated DM to my iPhone finished the handshake in **0.3 seconds**, macOS bitchat displayed `Encrypted / Direct Bluetooth`, and delivery acks flipped sent lines from `me.` to `me:`.

---

## Dual-Link Mesh Relay and 128×64 UX Polish (Milestone 7)

The final milestone was turning the Flipper into a two-link relay.

Keeping the GATT server running for the iPhone (Link 0), `link.c` (439 lines) scans for a second bitchat device (Link 1, e.g. a Mac) and connects as a BLE Central using raw HCI/ACI commands — the same approach as `flipper-ble-scanner`. Because our handler registers via `ble_event_dispatcher_register_svc_handler` and claims only events belonging to its own central handle, the stock `gap.c` link keeps running undisturbed with zero extra firmware changes.

A few real-world BLE details had to be handled on the central side:

- **Proper CCCD discovery**: macOS exposes other descriptors ahead of the CCCD, so `link.c` runs full descriptor discovery (`ACI_DISC_ALL_DESCS`) instead of guessing a handle offset.
- **Notifications over 251 bytes**: At ATT MTU 414, large notifications arrive as `ACI_NOTIFICATION_EXT` (`0x0C1F`) rather than standard notifications, so the app enables `GATT_NOTIFICATION_EXT` (`0x00400000`) in the GATT event mask while running.
- **Loop prevention and link pinning**: If Link 1 connects back to the same device already on Link 0 (matching verified TTL-7 announce sender), the Flipper drops Link 1 and avoids its address for 5 minutes. Since TTL is unsigned, each link's device identity is pinned to its first verified TTL-7 announce.

Testing live with an iPhone on Link 0 and a Mac on Link 1, TTL-7 announces from each side reached the other with TTL 6, and public messages relayed cleanly across the Flipper.

### Fixing `ViewPort lockup` and Fitting 128×64

![Chat picker screen](/img/flipper-bitchat/chats.png)
*Chat picker opened with Long OK, isolating `#mesh` and each `@nick` conversation.*

Once relaying and signature checks were running together, `ViewPort lockup` warnings began flooding the logs. Measuring it showed a draw took ~5 ms while `view_port_update` only waits 2 ms. Unconditional 50 ms tick redraws piled up behind slower Ed25519 verification ticks. Switching to dirty-checking visible screen state dropped **7 warnings in 2 minutes down to 0**.

With only 4 visible rows on a 128×64 screen, I also stripped out clutter:

- Connection and relay status (`adv`, `linked`, `+1`, `clk?`) moved into the title bar; routine events go to `rx.log` only.
- Only one chat (`#mesh` or `@nick`) shows at a time, with `*` marking unread activity in other chats.
- Private message delivery status fits in a single character (`me.` → `me:`).

---

## Looking Back

The entire app weighs in at roughly 2,400 lines of C across `app/*.c`. The best architectural choice was keeping all protocol and crypto code (`proto.c`, `noise.c`, `dm.c`, `adv.h`) completely free of `furi` OS dependencies. Every layer had fast host-side C tests, a Python reference check, and ASAN/UBSan fuzzing before it ever touched flash.

My Flipper Zero sat around for two years as an access card cloner. Now it's an encrypted, dual-link offline BLE mesh node.
