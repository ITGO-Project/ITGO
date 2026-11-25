# 부산 로컬패스 시연 증빙

[부산 관광패스 발표 영상 · 1분 28초](ITGO-busan-pass-88s.mp4) · [촬영 주문과 두 체인의 원본 영수증](busan-pass-film.json)

여행 리포트와 가맹점 심사 화면은 스테이징에서 별도로 촬영했습니다. 여행자가 세 가게에서 받은 할인은 합계 7,500원입니다. 해운대 갈비집의 신청 단계는 검증용 심사 결정을 반영한 결과입니다. 전체 페이지 이미지에는 파트너 센터 헤더와 매장명부터 마지막 심사 버튼까지 담았습니다. [여행 리포트](screens/trip-report-mobile.png) · [가맹점 전체 페이지](screens/merchant-funding-full.png) · [거래 실적을 연 휴대폰 화면](screens/merchant-funding-mobile.png)

부산 동부 해안 코스의 관광패스는 3,000원이며 가게별 쿠폰 세 장이 포함됩니다. 광안리 카페에서 여행자의 14번 쿠폰을 처음 사용하자 6,000원 주문에 1,000원이 할인됐고, 다른 주문에 같은 쿠폰을 읽자 할인액은 0원이었습니다. 여행 기록에서 가게 성장 계획으로 이동해 같은 지갑의 Dojang 자격과 GIWA 투자 권리 1단위를 확인한 뒤, 카페에서 쓸 새 16번 쿠폰을 받았습니다. 마지막 7초에는 원래의 14번 쿠폰을 기준으로 두 주문과 매장 사용 1건이 함께 보입니다. [구간별 시연 흐름](../README.md#발표-시연-흐름) · [88초 자막](../tools/journey-88s.ko.srt) · [기존 55초 영상](ITGO-busan-pass-55s.mp4)

지갑 연결, 매장 QR 스캔, 첫 주문 처리와 재사용 요청은 해당 세션의 원본 녹화입니다. 관광패스 구매·발급 장면은 기존 3,000원 주문의 승인 기록과 쿠폰 세 장을 현재 앱에서 다시 재생했습니다. 여행자가 제시하는 QR은 원본 영상에서 판독한 14번 쿠폰 코드의 해시와 발급 당시 유효 시간을 대조해 재촬영했습니다. 여행 리포트와 정산·참여 화면도 같은 여행자의 주문 및 GIWA 과거 블록을 사용합니다. GIWA 블록 42,240,099에서 이 지갑의 권리는 0단위였고, 재방문 쿠폰 발급 근거 블록 42,240,125에서는 1단위였습니다. 정산 화면은 카페 주문 접수 시점과 다음 정시 지급 뒤의 기록을 보여줍니다.

**발표자 참고**. 관광패스의 PAYCO 승인은 ITGO 안에서 재현했습니다. 지갑 서명에는 공식 MetaMask 확장을 사용했고, 쿠폰·가맹점 정산은 NHN KCP Avalanche 테스트넷에서, 이용 기록 참조·Dojang·투자 권리는 GIWA Sepolia에서 확인했습니다. 가맹점 지급 단위는 DEMO입니다. GIWA의 이용 실적은 ITGO 발행자가 대조해 등록한 Avalanche 사용 영수증을 참조합니다.

사용 지점에 표시한 로고의 출처는 [PAYCO 공식 리소스](https://developers.payco.com/guide/image/resource), [NHN KCP](https://www.kcp.co.kr/), [Avalanche 미디어 키트](https://support.avax.network/en/articles/4132288-avalanche-brand-media-kit), [GIWA 브랜드 자료](https://giwa.io/brand), [Dojang Playground](https://sepolia-playground.giwa.io/), [MetaMask](https://metamask.io/)입니다.

| 녹화한 장면 | 공개 영수증 |
| --- | --- |
| 한 번 구매해 쿠폰 13·14·15번 발급 | [Avalanche 패스 발급](https://explorer-test.avax.network/monthlygol/tx/0x3c7098c3c618c0a21deb6fef457eb79c643947919887a6e691021ec717f642a3) |
| 서로 다른 두 주문에 같은 14번 쿠폰 제시 | [첫 주문 1,000원 할인](https://explorer-test.avax.network/monthlygol/tx/0x122de3f74105a3f58b39280fa8c3f696ad1bb052866cb6d37382d1a78b901e18) · [두 번째 주문 할인 0원](https://explorer-test.avax.network/monthlygol/tx/0xec0aad9132b4f6f598eeffdfca188f2fceb329d10c4c19a531400a3fe433ad70) |
| 14:35:15에 쿠폰 사용, 15:00:04에 가맹점 지급 | [5,000 DEMO 예치](https://explorer-test.avax.network/monthlygol/tx/0xdd255799a19af3807fea876ff2b764a6c136a3c5552652f707bc9399fe619804) · [24분 49초 뒤 카페 지갑으로 이체](https://explorer-test.avax.network/monthlygol/tx/0xcc83b49e6039a9038ed6182b8a10605216ca6397e76e960fa42d44b5401ca868) |
| 투자 화면에서 카페 실적 대조 | [Avalanche 원본의 거래·블록·이벤트 위치를 참조한 GIWA 기록](https://sepolia-explorer.giwa.io/tx/0xedad164e39f269a50446c8e200febf05d691c273d76cd03e885e67f91442ee9d) |
| 카페 성장에 참여한 지갑의 권리와 혜택 | [Dojang 발급](https://sepolia-explorer.giwa.io/tx/0xf1a8d410cf6d0a5e20a33360b5549c568e522870517fd84c9423f9348295ce14) · [GIWA 권리 1단위](https://sepolia-explorer.giwa.io/tx/0x8aede927aac0c4c9ac85d84455b3c5f0edfc92c05681915aea4ecdd650a20c00) · [Avalanche 재방문 쿠폰 16번](https://explorer-test.avax.network/monthlygol/tx/0xa6f93ca6d9b0d62eff2021f525bd11e63aa7a37e512b5e03689802aed5d2f2f0) |

## 추가 공개 테스트넷 검증

| 확인할 장면 | 검증 자료 |
| --- | --- |
| 공식 MetaMask 확장에서 ITGO에 로그인하고 같은 서명을 다시 제출한 결과 | [SIWE 서명자 대조와 재사용 거절](metamask-siwe.json) |
| 신규 여행자의 지갑 로그인, 테스트 결제, 카페 쿠폰 사용과 재사용 거절 | [실행 결과와 거래 해시](public-service-journey.json) |
| GIWA 공식 테스트 발급자의 Dojang, 새 투자 권리 발행, KCP 재방문 쿠폰 | [증명 발급](giwa-traveler-attestation.json) · [모집 계약](giwa-offering-deployment.json) · [같은 여행자의 두 번째 방문](public-service-journey.json) |
| KCP 테스트 자산 예치와 다음 정시의 가맹점 대금 이체 | [정산 영수증](kcp-clearing-testnet.json) |
| 이전 GIWA 모집의 보유 권리와 보유자용 쿠폰 | [기존 권리와 지급](giwa-journey-testnet.json) · [동일 지갑의 KCP 쿠폰](giwa-kcp-revisit.json) |

광안리 카페의 테스트 정산일은 2026년 11월 25일입니다. 두 주문 모두 6,000원에서 1,000원을 할인했습니다. ITGO가 주문별 5,000 DEMO를 예치했고, 정산 영수증에서 카페 지갑으로의 ERC-20 이체를 확인했습니다. 시간은 한국 시각입니다.

| 주문 | 쿠폰 사용 | 가맹점 지급 | 소요 시간 |
| --- | --- | --- | --- |
| 관광패스 쿠폰 7번 | 13:20:12 | [14:00:07 · 5,000 DEMO](https://explorer-test.avax.network/monthlygol/tx/0xad1d2441350f7d97b7ca2b16e4b7deed593655fcb675b0a689e66c2b759b145d) | 39분 55초 |
| 투자자 재방문 쿠폰 9번 | 13:27:23 | [14:00:09 · 5,000 DEMO](https://explorer-test.avax.network/monthlygol/tx/0xff9ac09bd409edae64ddb7a0ed90448a026023b5b58c03580b8e06d2591584c3) | 32분 46초 |

각 쿠폰을 새 주문에 다시 제시한 두 건은 할인이 0원이었고 가맹점 지급 목록에서도 제외됐습니다. [주문별 사용·거절·정산 영수증](public-service-journey.json)

## 이전 로컬 녹화 자료

아래 영상과 캡처는 유료 관광패스 단일 구매 정책을 적용하기 전에 촬영한 아카이브입니다.

[이전 55초 데모](ITGO-55s.mp4) · [앱 화면만](ITGO-phone-screen-55s.mp4) · [자막 칸만](ITGO-caption-strip-55s.mp4) · [한국어 자막 원문](../tools/demo.ko.srt) · [마지막 7초](ITGO-last-7s.mp4) · [두 주문의 DB 행과 원본 EVM 영수증](receipt.json)

11월 25일 07:44 KST에 녹화 증빙을 저장했습니다. GitHub에서 새로 빌드한 앱을 별도 PostgreSQL과 새 Anvil 체인에서 실행했고, 여행자와 카페 직원 화면으로 같은 쿠폰의 두 주문을 확인했습니다. [앱 빌드에 사용한 버전](https://github.com/ITGO-Project/ITGO/commit/f7dec98b4c2742e863343f8a0adc23b49cfdc526)

| 같은 쿠폰 #2 | 카페의 첫 주문 | 별도 주문으로 한 번 더 제시 |
| --- | --- | --- |
| 가맹점 주문 번호 | `53bb269b-ead0-4974-88b9-55b88736ce74` | `03b1ae7f-7133-4ce9-9dee-138ad481db1b` |
| 주문 금액 | 6,000원 | 6,000원 |
| 컨트랙트 결과 | 사용 완료 | 이미 사용함 |
| 적용 할인 | 1,000원 | 0원 |
| 로컬 블록 | 19 | 20 |

카페 직원이 여행자 화면에 렌더링된 QR 이미지를 읽었습니다. 첫 주문이 성공한 뒤 같은 QR을 새 주문에 사용해 두 번째 영수증을 얻었습니다. 카페 화면과 PostgreSQL에서 확인한 누적 사용은 **1건**, 할인 합계는 **1,000원**입니다. 단말에서 입력한 금액은 실증용 매장 주문이며, 할인 상태를 기록한 트랜잭션은 체인 31337에서 채굴됐습니다.

- [컨트랙트 실행 출력](contract-tests.txt)에는 **106개 통과**가 기록돼 있습니다. Solidity 15개와 Mocha 91개입니다.
- [API·DB·체인 통합 실행](integration-run.json)은 별도 검증 인스턴스에서 실행했습니다. 같은 주문의 동시 재시도, 다른 주문 간 경합, 다른 가게 접근, 금액 조건, 체인 거래가 채굴된 뒤 DB 기록이 중단된 경우의 복구까지 확인합니다.
- [녹화 주문](receipt.json)의 `traveler`와 `proof`는 여행자와 카페가 조회한 첫 주문입니다. 쿠폰 번호, 거래·블록 해시와 이벤트 위치가 같습니다. `rejected`는 같은 쿠폰을 별도 주문에 제시해 할인 0원이 기록된 거래입니다. 두 거래의 원본은 `evm_receipts`에 있습니다.
- [재시작 확인](restart-check.json)에는 녹화 후 서비스를 다시 열어 대조한 카페 집계와 두 주문의 영수증이 있습니다. 코스·매장·혜택 사진 9장도 이때 화면 너비별 3종씩 총 27개를 읽어 크기와 형식을 확인했습니다.
- 55초 완성본은 840×2048 H.264 MP4입니다. 위쪽 840×1770에는 터치 표시를 포함한 앱 화면 전체가 들어갑니다. 화면 아래 32px 여백을 지나면 독립된 840×246 한국어 자막 칸이 시작됩니다. 두 영상의 시작 시각과 재생 속도는 같습니다(0초, 24fps). 마지막 7초에 첫 할인 1,000원, 재사용 거절, 매장 누적 사용 1건이 함께 보입니다. [마지막 장면](screens/closing.png) · [촬영 및 재현 방법](../README.md)
- 완성본 1,320프레임의 앱 영역과 하단 144px를 앱 전용 영상과 대조했습니다. 첫 장면에서 ‘이 코스의 패스 보기’ 버튼이 하단 탐색 메뉴 위에 온전히 보입니다. 07 장표의 864×520 자리에 전체 맞춤한 약 213×520 크기와 폰 안쪽 280×590 크기 모두에서 15초 지점의 QR을 판독했습니다.

## 새 체크아웃에서 재현한 결과

11월 25일 GitHub에서 새로 받은 코드로 웹·서버·컨트랙트를 빌드하고 빈 PostgreSQL과 로컬 EVM에서 55초 데모를 재현했습니다. 새로 발급한 쿠폰 #2는 블록 19에서 첫 주문에 1,000원 할인을 적용했고 블록 20에서 다음 주문을 거절했습니다. 서버·DB·체인을 재시작한 뒤에도 두 주문의 거래 해시가 녹화 때와 일치했고, 카페 집계는 사용 1건·거절 1건·할인 합계 1,000원이었습니다. 같은 환경에서 스마트컨트랙트 테스트 106개, API 통합 검증, 모바일·데스크톱 브라우저 리허설도 통과했습니다. [검증한 소스 버전](https://github.com/ITGO-Project/ITGO/commit/f7dec98b4c2742e863343f8a0adc23b49cfdc526) · [통합 검증 결과](integration-run.json)

## 이전 발표 자료에서 사용한 휴대폰 화면

휴대폰 안쪽은 다섯 곳 모두 280×590입니다. 아래 PNG는 같은 비율로 실제 앱에서 캡처한 840×1770 화면입니다. 각 장표 링크는 교체할 위치를 엽니다.

| 장표와 위치 | 넣을 파일 | 화면에서 확인할 내용 |
| --- | --- | --- |
| [06-1 · 무료 코스 탐색](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2511) | [부산 코스 선택](phones/course.png) | 해운대·광안리·이기대를 잇는 코스를 고르고 패스 보기로 이동 |
| [06-2 · 유료 관광패스](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2579) | [유료 패스 탭](phones/paid-preview.png) | 추가 할인·체험은 준비 중으로 표시. 시연에서는 무료 패스를 발급 |
| [06-3 · 현장 쿠폰](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2649) | [카페 B의 매장 제시용 QR](phones/qr.png) | 쿠폰 #2로 카페의 음료 1,000원 할인 요청 |
| [07 · 데모 영상 자리](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2724) | [55초 완성본](ITGO-55s.mp4) | 왼쪽 영상 자리에 전체 맞춤(Fit). 하단 탐색 메뉴까지 보이고 그 아래에서 자막이 재생됨 |
| [08 · 거래 기록의 두 가지 활용](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=502-11) | [여행자의 이용 기록](phones/report.png) | 광안리 카페 B 방문 1곳, 할인 1,000원, 남은 쿠폰 2장 |
| [09-1 · 성장 자금 연결](https://www.figma.com/design/hNd9LFgiEHS3Sl3uqXfhtl/?node-id=426-2799) | [갈비집 A의 성장 계획 초안](phones/growth-plan.png) | 카페에서 쓴 쿠폰은 갈비집 실적에 포함되지 않아 0건. 가게가 직접 작성한 초안 표시 |

폰 목업을 쓰는 장표에는 [앱 화면 영상](ITGO-phone-screen-55s.mp4)을 안쪽 280×590에 넣고 [자막 영상](ITGO-caption-strip-55s.mp4)은 폰 바깥 아래에 놓습니다. 같은 폭 280에서 자막 칸의 높이는 82입니다. 07에서 한 번 눌러 전체를 재생할 때는 두 칸이 함께 들어 있는 완성본을 사용합니다.

원본 위에는 06-2의 알림 팝업과 06-3의 예전 QR 카드가 따로 얹혀 있습니다. 화면 교체 시 두 레이어를 숨기고, 06-3 오른쪽 갈비집 A 상태를 ‘사용 가능’으로 맞추면 시연과 이어집니다. 07의 ‘70초 녹화본’ 자리표시는 최종 55초 영상으로 교체합니다.

다섯 PNG는 같은 앱 빌드를 별도 로컬 환경에서 실행해 캡처했습니다. 다시 만들 때는 새 로컬 DB와 체인에서 `tools` 폴더의 `node capture.mjs --rehearsal`을 실행하세요. 원본은 `.itgo/rehearsal/screens/`에 같은 파일명으로 저장됩니다.

## 이전 로컬 리허설 캡처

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
