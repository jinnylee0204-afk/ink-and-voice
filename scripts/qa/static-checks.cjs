// 코드만 읽어서 하는 빠른 검사 (브라우저 없이 1초): npm run check
//  1) 캐시 버전 표시가 파일 내용과 맞는지   2) 공통 디자인 값(색·폰트)이 기준표와 같은지
//  3) 외부 라이브러리가 정확한 버전으로 고정돼 있고 페이지끼리 같은 버전인지
//  4) 공개 파일에 비밀키가 들어가지 않았는지   5) 불러오는 우리 파일이 실제로 있는지
//  6) 로고 원본 해상도가 고해상도 화면에서도 흐려지지 않을 만큼인지   7) 페이지 기본 설정(lang·viewport·charset)
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const stamp = require('./stamp-versions.cjs');
const tokens = require('./design-tokens.json');

const ROOT = path.resolve(__dirname, '../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
// 배포되는 파일 = Git이 관리하는 파일 중 테스트·서버 폴더를 뺀 것
const tracked = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const PUBLIC = tracked.filter(f => /\.(html|js|css|json|md)$/.test(f) && !/^(server\/|tests\/|node_modules\/|scripts\/qa\/)/.test(f) && fs.existsSync(path.join(ROOT, f)));
// vendor/ 는 버전을 고정해 복사해 둔 외부 코드라 버전 검사에서 빼요 (비밀키 검사는 해요)
const OWN = PUBLIC.filter(f => !f.startsWith('vendor/'));
const problems = [];
const fail = (area, msg) => problems.push(`[${area}] ${msg}`);

// 1) 캐시 버전
for (const s of stamp.run(true)) fail('캐시 버전', `${s}  → npm run stamp`);

// 2) 디자인 값
for (const page of PAGES) {
  const html = read(page);
  const root = html.match(/:root\s*\{([^}]*)\}/);
  if (!root) { fail('디자인', `${page}: :root 색상 변수가 없어요`); continue; }
  for (const [, name, value] of root[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const want = tokens.colors[name];
    if (!want) fail('디자인', `${page}: 기준표에 없는 변수 ${name} (scripts/qa/design-tokens.json 에 먼저 추가)`);
    else if (want.toLowerCase() !== value.trim().toLowerCase()) fail('디자인', `${page}: ${name} = ${value.trim()} (기준 ${want})`);
  }
  const fontDecl = html.match(/body\s*\{[^}]*font-family:\s*([^;]+);/);
  if (!fontDecl || fontDecl[1].trim() !== tokens.font) fail('디자인', `${page}: 본문 폰트가 기준(${tokens.font})과 달라요: ${fontDecl ? fontDecl[1] : '없음'}`);
  if (!html.includes(tokens.fontUrl.replace(/&/g, '&'))) fail('디자인', `${page}: 웹폰트 주소가 기준과 달라요`);
  // 7) 기본 설정
  if (!/<html lang="ko">/.test(html)) fail('페이지 설정', `${page}: <html lang="ko"> 없음`);
  if (!/<meta charset="utf-8">/i.test(html)) fail('페이지 설정', `${page}: charset 없음`);
  if (!/name="viewport" content="width=device-width, initial-scale=1"/.test(html)) fail('페이지 설정', `${page}: viewport 설정이 달라요`);
  // 5) 우리 파일 존재
  for (const [, ref] of html.matchAll(/(?:src|href)="([A-Za-z0-9_\-./]+\.(?:js|css|png|jpg|svg|html))(?:\?[^"]*)?"/g)) {
    if (!fs.existsSync(path.join(ROOT, ref))) fail('파일', `${page}: ${ref} 파일이 없어요`);
  }
  if (!/onerror/.test(html.match(/<img[^>]*brand-logo[^>]*>/)?.[0] || 'onerror') ) fail('이미지', `${page}: 로고 이미지에 로딩 실패 대처(onerror)가 없어요`);
}

// 3) 외부 라이브러리 버전 고정·일치
const versions = {};
for (const f of OWN) {
  for (const [, pkg, ver] of read(f).matchAll(/(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/((?:@[\w.-]+\/)?[\w.-]+)@([^/"'`\s]+)/g)) {
    const v = ver.replace(/\$\{VER\}/, (read(f).match(/const VER = '([^']+)'/) || [])[1] || ver);
    if (!/^\d+\.\d+\.\d+$/.test(v)) fail('외부 라이브러리', `${f}: ${pkg}@${ver} 는 정확한 버전이 아니에요 (예: 1.2.3)`);
    (versions[pkg] ??= new Set()).add(v);
  }
}
for (const [pkg, set] of Object.entries(versions)) if (set.size > 1) fail('외부 라이브러리', `${pkg} 버전이 파일마다 달라요: ${[...set].join(', ')}`);

// 4) 비밀키 (공개 파일에 들어가면 안 되는 것)
const SECRET = [/service_role/i, /sb_secret_[A-Za-z0-9]/, /sk-ant-[A-Za-z0-9]/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /AKIA[0-9A-Z]{16}/, /AZURE_[A-Z_]*KEY\s*[:=]\s*['"][^'"]{8,}/];
for (const f of PUBLIC) {
  const text = read(f);
  for (const re of SECRET) {
    const m = text.match(re);
    if (m && !/절대|never|넣지 마/.test(text.slice(Math.max(0, m.index - 80), m.index + 40))) fail('비밀키', `${f}: 비밀키로 보이는 값 (${re})`);
  }
}

// 6) 로고 원본 해상도: 3배 화면(아이폰)에서 가장 크게 보일 때도 원본 이하로 표시돼야 선명해요
{
  const png = fs.readFileSync(path.join(ROOT, tokens.logo.file));
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  if (w !== tokens.logo.width || h !== tokens.logo.height) fail('이미지', `${tokens.logo.file}: 원본 크기가 ${w}x${h} 로 바뀌었어요 (기준 ${tokens.logo.width}x${tokens.logo.height}). 재압축·축소하지 마세요`);
  if (h < tokens.logo.maxDisplayHeight * 3) fail('이미지', `${tokens.logo.file}: 높이 ${h}px 는 3배 화면에서 흐려져요 (${tokens.logo.maxDisplayHeight * 3}px 이상 필요)`);
}

if (problems.length) { console.error(`정적 검사 실패 ${problems.length}건:\n  ` + problems.join('\n  ')); process.exit(1); }
console.log(`정적 검사 통과: 페이지 ${PAGES.length}개, 공개 파일 ${PUBLIC.length}개, 외부 라이브러리 ${Object.keys(versions).length}종 (${Object.entries(versions).map(([p, s]) => `${p}@${[...s][0]}`).join(', ')})`);
