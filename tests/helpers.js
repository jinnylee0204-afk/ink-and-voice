// 공통 테스트 도우미: 실제 Supabase·실제 학생 데이터 없이, 디스크의 사이트 파일 + 가짜 서버(대역) + 가짜 카메라/마이크로 페이지를 띄워요.
const fs = require('node:fs');
const path = require('node:path');
const { expect } = require('@playwright/test');
const fixture = require('../scripts/recording-browser-fixture.js');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'http://127.0.0.1:8765';
const SEED = {
  mp4: fs.readFileSync(path.join(__dirname, 'fixtures/synthetic.mp4')).toString('base64'),
  webm: fs.readFileSync(path.join(__dirname, 'fixtures/synthetic.webm')).toString('base64'),
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };

// 화면 크기: 모바일 375/390/430, 태블릿 768, 노트북 1280, 데스크톱 1440/1920
const VIEWPORTS = [
  { name: 'm375', width: 375, height: 812, mobile: true },
  { name: 'm390', width: 390, height: 844, mobile: true },
  { name: 'm430', width: 430, height: 932, mobile: true },
  { name: 't768', width: 768, height: 1024, mobile: true },
  { name: 'l1280', width: 1280, height: 800 },
  { name: 'd1440', width: 1440, height: 900 },
  { name: 'd1920', width: 1920, height: 1080 },
];

// 화면 상태 목록: 화면 비교와 배치 검사가 같은 목록을 써요
const STATES = [
  { name: 'login', path: 'login.html', session: false, ready: '#form' },
  { name: 'signup', path: 'signup.html', session: false, ready: 'form' },
  { name: 'student-home', path: 'index.html', role: 'student', ready: 'tr[data-id="legacy-mp4"]' },
  { name: 'student-review', path: 'index.html', role: 'student', ready: 'tr[data-id="legacy-mp4"]',
    act: async page => { await page.click('tr[data-id="legacy-mp4"] td:nth-child(3)'); await page.waitForSelector('#fbVideo'); },
    mask: ['#fbVideo'], overlay: true },
  { name: 'student-recorder', path: 'index.html', role: 'student', ready: 'tr[data-id="legacy-mp4"]',
    act: async page => { await page.click('#openRec'); await page.waitForFunction(() => !document.getElementById('recBtn').disabled); },
    mask: ['#stage', '#miniStage', '#micBox .mic-bar', '.fx-status', '#fxStatus'], overlay: true },
  // 선생님 화면은 처음에 '피드백 대기' 칸이 열려요. 테스트 녹음은 피드백이 있어서 '전체' 칸을 눌러 목록을 보여줘요
  { name: 'teacher-home', path: 'teacher.html', role: 'teacher', ready: '#tabs',
    act: async page => { await page.click('[data-f="all"]'); await page.waitForSelector('tr[data-key]'); } },
  { name: 'teacher-review', path: 'teacher.html', role: 'teacher', ready: '#tabs',
    act: async page => { await page.click('[data-f="all"]'); await page.click('tr[data-key]'); await page.waitForSelector('#fbText'); },
    mask: ['#rvVideo'], overlay: true },
  { name: 'admin', path: 'admin.html', role: 'teacher', ready: '#tbody tr' },
];

// 외부 요청 정책: 사이트 파일은 디스크에서, Supabase SDK는 대역으로 바꾸고, 폰트(구글 폰트)는 실제로 받아요.
// 그 밖의 외부 요청(배경 분리 AI 모델 등)은 화면을 매번 다르게 만들 수 있어 막아요 (막은 것은 오류로 세지 않아요).
async function serve(context, { allowExternal = [] } = {}) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN) {
      const file = path.join(ROOT, decodeURIComponent(url.pathname));
      if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    }
    if (url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com') return route.continue();
    if (allowExternal.some(test => test(url))) return route.continue();
    if (url.pathname.includes('@supabase/supabase-js')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* replaced by test double */' });
    // 막은 외부 파일은 빈 응답으로 돌려줘요 (브라우저마다 '막힘'을 오류로 다르게 표시해서). 사이트 코드는 기능이 없을 때처럼 동작해요
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: /\.m?js$/.test(url.pathname) ? 'text/javascript' : 'application/octet-stream', body: '' });
  });
}

// 페이지를 열기 전 상태 준비: 로그인 여부·역할 (테스트 전용 저장 키, 합성 계정만)
async function prepare(context, { role = 'student', session = true } = {}) {
  await context.addInitScript(({ role, session }) => {
    try {
      if (!sessionStorage.getItem('qa:init')) {
        sessionStorage.setItem('qa:init', '1');
        localStorage.setItem('testRole', role); localStorage.setItem('testSession', session ? '1' : '0');
      }
    } catch {}
  }, { role, session });
  await context.addInitScript(fixture, SEED);
  // 비교 장치 자체 시험용: 일부러 디자인을 바꿔 보고 테스트가 잡아내는지 확인할 때만 써요
  if (process.env.QA_INJECT_CSS) await context.addInitScript(css => document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); }), process.env.QA_INJECT_CSS);
}

// 오류 수집: 자바스크립트 오류, 콘솔 오류, 실패한 요청, 깨진 이미지, 4xx/5xx 응답
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (/ERR_BLOCKED_BY_CLIENT|blockedbyclient|NS_ERROR_ABORT|NS_BINDING_ABORTED/i.test(m.text())) return; // 테스트가 일부러 막은 외부 요청
    if (/downloadable font: download failed.*status=2152398850/.test(m.text())) return; // 페이지 이동으로 브라우저가 취소한 폰트 요청 (실패는 배치 검사가 폰트 적용으로 확인)
    errors.push(`console.error: ${m.text().slice(0, 300)}`);
  });
  page.on('requestfailed', r => {
    const reason = r.failure()?.errorText || '';
    if (/BLOCKED_BY_CLIENT|blockedbyclient|NS_ERROR_ABORT|NS_BINDING_ABORTED|ERR_ABORTED|cancelled|Load request cancelled/i.test(reason)) return; // 일부러 막았거나, 페이지 이동으로 브라우저가 취소한 요청
    if (r.url().startsWith('blob:') || r.url().startsWith('data:')) return;
    errors.push(`requestfailed: ${new URL(r.url()).pathname} (${reason})`);
  });
  page.on('response', r => { if (r.status() >= 400 && r.url().startsWith(ORIGIN)) errors.push(`http ${r.status()}: ${new URL(r.url()).pathname}`); });
  return errors;
}

async function openState(page, state) {
  await page.goto(`${ORIGIN}/${state.path}`);
  await page.waitForSelector(state.ready, { state: 'attached', timeout: 20_000 });
  await page.waitForFunction(() => document.documentElement.style.visibility !== 'hidden');
  if (state.act) await state.act(page);
  await page.evaluate(() => document.fonts.ready);
  if (state.settle) await page.waitForTimeout(state.settle);
}

async function expectNoErrors(errors) { expect(errors, errors.join('\n')).toEqual([]); }

module.exports = { ROOT, ORIGIN, SEED, VIEWPORTS, STATES, serve, prepare, watchErrors, openState, expectNoErrors };
