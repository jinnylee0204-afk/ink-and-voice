// 책 사진 → 본문 글자 (Tesseract.js + 영어 단어 사전으로 바로잡기)
//
// 정확도를 높이는 방법
// 1) 노란 형광펜·색 배경을 하얗게: RGB 중 가장 밝은 값을 써요 (검은 글자만 어둡게 남아요)
// 2) 글자가 작으면 크게 키우고, 책 접힘선·테두리 같은 긴 선은 지워요 (|Old → Old)
// 3) 크기를 다르게 해서 여러 번 읽고, 단어마다 실제 영어 단어인 쪽으로 투표해요
// 4) 사전에 없는 단어는 비슷한 흔한 단어로 고쳐요 (본문에 나온 단어를 먼저 써요: umbrallz → umbrella)
// 5) 그림 속 글자·쪽번호·제목은 빼요 (글자 크기·단어 수·사전 단어 비율로 판단)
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
  function prepare(img, sx, sy, sw, sh, targetW, sharp) {
    const k = Math.min(8, Math.max(0.5, targetW / sw));
    const W = Math.round(sw * k), H = Math.round(sh * k), M = 40;
    const c = document.createElement('canvas'); c.width = W + M * 2; c.height = H + M * 2;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, sx, sy, sw, sh, M, M, W, H);
    const d = g.getImageData(M, M, W, H), p = d.data, Y = new Float32Array(W * H);
    for (let i = 0, j = 0; j < Y.length; i += 4, j++) {
      const v = Math.max(p[i], p[i + 1], p[i + 2]);              // 형광펜·색 배경 → 밝게
      Y[j] = Math.max(0, Math.min(255, (v - 90) * 1.6));         // 대비 올리기
    }
    if (sharp) {                                                   // 흐린 사진: 살짝 선명하게
      const s = Y.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const j = y * W + x; Y[j] = Math.max(0, Math.min(255, 5 * s[j] - s[j - 1] - s[j + 1] - s[j - W] - s[j + W]));
      }
    }
    removeLines(Y, W, H);
    for (let i = 0, j = 0; j < Y.length; i += 4, j++) p[i] = p[i + 1] = p[i + 2] = Y[j];
    g.putImageData(d, M, M);
    return { canvas: c, k, M };
  }
  // 글자보다 훨씬 긴 세로선·가로선(책 접힘선, 표 테두리, 밑줄)을 하얗게 지워요
  function removeLines(Y, W, H) {
    // 비스듬한 접힘선: 높이를 잘게 나눈 띠마다, 위에서 아래까지 거의 다 어두운 세로줄을 지워요
    const band = Math.max(60, Math.round(H / 12));
    for (let y0 = 0; y0 < H; y0 += band) {
      const y1 = Math.min(H, y0 + band), n = y1 - y0; if (n < 30) continue;
      for (let x = 0; x < W; x++) {
        let cnt = 0; for (let y = y0; y < y1; y++) if (Y[y * W + x] < 140) cnt++;
        if (cnt > n * 0.8) for (let y = y0; y < y1; y++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) Y[y * W + xx] = 255; }
      }
    }
    const dark = 110, vMax = Math.max(40, H * 0.18), hMax = Math.max(80, W * 0.35);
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
    return t.replace(/^[|[\]{}]+(?=[A-Za-z"“])/, '')                 // 줄 앞 테두리 조각
      .replace(/(?<=[a-z])0|0(?=[a-z])/g, 'o').replace(/(?<=[a-z])1(?=[a-z])/g, 'l')
      .replace(/^1s(?=[^A-Za-z0-9]*$)/, 'is').replace(/^l(?=[A-Z][a-z])/, '');
  }
  // 사전에 없는 단어 → 비슷한 단어 (본문에 이미 나온 단어 > 흔한 단어)
  function correct(dict, t, vocab) {
    if (wordRank(dict, t) != null) return t;
    const m = t.match(/^([^A-Za-z]*)([A-Za-z'’]+)([^A-Za-z]*)$/); if (!m) return t;
    const [, pre, word, post] = m, w = word.toLowerCase();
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
      const cands = g.c.map(l => ({ ...l, toks: l.text.split(/\s+/).filter(Boolean).map(quickFix).filter(Boolean) }));
      // 단어 수가 같은 결과끼리 자리마다 투표
      const counts = {}; cands.forEach(c => counts[c.toks.length] = (counts[c.toks.length] || 0) + 1);
      const n = +Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
      const same = cands.filter(c => c.toks.length === n);
      let toks;
      if (same.length >= 2) {
        toks = Array.from({ length: n }, (_, i) => {
          const tally = new Map();
          same.forEach(c => { const t = c.toks[i]; tally.set(t, (tally.get(t) || 0) + 0.5 + c.conf / 100); });
          return [...tally].sort((a, b) => (tokScore(dict, b[0]) * 2 + b[1]) - (tokScore(dict, a[0]) * 2 + a[1]))[0][0];
        });
      } else {
        const lineScore = c => c.toks.reduce((s, t) => s + tokScore(dict, t), 0) / Math.max(1, c.toks.length) + c.conf / 100;
        toks = cands.sort((a, b) => lineScore(b) - lineScore(a))[0].toks;
      }
      return { toks, y: g.y, h: g.h, gap, x0: Math.min(...g.c.map(c => c.x0)), conf: Math.max(...g.c.map(c => c.conf)) };
    });
  }

  // 본문 줄만 남기기: 그림 속 글자·쪽번호·제목·말머리는 빼요
  function bodyOnly(dict, lines) {
    let ls = lines.map(l => {
      // 줄 끝 잡티(| f ¢ 8 같은 조각) 떼기
      const toks = l.toks.slice();
      while (toks.length > 1 && (!/[A-Za-z]{2}/.test(toks[toks.length - 1]) && !/^[aAI][.!?,]?$/.test(toks[toks.length - 1])
        || (wordRank(dict, toks[toks.length - 1]) == null && /^[^A-Za-z]*[A-Za-z]{1,2}[^A-Za-z]*$/.test(toks[toks.length - 1]) && /[.!?"”]$/.test(toks[toks.length - 2])))) toks.pop();
      // 줄 앞 잡티(| \ - 같은 조각) 떼기 — 따옴표는 남겨요
      while (toks.length > 1 && !/[A-Za-z]/.test(toks[0]) && !/^["“‘']+$/.test(toks[0])) toks.shift();
      // 그림 가장자리 조각: 'N Jackie …' 처럼 줄 앞에 홀로 선 글자
      while (toks.length > 2 && /^[^A-Za-z]*[B-HJ-Zb-z][^A-Za-z]*$/.test(toks[0]) && /^["“‘']?[A-Z]/.test(toks[1])) toks.shift();
      for (let i = toks.length - 1; i > 0; i--) if (toks[i] === toks[i - 1] && toks[i].length > 1) toks.splice(i, 1);   // Old Old → Old
      // 문장이 끝난 뒤에 붙은 짧은 잡티 떼기 (… chair. g by → … chair.)
      const end = toks.findIndex(t => /[.!?]["”’']?$/.test(t));
      if (end >= 0 && end < toks.length - 1 && toks.slice(end + 1).join('').replace(/[^A-Za-z]/g, '').length <= 4) toks.length = end + 1;
      l = { ...l, toks };
      const words = l.toks.filter(t => /[A-Za-z]{1,}/.test(t));
      const known = words.filter(t => wordRank(dict, t) != null).length;
      return { ...l, words: words.length, ratio: words.length ? known / words.length : 0 };
    }).filter(l => l.words >= 2 && l.ratio >= 0.5             // 단어 2개 이상, 반 이상이 진짜 단어
      && l.toks.some(t => /[a-z]{3}/.test(t)));                  // 소문자 단어가 하나는 있어야 (J A SPARE 같은 그림 글자 빼기)
    if (ls.length >= 3) {
      const hs = ls.map(l => l.h).sort((a, b) => a - b), med = hs[hs.length >> 1];
      ls = ls.filter(l => l.h > med * 0.4 && l.h < med * 2);     // 제목(아주 큰 글자)·아주 작은 캡션 빼기
    }
    return ls;
  }

  async function recognizeRuns(img, sx, sy, sw, sh, onProgress) {
    const w = await getWorker();
    // 글자가 작을수록 크게: 기본 2000px 폭, 원본이 크면 덜 키워요
    // 상자를 그린 위치에 따라 결과가 흔들려서, 상자를 조금 넓히거나 좁힌 것도 같이 읽어요
    const IW = img.naturalWidth || img.width, IH = img.naturalHeight || img.height, runs = [];
    const boxAt = f => { const dx = sw * f, dy = sh * f;
      const x = Math.max(0, sx - dx), y = Math.max(0, sy - dy);
      return [x, y, Math.min(IW, sx + sw + dx) - x, Math.min(IH, sy + sh + dy) - y]; };
    const plans = [[2000, false, 0], [1500, false, 0], [2600, false, 0], [2000, true, 0], [2000, false, 0.03], [2000, false, -0.015]];
    for (let i = 0; i < plans.length; i++) {
      onProgress && onProgress(i / plans.length);
      const [bx, by, bw, bh] = boxAt(plans[i][2]);
      const { canvas, k, M } = prepare(img, bx, by, bw, bh, plans[i][0], plans[i][1]);
      const { data } = await w.recognize(canvas);
      runs.push((data.lines || []).map(l => ({
        text: l.text.replace(/\s+/g, ' ').trim(), conf: l.confidence,
        y: by + ((l.bbox.y0 + l.bbox.y1) / 2 - M) / k, h: (l.bbox.y1 - l.bbox.y0) / k, x0: bx + (l.bbox.x0 - M) / k,
      })));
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
      const out = lines.map(l => l.toks.map(t => correct(dict, t, vocab)).join(' ')
        .replace(/(^|\s)[&@](?=\s)/g, '$1a').replace(/\s+([.,!?;:])/g, '$1').replace(/\s+[^A-Za-z\s"”’']{1,2}$/, '').trim());
      // 문단 사이가 떨어져 있으면 빈 줄
      const gap = lineGap(lines);
      let text = out[0];
      for (let i = 1; i < out.length; i++) text += (lines[i].y - lines[i - 1].y > gap * 1.45 ? '\n\n' : '\n') + out[i];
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
