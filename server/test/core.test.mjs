import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSsml } from '../lib/tts.mjs';
const C = createRequire(import.meta.url)('../../ai-core.js');

// 항상 같은 결과가 나오는 난수 (테스트용)
const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

test('긴 대본은 900자 이하 조각으로, 내용은 그대로', () => {
  const para = 'The little frog jumps into the pond. '.repeat(40).trim();
  const text = `${para}\n\nShort paragraph.\n\n${para}`;
  const chunks = C.chunkText(text);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok(c.length <= C.MAX_CHUNK, c.length);
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
  assert.deepEqual(C.chunkText('Hi.\n\nBye.'), ['Hi.\n\nBye.']);
  assert.deepEqual(C.chunkText('   '), []);
});

test('대본 비교 열쇠는 띄어쓰기만 다르면 같고, 글이 바뀌면 달라요', () => {
  assert.equal(C.scriptKey('A  cat.\n'), C.scriptKey('A cat.'));
  assert.notEqual(C.scriptKey('A cat.'), C.scriptKey('A dog.'));
});

const WORDS = [
  { word: 'umbrella', meaning: '우산' }, { word: 'find', meaning: '찾다' }, { word: 'desk', meaning: '책상' },
];
const DIS = ['사과', '학교', '달리다', '파란', '찾아보다'];

test('문제마다 보기 4개, 정답은 하나, 겹치는 오답 없음', () => {
  for (let s = 1; s < 50; s++) {
    for (const w of WORDS) {
      const q = C.buildQuestion(w, WORDS, DIS, seeded(s));
      assert.equal(q.options.length, 4);
      assert.equal(q.options.filter(o => o === w.meaning).length, 1);
      assert.equal(q.options[q.answer], w.meaning);
      assert.equal(new Set(q.options).size, 4);
      if (w.word === 'find') assert.ok(!q.options.includes('찾아보다'));   // 정답과 뜻이 겹치는 오답 제외
    }
  }
});

test('보기를 4개 못 만들면 문제를 내지 않아요', () => {
  assert.equal(C.buildQuestion(WORDS[0], [WORDS[0]], ['사과']), null);
});

test('채점: 한 문제에 한 번만, 결과·틀린 단어', () => {
  const quiz = C.createQuiz(WORDS, DIS, seeded(7));
  assert.equal(quiz.questions.length, 3);
  const q0 = quiz.questions[0];
  const wrongChoice = (q0.answer + 1) % 4;
  assert.deepEqual(C.answerQuiz(quiz, wrongChoice), { correct: false, answer: q0.answer });
  assert.equal(C.answerQuiz(quiz, q0.answer), null);          // 다시 눌러도 점수 안 바뀜
  quiz.index++;
  C.answerQuiz(quiz, quiz.questions[1].answer); quiz.index++;
  C.answerQuiz(quiz, quiz.questions[2].answer); quiz.index++;
  assert.ok(quiz.done);
  const r = C.quizResult(quiz);
  assert.equal(r.total, 3); assert.equal(r.correct, 2);
  assert.deepEqual(r.wrong.map(w => w.word), [q0.word.word]);
});

test('틀린 단어만 다시 풀 때도 전체 단어에서 오답을 빌려 와요', () => {
  const quiz = C.createQuiz([WORDS[0]], ['사과', '학교'], seeded(3), WORDS);
  assert.equal(quiz.questions.length, 1);
  assert.equal(quiz.questions[0].options.length, 4);
});

test('SSML: 특수문자 이스케이프, 문단은 길게 쉬기, 속도', () => {
  const x = buildSsml('Tom & Jerry <3\nNext line.\n\nNew para.', 'en-US-JennyNeural', 'slow');
  assert.ok(x.includes('Tom &amp; Jerry &lt;3'));
  assert.ok(x.includes('<break time="350ms"/>') && x.includes('<break time="700ms"/>'));
  assert.ok(x.includes('rate="-25%"') && x.includes('name="en-US-JennyNeural"'));
});
