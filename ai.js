// AI 선생님 읽어주기 + 단어 카드 + Flash Review 퀴즈 (녹음 창 오른쪽, 대본 아래)
// 음성·단어는 AI 서버(server/)가 만들어요. API 키는 서버에만 있어요.
const AI = (() => {
  const C = window.AICore, cfg = window.INK_CONFIG || {};
  const base = String(cfg.apiBase || '').replace(/\/$/, '');
  const voice = cfg.ttsVoice || '';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const script = () => $('scriptInput').value.trim();

  // ---------- 서버 상태 ----------
  let health = null, healthP = null;
  function checkHealth(force) {
    if (healthP && !force) return healthP;
    healthP = (async () => {
      try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(`${base}/api/health`, { signal: ctl.signal }); clearTimeout(t);
        if (!r.ok) throw new Error(r.status);
        health = await r.json();
      } catch { health = { offline: true }; }
      renderTts(); renderVocab();
      return health;
    })();
    return healthP;
  }
  const offlineMsg = 'AI 서버가 연결되지 않았어요. (선생님이 서버 설정을 마치면 쓸 수 있어요)';

  // ---------- 음성: 소리 나는 곳은 하나뿐 (겹쳐서 재생되지 않게) ----------
  const audio = new Audio();
  const urls = new Map(), inflight = new Map();   // 같은 글·음성·속도 → 같은 소리 재사용
  let session = 0, locked = false;
  const keyOf = (text, rate) => `${voice}|${rate}|${text}`;
  function getAudioUrl(text, rate) {
    const k = keyOf(text, rate);
    if (urls.has(k)) { const u = urls.get(k); urls.delete(k); urls.set(k, u); return Promise.resolve(u); }
    if (inflight.has(k)) return inflight.get(k);
    const p = (async () => {
      const r = await fetch(`${base}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, rate, ...(voice ? { voice } : {}) }) });
      if (!r.ok) { let m = `음성을 만들지 못했어요 (${r.status})`; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
      const u = URL.createObjectURL(await r.blob());
      urls.set(k, u);
      while (urls.size > 80) { const [ok, ou] = urls.entries().next().value; URL.revokeObjectURL(ou); urls.delete(ok); }
      return u;
    })().finally(() => inflight.delete(k));
    inflight.set(k, p);
    return p;
  }
  // 모든 소리 멈춤 (진행 중이던 요청의 결과도 버려요)
  function stopAll() {
    session++;
    audio.onended = null; audio.pause(); audio.removeAttribute('src'); audio.load();
    reader.state = 'idle'; reader.err = null; renderTts();
  }

  // ---------- 대본 읽어주기 ----------
  const reader = { state: 'idle', chunks: [], idx: 0, rate: 'normal', err: null, my: 0 };
  async function playChunk(my) {
    try {
      const url = await getAudioUrl(reader.chunks[reader.idx], reader.rate);
      if (my !== session) return;
      audio.src = url;
      audio.onended = () => {
        if (my !== session) return;
        if (++reader.idx < reader.chunks.length) { reader.state = 'loading'; renderTts(); playChunk(my); }
        else { reader.state = 'idle'; renderTts(); }
      };
      await audio.play();
      if (my !== session) return;
      reader.state = 'playing'; renderTts();
      const next = reader.chunks[reader.idx + 1];
      if (next) getAudioUrl(next, reader.rate).catch(() => {});   // 다음 조각 미리 만들기
    } catch (err) {
      if (my !== session) return;
      reader.state = 'error'; reader.err = err.name === 'NotAllowedError' ? '브라우저가 소리를 막았어요. 버튼을 다시 눌러 주세요.' : err.message;
      renderTts();
    }
  }
  function readScript() {
    if (locked || !script() || !health?.tts) return;
    stopAll();
    reader.chunks = C.chunkText(script()); reader.idx = 0; reader.state = 'loading'; reader.my = session;
    renderTts(); playChunk(session);
  }
  function onMain() {
    if (reader.state === 'loading') return;                           // 중복 클릭 방지
    if (reader.state === 'playing') { audio.pause(); reader.state = 'paused'; renderTts(); return; }
    if (reader.state === 'paused') { audio.play().then(() => { reader.state = 'playing'; renderTts(); }).catch(() => {}); return; }
    readScript();                                                     // idle / error → 처음부터 (최신 대본으로)
  }
  function renderTts() {
    const bar = $('ttsBar'); if (!bar) return;
    const has = !!script(), on = !!health?.tts, s = reader.state;
    const main = $('ttsPlay');
    main.textContent = s === 'loading' ? '⏳ 음성 만드는 중…' : s === 'playing' ? '⏸ 일시정지' : s === 'paused' ? '▶ 이어듣기' : '🔊 선생님 읽어주세요';
    main.disabled = locked || !on || s === 'loading' || (!has && s !== 'playing' && s !== 'paused');
    main.classList.toggle('busy', s === 'loading');
    $('ttsRestart').hidden = !(s === 'playing' || s === 'paused');
    $('ttsRestart').disabled = locked;
    $('ttsRetry').hidden = s !== 'error' || locked;
    bar.querySelectorAll('#ttsRate button').forEach(b => { b.classList.toggle('on', b.dataset.rate === reader.rate); b.disabled = locked || !on; });
    $('ttsMock').hidden = !health?.mock;
    $('ttsStatus').textContent = locked ? '녹화 중에는 들을 수 없어요.'
      : !health ? '' : !on ? (health.offline ? offlineMsg : 'AI 선생님 음성이 아직 설정되지 않았어요.')
      : s === 'error' ? reader.err
      : !has ? '대본을 넣으면 들을 수 있어요.'
      : s === 'loading' && reader.chunks.length > 1 ? `${reader.idx + 1} / ${reader.chunks.length} 부분 준비 중…`
      : '';
  }

  // ---------- 단어 카드 ----------
  const vocab = { state: 'none', words: [], distractors: [], key: '', err: '', seq: 0, ctl: null, card: 0, flipped: false, mode: 'cards', quiz: null, picked: null, mock: false };
  async function makeVocab() {
    const s = script(); if (!s || !health?.vocab) return;
    vocab.ctl?.abort();
    const my = ++vocab.seq, ctl = vocab.ctl = new AbortController();
    vocab.state = 'loading'; vocab.err = ''; renderVocab();
    try {
      const r = await fetch(`${base}/api/vocab`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script: s }), signal: ctl.signal });
      const data = await r.json().catch(() => ({}));
      if (my !== vocab.seq) return;                                   // 더 최근 요청이 있으면 이 결과는 버려요
      if (!r.ok) throw new Error(data.error || `단어를 만들지 못했어요 (${r.status})`);
      Object.assign(vocab, { state: 'ready', words: data.words || [], distractors: data.distractors || [], key: C.scriptKey(s),
        card: 0, flipped: false, mode: 'cards', quiz: null, picked: null, mock: !!data.mock });   // 다시 만들면 퀴즈도 처음부터
    } catch (err) {
      if (my !== vocab.seq || err.name === 'AbortError') return;
      vocab.state = 'error'; vocab.err = err.message;
    }
    renderVocab();
  }
  async function sayWord(word, quiet) {
    if (locked || !health?.tts) return false;
    stopAll(); const my = session;
    try {
      const url = await getAudioUrl(word, 'normal');
      if (my !== session) return false;
      audio.src = url; await audio.play(); return true;
    } catch (err) {
      if (!quiet && my === session) { const h = $('vocabHint'); if (h) h.textContent = err.name === 'NotAllowedError' ? '🔊 버튼을 눌러 들어 보세요.' : err.message; }
      return false;
    }
  }

  const POS_KO = { noun: '명사', verb: '동사', adjective: '형용사', adverb: '부사', preposition: '전치사', pronoun: '대명사', conjunction: '접속사', interjection: '감탄사', phrase: '표현' };
  function renderVocab() {
    const body = $('vocabBody'); if (!body) return;
    const s = script(), stale = vocab.state === 'ready' && vocab.key !== C.scriptKey(s);
    $('vocabCount').textContent = vocab.state === 'ready' && vocab.words.length ? `${vocab.words.length}개` : '';
    const mock = vocab.mock || health?.mock ? '<span class="mock-tag">테스트 모드 · 가짜 AI 응답</span>' : '';
    const pron = (w, extra = '') => `<button class="pron" data-say="${esc(w)}" ${locked || !health?.tts ? 'disabled' : ''} ${extra}>🔊 발음 듣기</button>`;
    let html = '';
    if (!health) html = '<p class="v-msg">AI 서버 확인 중…</p>';
    else if (!health.vocab) html = `<p class="v-msg">${health.offline ? offlineMsg : '단어 만들기가 아직 설정되지 않았어요.'}</p>`;
    else if (vocab.state === 'loading') html = '<p class="v-msg"><span class="spin"></span> 대본에서 중요한 단어를 고르는 중…</p>';
    else if (vocab.state === 'error') html = `<p class="v-msg err">${esc(vocab.err)}</p><button class="v-btn" data-act="make">다시 시도</button>`;
    else if (vocab.state === 'none') html = s ? '<p class="v-msg">대본에서 중요한 단어를 골라 카드로 만들어 드려요.</p><button class="v-btn primary" data-act="make">✨ 단어 카드 만들기</button>'
      : '<p class="v-msg">대본을 넣으면 단어 카드를 만들 수 있어요.</p>';
    else if (!vocab.words.length) html = `<p class="v-msg">이 대본에서는 복습할 단어를 찾지 못했어요.</p>${stale ? '<button class="v-btn" data-act="make">단어 다시 만들기</button>' : ''}`;
    else {
      const top = (stale ? `<div class="v-stale">✏️ 대본이 바뀌었어요. 지금 카드는 <b>이전 대본</b> 기준이에요. <button class="v-btn sm" data-act="make">단어 다시 만들기</button></div>` : '') + mock;
      if (vocab.mode === 'cards') {
        const w = vocab.words[vocab.card];
        html = `${top}
          <div class="fcard ${vocab.flipped ? 'flipped' : ''}" data-act="flip" role="button" tabindex="0" aria-label="카드 뒤집기">
            <div class="fface front"><div class="f-word">${esc(w.word)}</div>${pron(w.word)}<div class="f-tip">카드를 누르면 뜻이 보여요</div></div>
            <div class="fface back"><div class="f-mean">${esc(w.meaning)}</div><div class="f-pos">${esc(POS_KO[w.pos] || w.pos)}</div>
              <div class="f-ex">“${esc(w.sentence)}”</div><div class="f-exko">${esc(w.sentenceKo)}</div></div>
          </div>
          <div class="v-nav"><button class="v-btn" data-act="prev" ${vocab.card === 0 ? 'disabled' : ''}>‹ 이전</button>
            <span class="v-prog">${vocab.card + 1} / ${vocab.words.length}</span>
            <button class="v-btn" data-act="next" ${vocab.card >= vocab.words.length - 1 ? 'disabled' : ''}>다음 ›</button></div>
          <button class="v-btn primary wide" data-act="quiz">🎯 Flash Review 시작</button>`;
      } else if (vocab.mode === 'quiz' && !vocab.quiz.done) {
        const q = vocab.quiz.questions[vocab.quiz.index], ans = vocab.quiz.answers[vocab.quiz.index];
        html = `${mock}<div class="q-head"><span>문제 ${vocab.quiz.index + 1} / ${vocab.quiz.questions.length}</span><button class="v-btn sm" data-act="cards">그만하기</button></div>
          <div class="q-word">${esc(q.word.word)}</div>
          <div style="text-align:center">${pron(q.word.word)}</div><p class="v-hint" id="vocabHint"></p>
          <div class="q-opts">${q.options.map((o, i) => `<button class="q-opt ${ans == null ? '' : i === q.answer ? 'right' : i === ans ? 'wrong' : 'dim'}" data-opt="${i}" ${ans == null ? '' : 'disabled'}>${esc(o)}</button>`).join('')}</div>
          ${ans == null ? '' : `<div class="q-fb ${ans === q.answer ? 'ok' : 'no'}">${ans === q.answer ? '⭕ 정답이에요!' : `❌ 아쉬워요. 정답은 <b>${esc(q.options[q.answer])}</b>`}</div>
            <button class="v-btn primary wide" data-act="qnext">${vocab.quiz.index + 1 < vocab.quiz.questions.length ? '다음 ›' : '결과 보기'}</button>`}`;
      } else if (vocab.mode === 'quiz') {
        const r = C.quizResult(vocab.quiz);
        html = `${mock}<div class="q-done"><div class="q-score">${r.total}개 중 ${r.correct}개 정답!</div>
          ${r.wrong.length ? `<div class="q-wrong"><div>틀린 단어</div><ul>${r.wrong.map(w => `<li><b>${esc(w.word)}</b> — ${esc(w.meaning)}</li>`).join('')}</ul></div>` : '<p>🎉 모두 맞혔어요!</p>'}
          <div class="v-nav">${r.wrong.length ? '<button class="v-btn primary" data-act="retryWrong">틀린 단어 다시 풀기</button>' : ''}
            <button class="v-btn" data-act="quiz">전체 다시 풀기</button><button class="v-btn" data-act="cards">카드로 돌아가기</button></div></div>`;
      }
    }
    body.innerHTML = html;
  }
  // 오답 후보는 항상 '전체 단어 뜻 + 서버가 준 오답'에서 골라요 (틀린 단어만 다시 풀 때도 보기 4개)
  function startQuiz(words) {
    vocab.quiz = C.createQuiz(words, vocab.distractors, Math.random, vocab.words);
    vocab.mode = 'quiz'; vocab.flipped = false; stopAll(); renderVocab(); autoSay();
  }
  function autoSay() {
    const q = vocab.quiz?.questions[vocab.quiz.index];
    if (q && !locked) sayWord(q.word.word).then(ok => { if (!ok && !locked) { const h = $('vocabHint'); if (h && !h.textContent) h.textContent = '🔊 버튼을 눌러 들어 보세요.'; } });
  }

  function onVocabClick(e) {
    const say = e.target.closest('[data-say]');
    if (say) { e.stopPropagation(); sayWord(say.dataset.say); return; }   // 발음 버튼은 카드를 뒤집지 않아요
    const opt = e.target.closest('[data-opt]');
    if (opt) { if (C.answerQuiz(vocab.quiz, +opt.dataset.opt)) renderVocab(); return; }
    const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
    if (act === 'make') makeVocab();
    else if (act === 'flip') { vocab.flipped = !vocab.flipped; e.target.closest('.fcard').classList.toggle('flipped', vocab.flipped); }
    else if (act === 'prev' || act === 'next') { vocab.card = Math.max(0, Math.min(vocab.words.length - 1, vocab.card + (act === 'next' ? 1 : -1))); vocab.flipped = false; stopAll(); renderVocab(); }
    else if (act === 'quiz') startQuiz(vocab.words);
    else if (act === 'retryWrong') startQuiz(C.quizResult(vocab.quiz).wrong);
    else if (act === 'qnext') { if (vocab.quiz.answers[vocab.quiz.index] == null) return; vocab.quiz.index++; stopAll(); renderVocab(); if (!vocab.quiz.done) autoSay(); }
    else if (act === 'cards') { vocab.mode = 'cards'; vocab.quiz = null; stopAll(); renderVocab(); }
  }

  // ---------- 바깥(녹음 창)과 연결 ----------
  let inputT;
  function init() {
    $('ttsPlay').onclick = onMain;
    $('ttsRestart').onclick = readScript;
    $('ttsRetry').onclick = readScript;
    $('ttsRate').onclick = e => { const b = e.target.closest('[data-rate]'); if (!b || locked) return;
      if (reader.rate !== b.dataset.rate) { reader.rate = b.dataset.rate; stopAll(); } };   // 속도를 바꾸면 멈추고, 다음엔 새 속도로
    $('vocabBody').addEventListener('click', onVocabClick);
    $('vocabBody').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('fcard')) { e.preventDefault(); e.target.click(); } });
    // 타이핑할 때는 AI를 부르지 않아요. 버튼 상태와 '대본이 바뀜' 표시만 갱신
    $('scriptInput').addEventListener('input', () => {
      if (reader.state !== 'idle' && reader.state !== 'error') stopAll();   // 읽던 대본이 바뀌면 멈춰요 (다음엔 최신 대본으로)
      clearTimeout(inputT); inputT = setTimeout(() => { renderTts(); if (vocab.mode === 'cards') renderVocab(); }, 250);
    });
  }
  return {
    init,
    open() { checkHealth(true); renderTts(); renderVocab(); },
    // OCR이 끝나면: 최종 대본으로 단어 카드 자동 생성
    async onScriptExtracted() { renderTts(); await checkHealth(); if (health?.vocab && script()) makeVocab(); else renderVocab(); },
    // 녹화 시작/끝: 시작하면 소리를 바로 멈추고 버튼을 잠가요. 끝나도 자동으로 다시 재생하지 않아요
    setLocked(on) { locked = !!on; if (on) stopAll(); renderTts(); renderVocab(); },
    // 녹음 창을 닫을 때: 소리 멈추고 단어·퀴즈 상태 비우기
    reset() { stopAll(); vocab.ctl?.abort(); vocab.seq++; Object.assign(vocab, { state: 'none', words: [], distractors: [], key: '', err: '', card: 0, flipped: false, mode: 'cards', quiz: null, mock: false });
      reader.chunks = []; reader.idx = 0; locked = false; renderTts(); renderVocab(); },
    stopAll,
    _state: () => ({ reader: { ...reader }, vocab: { ...vocab }, locked, health, session, audioSrc: audio.src, paused: audio.paused }),   // 점검용
  };
})();
