# ITGO 백엔드 스테이징

한 빌드로 여행자 화면, 가맹점 단말, Spring API, PostgreSQL 17, Anvil을 함께 실행한다. `up`은 데이터를 보관하고 `check`는 매번 별도 DB·체인·포트·테스트 계정을 만든다. 스테이징 호스트의 루프백에서만 접속할 수 있다.

## 준비와 실행

JDK 25, Node.js 24, PostgreSQL 17 클라이언트·서버 도구, Anvil 1.7.1을 준비한다. PostgreSQL 실행 파일이 기본 경로에 없으면 `ITGO_PG_BIN`으로 디렉터리를 지정한다. 저장소 루트에서 아래 순서로 준비한다. Windows는 Gradle 단계에서 `backend/gradlew.bat`를 사용한다.

```sh
npm ci --prefix contracts
npm run compile --prefix contracts
npm ci --prefix frontend
npm run build --prefix frontend
npm ci --prefix tools
(cd backend && sh gradlew bootJar)
node tools/staging.mjs up
```

여행자 화면은 `http://127.0.0.1:13018`, 매장 화면은 `http://127.0.0.1:13018/merchant`다. 카페 단말 접속 코드는 `.itgo/staging/service/cafe-key`에서 확인한다. 서비스는 `node tools/staging.mjs down`으로 종료한다. 같은 디렉터리에서 다시 실행하면 PostgreSQL 데이터와 체인 배포 식별자가 이어진다. `ITGO_STAGE_STATE`로 별도 영속 볼륨을 지정할 수 있다.

| 구성 | 스테이징 주소 또는 역할 |
| --- | --- |
| 같은 출처의 웹 게이트웨이 | 13018에서 화면 요청은 Next.js, `/api/` 요청은 Spring으로 전달 |
| Spring API / 내부 운영 지표 | 18188 / 18189 |
| PostgreSQL / Anvil | 55458 / 18558 |
| DB 권한 | 마이그레이션 소유자와 서비스 계정을 분리한다. 서비스의 테이블별 권한은 [runtime-grants.sql](runtime-grants.sql)에 있다. |

## PR 검증과 장애 리허설

### NHN KCP와 GIWA 공개 테스트넷에서 실행

저장소 루트에서 위 빌드를 완료한 뒤 `node tools/staging.mjs up --kcp`를 실행합니다. 여행자 화면은 `http://127.0.0.1:13118`, 매장 센터는 같은 주소의 `/merchant`입니다. 이 환경은 `.itgo/staging/kcp-service`에 별도 DB를 유지합니다. 카페 단말 키는 이 폴더의 `cafe-key`입니다. `node tools/staging.mjs down --kcp`로 종료할 수 있습니다.

| 설정 | 용도 |
| --- | --- |
| `ITGO_RPC_URL`, `ITGO_OPERATOR_PRIVATE_KEY` | KCP에서 발급한 인증 RPC와 등록된 쿠폰 발행 계정. 계약·체인·배포 블록은 [배포 기록](../../contracts/deployments/kcp-travel.json)과 대조합니다. |
| `ITGO_CHECKOUT_MODE=sandbox` | 유료 패스의 모의 결제 승인을 명시적으로 켭니다. 기본값은 `unavailable`입니다. |
| `ITGO_TEST_SETTLEMENT=true`, `ITGO_CLEARING_PRIVATE_KEY` | 실증 가맹점 주문을 전용 정산 계정으로 예치·지급합니다. 현재 지급 주소가 등록된 가맹점은 광안리 카페입니다. |
| `ITGO_GIWA_PUBLISHER_PRIVATE_KEY` | KCP 원본을 확인하고 GIWA의 카페 실적 원장에 기록하는 계정입니다. 신규 투자 권리에는 여행자 본인의 지갑 서명이 필요합니다. |
| `ITGO_PAYCO_CLIENT_ID`, `ITGO_PAYCO_CLIENT_SECRET`, `ITGO_PAYCO_CALLBACK` | 등록된 HTTPS 콜백 `/api/account/payco/return`으로 PAYCO 계정을 연결합니다. 결제 승인과는 별도입니다. |

Windows에서 이 PC의 보호된 테스트 설정을 사용하는 실행 명령은 `./tools/kcp-staging.ps1 -SimulateCheckout -SettleTestOrders`입니다. 새 PC에서는 같은 환경 변수를 팀의 비밀 저장소에서 주입하세요. 브라우저에는 공개 체인 식별자와 영수증 링크만 전달합니다.

