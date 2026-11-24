# 부산 로컬패스 시연 증빙

[55초 녹화본](ITGO-55s.mp4) · [쿠폰함에서 사용 내역까지](coupon-preview.webp) · [사용성 검토와 토스 자료](ux-review.md) · [두 주문의 DB 행과 원본 EVM 영수증](receipt.json)

제품 커밋 [8dbf9ac](https://github.com/ITGO-Project/ITGO/commit/8dbf9acf0b1dffc07b9063a82b5cd35cdbf4bfa8)을 촬영용 폴더에서 실행했습니다. 빈 PostgreSQL과 새 Anvil 체인을 시작하고 여행자와 카페 직원의 브라우저를 각각 열었습니다. 2026년 11월 25일 03:27 KST에 끝난 실제 동작을 기록했습니다.

| 같은 쿠폰 #2 | 카페의 첫 주문 | 별도 주문으로 한 번 더 제시 |
| --- | --- | --- |
| 가맹점 주문 번호 | `0c56c33d-1452-417d-a587-f91449e58dbd` | `63a62ba4-8a3a-490d-9df4-d6c5e91d808b` |
| 주문 금액 | 6,000원 | 6,000원 |
| 컨트랙트 결과 | 사용 완료 | 이미 사용함 |
| 적용 할인 | 1,000원 | 0원 |
| 로컬 블록 | 19 | 20 |

카페 직원이 여행자 화면에 렌더링된 QR 이미지를 읽었습니다. 첫 주문이 성공한 뒤 같은 QR을 새 주문에 사용해 두 번째 영수증을 얻었습니다. 카페 화면과 PostgreSQL에서 확인한 누적 사용은 **1건**, 할인 합계는 **1,000원**입니다. 단말에서 입력한 금액은 실증용 매장 주문이며, 할인 상태를 기록한 트랜잭션은 체인 31337에서 채굴됐습니다.

- [컨트랙트 실행 출력](contract-tests.txt)에는 **106개 통과**가 기록돼 있습니다. Solidity 15개와 Mocha 91개입니다.
- [API·DB·체인 통합 실행](integration-run.json)은 별도 검증 인스턴스에서 실행했습니다. 같은 주문의 동시 재시도, 다른 주문 간 경합, 다른 가게 접근, 금액 조건, 체인 거래가 채굴된 뒤 DB 기록이 중단된 경우의 복구까지 확인합니다.
- [녹화 주문](receipt.json)의 `proof`, `postgres`, `evm_receipts`에서 거래 해시, 블록 해시, 이벤트 위치, 쿠폰 번호와 할인액을 대조할 수 있습니다.
- [재시작 확인](restart-check.json)에는 녹화 후 서비스를 다시 열어 대조한 카페 집계와 두 주문의 영수증이 있습니다. 코스·매장·혜택 사진 9장도 이때 화면 너비별 3종씩 총 27개를 읽어 크기와 형식을 확인했습니다.
- 영상은 1280×720 H.264, 24fps, 55.00초이며 SHA-256은 `5e9a6d6569568894480c7c7dac7a987bb4adbb74889b96db6a62d10e2a46d09b`입니다. [촬영 및 재현 방법](../README.md)

## 발표에 사용할 화면

| 장면 | 캡처 |
| --- | --- |
| 부산 코스 탐색 · 패스 선택 | [코스](screens/course.png) · [관광패스](screens/pass.png) |
| 여행자가 받은 쿠폰 세 장 | [내 패스](screens/wallet.png) · [해운대 식사 할인](screens/grill-ticket.png) · [광안리 음료 할인](screens/benefit.png) · [이기대 소품 할인](screens/workshop-ticket.png) |
| 제휴점 방문 · 매장별 혜택 | [카페 공간](screens/venue.png) · [음료 쿠폰](screens/benefit.png) |
| 현장 사용 · 재사용 거절 | [여행자 사용 내역](screens/coupon-used.png) · [카페 첫 주문](screens/accepted.png) · [다음 주문 거절](screens/rejected.png) |
| 가맹점 실적 · 기술 확인 | [카페 이용 기록](screens/merchant.png) · [거래 증빙](screens/proof.png) |
| 여행 이후 · 선택적 성장 금융 | [여행 기록](screens/report.png) · [갈비집 성장 계획 초안](screens/growth-plan.png) |

## 사진 크레디트

- **해운대 해변**은 부산광역시 사진을 사용했습니다. [원본](https://commons.wikimedia.org/wiki/File:Busan_City_Haeundae_Beach_KOGL_(01).jpg) · [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)
- **광안대교 야경**은 lumoplank의 사진입니다. [원본](https://commons.wikimedia.org/wiki/File:Gwangan_Bridge_and_Gwangalli_Beach_-_Gwangalli2721.jpg) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **이기대 산책로**는 travel oriented의 사진입니다. 모바일 크기로 조정하고 WebP로 변환한 이기대 사진에도 원본과 동일한 라이선스를 적용합니다. [원본](https://commons.wikimedia.org/wiki/File:Igidae_Trail_in_Busan.jpg) · [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/)
- 갈비집·카페·소품점의 공간 세 장과 메뉴·상품 세 장은 가상의 제휴점에 맞춰 제작한 AI 이미지입니다. 코스에는 실제 장소 사진, 매장 방문 기록에는 공간, 쿠폰 상세에는 할인 대상이 보입니다. 가격, 쿠폰 번호, 매장 제시용 QR, 사용 상태는 주문 흐름에서 앱이 표시하는 값입니다.
