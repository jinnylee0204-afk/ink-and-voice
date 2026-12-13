// 기능 회귀 테스트: 합성 테스트 계정(test-student / test-teacher)·가짜 카메라·가짜 서버만 써요. 실제 학생 데이터는 쓰지 않아요.
const { test, expect } = require('@playwright/test');
const { serve, prepare, watchErrors, expectNoErrors, ORIGIN } = require('../helpers');

async function start(browser, opts = {}, contextOptions = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...contextOptions });
  await serve(context, opts); await prepare(context, opts);
  const page = await context.newPage(); const errors = watchErrors(page);
  page.on('dialog', d => d.accept());
  return { context, page, errors };
}
const visibleNow = page => page.waitForFunction(() => document.documentElement.style.visibility !== 'hidden');

test('로그인 → 학생 화면, 새로고침 후에도 로그인 유지, 로그아웃', async ({ browser }) => {
  const { context, page, errors } = await start(browser, { session: false });
  await page.goto(`${ORIGIN}/login.html`);
  await page.fill('#id', 'test-student'); await page.fill('#pw', 'synthetic-pass'); await page.click('#form button[type=submit], #form button:not([type])');
  await page.waitForURL(/index\.html/); await page.waitForSelector('tr[data-id="legacy-mp4"]'); await visibleNow(page);
  await expect(page.locator('body')).toContainText('Test Student');
  await page.reload(); await page.waitForSelector('tr[data-id="legacy-mp4"]');
  await page.click('#logout'); await page.waitForURL(/login\.html/);
  await page.goto(`${ORIGIN}/index.html`); await page.waitForURL(/login\.html/);   // 로그아웃 후엔 학생 화면에 못 들어가요
  await expectNoErrors(errors); await context.close();
});

test('틀린 비밀번호는 안내 문구를 보여주고 로그인되지 않아요', async ({ browser }) => {
  const { context, page, errors } = await start(browser, { session: false });
  await page.goto(`${ORIGIN}/login.html`);
  await page.fill('#id', 'test-student'); await page.fill('#pw', 'wrong'); await page.click('#form button[type=submit], #form button:not([type])');
  await expect(page.locator('#err')).toContainText('맞지 않아요');
  expect(page.url()).toContain('login.html');
  await expectNoErrors(errors); await context.close();
});

test('권한: 학생은 선생님·관리 화면에 못 들어가고, 선생님은 학생 화면 대신 선생님 화면으로 가요', async ({ browser }) => {
  const s = await start(browser, { role: 'student' });
  for (const p of ['teacher.html', 'admin.html']) { await s.page.goto(`${ORIGIN}/${p}`); await s.page.waitForURL(/index\.html/); }
  await expectNoErrors(s.errors); await s.context.close();
  const t = await start(browser, { role: 'teacher' });
  await t.page.goto(`${ORIGIN}/index.html`); await t.page.waitForURL(/teacher\.html/);
  await t.page.goto(`${ORIGIN}/admin.html`); await t.page.waitForSelector('#tbody tr');
  await expectNoErrors(t.errors); await t.context.close();
  const n = await start(browser, { session: false });
  for (const p of ['index.html', 'teacher.html', 'admin.html']) { await n.page.goto(`${ORIGIN}/${p}`); await n.page.waitForURL(/login\.html/); }
  await expectNoErrors(n.errors); await n.context.close();
});

