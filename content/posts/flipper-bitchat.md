---
title: Flipper Zero로 bitchat 만들기
date: 2026-12-12
description: Flipper Zero에 ST Full BLE 스택을 올리고 C로 bitchat BLE 메쉬 클라이언트를 구현한 기록. 공개 채팅, Noise XX 1:1 DM, 듀얼 링크 릴레이까지.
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

[블로그를 시작하며](/posts/starting-journey/)에서도 적었듯 Flipper Zero를 산 지 2년이 다 되도록 출입카드나 리모컨 정도로만 쓰고 있었다. 인터넷이나 기지국 없이 Bluetooth LE만으로 주변 기기끼리 메쉬 채팅을 하는 [bitchat](https://github.com/permissionlesstech/bitchat)은 처음 나왔을 때부터 눈여겨봤다. Flipper에도 STM32WB55 블루투스 라디오가 들어 있으니 메쉬 노드로 만들어보면 재밌겠다 싶었는데, 계속 미루다 이번에 제대로 붙어서 구현했다.

현재 `v0.7` 기준으로 Flipper Zero가 bitchat 메쉬의 피어로 붙어서 다음 기능을 다 처리한다.

- 공개 채팅(`#mesh`): 주변 bitchat 기기와 메시지 송수신
- 암호화 1:1 DM: iOS/macOS bitchat과 호환되는 `Noise XX` 핸드셰이크 및 종단간 암호화 채팅
- 듀얼 링크 메쉬 릴레이: iPhone과 Mac처럼 직접 닿지 않는 두 bitchat 기기 사이의 패킷 중계

{{< github repo="yangbooom/flipper-bitchat" description="bitchat BLE mesh client for Flipper Zero (public #mesh, Noise XX DMs, dual-link relay)" >}}

{{< github repo="permissionlesstech/bitchat" description="Decentralized Bluetooth LE mesh chat" >}}

물론 순정 펌웨어 상태에서는 바로 시작할 수 없었다. 처음부터 라디오 스택 제약에 걸렸기 때문이다.

---

## 순정 Flipper는 BLE 스캔이 안 된다

Flipper Zero의 Bluetooth는 STM32WB55 내부 두 번째 코어에서 ST 라디오 스택으로 돌아간다. 공식, Momentum, Unleashed 할 것 없이 순정 펌웨어는 전부 ST의 light BLE 스택을 쓰는데, 이 스택은 peripheral 전용이다. ST 문서에도 그대로 *"is not able to scan"*이라고 적혀 있어서 주변 BLE 기기를 스캔하거나 central로 연결할 수 없다.

앱 단에서 우회할 수 있는 문제가 아니라서 먼저 `flipper-ble-scanner`를 따로 만들었다.

1. 라디오 스택을 ST의 full BLE 스택 v1.20(`0x080CE000`, 플래시 여유 약 5 KB)으로 교체하고, 보안 플래시/SRAM 레이아웃에 맞춰 옵션 바이트(`ob_full.data`)도 같이 바꿨다.
2. [Momentum 펌웨어](https://github.com/Next-Flip/Momentum-Firmware)(`d3f89dfe`, API 87.1 → 87.2)에서 observer/central 역할을 켜고, 앱이 스캔과 raw HCI/ACI 커맨드를 보낼 수 있게 `furi_hal_bt_start_scan`, `furi_hal_bt_stop_scan`, `furi_hal_bt_hci_command`를 export하는 패치를 넣었다.

{{< github repo="yangbooom/flipper-ble-scanner" description="Full BLE stack + Momentum firmware patch for scanning and raw HCI/ACI on Flipper Zero" >}}

이걸 먼저 해둔 덕분에 `flipper-bitchat`은 추가 펌웨어 패치 없이 앱 안에서 BLE Peripheral과 Central을 둘 다 쓸 수 있게 됐다.

---

## 레이더에서 GATT Peripheral로 방향 전환 (Milestone 1 → 2)

처음 Milestone 1 목표는 단순한 레이더였다. Full BLE 스택으로 주변을 스캔해서 bitchat의 128비트 서비스 UUID(`F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C`)를 광고하는 iPhone을 화면에 띄우는 정도.

그런데 bitchat iOS v2.2.1 소스를 뜯어보니 백그라운드로 내려간 iPhone은 BLE 광고 패킷에 서비스 UUID를 싣지 않고 Apple overflow bitmask 쪽으로 숨긴다. 반면 iPhone은 백그라운드에서도 주변 서비스 UUID를 스캔할 수 있다. Flipper가 스캔만 해서는 화면이 켜져 있는 iPhone밖에 못 잡는다.

그래서 마일스톤 순서를 뒤집어서 Flipper가 먼저 GATT Peripheral로 서게 설계를 바꿨다. 그러면서 iOS 소스를 `file:line` 단위로 따라가며 C 구현용 최소 스펙 문서(`docs/PROTOCOL.md`)도 같이 정리했다. 소스를 직접 읽다 보니 `BinaryProtocol.swift` 주석에는 압축 기준이 `> 256`바이트라고 적혀 있는데 실제 코드는 `>= 100`바이트로 도는 부분 같은 문서 불일치도 미리 잡을 수 있었다.

`svc.c`에서 커스텀 GATT 프로필(특성 `A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D`, Write / Write Without Response / Notify, 페어링 없음)을 올리자마자 바로 버그 두 개가 터졌다.

- Advertising `0x92` 에러: 31바이트짜리 레거시 ADV PDU에 Flags(3 B) + 128비트 서비스 UUID(18 B)에 로컬 이름까지 넣으니 크기를 넘겼다. iOS가 서비스 UUID 필터로만 스캔해서 로컬 이름이 없어도 되길래 이름을 뺐다. iOS가 예전 Flipper GATT 테이블 캐시를 계속 물고 있지 않도록 MAC 주소 한 바이트도 `mac[2] += 2`로 비틀었다.
- BLE 스레드 스택 오버플로우 크래시: 첫 iPhone 프레임을 몇 개 받자마자 Flipper가 뻗었다. `on_svc` 콜백이 516바이트짜리 `RxItem`을 1280바이트밖에 안 되는 `BleEventWorker` 스택에 잡아서 생긴 문제였다. 힙 버퍼로 옮기고 메시지 큐로 복사하게 고쳤다.

안정화하고 iPhone과 붙여보니 협상된 ATT MTU는 414바이트(`CFG_BLE_MAX_ATT_MTU`)였다. Flipper 최소 announce 프레임(~164 B)이 Notification 한 번에 들어가는 크기다.

---

## 신원, UTC 시계, 첫 Announce (Milestone 3 & 4)

패킷을 받기만 해서는 iPhone 피어 목록에 뜨지 않는다. bitchat은 모든 announce와 공개 메시지에 Ed25519 서명을 요구하고, 피어 ID도 키에서 파생되기 때문이다.

암호화는 Monocypher 4.0.3(`fap_private_libs`로 X25519 + SHA-512 기반 Ed25519)과 펌웨어 내장 `mbedtls`(SHA-256)를 섞어 썼다.

### Hardware Enclave로 묶은 신원 (`ident.c`)

bitchat에서 `peer_id`는 `SHA-256(noise_pk)[0..8]`이고, iOS는 한 번 검증한 announce의 `peer_id → ed25519_pk` 매핑을 TOFU(Trust On First Use)로 영구 저장한다. 앱을 껐다 켜도 같은 키를 써야 하고, 실수로 키를 덮어쓰면 iPhone이 그 Flipper를 계속 거부한다.

`ident.c`에서는 64바이트 비밀값(`X25519 secret || Ed25519 seed`)을 Flipper 기기 고유 Enclave 키(`FURI_HAL_CRYPTO_ENCLAVE_UNIQUE_KEY_SLOT`)로 암호화해서 `/ext/apps_data/bitchat/identity`에 저장한다. SD 카드를 다른 Flipper로 옮기면 복호화가 깨지고 저장해 둔 `peer_id` 검증에서 걸린다. 파일이 손상되어 못 읽을 때도 덮어쓰지 않고 `identity.bad`로 치워두게 했다.

### UTC 타임스탬프와 서명 프리이미지

iOS 수신 파이프라인은 현재 시각 기준 ±120초 밖의 타임스탬프를 무조건 버린다. 그런데 Flipper RTC에는 타임존 정보 없는 로컬 시간만 들어 있다. 그래서 처음 서명 검증을 통과한 iPhone 프레임의 타임스탬프로 UTC 오프셋을 계산해 `/ext/apps_data/bitchat/clock`에 저장하게 만들었다. 첫 실행에서 오프셋을 배우기 전까지는 타이틀 바에 `clk?`가 뜨고 송신을 막아둔다.

서명 프리이미지 규칙도 좀 특이하다. 와이어 위에서는 announce나 공개 메시지에 패딩을 붙이지 않지만, Ed25519 서명을 계산할 때는 TTL을 0으로, 서명 플래그를 끈 상태에서 레거시 규칙대로 PKCS#7 버킷 패딩(`256/512/1024/2048` 중 `n + 16` 이상인 첫 버킷, 단 `1 <= p <= 255`일 때만)을 붙인다.

이 조건들을 맞추고 첫 TTL-7 announce를 보내자 iPhone이 서명을 검증해서 Flipper를 주변 피어 목록에 띄웠고, 바로 `REQUEST_SYNC`까지 보내왔다.

---

## 공개 채팅 `#mesh`, inflate 퍼징, 스팸 제한 (Milestone 5)

![#mesh public chat on Flipper Zero](/img/flipper-bitchat/mesh.png)
*공개 채팅 `#mesh`. 상단 우측의 `linked`는 iPhone과 연결된 상태다.*

양방향 공개 채팅을 붙이려니 수신 쪽에 두 가지가 더 필요했다.

1. Raw DEFLATE 압축 해제: iOS는 페이로드가 100바이트 이상이고 압축 이득이 있으면 zlib 헤더나 Adler-32 체크섬 없는 raw DEFLATE(RFC 1951)로 압축해서 보낸다.
2. 프래그먼트 재조립 (`0x20`): iOS는 연결된 모든 링크의 `MTU - 3` 중 최솟값 기준으로 프레임을 쪼갠다. macOS bitchat과 붙여서 테스트해 보니 120자·520자 메시지는 압축 프레임(flags `0x06`)으로, 659자 메시지는 프래그먼트 두 개로 나뉘어 정상 도착했다.

압축 해제는 펌웨어 트리에서 `uzlib`을 가져다 썼고, 호스트 PC에서 ASAN/UBSan을 켜고 `bc_inflate`에 100만 라운드 퍼징을 돌렸다. 여기서 깨진 Huffman 트리가 들어올 때 `dist_bits[-3]`으로 배열 범위 밖을 읽는 버그를 잡아서 고치고 호스트 회귀 테스트에 넣어 뒀다.

### 키보드 입력과 iOS 스팸 리미터

![Flipper keyboard with preset text](/img/flipper-bitchat/keyboard.png)
*OK를 누르면 선택된 프리셋이 미리 채워진 키보드가 열린다. Flipper 키보드에는 스페이스바가 없어서 `_`를 공백으로 변환해 전송한다.*

메시지 입력은 `ViewDispatcher`로 채팅 뷰와 `TextInput` 키보드를 오가게 짰다. `Left`/`Right`로 프리셋을 고르고 `OK`를 누르면 그 문구가 채워진 상태로 키보드가 열려서 `OK`를 한 번 더 누르면 바로 간다. 원하는 문장을 새로 쓸 때는 Flipper 키보드에 스페이스가 없으니 `_`를 공백으로 바꿔 보내게 했다.

개발하다 좀 헷갈렸던 건 테스트 메시지를 연달아 빠르게 쏘면 몇 개가 iPhone 화면에 안 뜨는 문제였다. BLE에서 패킷이 빠진 줄 알았는데 확인해 보니 iOS 자체 스팸 필터 때문이었다. 버스트 5~6개 이후 10초당 1개, 10자 이상 동일 문구는 10분당 2회를 넘으면 iOS가 공개 메시지를 조용히 숨긴다. Flipper 쪽에도 똑같은 제한(`BURST 5`, `REFILL_MS 10000`, `REPEAT_MS 10분`)을 걸고 남은 대기 시간을 화면에 띄우게 바꿨다.

---

## Noise XX 종단간 암호화 DM (Milestone 6)

![Private encrypted chat over Noise XX](/img/flipper-bitchat/dm.png)
*Noise XX로 암호화된 1:1 DM. 전송 중에는 `me.`, 상대방의 delivery ack가 돌아오면 `me:`로 바뀐다.*

그다음은 1:1 암호화 DM이다. bitchat은 DM 세션에 `Noise_XX_25519_ChaChaPoly_SHA256` 패턴을 쓴다.

`noise.c`(222줄)에 Monocypher의 `crypto_x25519`와 RFC 8439 규격 `crypto_aead_init_ietf`(XChaCha20인 `crypto_aead_lock`이 아니라 이걸 써야 했다), 그리고 `mbedtls` SHA-256/HMAC을 올려서 양방향 역할을 모두 구현했다.

검증할 때 걸렸던 점은 공식 `NoiseTestVectors.json`에 프로토콜 상태 머신 벡터만 있고 bitchat의 트랜스포트 프레이밍(4바이트 빅엔디언 nonce 접두사, 빈 AD, `0x10`/`0x11` 패킷, `privateMessage` TLV, `delivered` ack)까지 덮는 벡터가 없다는 거였다. 먼저 공식 Noise 벡터를 바이트 단위로 맞춘 뒤(`tools/noise_test.c`), Python 표준 라이브러리만으로 독립 레퍼런스(`tools/noise_ref.py`)를 짜서 와이어 워크스루 벡터를 뽑고 C 구현(`tools/dm_test.c`)과 대조했다.

세션 관리를 맡는 `dm.c`에서는 엣지 케이스들도 처리했다.

- 최대 4개 동시 세션 및 양방향 개시 지원
- 양쪽이 동시에 `msg1`을 보낸 경우(crossed `msg1`) iOS와 똑같이 더 작은 `peer_id`가 initiator를 유지
- 64-메시지 리플레이 윈도우
- 검증된 announce가 없는 낯선 피어는 세션 슬롯을 차지하지 못하게 막고, 위조된 `msg1`이 와도 `msg3` 검증 전까지는 기존 세션 키를 갈아끼우지 않음

Flipper에서 iPhone으로 DM을 걸어보니 핸드셰이크가 0.3초 만에 끝났고, macOS bitchat에는 `Encrypted / Direct Bluetooth` 배지가 뜨면서 양방향 메시지와 전송 확인(`me.` → `me:`)까지 정상 동작했다.

---

## 듀얼 링크 메쉬 릴레이와 128×64 화면 정리 (Milestone 7 & UX)

마지막 마일스톤은 Flipper가 중간에서 패킷을 넘겨주는 릴레이다.

Link 0(iPhone)이 붙어 있는 GATT 서버는 그대로 둔 채 `link.c`(439줄)에서 `flipper-ble-scanner`처럼 raw HCI/ACI로 주변의 다른 bitchat 기기(Link 1, 예: Mac)를 스캔해 Central로 붙었다. `ble_event_dispatcher_register_svc_handler`로 등록한 핸들러가 `gap.c`보다 먼저 이벤트를 받아 자기 Central 링크 이벤트만 소비하기 때문에 펌웨어는 더 건드리지 않아도 됐다.

두 번째 링크를 붙이면서 잡아낸 BLE 세부 사항도 몇 가지 있었다.

- CCCD 탐색: macOS는 특성 디스크립터 목록에서 CCCD 앞에 다른 디스크립터가 먼저 나온다. 핸들을 찍어서 맞추지 않고 `ACI_DISC_ALL_DESCS`로 직접 찾았다.
- 251바이트 초과 Notification 수신: MTU 414 환경에서 251바이트를 넘는 알림은 `ACI_NOTIFICATION`이 아니라 `ACI_NOTIFICATION_EXT`(`0x0C1F`)로 들어온다. 앱이 켜져 있는 동안 GATT 이벤트 마스크에 `GATT_NOTIFICATION_EXT`(`0x00400000`)를 켜줘야 큰 프레임이 안 잘린다.
- 루프백 방지와 링크 핀닝: Flipper가 스캔해서 붙은 Link 1이 알고 보니 Link 0과 같은 기기(같은 TTL-7 announce 발신자)면 바로 끊고 그 주소를 5분간 회피 목록에 넣는다. 패킷 TTL 필드는 서명 대상 밖이라 바뀔 수 있어서, 각 링크가 대표하는 기기 ID는 첫 번째로 검증된 TTL-7 announce로 고정했다.

Link 0에 iPhone, Link 1에 Mac을 붙여 보니 양쪽에서 보낸 TTL-7 announce가 Flipper를 거쳐 TTL 6으로 건너갔고, Mac에서 보낸 공개 메시지도 Flipper를 통해 iPhone으로 넘어갔다.

### ViewPort lockup과 128×64 화면 정리

![Chat picker screen](/img/flipper-bitchat/chats.png)
*Long OK로 여는 채팅 선택 화면. 한 화면에 `#mesh` 또는 `@nick` 하나의 대화만 표시한다.*

릴레이랑 암호화 검증을 동시에 돌리자 로그에 `ViewPort lockup` 경고가 계속 찍혔다. 재보니 화면 한 번 그리는 데 약 5 ms가 걸리는데 `view_port_update`는 2 ms만 기다린다. 매 50 ms 틱마다 무조건 다시 그리다 보니 Ed25519 검증 때문에 살짝 밀린 틱 뒤에 드로우 요청이 쌓이면서 락업이 난 거였다. 화면에 실제로 보이는 내용이 바뀔 때만 다시 그리도록 dirty 체크를 넣으니 2분 동안 7번 뜨던 경고가 0번으로 사라졌다.

128×64 작은 화면 UX도 좀 정리했다. 원래 4줄밖에 안 들어가는 화면에 연결 상태 알림(`waiting`, `relay up/down` 등)이랑 `(delivered)` 줄이 자리를 다 차지하고 있었다.

- 연결 상태(`adv`, `linked`, `+1`, `clk?`)는 전부 타이틀 바로 올리고 상태 로그는 `rx.log`로만 뺐다.
- 한 번에 `#mesh` 또는 특정 `@nick` 채팅 하나만 띄우고, 다른 방에 새 메시지가 오면 타이틀과 채팅 목록에 `*`로 표시한다.
- DM 전송 상태는 별도 줄 대신 `me.`(전송 중) → `me:`(수신 확인) 한 글자로 줄였다.

---

## 정리

전체 앱 코드는 `app/*.c` 기준 약 2,400줄 정도다. 프로토콜과 암호화 로직(`proto.c`, `noise.c`, `dm.c`, `adv.h`)에서 Flipper OS 의존성(`furi`)을 완전히 떼어 놓은 게 제일 잘한 결정이었다. 그 덕분에 매 마일스톤마다 Flipper에 올리기 전에 호스트 PC에서 C 단위 테스트, Python 레퍼런스 대조, 100만 라운드 ASAN/UBSan 퍼징까지 몇 초 만에 돌릴 수 있었다.
