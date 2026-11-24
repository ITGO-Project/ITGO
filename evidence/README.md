# 부산 로컬패스 시연 증빙

[Figma 폰 화면용 55초](ITGO-phone-screen-55s.mp4) · [폰 테두리 포함 55초](ITGO-55s.mp4) · [마지막 7초](ITGO-last-7s.mp4) · [마지막 장면](screens/closing.png) · [두 주문의 DB 행과 원본 EVM 영수증](receipt.json)

촬영에는 [e462f65의 앱](https://github.com/ITGO-Project/ITGO/commit/e462f6596088e372e432b6f7c35918e770db0e2f)을 사용했습니다. 빈 PostgreSQL과 새 Anvil 체인에서 여행자와 카페 직원의 브라우저를 각각 열었습니다. 2026년 11월 25일 03:58 KST에 기록한 실제 주문입니다.

| 같은 쿠폰 #2 | 카페의 첫 주문 | 별도 주문으로 한 번 더 제시 |
| --- | --- | --- |
| 가맹점 주문 번호 | `65fc8114-ea6c-4886-9347-9548cef4222a` | `a8e053d7-3665-4a68-84c9-9203a999a253` |
| 주문 금액 | 6,000원 | 6,000원 |
| 컨트랙트 결과 | 사용 완료 | 이미 사용함 |
| 적용 할인 | 1,000원 | 0원 |
| 로컬 블록 | 19 | 20 |

카페 직원이 여행자 화면에 렌더링된 QR 이미지를 읽었습니다. 첫 주문이 성공한 뒤 같은 QR을 새 주문에 사용해 두 번째 영수증을 얻었습니다. 카페 화면과 PostgreSQL에서 확인한 누적 사용은 **1건**, 할인 합계는 **1,000원**입니다. 단말에서 입력한 금액은 실증용 매장 주문이며, 할인 상태를 기록한 트랜잭션은 체인 31337에서 채굴됐습니다.

- [컨트랙트 실행 출력](contract-tests.txt)에는 **106개 통과**가 기록돼 있습니다. Solidity 15개와 Mocha 91개입니다.
- [API·DB·체인 통합 실행](integration-run.json)은 별도 검증 인스턴스에서 실행했습니다. 같은 주문의 동시 재시도, 다른 주문 간 경합, 다른 가게 접근, 금액 조건, 체인 거래가 채굴된 뒤 DB 기록이 중단된 경우의 복구까지 확인합니다.
- [녹화 주문](receipt.json)의 `traveler`와 `proof`는 여행자와 카페가 조회한 첫 주문입니다. 쿠폰 번호, 거래·블록 해시와 이벤트 위치가 같습니다. `rejected`는 같은 쿠폰을 별도 주문에 제시해 할인 0원이 기록된 거래입니다. 두 거래의 원본은 `evm_receipts`에 있습니다.
- [재시작 확인](restart-check.json)에는 녹화 후 서비스를 다시 열어 대조한 카페 집계와 두 주문의 영수증이 있습니다. 코스·매장·혜택 사진 9장도 이때 화면 너비별 3종씩 총 27개를 읽어 크기와 형식을 확인했습니다.
- 두 영상은 같은 촬영을 담은 H.264 MP4(24fps, 55.00초)입니다. 폰 화면용은 840×1770, 테두리 포함본은 900×1830입니다. 15초의 화면을 발표 크기인 280×590으로 줄여 QR 판독을 확인했습니다. 48~55초에는 첫 주문 할인, 재사용 거절과 매장 누적 1건이 함께 보입니다. [촬영 및 재현 방법](../README.md)

## Figma 07 데모 장표

1. 06-1의 `폰 목업`(300×610)을 07의 왼쪽에 복사합니다. 기존 가로 영상 창과 안내 문구를 숨깁니다. 오른쪽 시연 순서는 발표 장표에 있습니다. [06-1 폰 목업](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2510) · [07 데모](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2720)
2. 폰의 `화면 (가상 앱)` 안 맨 위에 280×590 사각형을 (0, 0)에 놓고 부모의 **Clip content**를 켭니다. 사각형의 **Fill → Video**에 [화면용 MP4](ITGO-phone-screen-55s.mp4)를 넣습니다. 영상 상단에 시각과 노치가 포함돼 있고, 바깥 테두리와 그림자는 Figma 목업이 그립니다.
3. **Prototype → Video**에서 자동 재생을 켜고 반복을 끕니다. 별도 플레이어로 상영할 때는 [테두리 포함본](ITGO-55s.mp4)을 엽니다. [Figma 영상 사용 안내](https://help.figma.com/hc/en-us/articles/8878274530455-Use-videos-in-prototypes)

## 발표에 사용할 화면

| 장면 | 캡처 |
| --- | --- |
| 부산 코스 탐색 · 패스 선택 | [코스](screens/course.png) · [관광패스](screens/pass.png) |
| 여행자가 받은 쿠폰 세 장 | [내 패스](screens/wallet.png) · [세 쿠폰의 발급 내역](screens/pass-issuance.png) · [해운대 식사 할인](screens/grill-ticket.png) · [광안리 음료 할인](screens/benefit.png) · [이기대 소품 할인](screens/workshop-ticket.png) |
| 제휴점 방문 · 매장별 혜택 | [카페 공간](screens/venue.png) · [음료 쿠폰](screens/benefit.png) |
| 현장 사용 · 재사용 거절 | [여행자 사용 내역](screens/coupon-used.png) · [카페 첫 주문](screens/accepted.png) · [다음 주문 거절](screens/rejected.png) |
| 같은 쿠폰의 첫 사용과 거절 | [여행자 영수증](screens/traveler-receipt.png) · [카페의 두 주문과 누적 사용](screens/proof.png) · [48–55초 발표 장면](screens/closing.png) |
| 여행 이후 · 선택적 성장 금융 | [여행 기록](screens/report.png) · [갈비집 성장 계획 초안](screens/growth-plan.png) |

## 사진 크레디트

- **해운대 해변**은 부산광역시 사진을 사용했습니다. [원본](https://commons.wikimedia.org/wiki/File:Busan_City_Haeundae_Beach_KOGL_(01).jpg) · [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)
- **광안대교 야경**은 lumoplank의 사진입니다. [원본](https://commons.wikimedia.org/wiki/File:Gwangan_Bridge_and_Gwangalli_Beach_-_Gwangalli2721.jpg) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **이기대 산책로**는 travel oriented의 사진입니다. 모바일 크기로 조정하고 WebP로 변환한 이기대 사진에도 원본과 동일한 라이선스를 적용합니다. [원본](https://commons.wikimedia.org/wiki/File:Igidae_Trail_in_Busan.jpg) · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
- 갈비집·카페·소품점의 공간 세 장과 메뉴·상품 세 장은 가상의 제휴점에 맞춰 제작한 AI 이미지입니다. 코스에는 실제 장소 사진, 매장 방문 기록에는 공간, 쿠폰 상세에는 할인 대상이 보입니다. 가격, 쿠폰 번호, 매장 제시용 QR, 사용 상태는 주문 흐름에서 앱이 표시하는 값입니다.