실행 순서는 지갑 연결 → 부산 관광패스 구매 → 카페 QR 사용 → 매장 정산 → 여행 기록의 가게 성장 계획 → 투자 권리 및 재방문 쿠폰입니다. GIWA 공개망은 `safe` 블록에 투자 거래가 포함된 뒤 쿠폰을 발급합니다. 네트워크 상황에 따라 지갑에 거래가 보인 뒤에도 수 분 동안 대기할 수 있습니다. [Dojang 공식 테스트 발급 경로](https://docs.giwa.io/get-started/giwa-playground) · [공개 테스트넷 실행 영수증](../../evidence/public-service-journey.json)

### 로컬 회귀 검증

`tools` 디렉터리에서 `npx playwright install chromium`으로 브라우저를 준비한 뒤 루트에서 `node tools/staging.mjs check`를 실행한다. `ITGO_PREVIOUS_JAR`에 직전 배포 JAR의 절대 경로를 주면 진행 중인 주문의 DB 업그레이드와 이전 바이너리 롤백도 검사한다. GitHub Actions는 PR의 기준 커밋에서 직전 JAR을 빌드해 이 검사를 수행한다.

1. DB 반영 직전의 쓰기만 시험용으로 멈춘다. 정상 화면과 같은 API로 요청하고, 체인의 발급 또는 할인 이벤트를 직접 확인한 다음 API 프로세스를 강제 종료한다.
2. 서버를 재시작하고 여행자·매장 요청을 재전송하기 전에 영수증의 자동 복구를 확인한다. 같은 주문의 재시도, 새 주문의 재사용 거절, 두 브라우저 화면의 거래·블록 해시를 대조한다.
3. 백업을 별도 DB에 복원한다. 같은 체인 배포에서 기존 세션으로 두 영수증을 다시 조회한다. 이전 JAR이 있을 때는 복원된 DB에서 이전 버전과 현재 버전을 차례로 실행한다.
4. API 두 대에 11개 작업을 접수하고 채굴을 일시 정지한다. 접수·코스 조회·DB 대기·미처리 지표를 확인하고, 채굴 재개 후 결과를 검증한다. RPC가 중단된 경우의 생존·준비 상태도 검사한다.
5. 기존 API 통합 검증과 실제 PostgreSQL을 사용하는 Spring 회귀 테스트를 실행한다. 성공 결과는 실행별 `verification.json`에 기록된다. DB 덤프·단말 접속 코드·서명 키는 해당 호스트의 비공개 작업 디렉터리에 둔다.

## 운영자가 볼 신호

- `/livez`는 프로세스 생존, `/readyz`는 API와 DB의 요청 수신 가능 여부를 나타낸다. `/api/health`는 지정 체인·배포 블록·컨트랙트 코드까지 확인한다. 세 번째만 실패하면 RPC와 배포 식별자를 먼저 확인한다.
- 내부 `/actuator/metrics`에서 `itgo.relay.pending`, `itgo.relay.oldest.seconds`, `itgo.relay.reverted`, `itgo.rpc.duration`, `hikaricp.connections.pending`을 확인한다. 미완료 건수와 가장 오래된 대기 시간이 함께 늘면 서명 계정 잔액, 대기 거래 순번, RPC 응답을 대조한다. 확정 거절된 거래는 계약 영수증을 검토한다.
- 요청 의도와 서명한 거래가 DB에 먼저 기록된다. 복구는 같은 거래 해시를 조회하고 필요하면 동일 바이트를 재전송한다. 운영자는 기존 요청 참조값과 거래 순번으로 추적한다. 서명 계정은 해당 릴레이 전용으로 운영한다.
- 배포 전에는 DB 백업과 배포 파일의 체인 ID·컨트랙트·배포 블록 해시를 같이 보관한다. 이전 바이너리로 되돌릴 때는 쓰기 유입을 닫고 미완료 주문·발급을 처리한 뒤 버전을 전환한다. 복원 시점 뒤 주문은 주문 원본과 체인을 대조한 후 쓰기를 재개한다. 세션·가맹점·주문번호 연결 정보는 DB 백업에 포함된다.

## 성장 자금 신청과 심사 결과

가맹점은 초안을 저장하거나 신청서를 제출한다. 접수 시점의 사용 목적·목표액·확인된 쿠폰 거래 건수·할인 전 거래액은 신청서에 고정된다. 거래 차트는 한국 시간 기준 최근 6개월이며, 분기 증감률은 이번 분기 누적과 직전 분기의 같은 경과 기간을 비교한다. 비교 기간에 거래가 0건이면 건수만 표시한다.

심사 담당자는 기관의 결정 문서와 대상 가맹점·신청 ID를 대조한 뒤 운영 DB에서 `record_funding_decision(신청 UUID, 단계, 결정 참조번호, 모집 URL)`을 호출한다. 접수 후의 정상 순서는 `screening → review → structuring → recruiting → closed`다. 선별·심사·상품 구성 중 종료되면 `declined`를 사용한다. 모집 개시 시 발행사의 HTTPS 상품 안내 주소를 입력한다. 그 외 단계의 URL은 생략한다. 같은 결정 참조번호로 재시도해도 한 번만 반영된다. 브라우저용 API 계정에는 결정 함수 실행권이나 진행 단계 변경 권한이 없다.

가맹점은 접수 직후부터 진행 상황을 조회할 수 있다. 여행자의 가게 카드에는 모집이 열린 기간에만 공개된 목적·목표액·상품 주소가 표시된다. 금융기관 결과는 운영자가 확인해 입력한다. 기존 광안리 카페 GIWA 참여 경로는 그 배포에 대응하는 별도 프로젝트다.

## 외부 테스트넷 연결 시

이 리허설의 원장은 로컬 Anvil이다. 별도로 프로비저닝한 환경의 API는 HTTPS RPC(`ITGO_RPC_URL`), 지정 체인 ID(`ITGO_CHAIN_ID`), 배포 파일(`ITGO_DEPLOYMENT`), 해당 운영자의 마운트된 키 파일(`ITGO_OPERATOR_KEY_FILE`), 네트워크에 맞는 확인 블록 수(`ITGO_CONFIRMATIONS`)를 사용한다. TLS 진입점에서는 `ITGO_HTTPS=true`와 실제 웹 출처(`ITGO_WEB_ORIGINS`)를 설정한다. 키 파일은 앱 계정만 읽을 수 있는 시크릿 볼륨으로 제공한다. PG 실거래·공개 테스트넷은 각각의 인프라와 자격 증명으로 별도 검증한다.
