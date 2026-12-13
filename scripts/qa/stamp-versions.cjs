// 캐시 버전 표시 자동 갱신: HTML이 불러오는 우리 파일(js·css) 주소 뒤 ?v= 값을 "파일 내용의 지문"으로 바꿔요.
// 파일을 고치면 지문이 바뀌어서, 브라우저(특히 휴대폰)가 예전 파일을 그대로 쓰는 일을 막아요.
// 사용: npm run stamp        (검사만: node scripts/qa/stamp-versions.cjs --check)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');
const PAGES = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const REF = /((?:src|href)=")([A-Za-z0-9_\-/]+\.(?:js|css))(?:\?v=([A-Za-z0-9]+))?(")/g;
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex').slice(0, 10);

function run(check) {
  const stale = [];
  for (const page of PAGES) {
    const src = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const out = src.replace(REF, (all, pre, file, v, post) => {
      if (!fs.existsSync(path.join(ROOT, file))) return all;
      const want = hash(file);
      if (v !== want) stale.push(`${page}: ${file}?v=${v || '(없음)'} → ${want}`);
      return `${pre}${file}?v=${want}${post}`;
    });
    if (!check && out !== src) fs.writeFileSync(path.join(ROOT, page), out);
  }
  return stale;
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  const stale = run(check);
  if (check && stale.length) { console.error('버전 표시가 파일 내용과 달라요 (npm run stamp 로 고쳐요):\n  ' + stale.join('\n  ')); process.exit(1); }
  console.log(stale.length ? `버전 표시 ${stale.length}곳을 갱신했어요:\n  ${stale.join('\n  ')}` : '버전 표시가 모두 최신이에요.');
}
module.exports = { run };
