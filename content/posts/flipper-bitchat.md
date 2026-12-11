---
title: Flipper Zero로 bitchat 만들기 — 출입카드 복사기에서 오프라인 BLE 메쉬 노드까지
date: 2026-12-12
description: Flipper Zero에 ST Full BLE 스택을 올리고, 공개 채팅·Noise XX 암호화 DM·듀얼 링크 릴레이까지 지원하는 bitchat BLE 메쉬 클라이언트를 C로 구현한 개발기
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

[블로그를 시작하며](/posts/starting-journey/)에서 적었듯이, Flipper Zero를 산 지 2년이 다 되도록 출입카드와 리모컨 정도로만 쓰고 있었다. 사실 인터넷도, 이동통신망도 없이 Bluetooth LE만으로 주변 기기들과 메쉬 채팅을 하는 [bitchat](https://github.com/permissionlesstech/bitchat)은 처음 나왔을 때부터 알고 있었다. Flipper에도 STM32WB55 블루투스 라디오가 들어 있으니 이걸 메쉬 노드로 만들어보면 재밌겠다 싶었는데, 마음속으로 미루고 미루다 이제야 제대로 손댔다.

결론부터 말하면 만들었다. 현재 `v0.7` 기준으로 Flipper Zero가 bitchat 메쉬의 정식 피어로 붙어서 다음을 전부 처리한다.

- **공개 채팅(`#mesh`)**: 주변 bitchat 기기와 메시지 송수신
- **종단간 암호화 1:1 DM**: iOS/macOS bitchat과 동일한 `Noise XX` 핸드셰이크 및 암호화 채팅
- **듀얼 링크 메쉬 릴레이**: iPhone과 Mac 등 서로 닿지 않는 두 bitchat 기기 사이에서 패킷 중계

{{< github repo="yangbooom/flipper-bitchat" description="bitchat BLE mesh client for Flipper Zero (public #mesh, Noise XX DMs, dual-link relay)" >}}

{{< github repo="permissionlesstech/bitchat" description="Decentralized Bluetooth LE mesh chat" >}}

물론 순정 상태의 Flipper에서는 바로 돌아가지 않았다. 시작부터 펌웨어 라디오 스택의 벽에 부딪혔기 때문이다.

---

## 선행 작업: 순정 Flipper는 BLE 스캔을 못 한다

Flipper Zero의 Bluetooth는 STM32WB55 칩 내부의 두 번째 코어에서 ST의 라디오 스택으로 돌아간다. 문제는 순정 펌웨어(공식, Momentum, Unleashed 모두 포함)가 ST의 **light** BLE 스택을 쓴다는 점이다. ST 문서 표현을 그대로 빌리면 light 스택은 peripheral 전용이라 *"is not able to scan"* — 즉 주변 BLE 기기를 스캔하거나 central로 연결할 수조차 없다.

앱 레벨에서 우회할 수 있는 문제가 아니어서 먼저 선행 프로젝트인 `flipper-ble-scanner`를 만들었다.

1. 라디오 스택을 ST의 **full** BLE 스택 v1.20(`0x080CE000`, 플래시 여유 약 5 KB)으로 교체하고, 보안 플래시/SRAM 레이아웃이 바뀌는 만큼 옵션 바이트(`ob_full.data`)도 함께 맞췄다.
2. [Momentum 펌웨어](https://github.com/Next-Flip/Momentum-Firmware)(`d3f89dfe`, API 87.1 → 87.2)에 observer/central 역할을 켜고 앱이 스캔과 raw HCI/ACI 커맨드를 날릴 수 있도록 `furi_hal_bt_start_scan`, `furi_hal_bt_stop_scan`, `furi_hal_bt_hci_command`를 export하는 패치를 작성했다.

{{< github repo="yangbooom/flipper-ble-scanner" description="Full BLE stack + Momentum firmware patch for scanning and raw HCI/ACI on Flipper Zero" >}}

이 기반을 깔아둔 덕분에 `flipper-bitchat`에서는 추가 펌웨어 패치 없이도 앱 단에서 BLE Peripheral과 Central을 동시에 다룰 수 있게 됐다.

---

## 설계 전환: 레이더에서 GATT Peripheral로 (Milestone 1 → 2)

처음 Milestone 1은 단순한 "레이더"였다. Full BLE 스택으로 주변을 스캔해서 bitchat의 128비트 서비스 UUID(`F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C`)를 광고하는 iPhone을 화면에 띄우는 것.

그런데 bitchat iOS v2.2.1 소스를 직접 뜯어보니 중요한 제약이 나왔다. **백그라운드로 내려간 iPhone은 BLE 광고 패킷에 서비스 UUID를 싣지 않고 Apple overflow bitmask로 숨긴다.** 반면 iPhone은 백그라운드에서도 주변의 서비스 UUID를 스캔할 수 있다. Flipper가 스캔만 하면 화면이 켜진 iPhone밖에 못 찾는다.

그래서 마일스톤 순서를 뒤집고, Flipper가 먼저 **GATT Peripheral**로 서도록 설계를 바꿨다. 동시에 iOS 소스를 `file:line` 단위로 추적해서 C 구현용 최소 스펙 문서(`docs/PROTOCOL.md`)를 정리했다. (코드를 읽다 보니 `BinaryProtocol.swift` 주석에는 압축 기준이 `> 256`바이트라고 적혀 있었는데 실제 코드는 `>= 100`바이트로 동작하는 doc drift 같은 함정도 미리 잡을 수 있었다.)

`svc.c`에서 커스텀 GATT 프로필(특성 `A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D`, Write / Write Without Response / Notify, 페어링 없음)을 올리자마자 하드웨어 실전 버그 두 개를 연달아 맞았다.

- **Advertising `0x92` 에러**: 31바이트짜리 레거시 ADV PDU에 Flags(3 B) + 128비트 서비스 UUID(18 B)에 로컬 이름까지 넣으니 크기를 넘겨 광고 시작이 실패했다. 확인해 보니 iOS는 서비스 UUID 필터로만 스캔해서 로컬 이름이 필요 없었고, 이름을 빼고 통과시켰다. (대신 iOS가 기존 Flipper의 GATT 테이블 캐시를 재사용하지 않도록 MAC 주소 한 바이트를 `mac[2] += 2`로 비틀었다.)
- **BLE 스레드 스택 오버플로우 크래시**: 첫 iPhone 프레임을 몇 개 받자마자 Flipper가 뻗었다. 원인은 `on_svc` 콜백이 516바이트짜리 `RxItem`을 1280바이트밖에 안 되는 `BleEventWorker` 스택 위에 잡았던 것. 즉시 힙 버퍼로 옮기고 메시지 큐로 복사하게 고쳤다.

안정화하고 iPhone과 붙어보니 실제 협상된 ATT MTU는 **414바이트**(`CFG_BLE_MAX_ATT_MTU`)였다. Flipper의 최소 announce 프레임(~164 B)이 알림(Notification) 한 방에 들어가는 크기다.

---

## 신원(Identity), 시계(UTC), 그리고 첫 Announce (Milestone 3 & 4)

프레임을 받기만 해서는 iPhone 화면에 뜨지 않는다. bitchat은 모든 announce와 공개 메시지에 Ed25519 서명을 요구하고, 피어 ID도 키에서 파생되기 때문이다.

암호화 스택은 **Monocypher 4.0.3**(`fap_private_libs`로 X25519 + SHA-512 기반 Ed25519)과 펌웨어가 내장한 `mbedtls`(SHA-256) 조합으로 구성했다.

### Hardware Enclave로 묶은 신원 (`ident.c`)

bitchat에서 `peer_id`는 `SHA-256(noise_pk)[0..8]`이고, iOS는 한 번 검증한 announce의 `peer_id → ed25519_pk` 매핑을 TOFU(Trust On First Use)로 영구 핀닝한다. 즉, 앱을 껐다 켜도 같은 키를 써야 하고, 실수로 키를 덮어쓰면 iPhone이 그 Flipper를 영원히 거부한다.

`ident.c`에서는 64바이트 비밀값(`X25519 secret || Ed25519 seed`)을 Flipper의 기기 고유 Enclave 키(`FURI_HAL_CRYPTO_ENCLAVE_UNIQUE_KEY_SLOT`)로 암호화해서 `/ext/apps_data/bitchat/identity`에 저장한다. SD 카드를 다른 Flipper로 옮기면 복호화가 깨지고 저장된 `peer_id` 검증에서 걸린다. 혹시 파일이 손상되어 읽지 못할 때도 조용히 덮어쓰지 않고 `identity.bad`로 치워두도록 했다.

### UTC 타임스탬프와 서명 프리이미지

iOS 수신 파이프라인에는 **±120초 밖의 타임스탬프를 무조건 버리는** 클록 스큐 게이트가 있다. 그런데 Flipper의 RTC는 타임존 정보 없는 로컬 시간만 갖고 있다. 결국 처음 **서명 검증을 통과한** iPhone 프레임의 타임스탬프로부터 UTC 오프셋을 학습해 `/ext/apps_data/bitchat/clock`에 저장하는 방식을 택했다. 첫 실행 시에는 오프셋을 배우기 전까지 타이틀 바에 `clk?`가 뜨고 송신을 막아둔다.

서명 프리이미지 규칙도 까다로웠다. 와이어 위에서는 announce나 공개 메시지에 패딩을 붙이지 않지만, Ed25519 서명을 계산할 때는 TTL을 0으로, 서명 플래그를 끈 상태에서 레거시 규칙대로 PKCS#7 버킷 패딩(`256/512/1024/2048` 중 `n + 16` 이상인 첫 버킷, 단 `1 <= p <= 255`일 때만)을 붙인다.

이 조건을 모두 맞춰 첫 TTL-7 announce를 쏘자, iPhone이 서명을 검증하고 Flipper를 주변 피어 목록에 띄운 뒤 곧바로 `REQUEST_SYNC`를 보내왔다.

---

## 공개 채팅 `#mesh`, 압축·분할, 그리고 100만 라운드 퍼징 (Milestone 5)

![#mesh public chat on Flipper Zero](/img/flipper-bitchat/mesh.png)
*공개 채팅 `#mesh`. 상단 우측의 `linked`는 iPhone과 연결된 상태다.*

양방향 공개 채팅을 붙이려니 두 가지가 더 필요했다.

1. **Raw DEFLATE 압축 해제**: iOS는 페이로드가 100바이트 이상이고 압축 이득이 있으면 zlib 헤더나 Adler-32 체크섬이 없는 **raw DEFLATE(RFC 1951)**로 압축해서 보낸다.
2. **프래그먼트 재조립 (`0x20`)**: iOS는 연결된 모든 링크의 `MTU - 3` 중 최솟값을 기준으로 프레임을 쪼개 보낸다. 실제로 macOS bitchat과 붙여서 테스트해 보니 120자·520자 메시지는 압축 프레임(flags `0x06`)으로, 659자 메시지는 두 개의 프래그먼트로 쪼개져 정상 도착했다.

압축 해제를 위해 펌웨어 트리에서 `uzlib`을 벤더링한 뒤, 호스트 PC에서 ASAN/UBSan을 켜고 `bc_inflate`에 **100만 라운드 퍼징**을 돌렸다. 여기서 깨진 Huffman 트리가 들어올 때 `dist_bits[-3]`으로 배열 범위 밖을 읽는 버그를 잡아내 수정했고, 이를 호스트 회귀 테스트에 고정했다.

### 키보드 입력과 iOS 스팸 리미터

![Flipper keyboard with preset text](/img/flipper-bitchat/keyboard.png)
*OK를 누르면 선택된 프리셋이 미리 채워진 키보드가 열린다. Flipper 키보드에는 스페이스바가 없어서 `_`를 공백으로 변환해 전송한다.*

메시지 입력은 `ViewDispatcher`로 채팅 뷰와 `TextInput` 키보드를 오가도록 짰다. `Left`/`Right`로 프리셋을 고르고 `OK`를 누르면 그 프리셋이 기본 텍스트로 채워져 있어 `OK`만 한 번 더 눌러도 바로 전송된다. 원하는 문장을 덮어쓸 때는 Flipper 키보드에 스페이스 키가 없는 점을 고려해 `_`를 공백으로 바꿔 보내게 했다.

개발 중 한 가지 황당했던 증상은 테스트 메시지를 연속으로 빠르게 쏘면 몇 개가 iPhone 화면에 안 뜨는 것이었다. Flipper가 패킷을 유실한 게 아니라, **iOS가 자체 스팸 필터(버스트 5~6개 이후 10초당 1개, 10자 이상 동일 문구는 10분당 2회)를 넘는 공개 메시지를 조용히 숨기고 있었다.** Flipper 쪽에도 같은 제한(`BURST 5`, `REFILL_MS 10000`, `REPEAT_MS 10분`)을 맞춰 넣고 남은 대기 시간을 안내하도록 바꿨다.

---

## Noise XX 종단간 암호화 DM (Milestone 6)

![Private encrypted chat over Noise XX](/img/flipper-bitchat/dm.png)
*Noise XX로 암호화된 1:1 DM. 전송 중에는 `me.`, 상대방의 delivery ack가 돌아오면 `me:`로 바뀐다.*

공개 채팅 다음은 1:1 암호화 DM이다. bitchat은 DM 세션에 **`Noise_XX_25519_ChaChaPoly_SHA256`** 패턴을 쓴다.

`noise.c`(222줄)에 Monocypher의 `crypto_x25519`와 RFC 8439 규격의 `crypto_aead_init_ietf` — XChaCha20인 `crypto_aead_lock`이 아님에 주의해야 했다 — 그리고 `mbedtls` SHA-256/HMAC을 얹어 양방향 역할을 모두 구현했다.

검증할 때 걸렸던 점은 공식 `NoiseTestVectors.json`에는 프로토콜 상태 머신 벡터만 있고, bitchat의 실제 트랜스포트 프레이밍(4바이트 빅엔디언 nonce 접두사, 빈 AD, `0x10`/`0x11` 패킷, `privateMessage` TLV, `delivered` ack)을 덮는 공식 벡터가 없다는 것이었다. 그래서 먼저 공식 Noise 벡터를 바이트 단위로 일치시킨 뒤(`tools/noise_test.c`), Python 표준 라이브러리만으로 독립 레퍼런스(`tools/noise_ref.py`)를 작성해 전체 와이어 워크스루 벡터를 뽑고 C 구현(`tools/dm_test.c`)과 대조했다.

실전 세션을 다루는 `dm.c`에서는 엣지 케이스들도 같이 막았다.

- **최대 4개 동시 세션** 및 양방향 개시 지원
- 양쪽이 동시에 `msg1`을 보냈을 때(crossed `msg1`) iOS와 동일하게 더 작은 `peer_id`가 initiator를 유지
- 64-메시지 리플레이 윈도우
- 검증된 announce가 없는 낯선 피어는 세션 슬롯을 차지하지 못하게 차단, 위조된 `msg1`이 날아와도 `msg3` 검증이 끝날 때까지 기존 세션 키를 교체하지 않음

iPhone을 향해 Flipper에서 먼저 DM을 걸어보니 **핸드셰이크가 0.3초 만에 끝나고**, macOS bitchat에서는 `Encrypted / Direct Bluetooth` 배지가 뜨며 양쪽 메시지와 전송 확인(`me.` → `me:`)이 깔끔하게 오갔다.

---

## 듀얼 링크 메쉬 릴레이와 128×64 화면 다듬기 (Milestone 7 & UX)

마지막 마일스톤은 Flipper가 중간 다리가 되는 **릴레이**다.

Link 0(iPhone)이 붙어 있는 GATT 서버는 그대로 유지한 채, `link.c`(439줄)에서 `flipper-ble-scanner`와 같은 raw HCI/ACI 방식으로 주변의 또 다른 bitchat 기기(Link 1, 예: Mac)를 스캔해 Central로 직접 연결했다. `ble_event_dispatcher_register_svc_handler`로 등록한 핸들러가 `gap.c`보다 먼저 이벤트를 받아 자기 Central 링크 이벤트만 소비하기 때문에 펌웨어를 또 건드릴 필요가 없었다.

두 번째 링크를 붙이면서 신경 써야 했던 실제 BLE 디테일들:

- **CCCD 탐색**: macOS는 특성 디스크립터 목록에서 CCCD 앞에 다른 디스크립터가 먼저 나온다. 핸들을 추측하지 않고 `ACI_DISC_ALL_DESCS`로 정확히 CCCD를 찾았다.
- **251바이트 초과 Notification 수신**: MTU 414 환경에서 251바이트가 넘는 알림은 일반 `ACI_NOTIFICATION` 대신 `ACI_NOTIFICATION_EXT`(`0x0C1F`)로 온다. 앱이 켜져 있는 동안 GATT 이벤트 마스크에 `GATT_NOTIFICATION_EXT`(`0x00400000`)를 켜줘야 큰 프레임이 안 잘린다.
- **루프백 방지와 링크 핀닝**: Flipper가 스캔해서 붙은 Link 1이 알고 보니 Link 0과 같은 기기(동일한 TTL-7 announce 발신자)라면 연결을 끊고 해당 주소를 5분간 회피 목록에 넣는다. 또 패킷의 TTL 필드는 서명 범위 밖이라 위조될 수 있으므로, 각 링크가 대표하는 기기 ID는 첫 번째 검증된 TTL-7 announce로 고정했다.

실제로 Link 0에 iPhone, Link 1에 Mac을 연결해 테스트하니 양쪽에서 보낸 TTL-7 announce가 Flipper를 거쳐 TTL 6으로 상대방에게 넘어갔고, Mac에서 보낸 공개 메시지도 Flipper를 통해 iPhone으로 중계됐다.

### ViewPort lockup 잡기와 128×64 화면 정리

![Chat picker screen](/img/flipper-bitchat/chats.png)
*Long OK로 여는 채팅 선택 화면. 한 화면에 `#mesh` 또는 `@nick` 하나의 대화만 표시한다.*

릴레이와 암호화 검증이 동시에 돌자 로그에 `ViewPort lockup` 경고가 쏟아지기 시작했다. 원인을 재보니 화면 그리기 한 번에 약 5 ms가 걸리는데 `view_port_update`는 2 ms만 대기한다. 매 50 ms 틱마다 무조건 다시 그리다 보니, Ed25519 검증으로 살짝 느려진 틱 직후 대기하던 드로우들이 몰리면서 락업이 난 것이었다. 화면에 실제로 보이는 내용이 바뀌었을 때만 다시 그리도록 dirty 체크를 넣자 **2분 동안 7번 뜨던 경고가 0번으로 사라졌다.**

128×64 작은 화면 UX도 정리했다. 원래 4줄밖에 못 보여주는 창에 연결 상태 알림(`waiting`, `relay up/down` 등)과 `(delivered)` 줄이 화면을 다 차지하고 있었다.

- 연결 상태(`adv`, `linked`, `+1`, `clk?`)는 전부 타이틀 바로 올리고 상태 로그는 `rx.log`로만 보냈다.
- 한 번에 `#mesh` 또는 특정 `@nick` 채팅 하나만 띄우고, 다른 방에 새 메시지가 오면 타이틀과 채팅 목록에 `*`로 알려준다.
- DM 전송 상태는 별도 줄 대신 `me.`(전송 중) → `me:`(수신 확인) 한 글자로 압축했다.

---

## 돌아보며

전체 앱 코드는 `app/*.c` 기준 약 2,400줄 남짓이다. 개발 속도와 안정성을 지켜준 가장 큰 결정은 **프로토콜·암호화 로직(`proto.c`, `noise.c`, `dm.c`, `adv.h`)에서 Flipper OS 의존성(`furi`)을 완전히 분리한 것**이었다. 덕분에 매 마일스톤마다 Flipper에 플래싱하기 전에 호스트 PC에서 C 단위 테스트, Python 레퍼런스 대조, 100만 라운드 ASAN/UBSan 퍼징까지 몇 초 만에 돌릴 수 있었다.

출입카드 복사기로만 굴러다니던 Flipper Zero가 이제는 인터넷 없는 곳에서도 주변 사람들과 암호화 메시지를 주고받고 메쉬를 이어주는 작은 노드가 됐다.
