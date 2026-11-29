// 책 사진 → 본문 글자 (Tesseract.js + 영어 단어 사전으로 바로잡기)
//
// 정확도를 높이는 방법
// 1) 먼저 한 번 읽어 글자 크기와 기울기를 재요. 기울었으면 줄이 수평이 되게 펴고(왼쪽 끝은 그대로),
//    작거나 깨진 글자는 Tesseract가 가장 잘 읽는 크기(글자 높이 30~55px)까지 2배씩 나눠 부드럽게 키워요
// 2) 구역마다 종이 밝기를 재서 나눠요: 그늘·형광펜·누런 종이는 하얗게, 글자만 진하게
//    책 접힘선·커서(|) 같은 긴 선은 지워요
// 3) 크기를 다르게 해서 여러 번 읽고, 같은 '자리'(가로 위치)에 있는 단어끼리 투표해요
// 4) 사전에 없는 단어는 비슷한 흔한 단어로 고쳐요 (본문에 나온 단어를 먼저: umbrallz → umbrella, char → chair, Jacke → Jackie)
// 5) 그림 속 글자·쪽번호·제목·줄 끝 잡티는 빼요 (글자 크기·단어 수·사전 단어 비율·떨어진 거리로 판단)
// 6) 책 모양 그대로: 들여쓰기·넓은 띄어쓰기는 글자 폭으로 계산해 공백으로, 문단 사이 빈 공간은 빈 줄로
const OCR = (() => {
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const WL = 'https://cdn.jsdelivr.net/npm/wordlist-english@1.2.1/';
  // SCOWL 단어 목록: 숫자가 작을수록 흔한 단어
  const TIERS = [10, 20, 35, 40, 50, 60, 70];
  let tessP, dictP, workerP;

  const loadScript = src => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => rej(new Error('OCR 라이브러리를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'));
    document.head.appendChild(s);
  });
  const loadTess = () => tessP ??= loadScript(TESS).then(() => window.Tesseract).catch(e => { tessP = null; throw e; });
  const getWorker = () => workerP ??= loadTess().then(async T => {
    const w = await T.createWorker('eng');
    await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    return w;
  }).catch(e => { workerP = null; throw e; });

  // 단어 → 흔한 정도 (10 = 아주 흔함, 70 = 드묾, 없으면 사전에 없음)
  const loadDict = () => dictP ??= Promise.all(TIERS.map(t =>
    fetch(`${WL}english-words-${t}.json`).then(r => r.ok ? r.json() : []).catch(() => [])))
    .then(lists => {
      const rank = new Map(), common = [];
      lists.forEach((list, i) => list.forEach(w => {
        const k = w.toLowerCase();
        if (!rank.has(k)) { rank.set(k, TIERS[i]); if (TIERS[i] <= 35) common.push(k); }
      }));
      return { rank, common };
    });

  // ---------- 이미지 손질 ----------
  function prepare(img, sx, sy, sw, sh, targetW, sharp, wordH) {
    // 너무 큰 그림은 느려서 긴 변 4500px까지만
    const k = Math.min(12, Math.max(0.5, targetW / sw), 4500 / Math.max(sw, sh));
    const W = Math.round(sw * k), H = Math.round(sh * k), M = 40;
    const c = document.createElement('canvas'); c.width = W + M * 2; c.height = H + M * 2;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(upscale(img, sx, sy, sw, sh, k), M, M, W, H);
    const d = g.getImageData(M, M, W, H), p = d.data, Y = new Float32Array(W * H);
    for (let i = 0, j = 0; j < Y.length; i += 4, j++) Y[j] = Math.max(p[i], p[i + 1], p[i + 2]);   // 형광펜·색 배경 → 밝게
    flatten(Y, W, H, wordH ? wordH * k * 3 : Math.max(W, H) / 10);
    if (sharp) {                                                   // 흐린 사진: 살짝 선명하게
      const s = Y.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const j = y * W + x; Y[j] = Math.max(0, Math.min(255, 5 * s[j] - s[j - 1] - s[j + 1] - s[j - W] - s[j + W]));
      }
    }
    removeLines(Y, W, H, wordH ? wordH * k : 0);
    for (let i = 0, j = 0; j < Y.length; i += 4, j++) p[i] = p[i + 1] = p[i + 2] = Y[j];
    g.putImageData(d, M, M);
    return { canvas: c, k, M };
  }
  // 종이 밝기 고르게: 구역마다 '종이 색'(밝은 쪽 10%)을 재서 나눠요 → 그늘·형광펜·누런 종이는 하얗게, 글자만 진하게
  function flatten(Y, W, H, tile) {
    const T = Math.max(16, Math.round(tile)), gx = Math.ceil(W / T), gy = Math.ceil(H / T), bg = new Float32Array(gx * gy);
    for (let ty = 0; ty < gy; ty++) for (let tx = 0; tx < gx; tx++) {
      const vals = [];
      for (let y = ty * T; y < Math.min(H, ty * T + T); y += 2) for (let x = tx * T; x < Math.min(W, tx * T + T); x += 2) vals.push(Y[y * W + x]);
      vals.sort((a, b) => a - b); bg[ty * gx + tx] = Math.max(40, vals[Math.floor(vals.length * 0.9)] || 255);
    }
    for (let y = 0; y < H; y++) {
      const fy = Math.min(gy - 1, Math.max(0, y / T - 0.5)), y0 = Math.floor(fy), y1 = Math.min(gy - 1, y0 + 1), ay = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(gx - 1, Math.max(0, x / T - 0.5)), x0 = Math.floor(fx), x1 = Math.min(gx - 1, x0 + 1), ax = fx - x0;
        const b = (bg[y0 * gx + x0] * (1 - ax) + bg[y0 * gx + x1] * ax) * (1 - ay) + (bg[y1 * gx + x0] * (1 - ax) + bg[y1 * gx + x1] * ax) * ay;
        const j = y * W + x, v = Y[j] / b * 255;                       // 종이 = 255 근처
        Y[j] = Math.max(0, Math.min(255, (v - 70) * 255 / 160));        // 대비: 230 이상은 하양, 70 이하는 검정
      }
    }
  }
  // 작은 글자를 한 번에 크게 늘리면 뭉개져요 → 2배씩 여러 번 나눠서 부드럽게 키워요
  function upscale(img, sx, sy, sw, sh, k) {
    let src = img, x = sx, y = sy, w = sw, h = sh;
    const W = Math.round(sw * k), H = Math.round(sh * k);
    while (w * 2 < W) {
      const c = document.createElement('canvas'); c.width = Math.round(w * 2); c.height = Math.round(h * 2);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
      src = c; x = 0; y = 0; w = c.width; h = c.height;
    }
    if (src === img) { const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, sx, sy, sw, sh, 0, 0, W, H); return c; }
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, W, H); return c;
  }
  // 글자보다 훨씬 긴 세로선·가로선(책 접힘선, 표 테두리, 밑줄)을 하얗게 지워요
  // wordH = 글자 높이(키운 뒤 px). 알면 글자 두 줄보다 긴 세로선(예: 커서 |, 접힘선)도 지워요
  function removeLines(Y, W, H, wordH) {
    // 비스듬한 접힘선: 높이를 잘게 나눈 띠마다, 위에서 아래까지 거의 다 어두운 세로줄을 지워요
    const band = Math.max(60, Math.round(H / 12));
    for (let y0 = 0; y0 < H; y0 += band) {
      const y1 = Math.min(H, y0 + band), n = y1 - y0; if (n < 30) continue;
      for (let x = 0; x < W; x++) {
        let cnt = 0; for (let y = y0; y < y1; y++) if (Y[y * W + x] < 140) cnt++;
        if (cnt > n * 0.8) for (let y = y0; y < y1; y++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) Y[y * W + xx] = 255; }
      }
    }
    const dark = wordH ? 150 : 110, vMax = wordH ? Math.max(30, wordH * 1.9) : Math.max(40, H * 0.18), hMax = Math.max(80, W * 0.35);
    for (let x = 0; x < W; x++) {
      let start = -1;
      for (let y = 0; y <= H; y++) {
        const on = y < H && (Y[y * W + x] < dark || (x > 0 && Y[y * W + x - 1] < dark && Y[y * W + x] < dark + 40));
        if (on && start < 0) start = y;
        if (!on && start >= 0) { if (y - start > vMax) for (let t = start; t < y; t++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) Y[t * W + xx] = 255; } start = -1; }
      }
    }
    for (let y = 0; y < H; y++) {
      let start = -1;
      for (let x = 0; x <= W; x++) {
        const on = x < W && Y[y * W + x] < dark;
        if (on && start < 0) start = x;
        if (!on && start >= 0) { if (x - start > hMax) for (let t = start; t < x; t++) for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy >= 0 && yy < H) Y[yy * W + t] = 255; } start = -1; }
      }
    }
  }

  // ---------- 단어 다루기 ----------
  const core = t => t.toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z']+|[^a-z']+$/g, '').replace(/^'+|'+$/g, '');
  function wordRank(dict, t) {
    let w = core(t); if (!w) return null;
    if (dict.rank.has(w)) return dict.rank.get(w);
    const base = w.replace(/'(s|t|ll|re|ve|d|m)$/, '');            // Jackie's, can't
    if (base !== w && (dict.rank.has(base) || /^[A-Z]/.test(t.replace(/^[^A-Za-z]+/, '')))) return dict.rank.get(base) || 35;
    if (/^[A-Z][a-z]+/.test(t.replace(/^[^A-Za-z]+/, '')) && w.length > 2) return 60;   // 이름(Jackie, Kelly)은 사전에 없어도 OK
    return null;
  }
  const tokScore = (dict, t) => { const r = wordRank(dict, t); return r == null ? (/[A-Za-z]/.test(t) ? -1 : -0.5) : r <= 35 ? 3 : r <= 50 ? 2 : 1; };

  function editDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1; prev = cur;
    }
    return prev[b.length];
  }
  // 흔한 OCR 실수 먼저 바로잡기
  function quickFix(t) {
    return t.replace(/^[|[\]{}\/\\]+(?=[A-Za-z0-9"“])/, '')            // 줄 앞 테두리 조각
      .replace(/(?<=[a-z])0|0(?=[a-z])/g, 'o').replace(/(?<=[a-z])1(?=[a-z])/g, 'l')
      .replace(/^1s(?=[^A-Za-z0-9]*$)/, 'is').replace(/^[lI|](?=[A-Z][a-z]{2})/, '');   // |Old, IOld → Old
  }
  // 사전에 없는 단어 → 비슷한 단어 (본문에 이미 나온 단어 > 흔한 단어)
  function correct(dict, t, vocab, vcount = new Map()) {
    // 줄 앞 세로선이 1·l·I로 읽혀 붙은 경우 (1old → Old)
    const strip = t.match(/^([^A-Za-z0-9]*)[1|lI]([A-Za-z]{3,})([^A-Za-z]*)$/);
    if (strip && (/^[^A-Za-z0-9]*[1|]/.test(t) || !dict.rank.has(t.replace(/[^A-Za-z']/g, '').toLowerCase())) && dict.rank.has(strip[2].toLowerCase())) return strip[1] + strip[2][0].toUpperCase() + strip[2].slice(1) + strip[3];
    const m = t.match(/^([^A-Za-z]*)([A-Za-z'’]+)([^A-Za-z]*)$/);
    if (wordRank(dict, t) != null) {
      // 글 속에 한 번만 나온 단어가, 같은 글의 다른 단어에서 가는 글자(i·l 등) 하나가 빠진 모양이면 그쪽 (char → chair)
      if (!m || m[2].length < 4) return t;
      const w = m[2].toLowerCase();
      for (const v of vocab) if (v.length === w.length + 1 && !v.startsWith(w) && (vcount.get(w) || 0) <= 1 && editDist(w, v, 1) <= 1)
        return m[1] + (/^[A-Z]/.test(m[2]) ? v[0].toUpperCase() + v.slice(1) : v) + m[3];
      return t;
    }
    if (!m) return t;
    const [, pre, word, post] = m, w = word.toLowerCase();
    // 띄어쓰기가 빠져 붙은 두 단어 (itis → it is, ina → in a)
    if (w.length >= 3) for (let i = 1; i < w.length; i++) {
      const a = w.slice(0, i), b = w.slice(i), ok = x => (x.length >= 2 || x === 'a' || x === 'i') && (dict.rank.get(x) || 99) <= 20;
      if (ok(a) && ok(b)) return pre + word.slice(0, i) + ' ' + word.slice(i) + post;
    }
    if (w.length < 3) return t;
    const max = w.length >= 6 ? 2 : 1;
    let best = null;
    const consider = (cand, bonus) => {
      const dd = editDist(w, cand, max); if (dd > max) return;
      const s = dd * 10 - bonus - (cand[0] === w[0] ? 2 : 0) + (dict.rank.get(cand) || 70) / 20;
      if (!best || s < best.s) best = { cand, s };
    };
    vocab.forEach(v => consider(v, 6));
    if (!best) for (const c of dict.common) if (Math.abs(c.length - w.length) <= max) consider(c, 0);
    if (!best) return t;
    let out = best.cand;
    if (word === word.toUpperCase() && word.length > 1) out = out.toLowerCase();       // DOX → box
    else if (/^[A-Z]/.test(word)) out = out[0].toUpperCase() + out.slice(1);
    return pre + out + post;
  }

  // ---------- 여러 번 읽은 결과 합치기 ----------
  // 줄 간격(가운데끼리 거리)의 중간값 — 사진이 기울면 줄 상자가 겹쳐서 높이 대신 간격을 써요
  function lineGap(lines) {
    const ys = lines.map(l => l.y).sort((a, b) => a - b), d = [];
    for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > 1) d.push(ys[i] - ys[i - 1]);
    d.sort((a, b) => a - b); return d.length ? d[d.length >> 1] : 20;
  }
  function merge(dict, runs) {
    const groups = [];
    const gap = lineGap(runs.flat().filter(l => /[A-Za-z]{2}/.test(l.text)));
    runs.forEach((lines, ri) => lines.forEach(l => {
      if (!/[A-Za-z]{2}/.test(l.text)) return;
      let g = groups.reduce((b, g) => { const d = Math.abs(g.y - l.y); return d < gap * 0.45 && (!b || d < Math.abs(b.y - l.y)) ? g : b; }, null);
      if (!g) groups.push(g = { y: l.y, h: l.h, c: [] });
      const dup = g.c.find(x => x.run === ri);
      if (!dup) g.c.push({ ...l, run: ri }); else if (l.conf > dup.conf) Object.assign(dup, l);
    }));
    const need = Math.max(1, Math.ceil(runs.length / 2));
    return groups.filter(g => g.c.length >= need).sort((a, b) => a.y - b.y).map(g => {
      const cands = g.c.map(l => ({ ...l,
        ws: (l.words && l.words.length ? l.words : l.text.split(/\s+/).map(t => ({ t, x0: NaN, x1: NaN })))
          .map(w => ({ ...w, t: quickFix(w.t) })).filter(w => w.t) }));
      // 진짜 단어가 가장 많은 결과를 뼈대로 삼고
      const lineScore = c => c.ws.reduce((s, w) => s + (/[A-Za-z]{2}/.test(w.t) ? tokScore(dict, w.t) : 0), 0) + c.conf / 100;
      const base = cands.slice().sort((a, b) => lineScore(b) - lineScore(a))[0];
      // 뼈대의 단어마다, 다른 결과에서 '같은 자리(가로 위치)'에 있는 단어끼리 투표해요
      // (단어 순번으로 맞추면 앞에 잡티가 하나만 끼어도 한 칸씩 밀려서 A A jump … 처럼 돼요)
      const ws = base.ws.map(bw => {
        const tally = new Map(), add = (t, conf) => tally.set(t, (tally.get(t) || 0) + 0.5 + conf / 100);
        const bc = (bw.x0 + bw.x1) / 2, bwid = bw.x1 - bw.x0;
        cands.forEach(c => {
          if (c === base) return add(bw.t, c.conf);
          if (!isFinite(bc)) return;
          // 가로로 가장 많이 겹치는 단어 (잡티가 붙어 폭이 달라져도 찾을 수 있게)
          let m = null, best = 0;
          c.ws.forEach(w => { const ov = Math.min(w.x1, bw.x1) - Math.max(w.x0, bw.x0), wid = w.x1 - w.x0;
            if (ov > 0.5 * Math.min(wid, bwid) && wid < bwid * 2.2 && wid > bwid * 0.45 && ov > best) { best = ov; m = w; } });
          if (m) add(m.t, c.conf);
        });
        // 많이 나온 쪽 + 사전에 있는 단어면 가산 (흔한 단어인지는 따지지 않아요: Steve가 fee로 바뀌지 않게)
        const sc = ([t, n]) => { const k = tokScore(dict, t); return n * 1.5 + (k > 0 ? 2 : k * 2); };
        return { t: [...tally].sort((a, b) => sc(b) - sc(a))[0][0], x0: bw.x0, x1: bw.x1 };
      });
      // 글자 높이: 결과 하나만 보면 옆 줄과 붙어 읽힌 경우 두 배로 나올 수 있어서, 모든 결과의 단어 높이 중간값
      const hw = median(cands.flatMap(c => c.ws).filter(w => /[A-Za-z]{3}/.test(w.t) && w.h).map(w => w.h)) || g.h;
      return { toks: ws.map(w => w.t), xs: ws.map(w => [w.x0, w.x1]), y: g.y, h: g.h, hw, gap,
        x0: Math.min(...g.c.map(c => c.x0)), conf: Math.max(...g.c.map(c => c.conf)) };
    });
  }

  // 본문 줄만 남기기: 그림 속 글자·쪽번호·제목·말머리는 빼요
  function bodyOnly(dict, lines) {
    let ls = lines.map(l => {
      // 줄 끝 잡티(| f ¢ 8 같은 조각) 떼기
      const toks = l.toks.slice(), xs = (l.xs || l.toks.map(() => [NaN, NaN])).slice();
      while (toks.length > 1 && (!/[A-Za-z]{2}/.test(toks[toks.length - 1]) && !/^[aAI][.!?,]?$/.test(toks[toks.length - 1])
        || (wordRank(dict, toks[toks.length - 1]) == null && /^[^A-Za-z]*[A-Za-z]{1,2}[^A-Za-z]*$/.test(toks[toks.length - 1]) && /[.!?"”]$/.test(toks[toks.length - 2])))) { toks.pop(); xs.pop(); }
      // 줄 앞 잡티(| \ - 같은 조각) 떼기 — 따옴표는 남겨요
      while (toks.length > 1 && !/[A-Za-z]/.test(toks[0]) && !/^["“‘']+$/.test(toks[0])) { toks.shift(); xs.shift(); }
      // 그림 가장자리 조각: 'N Jackie …' 처럼 줄 앞에 홀로 선 글자
      while (toks.length > 2 && /^[^A-Za-z]*[B-HJ-Zb-z][^A-Za-z]*$/.test(toks[0]) && /^["“‘']?[A-Z]/.test(toks[1])) { toks.shift(); xs.shift(); }
      for (let i = toks.length - 1; i > 0; i--) if (toks[i] === toks[i - 1] && toks[i].length > 1) { toks.splice(i, 1); xs.splice(i, 1); }   // Old Old → Old
      // 문장이 끝난 뒤에 붙은 짧은 잡티 떼기 (… chair. g by → … chair.)
      // 마지막 문장 끝 뒤에 소문자 단어 없이 짧은 조각만 있으면(says. I A / box. p TO)) 잡티예요
      const end = toks.findLastIndex(t => /[.!?]["”’']?$/.test(t)), rest = toks.slice(end + 1);
      if (end >= 0 && rest.length && rest.join('').replace(/[^A-Za-z]/g, '').length <= 4 && !rest.some(t => /^[^A-Za-z]*[a-z]{2,}[^A-Za-z]*$/.test(t))) toks.length = xs.length = end + 1;
      l = { ...l, toks, xs };
      const words = l.toks.filter(t => /[A-Za-z]{1,}/.test(t));
      const known = words.filter(t => wordRank(dict, t) != null).length;
      return { ...l, words: words.length, ratio: words.length ? known / words.length : 0 };
    }).filter(l => l.words >= 2 && l.ratio >= 0.5             // 단어 2개 이상, 반 이상이 진짜 단어
      && l.toks.some(t => /[a-z]{3}/.test(t)));                  // 소문자 단어가 하나는 있어야 (J A SPARE 같은 그림 글자 빼기)
    if (ls.length >= 3) {
      const H = l => l.hw || l.h;                                  // 줄 상자는 잡티(|) 때문에 커질 수 있어서 단어 높이 우선
      const med = median(ls.map(H));
      ls = ls.filter(l => H(l) > med * 0.4 && H(l) < med * 2);     // 제목(아주 큰 글자)·아주 작은 캡션 빼기
    }
    return ls;
  }

  // 한 번 읽기: 줄마다 글자·위치(원본 사진 좌표)·단어 상자를 돌려줘요
  async function readOnce(w, img, box, k, sharp, wordH) {
    const [bx, by, bw, bh] = box;
    const { canvas, k: kk, M } = prepare(img, bx, by, bw, bh, bw * k, sharp, wordH);
    const { data } = await w.recognize(canvas);
    const X = v => bx + (v - M) / kk, Yy = v => by + (v - M) / kk;
    return (data.lines || []).map(l => {
      const words = (l.words || []).filter(x => x.text.trim()).map(x => ({ t: x.text.trim(), x0: X(x.bbox.x0), x1: X(x.bbox.x1), h: (x.bbox.y1 - x.bbox.y0) / kk }));
      // 줄 위치 = 글자 바닥선을 상자 왼쪽 끝까지 연장한 높이 — 모든 줄을 같은 가로 위치에서 재야 줄 길이·따옴표에 안 흔들려요
      const b0 = l.baseline, okB = b0 && isFinite(b0.y0) && b0.y0 > 0 && b0.x1 - b0.x0 > 10;
      const bl = okB ? Yy(b0.y0 + (b0.y1 - b0.y0) * (M - b0.x0) / (b0.x1 - b0.x0)) : Yy((l.bbox.y0 + l.bbox.y1) / 2);
      const b = l.baseline, slope = b && b.x1 - b.x0 > 40 ? (b.y1 - b.y0) / (b.x1 - b.x0) : null;
      return { text: words.length ? words.map(x => x.t).join(' ') : l.text.replace(/\s+/g, ' ').trim(), words, slope,
        conf: l.confidence, y: bl, h: (l.bbox.y1 - l.bbox.y0) / kk, x0: X(l.bbox.x0) };
    });
  }
  // 기울어진 줄을 수평으로 펴요. 돌리지 않고 세로 방향으로만 밀어서(전단), 줄 왼쪽 끝은 그대로 세로로 남아요
  // (책을 비스듬히 찍으면 줄은 기울어도 왼쪽 끝은 곧게 서 있어서, 돌리면 들여쓰기가 틀어져요)
  function deskew(img, slope, cx) {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
    g.setTransform(1, -slope, 0, 1, 0, slope * cx); g.drawImage(img, 0, 0);
    return c;
  }
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

  async function recognizeRuns(img, sx, sy, sw, sh, onProgress) {
    const w = await getWorker();
    const IW = img.naturalWidth || img.width, IH = img.naturalHeight || img.height, runs = [];
    // 상자를 그린 위치에 따라 결과가 흔들려서, 상자를 조금 넓히거나 좁힌 것도 같이 읽어요
    const boxAt = f => { const dx = sw * f, dy = sh * f;
      const x = Math.max(0, sx - dx), y = Math.max(0, sy - dy);
      return [x, y, Math.min(IW, sx + sw + dx) - x, Math.min(IH, sy + sh + dy) - y]; };
    // 1) 먼저 한 번 읽어서 글자 크기(줄 높이)를 재요
    const total = 7;
    onProgress && onProgress(0);
    let first = await readOnce(w, img, boxAt(0), Math.max(1, 2000 / sw), false);
    // 사진이 기울었으면 상자 가운데를 기준으로 반듯하게 돌려서 다시 읽어요 (세로선·줄 간격을 정확히 잡으려고)
    const slopes = first.filter(l => l.slope != null && l.words.length >= 3).map(l => l.slope);
    const tilt = slopes.length >= 2 ? median(slopes) : 0;
    if (Math.abs(tilt) > 0.008 && Math.abs(tilt) < 0.35) {
      img = deskew(img, tilt, sx + sw / 2);
      first = await readOnce(w, img, boxAt(0), Math.max(1, 2000 / sw), false);
    }
    runs.push(first);
    // 줄 상자는 사진이 기울면 커지니까, 짧은 단어 상자의 높이로 재요
    const hs = first.flatMap(l => l.words).filter(x => /^[^A-Za-z]*[A-Za-z]{3,8}[^A-Za-z]*$/.test(x.t)).map(x => x.h);
    const hSrc = hs.length >= 3 ? median(hs) : sh / 15;
    // 2) 글자가 작거나 깨졌으면 최대한 키워요: 글자 높이가 Tesseract가 가장 잘 읽는 크기(약 30~55px)가 되게
    const kAt = px => Math.min(12, Math.max(1, px / hSrc));
    const plans = [[kAt(32), false, 0], [kAt(42), false, 0], [kAt(54), false, 0], [kAt(42), true, 0], [kAt(42), false, 0.03], [kAt(42), false, -0.015]];
    for (let i = 0; i < plans.length; i++) {
      onProgress && onProgress((i + 1) / total);
      runs.push(await readOnce(w, img, boxAt(plans[i][2]), plans[i][0], plans[i][1], hSrc));
    }
    onProgress && onProgress(1);
    return runs;
  }

  return {
    preload() { loadTess().catch(() => {}); loadDict(); },
    // 상자 안 본문 읽기 → 줄바꿈된 대본
    async read(img, box, onProgress) {
      const [dict, runs] = await Promise.all([loadDict(), recognizeRuns(img, box.x, box.y, box.w, box.h, onProgress)]);
      const lines = bodyOnly(dict, merge(dict, runs));
      if (!lines.length) return '';
      // 같은 줄이 두 번 잡히면(거의 같은 줄 포함) 진짜 단어가 더 많은 쪽 하나만
      const sameish = (a, b) => { const A = a.toks.join(' ').toLowerCase(), B = b.toks.join(' ').toLowerCase();
        return editDist(A, B, Math.ceil(Math.max(A.length, B.length) * 0.15)) <= Math.ceil(Math.max(A.length, B.length) * 0.15); };
      for (let i = lines.length - 1; i > 0; i--) if (sameish(lines[i], lines[i - 1])) lines.splice(lines[i].ratio > lines[i - 1].ratio ? i - 1 : i, 1);
      const vocab = new Set();
      lines.forEach(l => l.toks.forEach(t => { const r = wordRank(dict, t); if (r != null && core(t).length >= 3) vocab.add(core(t)); }));
      const vcount = new Map(); lines.forEach(l => l.toks.forEach(t => { const c = core(t); vcount.set(c, (vcount.get(c) || 0) + 1); }));
      const fixed = lines.map(l => l.toks.map(t => correct(dict, t, vocab, vcount)));
      // 이름 맞추기: 같은 글에 Jackie가 여러 번 나오면, 한 번만 나온 Jacke도 Jackie로
      const nameOf = t => { const m = t.match(/^([^A-Za-z]*)([A-Z][a-z]{2,})('s|’s)?([^A-Za-z]*)$/); return m && !dict.rank.has(m[2].toLowerCase()) ? m : null; };
      const names = new Map();
      fixed.flat().forEach(t => { const m = nameOf(t); if (m) names.set(m[2], (names.get(m[2]) || 0) + 1); });
      fixed.forEach(toks => toks.forEach((t, i) => {
        const m = nameOf(t); if (!m || m[2].length < 4) return;
        let best = null;
        for (const [n, c] of names) if (n !== m[2] && c > names.get(m[2]) && editDist(n.toLowerCase(), m[2].toLowerCase(), 1) <= 1 && (!best || c > names.get(best))) best = n;
        if (best) toks[i] = m[1] + best + (m[3] || '') + m[4];
      }));
      // 띄어쓰기·들여쓰기: 책에서 단어가 놓인 자리(가로 위치)를 글자 폭으로 나눠 그대로 따라 써요
      const charW = median(lines.flatMap(l => l.toks.map((t, i) => { const [x0, x1] = l.xs[i] || []; return t.length >= 3 && isFinite(x0) ? (x1 - x0) / t.length : NaN; }).filter(isFinite)));
      // 줄 끝에서 멀리 떨어진 조각(그림 속 글자·잡티)은 버려요: 문장 뒤에 넓은 틈 + 진짜 단어가 거의 없음
      lines.forEach((l, li) => {
        for (let i = 1; i < l.toks.length; i++) {
          const g = l.xs[i] && l.xs[i - 1] ? l.xs[i][0] - l.xs[i - 1][1] : NaN;
          if (!(charW && g > charW * 3)) continue;
          const rest = fixed[li].slice(i), real = rest.filter(t => core(t).length >= 3 && wordRank(dict, t) != null).length;
          if (real < Math.max(1, rest.length / 2)) { fixed[li].length = l.toks.length = l.xs.length = i; break; }
        }
      });
      // 들여쓰기 기준: 가장 많은 줄이 시작하는 왼쪽 끝 (맨 왼쪽 값은 잡티 때문에 틀릴 수 있어요)
      const lefts = lines.map(l => (l.xs[0] || [])[0]).filter(isFinite);
      const left = lefts.length ? lefts.reduce((b, x) => { const n = lefts.filter(y => Math.abs(y - x) <= charW * 1.2).length;
        return n > b.n || (n === b.n && x < b.x) ? { x, n } : b; }, { x: NaN, n: 0 }).x : NaN;
      const out = lines.map((l, li) => {
        let str = '';
        const x0 = (l.xs[0] || [])[0];
        if (charW && isFinite(x0) && isFinite(left)) { const n = Math.round((x0 - left) / charW); if (n >= 2) str += ' '.repeat(Math.min(12, n)); }
        fixed[li].forEach((t, i) => {
          if (i) { const g = charW && l.xs[i] && l.xs[i - 1] ? l.xs[i][0] - l.xs[i - 1][1] : NaN;
            str += ' '.repeat(g > charW * 2.5 ? Math.min(12, Math.round(g / charW)) : 1); }   // 넓게 띄운 곳은 넓게
          str += t;
        });
        // 같은 단어 두 번(it it) → 한 번, 문장 중간의 대문자 흔한 단어(A Jump rope) → 소문자
        str = str.replace(/\b([A-Za-z]+) \1\b/gi, '$1');
        const midCaps = str.match(/(?<=[a-z,;] |\b[aA] )[A-Z][a-z]+/g) || [];
        if (midCaps.length === 1) str = str.replace(/(?<=[a-z,;] |\b[aA] )([A-Z][a-z]+)/, (w0, w1) => !names.has(w1) && (dict.rank.get(w1.toLowerCase()) || 99) <= 20 ? w1.toLowerCase() : w1);
        return str.replace(/(^|\s)[&@](?=\s)/g, '$1a').replace(/ +([.,!?;:])/g, '$1').replace(/\s+[^A-Za-z\s"”’']{1,2}$/, '').trimEnd();
      });
      // 문장부호 다듬기 (한 줄에 한 문장씩인 책일 때만): 끝 마침표 빠짐·쉼표로 잘못 읽힘, 여는 따옴표 빠짐
      const ends = out.filter(x => /[.!?]["”’']?$/.test(x)).length, caps = out.filter(x => /^\s*["“‘']?[A-Z]/.test(x)).length;
      const perLine = ends >= out.length * 0.6 || caps >= out.length * 0.8;
      out.forEach((x, i) => { if (/[”"]/.test(x) && !/[“]/.test(x) && (x.match(/"/g) || []).length < 2) out[i] = x.replace(/^(\s*)[‘'`]?(?=[A-Z])/, '$1“'); });
      out.forEach((x, i) => {
        const next = out[i + 1];
        const titleCase = x.trim().split(/\s+/).length >= 2 && x.trim().split(/\s+/).every(w => /^["“]?[A-Z0-9]/.test(w) || /^(a|an|the|of|and|in|on|to|for)$/.test(w));
        if (perLine && !titleCase && /^\s*["“]?[A-Z]/.test(x) && !/[.!?:;]["”’']?$/.test(x) && (!next || /^\s*["“]?[A-Z]/.test(next)))
          out[i] = x.replace(/,?$/, '.');
      });
      // 빈 줄: 줄 간격을 글자 크기로 나눠 비교해요 (사진 아래쪽일수록 글자가 커 보여서 간격도 넓어지니까)
      const ds = []; for (let i = 1; i < lines.length; i++) ds.push((lines[i].y - lines[i - 1].y) / (((lines[i].hw || lines[i].h) + (lines[i - 1].hw || lines[i - 1].h)) / 2));
      const sd = ds.slice().sort((a, b) => a - b);
      let thr = Infinity, jump = 1;
      for (let j = 0; j + 1 < sd.length; j++) if (sd[j + 1] / sd[j] > jump) { jump = sd[j + 1] / sd[j]; thr = (sd[j] + sd[j + 1]) / 2; }
      if (jump < 1.15) thr = Infinity;                                   // 간격이 다 비슷하면 빈 줄 없음
      const normal = median(sd.filter(d => d < thr)) || sd[0];
      let text = out[0];
      for (let i = 1; i < out.length; i++) {
        const d = ds[i - 1], blanks = d > thr || d > normal * 1.8 ? Math.max(1, Math.min(3, Math.round(d / normal) - 1)) : 0;
        text += '\n'.repeat(1 + blanks) + out[i];
      }
      return text;
    },
    // 사진 전체에서 본문 위치 찾기 (빨간 상자 자동 맞춤)
    async detect(img) {
      const W = img.naturalWidth, H = img.naturalHeight;
      const [dict, w] = await Promise.all([loadDict(), getWorker()]);
      const { canvas, k, M } = prepare(img, 0, 0, W, H, Math.min(2000, Math.max(1200, W)), false);
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      const { data } = await w.recognize(canvas);
      await w.setParameters({ tessedit_pageseg_mode: '6' });
      const lines = (data.lines || []).map(l => ({
        toks: l.text.trim().split(/\s+/).filter(Boolean), conf: l.confidence,
        h: (l.bbox.y1 - l.bbox.y0) / k, y: ((l.bbox.y0 + l.bbox.y1) / 2 - M) / k,
        b: { x0: (l.bbox.x0 - M) / k, y0: (l.bbox.y0 - M) / k, x1: (l.bbox.x1 - M) / k, y1: (l.bbox.y1 - M) / k },
      })).filter(l => l.conf >= 40);
      const good = bodyOnly(dict, lines);
      if (!good.length) return null;
      return { x0: Math.min(...good.map(l => l.b.x0)), y0: Math.min(...good.map(l => l.b.y0)),
               x1: Math.max(...good.map(l => l.b.x1)), y1: Math.max(...good.map(l => l.b.y1)) };
    },
  };
})();