test('선생님 피드백 작성·저장 → 새로고침 후 유지 → 학생 화면에 보임', async ({ browser }) => {
  const t = await start(browser, { role: 'teacher' });
  await t.page.goto(`${ORIGIN}/teacher.html`); await t.page.click('[data-f="all"]'); await t.page.click('tr[data-key]'); await t.page.waitForSelector('#fbText');
  await t.page.fill('#fbText', 'Great reading! (synthetic QA feedback)'); await t.page.click('#fbSave');
  await expect(t.page.locator('#fbMsg')).not.toBeEmpty();
  await t.page.reload(); await t.page.click('[data-f="done"]'); await t.page.click('tr[data-key]');   // 저장한 녹음은 '완료' 칸으로 옮겨져요
  await expect(t.page.locator('#fbText')).toHaveValue('Great reading! (synthetic QA feedback)');
  const rows = await t.page.evaluate(() => localStorage.getItem('testRecords'));
  await expectNoErrors(t.errors); await t.context.close();
  // 학생 화면: 같은 저장소(가짜 서버)에 저장된 피드백이 보여요
  const s = await start(browser, { role: 'student' });
  await s.page.addInitScript(r => { if (!sessionStorage.getItem('qa:rows')) { sessionStorage.setItem('qa:rows', '1'); localStorage.setItem('testRecords', r); } }, rows);
  await s.page.goto(`${ORIGIN}/index.html`);
  const row = rows && JSON.parse(rows).find(r => r.feedback === 'Great reading! (synthetic QA feedback)');
  await s.page.click(`tr[data-id="${row.id}"] td:nth-child(3)`);
  await expect(s.page.locator('.rs-fb').first()).toContainText('Great reading!');
  await expect(s.page.locator('.rs-card.ai')).toContainText('준비 중');   // AI 피드백: 아직 준비 중 안내 (기능 미구현 상태 유지 확인)
  await expectNoErrors(s.errors); await s.context.close();
});

test('결과 화면: 영상 재생, 이전·다음·목록 버튼', async ({ browser }) => {
  const { context, page, errors } = await start(browser, { role: 'student' });
  await page.goto(`${ORIGIN}/index.html`); await page.waitForSelector('tr[data-id="legacy-mp4"]');
  await page.click('tr[data-id="legacy-mp4"] td:nth-child(3)');
  await page.waitForFunction(() => document.getElementById('fbVideo').readyState >= 2);
  const info = await page.evaluate(() => ({ d: document.getElementById('fbVideo').duration, w: document.getElementById('fbVideo').videoWidth }));
  expect(info.d).toBeGreaterThan(0.5); expect(info.w).toBeGreaterThan(0);
  const count = await page.textContent('.rs-count');
  if (!(await page.locator('#fbNext').isDisabled())) { await page.click('#fbNext'); await expect(page.locator('.rs-count')).not.toHaveText(count); await page.click('#fbPrev'); }
  await page.click('#fbClose'); await expect(page.locator('#feedback')).toBeHidden();
  await expectNoErrors(errors); await context.close();
});

test('카메라·마이크 연결: 녹화 창을 열면 화면이 움직이고 마이크 음량이 잡혀요', async ({ browser }) => {
  const { context, page, errors } = await start(browser, { role: 'student' });
  await page.goto(`${ORIGIN}/index.html`); await page.waitForSelector('tr[data-id="legacy-mp4"]');
  await page.click('#openRec'); await page.waitForFunction(() => !document.getElementById('recBtn').disabled);
  const frame = () => page.evaluate(() => { const c = document.getElementById('stage'); const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return [...d].join(','); });
  const a = await frame(); await page.waitForTimeout(600); const b = await frame();
  expect(a, '녹화 화면이 멈춰 있어요').not.toBe(b);
  await page.waitForFunction(() => parseFloat(document.getElementById('micLevel').style.width) > 0, null, { timeout: 5000 });
  await page.click('#closeRec');
  await page.waitForFunction(() => testState.devices.flat().every(t => t.readyState === 'ended'));   // 닫으면 카메라·마이크를 꺼요
  await expectNoErrors(errors); await context.close();
});

