---
title: Building bitchat for Flipper Zero
date: 2026-12-12
description: Replacing the Flipper Zero radio stack with ST's full BLE stack and writing a C bitchat client with public #mesh chat, Noise XX encrypted DMs, and dual-link relaying.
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

As I wrote in [Starting This Blog](/en/posts/starting-journey/), I'd had a Flipper Zero for almost two years and mostly used it for access cards and TV remotes. I'd kept an eye on [bitchat](https://github.com/permissionlesstech/bitchat) since it came out—a chat app that runs over Bluetooth LE mesh with no internet or cell service. Since the Flipper has an STM32WB55 radio inside, turning it into a mesh node had been sitting on my to-do list for a while, and I finally sat down and built it.

As of `v0.7`, the Flipper Zero joins the bitchat mesh as a peer and handles:

- Public `#mesh` chat with nearby bitchat devices
- End-to-end encrypted 1:1 DMs using `Noise XX`, compatible with iOS and macOS bitchat
- Dual-link relaying between two bitchat devices (like an iPhone and a Mac) that are out of direct range

{{< github repo="yangbooom/flipper-bitchat" description="bitchat BLE mesh client for Flipper Zero (public #mesh, Noise XX DMs, dual-link relay)" >}}

{{< github repo="permissionlesstech/bitchat" description="Decentralized Bluetooth LE mesh chat" >}}

It wouldn't run on stock firmware, though, because of a radio stack limitation.

---

## Stock Flipper Firmware Can't Scan BLE

The Flipper Zero runs Bluetooth on the second core of its STM32WB55 using ST's radio stack. All stock firmware variants—official, Momentum, and Unleashed—ship ST's light BLE stack, which is peripheral-only. ST's documentation says literally that it *"is not able to scan,"* so it can't scan for nearby BLE devices or connect as a central.

Since there's no way around that from a user-space app, I built `flipper-ble-scanner` first:

1. Swapped in ST's full BLE stack v1.20 (`0x080CE000`, leaving about 5 KB of flash headroom), along with updated option bytes (`ob_full.data`) for the full stack's secure flash/SRAM layout.
2. Patched [Momentum firmware](https://github.com/Next-Flip/Momentum-Firmware) (`d3f89dfe`, API 87.1 → 87.2) to enable the observer and central GAP roles and export `furi_hal_bt_start_scan`, `furi_hal_bt_stop_scan`, and `furi_hal_bt_hci_command`.

{{< github repo="yangbooom/flipper-ble-scanner" description="Full BLE stack + Momentum firmware patch for scanning and raw HCI/ACI on Flipper Zero" >}}

Once that was working, `flipper-bitchat` could run both Peripheral and Central BLE roles from app space without touching firmware again.

---

## Switching from a Radar to a GATT Peripheral (Milestones 1 → 2)

Milestone 1 was supposed to be a simple BLE radar: scan with the full stack and list nearby phones advertising bitchat's 128-bit service UUID (`F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C`).

Reading the bitchat iOS v2.2.1 source changed that plan. When an iPhone goes to the background, it drops the service UUID from the standard advertising packet and hides it inside Apple's proprietary overflow bitmask. Meanwhile, iOS can still scan for a service UUID from the background. So a Flipper that only scans would only ever see iPhones with the app open on screen.

I swapped the milestone order and made the Flipper a GATT Peripheral first. At the same time, I traced the iOS source `file:line` by `file:line` to write up a minimal C interop spec (`docs/PROTOCOL.md`). Reading the actual code caught a spec mismatch early: a comment in `BinaryProtocol.swift` says compression kicks in above `256` bytes, while the code compresses at `>= 100` bytes.

Standing up the custom GATT service in `svc.c` (characteristic `A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D`, Write / Write Without Response / Notify, no pairing) immediately hit two hardware bugs:

- Advertising error `0x92`: Flags (3 B) + the 128-bit UUID (18 B) + the local device name went over the 31-byte legacy ADV PDU limit. iOS filters by service UUID anyway, so dropping the local name fixed it. I also shifted one byte of the MAC address (`mac[2] += 2`) so iOS wouldn't reuse its cached GATT table from the stock Flipper profile.
- BLE thread stack overflow: the Flipper crashed as soon as the first few frames arrived from the iPhone. `on_svc` was allocating a 516-byte `RxItem` directly on `BleEventWorker`'s 1280-byte stack. Moving the staging buffer to the heap and copying into the message queue stopped the crash.

Once the link stayed up, iOS and the Flipper negotiated an ATT MTU of 414 bytes (`CFG_BLE_MAX_ATT_MTU`), enough to fit a minimal Flipper announce (~164 B) in a single GATT notification.

---

## Identity, UTC Clock, and the First Announce (Milestones 3 & 4)

Just receiving packets isn't enough to show up on the iPhone. bitchat drops unsigned announces and messages, and derives peer IDs from cryptographic keys.

For crypto, I vendored Monocypher 4.0.3 (`fap_private_libs` for X25519 and SHA-512 Ed25519) and linked the firmware's `mbedtls` for SHA-256.

### Enclave-Bound Identity (`ident.c`)

In bitchat, `peer_id` is `SHA-256(noise_pk)[0..8]`, and iOS TOFU-pins `peer_id → ed25519_pk` permanently after the first verified announce. If keys get regenerated by mistake, the iPhone keeps rejecting that Flipper.

`ident.c` encrypts the 64-byte secret (`X25519 secret || Ed25519 seed`) with the Flipper's device-unique hardware enclave key (`FURI_HAL_CRYPTO_ENCLAVE_UNIQUE_KEY_SLOT`) and saves it to `/ext/apps_data/bitchat/identity` alongside the `peer_id`. Moving the SD card to another Flipper fails decryption and trips the `peer_id` check. Unreadable files get moved aside to `identity.bad` rather than overwritten.

### UTC Clock Offset and Legacy Signing Preimage

iOS enforces a strict ±120-second UTC clock-skew check on incoming packets. Because the Flipper's RTC only tracks local time without a timezone, `ident.c` learns the UTC offset from the first signature-verified iPhone frame and saves it to `/ext/apps_data/bitchat/clock`. Until that offset is learned on first run, the title bar shows `clk?` and sending stays disabled.

The Ed25519 signing preimage has its own quirk: announce and message packets go out unpadded on the wire, while the signing preimage zeroes TTL, clears the signature flag, and applies a legacy PKCS#7 bucket pad (`256/512/1024/2048`, picking the first bucket `>= n + 16`, only when `1 <= p <= 255`).

Once all of that lined up, the Flipper sent a signed TTL-7 announce, iOS verified it, added the Flipper to the peer list, and answered with `REQUEST_SYNC`.

---

## Public `#mesh` Chat, Inflate Fuzzing, and Spam Limits (Milestone 5)

![#mesh public chat on Flipper Zero](/img/flipper-bitchat/mesh.png)
*Public `#mesh` chat. `linked` in the top-right shows an active iPhone connection.*

Two-way public chat needed two more pieces on the receive side:

1. Raw DEFLATE inflation: iOS compresses payloads `>= 100` bytes (when they actually shrink) with raw DEFLATE (RFC 1951), without a zlib header or Adler-32 checksum.
2. Fragment reassembly (`0x20`): iOS splits frames based on the smallest `MTU - 3` across all its active links. Testing against macOS bitchat confirmed 120-char and 520-char messages arrived compressed (`flags 0x06`), and a 659-char message arrived split into two fragments.

I vendored `uzlib` from the firmware tree for raw DEFLATE and ran a 1,000,000-round ASAN/UBSan fuzz test against `bc_inflate` on my host machine. That caught an out-of-bounds read (`dist_bits[-3]`) on malformed Huffman trees, which I patched and added to the host regression suite.

### Keyboard Input and iOS Spam Limits

![Flipper keyboard with preset text](/img/flipper-bitchat/keyboard.png)
*Pressing OK opens the keyboard prefilled with the selected preset. Since Flipper's keyboard lacks a space key, `_` is converted to space on send.*

Input uses a `ViewDispatcher` switching between the chat view and Flipper's `TextInput` keyboard. `Left`/`Right` picks a preset, and `OK` opens the keyboard prefilled with it so pressing `OK` again sends right away. Since the Flipper keyboard has no spacebar, `_` is converted to a space on send.

One thing that tripped me up during testing was that rapid bursts of test messages wouldn't show up on the iPhone. It turned out BLE wasn't dropping packets—iOS has a built-in spam filter that silently hides public messages past a burst of 5–6 per sender (then 1 every 10 s), or identical 10+ char text sent more than twice in 10 minutes. Matching those limits on the Flipper (`BURST 5`, `REFILL_MS 10000`, `REPEAT_MS 10m`) lets the UI show how long to wait.

---

## End-to-End Encrypted DMs with Noise XX (Milestone 6)

![Private encrypted chat over Noise XX](/img/flipper-bitchat/dm.png)
*Noise XX encrypted 1:1 DM. Sent lines start as `me.` and turn into `me:` once the delivery ack arrives.*

For 1:1 private chat, bitchat uses `Noise_XX_25519_ChaChaPoly_SHA256`.

I implemented both initiator and responder roles in `noise.c` (222 lines) using Monocypher's `crypto_x25519`, RFC 8439 `crypto_aead_init_ietf` (not `crypto_aead_lock`, which is XChaCha20), and `mbedtls` SHA-256/HMAC.

The official `NoiseTestVectors.json` only checks the Noise state machine and doesn't cover bitchat's wire framing (4-byte big-endian nonce prefix, empty AD, `0x10`/`0x11` headers, `privateMessage` TLV, `delivered` acks). So I matched the official Noise vectors byte-for-byte in `tools/noise_test.c` first, then wrote an independent stdlib-only Python reference (`tools/noise_ref.py`) to generate full transport test vectors for `tools/dm_test.c`.

In `dm.c`, I handled the multi-peer session edge cases:

- Up to 4 concurrent sessions, initiated from either side
- Crossed `msg1` tie-breaking: the lower `peer_id` stays initiator, matching iOS
- 64-message replay window
- Peers without a verified announce can't allocate session slots, and a forged `msg1` doesn't overwrite existing session keys until `msg3` verifies

Testing from the Flipper to my iPhone, the handshake finished in 0.3 seconds, macOS bitchat showed `Encrypted / Direct Bluetooth`, and delivery acks flipped sent lines from `me.` to `me:`.

---

## Dual-Link Mesh Relay and 128×64 UX Polish (Milestone 7)

The final milestone was making the Flipper relay packets between two peers.

Keeping the GATT server running for the iPhone (Link 0), `link.c` (439 lines) scans for a second bitchat device (Link 1, e.g. a Mac) and connects as a BLE Central via raw HCI/ACI commands, reusing the pattern from `flipper-ble-scanner`. Because the handler registered through `ble_event_dispatcher_register_svc_handler` consumes only events for its own central handle, the stock `gap.c` link keeps running untouched without further firmware patches.

A few BLE details showed up on the central side:

- CCCD discovery: macOS puts other descriptors ahead of the CCCD, so `link.c` runs full descriptor discovery (`ACI_DISC_ALL_DESCS`) instead of guessing a handle offset.
- Notifications over 251 bytes: at ATT MTU 414, larger notifications arrive as `ACI_NOTIFICATION_EXT` (`0x0C1F`) rather than standard notifications, so the app enables `GATT_NOTIFICATION_EXT` (`0x00400000`) in the GATT event mask while open.
- Loop prevention and link pinning: if Link 1 ends up connecting back to the same device on Link 0 (same verified TTL-7 announce sender), the Flipper drops Link 1 and ignores its address for 5 minutes. Since TTL isn't covered by the signature, each link's device identity is pinned to its first verified TTL-7 announce.

With an iPhone on Link 0 and a Mac on Link 1, TTL-7 announces from each side crossed the Flipper with TTL 6, and public messages relayed from Mac to iPhone.

### Fixing `ViewPort lockup` and Fitting 128×64

![Chat picker screen](/img/flipper-bitchat/chats.png)
*Chat picker opened with Long OK, isolating `#mesh` and each `@nick` conversation.*

Once relaying and signature checks ran together, `ViewPort lockup` warnings started filling the logs. A draw pass takes ~5 ms while `view_port_update` only waits 2 ms, so unconditional 50 ms tick redraws were piling up behind ticks slowed down by Ed25519 verification. Switching to dirty-checking visible screen state dropped 7 warnings in 2 minutes down to 0.

I also trimmed the 128×64 UI, which only has 4 visible rows:

- Connection and relay status (`adv`, `linked`, `+1`, `clk?`) moved to the title bar; routine logs go only to `rx.log`.
- Only one chat (`#mesh` or a `@nick`) shows at a time, with `*` marking unread messages in other chats.
- DM delivery status fits in one character (`me.` → `me:`).

---

## Wrapping Up

The app is roughly 2,400 lines of C across `app/*.c`. Keeping all protocol and crypto code (`proto.c`, `noise.c`, `dm.c`, `adv.h`) independent of `furi` OS APIs made the biggest difference—every layer ran fast host-side C tests, Python reference checks, and ASAN/UBSan fuzzing in seconds before flashing to the device.
