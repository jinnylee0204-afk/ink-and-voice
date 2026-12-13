# Ink & Voice — 작업 규칙

학생이 영어 읽기를 녹화하고 선생님이 피드백하는 정적 웹사이트예요. 빌드 없이 `main` 브랜치 파일이 GitHub Pages로 그대로 배포돼요.
영상은 학부모에게 카카오톡으로 전달돼요.

## 규칙 (꼭 지키기)

1. **테스트를 통과시키려고 테스트를 약하게 만들지 않아요.** 허용 오차(`playwright.config.js`의 `toHaveScreenshot`)를 늘리거나, 검사를 지우거나 건너뛰지 않아요. 실패하면 원인을 고쳐요. 매번 바뀌는 부분(영상·카메라·마이크 막대)만 `tests/helpers.js`의 `mask`로 가려요.
2. **기준 이미지 승인은 사용자만 해요.** Claude는 `npm run baseline:candidates`로 후보를 만들고 `baseline:review`로 보여주기까지만 해요. `npm run baseline:approve`는 사용자가 직접 실행해요.
3. **JS·CSS 파일을 고치면 반드시 `npm run stamp` → `npm run check`.** HTML의 `?v=` 캐시 버전이 파일 내용과 다르면 휴대폰이 예전 파일을 계속 써요.
4. **커밋·푸시는 사용자 승인 후에만.** `main`에 푸시하면 곧바로 실제 사이트에 배포돼요.
5. **다운로드 영상은 어디서나 재생되는 MP4 (H.264 + AAC, fast-start)** 하나로, 다운로드 버튼은 하나만 둬요. 카톡·아이폰·안드로이드에서 소리까지 나와야 해요.
6. **외부 라이브러리는 버전을 고정**하고, 같은 라이브러리는 모든 페이지에서 같은 버전을 써요 (`npm run check`가 확인).
7. **비밀키·개인정보를 코드나 로그에 넣지 않아요.** `monitor.js`는 오류 종류·파일명만 기록해요. API 키는 `server/`의 환경변수에만 있어요.
8. **휴대폰 375px에서 가로로 넘치지 않게.** 그리드 칸은 `1fr` 대신 `minmax(0, 1fr)`를 써요. 바꾼 뒤 `npm run test:layout`.
9. **로고는 원본(`logo-knowhow.png`, 600×636)을 바꾸지 않고**, 로딩 실패 시 깨진 그림 대신 감춰요(`onerror`).

## 테스트 명령

```bash
npm install                     # 처음 한 번
npm run check                   # 정적 검사 (몇 초)
npm run test:server             # 서버 단위 테스트
npm run test:functional         # 기능 테스트 (로그인·권한·피드백·녹화·다운로드)
npm run test:layout             # 배치 검사 (7개 화면 크기 × 8개 화면)
npm run test:recording          # 녹화 회귀 테스트 23개 (ffmpeg 필요)
npm run test:visual             # 승인된 기준 이미지와 화면 비교
npm run report                  # 실패한 비교 이미지(기준/지금/차이) 보기
npm test                        # 위 전부
```

- 로컬 맥(macOS 14.2)에서는 WebKit이 실행되지 않아 Chromium·Firefox만 돌아요. WebKit은 GitHub Actions(리눅스)에서 확인해요.
- 기준 이미지는 운영체제별(`tests/visual/__snapshots__/darwin`, `.../linux`)이에요. 리눅스 후보는 Actions에서 "Run workflow → linux-candidates"로 만들어요.
- 실제 휴대폰·카톡 확인은 `docs/QA-manual-checklist.md`를 따라요.

## 문제가 생겼을 때 복구

1. 어느 커밋부터 문제인지 확인: `git log --oneline`
2. 테스트를 통과한 안정 버전 태그 보기: `git tag -l 'stable-*'`
3. 문제 커밋 되돌리기 (기록을 남기는 안전한 방법): `git revert <커밋>` → 테스트 → 사용자 승인 후 푸시
4. 급할 때 특정 파일만 안정 버전으로: `git checkout stable-YYYYMMDD -- <파일>` → `npm run stamp` → `npm test` → 커밋
5. `git push --force`나 `git reset --hard`는 사용자가 명시적으로 원할 때만 써요.
