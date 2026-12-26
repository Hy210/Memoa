# Memoa 작업 안내

- 시작 전에 [README](README.md)와 관련 docs 문서를 읽는다. 집계 규칙의 기준은 [02](docs/02-domain.md), 작업 순서와 진행 기록은 [04](docs/04-roadmap.md)다.
- 옆 폴더의 DuskMaple은 읽기만 한다. `%LOCALAPPDATA%\DuskMaple`에는 접근하지 않는다.
- 키, 실제 캐릭터 정보, API 응답 원문을 커밋하지 않는다. 예시는 합성 데이터만 쓴다.
- 그림은 직접 그리지 않고 `apps/web/src/assets`나 DuskMaple의 게임 리소스를 쓴다. 추가할 때 `sources.json`에 WZ 경로를 남긴다. 도트 이미지는 `tools/sprites/upscale.py`로 넣고 `Sprite`로 원본 크기나 정수배로만 표시한다.
- 브라우저 코드에서 넥슨 API를 직접 호출하지 않는다.
- 계산 규칙은 `packages/core`에 두고 화면에서 다시 계산하지 않는다.
- 변경 후 `npm run typecheck`, `npm test`, `npm run build`를 통과시키고 화면은 390px, 768px, 1280px 이상에서 확인한다.
- 검사를 통과한 작업은 브랜치 없이 `main`에 바로 커밋하고 푸시한다.
- “테스트 페이지 띄워”라고 하면 `npm run dev:ai`(실제 넥슨 키와 Workers AI 사용)를 백그라운드로 켜고 `http://localhost:8787`을 크롬으로 연다. 앱 안 브라우저, 예시 모드, AI 없는 `dev:server`는 따로 요청할 때만 쓴다. 키는 사용자가 화면에 직접 넣는다.
