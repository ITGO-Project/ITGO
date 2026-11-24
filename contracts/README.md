# ITGO 스마트컨트랙트

여행 패스 실증에는 Solidity 0.8.38, OpenZeppelin ERC-1155, Hardhat 3을 사용합니다. 실행 환경·포트와 API에서 주문을 확인하는 방법은 [제품 실행 안내](../README.md)에 있습니다.

- `contracts/muruk/MurukCoupon.sol`의 `issueTravelPass`는 권한, 캠페인 상태, 수령인, 점포별 발급 한도를 확인하고 코스 쿠폰을 한 거래에서 발행합니다. `redeemTravelOrder`는 동일 주문에 첫 결과를 돌려주고 별도 주문의 재사용은 사유와 함께 기록합니다. `TravelRedemption` 로그로 주문 참조값, 토큰 번호, 가게, 원 주문 금액과 할인액을 조회할 수 있습니다.
- 기존 구매 확정 전 잠금·취소, 쿠폰 사용 잠금·확정·복원도 컨트랙트에 보존했습니다. [원래 연합 쿠폰 인터페이스](INTERFACE.md)
- `contracts/updish/`의 권리·증명·정산·분배 계약은 선택적 성장 금융에 대한 개별 테스트에서 실행합니다. 관광패스 발급에는 투자 권리를 요구하지 않습니다.
- `npm ci`, `npm test`를 실행하면 내장 테스트 체인에서 검증합니다. 실제 제품이 사용하는 로컬 Anvil에는 저장소 루트의 `tools/start-local.ps1`이 컴파일과 배포를 수행합니다. `scripts/setup-travel.mjs`는 계약 주소, 런타임 해시, 배포 블록을 저장하고 재실행 때 대조합니다.
