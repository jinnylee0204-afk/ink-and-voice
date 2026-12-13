// Playwright 설정: 화면 비교(visual)·배치 검사(layout)·기능 테스트(functional)
// 기준 이미지는 tests/visual/__snapshots__/<운영체제>/ 에 있어요. 후보는 __candidates__ 에 만들어 검토 후 승인해요.
const { defineConfig, devices } = require('@playwright/test');

const CANDIDATES = process.env.QA_SNAPSHOTS === 'candidates';
// compare-candidates: 아직 승인 전인 후보와 비교만 해요 (비교 장치 자체를 시험할 때)
const SNAPDIR = CANDIDATES || process.env.QA_SNAPSHOTS === 'compare-candidates' ? '__candidates__' : '__snapshots__';
// 로컬 macOS 14.2에서는 Playwright WebKit이 실행되지 않아요(Bus error) → 로컬 기본은 Chromium·Firefox, CI(리눅스)는 3개 모두
const BROWSERS = (process.env.QA_BROWSERS || (process.env.CI || process.platform !== 'darwin' ? 'chromium,firefox,webkit' : 'chromium,firefox')).split(',');

module.exports = defineConfig({
  testDir: 'tests',
  outputDir: 'qa-results/artifacts',
  timeout: 90_000,
  expect: {
    timeout: 15_000,
    // 허용 오차는 여기서만 정해요. 테스트를 통과시키려고 늘리지 않아요 (CLAUDE.md 규칙).
    toHaveScreenshot: { maxDiffPixelRatio: 0.001, threshold: 0.2, animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  snapshotPathTemplate: `{testDir}/visual/${SNAPDIR}/{platform}/{arg}{ext}`,
  // 승인된 기준 이미지는 테스트가 절대 덮어쓰지 않아요. 새 기준은 npm run baseline:candidates → 검토 → baseline:approve 로만 만들어요.
  updateSnapshots: CANDIDATES ? 'all' : 'none',
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'qa-results/html', open: 'never' }], ['json', { outputFile: 'qa-results/results.json' }]],
  use: { baseURL: 'http://127.0.0.1:8765', trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'ko-KR', timezoneId: 'Asia/Seoul' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'media.autoplay.default': 0 } } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ].filter(p => BROWSERS.includes(p.name)),
});
