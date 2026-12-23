# 02 · DuskMaple에서 가져올 동작

[시작 문서](../README.md) / [제품](01-product.md) / [웹 설계](03-platform.md) / [테스트](04-roadmap.md)

아래 경로는 모두 [기존 저장소의 고정 버전](https://github.com/Hy210/DuskMaple/tree/3a043abf50628f800ab87113909db0a3d4100c15) 기준이다. 기존 코드가 처리하는 형태와 넥슨 공식 보장 범위를 구분한다. 포팅 전 [스모크 테스트](https://github.com/Hy210/DuskMaple/blob/3a043abf50628f800ab87113909db0a3d4100c15/tests/Smoke/Program.cs)와 함께 읽는다.

## 소스 지도

| 기준 폴더 | 파일과 역할 |
| --- | --- |
| `src/DuskMaple.Core/` | `Parse.cs` 응답 해석, `Models.cs` 진행도와 남은 시간, `AccountProgress.cs` 에픽 병합, `Crystals.cs` 주차·수익, `Quota.cs` 캐시와 한도, `WeeklyBatch.cs` 부분 실패 |
| `src/DuskMaple.Local/` | `Program.cs` 호출 경로와 스냅샷, `NexonSession.cs` 네트워크, `ProtectedStore.cs` Windows 사용자별 저장 |
| `src/DuskMaple.App/Services/` | `Refresh.cs` 조회 흐름, `RevenueLedger.cs` 수익 저장, `Client.cs` 별도 실행 파일 통신 |
| `src/DuskMaple.App/Views/` | `Dashboard.cs`, `BossGauge.cs`, `BossBoard.cs`, `CharacterPicker.xaml.cs`, `Reports.cs`, `Events.cs`, `Artwork.cs` |
| 데이터 | `src/DuskMaple.Core/Data/crystals.json`, `src/DuskMaple.App/Data/events.json`, `src/DuskMaple.App/Assets/sources.json` |

## 입력과 정규화

기존 앱은 한국 PC 서비스의 `https://open.api.nexon.com/maplestory/v1/` 아래 세 경로를 GET으로 조회한다. 인증 헤더는 `x-nxopen-api-key`다. 새 웹에서는 서버 어댑터에서만 호출한다. 실연동 전 [넥슨 개발자 센터](https://openapi.nexon.com/game/maplestory/)에서 경로와 권한을 확인한다.

| 상대 경로 | 원본 → 사용 값 |
| --- | --- |
| `character/list` | `account_list[].character_list[]` → ocid가 있는 캐릭터의 이름·월드·직업·레벨. 기본 레벨 내림차순. 클라이언트에는 내부 ID 사용 |
| `scheduler/character-state?ocid=…` | `boss_contents[]`, `weekly_contents[]` → 주간, 월간, 길드, 에픽, 나머지 주간 콘텐츠. 추적 대상별로 조회 |
| `notice-event` | `event_notice[]` → 공지 ID, 제목, 원문 URL, 시작·종료 시각 |

필수 배열 누락은 잘못된 응답이다. 빈 배열과 구별하고 저장된 정상 데이터를 덮어쓰지 않는다. 참·거짓은 불리언과 문자열 모두 처리한다. JavaScript에서 문자열 `"false"`를 참으로 판정하지 않도록 한다. 완료 상태는 **완료 / 미완료 / 확인 필요** 세 값이며, 미조회와 조회 오류는 별도의 조회 상태다.

### 보스와 주간 콘텐츠

- 주간은 `registration_flag=true`이며 주기가 `bossWeekly`, `weekly`, `주간`인 보스만 포함한다. 영문 대소문자를 정규화한다. 일일 보스는 제외한다. 난이도는 이지·노멀·하드·카오스·익스트림으로 매핑하고 모르는 값은 보존한다.
- 진행률은 `complete_flag=true인 주간 보스 수 / 등록된 주간 보스 수`다. 미확인도 분모에 포함한다. 분모가 양수이고 모두 완료인 경우에만 왕관을 붙인다. 12는 예시다. 현황, 목록, 통합 화면이 같은 함수를 사용한다.
- 월간은 기존 버전에서 `bossMonthly` 검은 마법사를 처리한다. 등록 또는 완료된 난이도를 표시한다. 응답에 검은 마법사가 있지만 표시 대상이 없으면 하나로 합쳐 모두 명시적 false일 때 미완료, 나머지는 확인 필요다. 응답 자체에 없으면 완료 여부를 만들지 않는다. 주간 수익과 분리한다.
- 주간 콘텐츠 이름에서 공백을 정리한 뒤 `익스트림몬스터파크`와 `익스트림몬스터파커`를 포함하는 항목은 제외한다. 예를 들어 ‘[몬스터파크] 익스트림 몬스터파커에 도전해보겠나?’도 제외한다.
- 에픽과 길드를 먼저 분리한다. 나머지 등록 콘텐츠 중 quest는 `quest_state` 2 완료, 1 진행 중, 나머지 확인 필요다. 일반 횟수형은 유효한 양의 목표가 있을 때 현재값이 목표 이상이면 완료다.
- 플래그 레이스는 점수 양수면 완주, 0이면 미완료다. 지하 수로 양수는 기존 앱처럼 완료로 표시하고, 0은 기록 없음으로 완료 여부를 단정하지 않는다. 수치 누락은 확인 필요다.
- 에픽 던전은 **넥슨 ID 공통**이다. 등록 플래그와 관계없이 응답에 있는 모든 던전을 표시한다. 0 미완료, 1~4 진행 중, **5 완료**, 나머지 확인 필요다. 현재 주의 여러 캐릭터 응답을 최신순으로 훑어 던전 이름별 최신 항목을 채택한다. 다른 사용자·연결·주차의 응답과 섞지 않는다. 예시 네 종류나 과거 주 3회 표기는 영구 규칙으로 고정하지 않는다.

### 날짜와 결정 수익

- 저장 시각은 UTC로 통일하고 한국 서비스 날짜는 Asia/Seoul로 계산한다. 주간 보스 주차 ID는 조회 시각 이전 가장 가까운 **목요일 00시 KST**의 날짜다. 월간 등은 콘텐츠별 초기화 근거를 확인하며, 같은 주기로 단정하지 않는다.
- 길드도 목요일 00시 KST를 기준으로 한다. [공식 길드 가이드](https://maplestory.nexon.com/Guide/N23GameInformation/Articles/391)가 정산을 수요일 23:50~목요일 00:30, 주간 랭킹 초기화와 플래그 코스 교체를 목요일 0시로 안내한다(2026-12-22 확인). 개인 점수의 초기화 시각은 따로 적혀 있지 않고, 날짜 없는 [이전 안내](https://gi.maplestory.nexon.com/Guide/GameInformation/SpecialContents/WeekGuildMission)는 월요일로 적혀 있으므로 실연동 때 응답이 언제 0으로 바뀌는지 확인한다.
- 완료된 주간 보스를 난이도 포함 이름으로 중복 제거한다. 1인 가격을 파티 인원으로 나눈 정수 몫이 예상 몫이다. 기본 1명, 기존 상한은 스우 2명, 림보·발드릭스·벨로나·유피테르·찬란한 흉성·최초의 대적자 3명, 그 외 6명이다. 변경 시 가격과 함께 검토한다.
- 32비트 정수 범위를 넘는 메소가 있다. 64비트 저장과 안전한 정수 연산을 사용한다. 미확인 가격은 null로 구분한다. 기존 시즌 보스 힐데 0원 예외가 있다. 미확인 보스가 있으면 합계에서 제외했다는 점을 표시한다.
- 주차·캐릭터·보스별 파티 인원은 재조회 시 유지한다. 기존 `Crystals.Estimate`는 완료 목록에서만 인원을 이어받아 보스가 응답에서 한 번 빠지면 1명으로 돌아간다. 웹은 인원을 완료 목록과 따로 저장한다. 같은 결과를 반복 수신해도 합계가 늘어나지 않아야 한다. 과거 주차의 적용 가격과 분배 기록을 보존한다. 실제 판매 여부, 메이플 ID 판매 한도, 월간 결정은 추정 범위 밖이다.

### 이벤트와 패치

시작 전, 진행 중, 종료를 나눠 종료 시각부터 목록에서 제외한다. 주·일 또는 일·시간, 임박 시 분 단위로 표현한다. 일반 공지와 선데이 배너를 구분한다. 공백과 ‘썬데이/선데이’ 차이를 정규화하고 공지 ID로 새 공지를 식별한다. 금요일과 공휴일 전날은 참고 정보다. **수동 갱신이 우선**이므로 게시 즉시 자동 탐지는 제공하지 않는다. 화면 타이머는 남은 시간만 계산한다.

기존 [패치 절차](https://github.com/Hy210/DuskMaple/blob/3a043abf50628f800ab87113909db0a3d4100c15/docs/PATCHING.md)를 참고한다. 아래 웹 절차는 구현할 목표다.

1. ‘이벤트 목록 정보 갱신해’ 요청 시 이벤트만 한 번 조회하고 미매칭 제목을 확인한다. 기존 문서상 최근 20건 제약이 있어 누락분을 생성하지 않는다. 제목 키워드는 구체적인 규칙부터 배치하고 기본 선물 아이콘을 둔다. 일정 변경은 데이터만, 신규 아이콘·규칙은 검증 후 배포한다.
2. ‘결정석 가격 패치해’ 요청 시 [한국 공식 업데이트](https://maplestory.nexon.com/News/Update)에서 금액·적용일·인원 제한을 확인한다. 기준일, 근거 URL, 참고가 여부를 적고 적용 전후 계산을 테스트한다. 기존 가격표 날짜는 2026-12-22이며 익스트림 림보·발드릭스, 하드 벨로나는 참고가다.
3. MapleAssets는 `DuskMaple/tools/MapleAssets`에 유지한다. 로컬 `maple-assets` 스킬과 도구 README의 list → search → inspect → sheet/export 순서를 따른다. 선택한 PNG의 WZ 경로와 용도를 기록한다. 기존 상태창 게이지는 `UI/StatusBar3.img/mainBar/status/gauge/pp/layer:1`과 `layer:0`, 발광은 `UI/UIWindow8.img/EldaGauge/light`다. 웹 공개는 허용된 것으로 확정했으므로 원본 PNG를 그대로 쓴다.

### 소속 길드 랭킹과 다음 주 예상 SP

- 추적 중인 캐릭터의 `character/basic`에서 소속을 확인하고 `ranking/guild`의 월드·길드명·날짜가 일치하는 플래그(1)와 수로(2) 점수를 쓴다. 개인 기록은 합산하지 않는다. [넥슨 랭킹 공개 시각](https://openapi.nexon.com/ko/support/notice/3480771/)에 맞춰 09:30 KST 전에는 전날을 조회한다. 목요일 0시 정산 경계의 랭킹은 제외해 금요일 09:30에 새 주 조회를 시작한다.
- [공식 길드 가이드](https://maplestory.nexon.com/Guide/N23GameInformation/Articles/391)에 따라 플래그 1,000점당 1 SP, 주간 미션 20점당 1 SP로 각각 최대 10 SP다. 수로는 500점 이상일 때 절대 점수와 순위, 상위 비율 중 가장 유리한 구간을 쓴다. 미션 합계와 상위 비율은 선택 입력이며 저장하지 않는다. 확인된 항목만 합친 예상치로 정산 전 변동될 수 있다.
- 수요일 당일 랭킹에 플래그가 0~9,999점으로 확인된 경우만 알린다. 누락, 길드 미가입, 조회 실패는 발송하지 않는다. 일별 랭킹이 실제 게임에서 어느 시점까지 반영하는지는 실측이 필요하다.