test('녹화 → 저장 → 목록에 추가 → 다운로드한 파일이 MP4(H.264+AAC)이고 소리 트랙 포함', async ({ browser, browserName }) => {
  const { context, page, errors } = await start(browser, { role: 'student', allowExternal: [u => u.pathname.startsWith('/npm/@ffmpeg/core@')] });
  await page.goto(`${ORIGIN}/index.html`); await page.waitForSelector('tr[data-id="legacy-mp4"]');
  await page.click('#openRec'); await page.waitForFunction(() => !document.getElementById('recBtn').disabled);
  await page.fill('#titleInput', 'QA synthetic take');
  await page.click('#recBtn'); await page.waitForTimeout(1500); await page.click('#recBtn');
  await page.waitForFunction(() => !document.getElementById('saveBtn').disabled, null, { timeout: 90_000 });
  const waiting = page.waitForEvent('download'); await page.click('#draftDownload'); const dl = await waiting;
  const bytes = require('node:fs').readFileSync(await dl.path());
  const info = await page.evaluate(async b64 => Recording.inspect(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))])), bytes.toString('base64'));
  expect(info.hasAudio, '소리 트랙이 없어요').toBe(true);
  expect(info.shareable, `어디서나 재생되는 MP4가 아니에요: ${JSON.stringify(info.tracks)}`).toBe(true);
  await page.click('#saveBtn'); await page.waitForFunction(() => document.getElementById('camMsg').textContent.includes('완료'), null, { timeout: 30_000 });
  await page.click('#closeRec');
  await page.reload(); await expect(page.locator('#tbody, table').first()).toContainText('QA synthetic take');   // 새로고침 후에도 목록에 남아요
  await expectNoErrors(errors); await context.close();
});

test('로딩 실패 대처: 로고·웹폰트를 못 불러와도 깨진 그림 없이 화면이 보여요', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await serve(context); await prepare(context, { role: 'student' });
  await context.route(/logo-knowhow\.png|fonts\.(googleapis|gstatic)\.com/, r => r.abort('failed'));   // 나중에 등록한 규칙이 먼저 적용돼요
  const page = await context.newPage(); const logs = [];
  page.on('console', m => logs.push(m.text()));
  await page.goto(`${ORIGIN}/index.html`); await page.waitForSelector('tr[data-id="legacy-mp4"]'); await visibleNow(page);
  await expect(page.locator('img.brand-logo')).toBeHidden();                 // 깨진 그림 아이콘 대신 감춤
  await expect(page.locator('header .logo')).toBeVisible();                  // 글자 로고는 그대로
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('serif');  // 대체 글꼴
  expect(logs.some(l => l.startsWith('[ink:load-failed] img logo-knowhow.png')), '로딩 실패가 기록되지 않았어요').toBe(true);
  expect(logs.join('\n')).not.toMatch(/test-student|Test Student|password|token/i);   // 로그에 개인정보 없음
  await context.close();
});

test('휴대폰 경로: 화면이 멈추지 않고 HD(긴 쪽 1280 이하)로 처리해요', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox는 휴대폰 흉내(isMobile)를 지원하지 않아요');
  const { context, page, errors } = await start(browser, { role: 'student' }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.addInitScript(() => { window.testState && (testState.camSize = [720, 1280]); });
  await page.goto(`${ORIGIN}/index.html`); await page.waitForSelector('tr[data-id="legacy-mp4"]');
  await page.evaluate(() => { testState.camSize = [1080, 1920]; });   // 카메라가 풀HD를 줘도
  await page.click('#openRec'); await page.waitForFunction(() => !document.getElementById('recBtn').disabled);
  const frame = () => page.evaluate(() => { const c = document.getElementById('stage'); const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return [...d].join(','); });
  const a = await frame(); await page.waitForTimeout(700); const b = await frame();
  expect(a, '휴대폰 녹화 화면이 멈춰 있어요').not.toBe(b);
  const size = await page.evaluate(() => [document.getElementById('stage').width, document.getElementById('stage').height]);
  expect(Math.max(...size), `휴대폰 처리 크기 ${size}`).toBeLessThanOrEqual(1280);
  await expectNoErrors(errors); await context.close();
});
