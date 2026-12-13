// 기준 이미지 관리: 후보 만들기 → 사람이 검토 → 승인. 테스트는 승인된 기준을 절대 스스로 덮어쓰지 않아요.
//   npm run baseline:candidates   배치 검사를 먼저 통과한 화면만 후보로 찍어요 (깨진 화면은 후보가 되지 않아요)
//   npm run baseline:review       후보와 기존 기준을 나란히 보여주는 검토 페이지를 열어요
//   npm run baseline:approve      검토를 마친 후보를 기준으로 등록해요 (그다음 git commit)
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const PLATFORM = process.platform;
const CAND = path.join(ROOT, 'tests/visual/__candidates__', PLATFORM);
const BASE = path.join(ROOT, 'tests/visual/__snapshots__', PLATFORM);
const REVIEW = path.join(ROOT, 'qa-results/baseline-review.html');
const npx = (args, env = {}) => spawnSync('npx', args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } }).status;

function candidates() {
  console.log('1/3 배치 검사 (가로 스크롤·잘림·겹침·이미지 해상도·로고·폰트) — 통과해야 후보를 만들어요');
  if (npx(['playwright', 'test', 'tests/layout', '--project=chromium', '--reporter=line']) !== 0) {
    console.error('\n배치 검사에 실패한 화면이 있어요. 깨진 화면은 기준 이미지로 등록하지 않아요. 먼저 원인을 고쳐 주세요.');
    process.exit(1);
  }
  console.log('2/3 후보 이미지 찍기');
  fs.rmSync(CAND, { recursive: true, force: true });
  if (npx(['playwright', 'test', 'tests/visual', '--project=chromium', '--reporter=line'], { QA_SNAPSHOTS: 'candidates' }) !== 0) {
    console.error('\n후보를 찍는 중 오류(콘솔 오류 등)가 났어요. 오류가 있는 화면은 후보로 쓰지 않아요.'); process.exit(1);
  }
  console.log('3/3 검토 페이지 만들기'); review(false);
}

function review(open = true) {
  if (!fs.existsSync(CAND)) { console.error('후보가 없어요. 먼저 npm run baseline:candidates'); process.exit(1); }
  const files = fs.readdirSync(CAND).filter(f => f.endsWith('.png')).sort();
  const rows = files.map(f => {
    const base = path.join(BASE, f), cand = path.join(CAND, f);
    const status = !fs.existsSync(base) ? '새 기준' : fs.readFileSync(base).equals(fs.readFileSync(cand)) ? '같음' : '바뀜';
    const rel = p => path.relative(path.dirname(REVIEW), p);
    return `<section class="${status === '바뀜' ? 'changed' : status === '새 기준' ? 'new' : 'same'}"><h2>${f.replace('.png', '')} <em>${status}</em></h2>
      <div class="pair">${fs.existsSync(base) ? `<figure><figcaption>지금 기준</figcaption><img loading="lazy" src="${rel(base)}"></figure>` : ''}
      <figure><figcaption>후보</figcaption><img loading="lazy" src="${rel(cand)}"></figure></div></section>`;
  });
  const counts = ['새 기준', '바뀜', '같음'].map(s => `${s} ${rows.filter(r => r.includes(`<em>${s}</em>`)).length}`).join(' · ');
  fs.mkdirSync(path.dirname(REVIEW), { recursive: true });
  fs.writeFileSync(REVIEW, `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>기준 이미지 검토</title>
<style>body{font:15px system-ui,sans-serif;margin:0;padding:16px;background:#f4f5f8;color:#111}h1{font-size:20px}section{background:#fff;border:1px solid #ddd;border-radius:10px;padding:12px;margin:0 0 16px}
section.changed{border-color:#e3161b}section.new{border-color:#2a6bbf}h2{font-size:15px;margin:0 0 8px}em{font-style:normal;font-size:12px;padding:2px 8px;border-radius:99px;background:#eee}
.changed em{background:#fde2e2}.new em{background:#e2ecfd}.pair{display:flex;gap:12px;overflow-x:auto}figure{margin:0}figcaption{font-size:12px;color:#555}img{max-width:min(100%,720px);max-height:80vh;border:1px solid #ccc;display:block}</style>
<h1>기준 이미지 검토 (${PLATFORM}) — ${counts}</h1><p>깨진 화면·이상한 화면이 없는지 확인한 뒤에만 <code>npm run baseline:approve</code> 로 등록해요. 이상하면 등록하지 말고 원인을 먼저 고쳐요.</p>
${rows.join('\n')}</html>`);
  console.log(`검토 페이지: ${REVIEW}  (${counts})`);
  if (open && process.platform === 'darwin') execFileSync('open', [REVIEW]);
}

function approve() {
  if (!fs.existsSync(CAND)) { console.error('승인할 후보가 없어요. 먼저 npm run baseline:candidates → npm run baseline:review'); process.exit(1); }
  fs.mkdirSync(BASE, { recursive: true });
  const files = fs.readdirSync(CAND).filter(f => f.endsWith('.png'));
  for (const f of files) fs.copyFileSync(path.join(CAND, f), path.join(BASE, f));
  fs.rmSync(CAND, { recursive: true, force: true });
  console.log(`기준 이미지 ${files.length}장을 등록했어요: ${path.relative(ROOT, BASE)}\n다음: git add tests/visual/__snapshots__ && git commit -m "기준 이미지 갱신: (이유)"`);
}

const cmd = { candidates, review, approve }[process.argv[2]];
if (cmd) cmd(); else console.error('사용법: node scripts/qa/baseline.cjs candidates|review|approve');
