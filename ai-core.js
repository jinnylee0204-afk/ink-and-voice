// AI 기능의 계산 부분 (화면과 상관없는 순수 함수) — 브라우저와 Node 테스트에서 같이 써요
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.AICore = m;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_CHUNK = 900;   // 서버 한도(1500자)보다 넉넉히 작게: 첫 소리가 빨리 나오도록

  // 긴 대본 → 문단·문장 경계에서 나눈 조각들 (각 조각 ≤ max자)
  function chunkText(text, max = MAX_CHUNK) {
    const out = [];
    const paras = String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    let cur = '';
    const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
    for (const p of paras) {
      if ((cur ? cur.length + 2 : 0) + p.length <= max) { cur = cur ? `${cur}\n\n${p}` : p; continue; }
      push();
      if (p.length <= max) { cur = p; continue; }
      // 한 문단이 너무 길면 문장 단위로, 그래도 길면 단어 단위로
      for (const s of p.split(/(?<=[.!?]["”’']?)\s+/)) {
        if ((cur ? cur.length + 1 : 0) + s.length <= max) { cur = cur ? `${cur} ${s}` : s; continue; }
        push();
        if (s.length <= max) { cur = s; continue; }
        for (const w of s.split(/\s+/)) { if (cur.length + w.length + 1 > max) push(); cur = cur ? `${cur} ${w}` : w; }
      }
    }
    push();
    return out;
  }

  // 대본이 바뀌었는지 비교할 때 쓰는 열쇠 (띄어쓰기 차이는 무시)
  const scriptKey = s => String(s || '').replace(/\s+/g, ' ').trim();

  // 한국어 뜻 겹침 검사 (서버 lib/vocab.mjs 와 같은 규칙)
  const koKey = s => String(s || '').replace(/[\s.,·!?~()\[\]"'“”‘’\-]/g, '');
  const koStem = s => koKey(s).replace(/(하다|하는|하게|한|히|다|의|는|은|게)$/, '');
  function meaningsOverlap(a, b) {
    const x = koKey(a), y = koKey(b);
    if (!x || !y) return true;
    if (x === y || x.includes(y) || y.includes(x)) return true;
    const sx = koStem(a), sy = koStem(b);
    return !!sx && !!sy && (sx.includes(sy) || sy.includes(sx));
  }

  function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // 문제 하나: 정답 1 + 오답 3 (오답은 다른 단어 뜻·오답 후보 중 정답과 겹치지 않는 것)
  function buildQuestion(word, words, distractors, rnd = Math.random) {
    const pool = [];
    for (const m of shuffle([...words.filter(w => w !== word).map(w => w.meaning), ...distractors], rnd)) {
      if (meaningsOverlap(m, word.meaning) || pool.some(p => meaningsOverlap(p, m))) continue;
      pool.push(m); if (pool.length === 3) break;
    }
    if (pool.length < 3) return null;   // 보기 4개를 만들 수 없으면 문제를 내지 않아요
    const options = shuffle([word.meaning, ...pool], rnd);
    return { word, options, answer: options.indexOf(word.meaning) };
  }

  // 퀴즈 진행 상태 (한 문제에 한 번만 채점)
  // words: 이번에 낼 단어들, allWords: 오답 뜻을 빌려 올 전체 단어 (틀린 단어만 다시 풀 때)
  function createQuiz(words, distractors, rnd = Math.random, allWords = words) {
    const questions = shuffle(words, rnd).map(w => buildQuestion(w, allWords, distractors, rnd)).filter(Boolean);
    return { questions, index: 0, answers: questions.map(() => null), get done() { return this.index >= this.questions.length; } };
  }
  function answerQuiz(quiz, choice) {
    if (quiz.done || quiz.answers[quiz.index] != null) return null;   // 이미 답한 문제는 다시 채점하지 않아요
    const q = quiz.questions[quiz.index];
    quiz.answers[quiz.index] = choice;
    return { correct: choice === q.answer, answer: q.answer };
  }
  function quizResult(quiz) {
    const wrong = quiz.questions.filter((q, i) => quiz.answers[i] !== q.answer).map(q => q.word);
    return { total: quiz.questions.length, correct: quiz.questions.length - wrong.length, wrong };
  }

  return { MAX_CHUNK, chunkText, scriptKey, meaningsOverlap, shuffle, buildQuestion, createQuiz, answerQuiz, quizResult };
});
