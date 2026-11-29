import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateVocab, meaningsOverlap, wordInSentence, mockVocab } from '../lib/vocab.mjs';

const SCRIPT = `Jackie can't find her umbrella.
Jackie and her friends go to the lost and found.

David looks on a desk.
Many books are on the desk.

Steve looks under a chair.
Old shoes are under the chair.`;

const w = (word, meaning_ko, sentence, part_of_speech = 'noun') => ({ word, part_of_speech, meaning_ko, sentence, sentence_ko: '쉬운 해석' });
const D = ['사과', '학교', '달리다', '파란', '행복한', '고양이', '먹다', '창문', '빠르게', '노래하다'];

test('정상 단어는 통과하고 형식이 정리돼요', () => {
  const r = validateVocab(SCRIPT, { words: [w('umbrella', '우산', "Jackie can't find her umbrella."), w('find', '찾다', "Jackie can't find her umbrella.", 'verb')], distractors_ko: D });
  assert.deepEqual(r.words.map(x => x.word), ['umbrella', 'find']);
  assert.equal(r.words[0].sentenceKo, '쉬운 해석');
});

test('대본에 없는 예문은 버려요 (지어낸 문장 금지)', () => {
  const r = validateVocab(SCRIPT, { words: [w('umbrella', '우산', 'I have a red umbrella.'), w('desk', '책상', 'David looks on a desk.')], distractors_ko: D });
  assert.deepEqual(r.words.map(x => x.word), ['desk']);
  assert.equal(r.dropped[0].why, 'sentence-not-in-script');
});

test('중복·관사·고유명사·같은 뜻은 버려요', () => {
  const r = validateVocab(SCRIPT, { words: [
    w('desk', '책상', 'David looks on a desk.'),
    w('Desk', '책상2', 'Many books are on the desk.'),          // 중복
    w('the', '그', 'Many books are on the desk.'),               // 관사
    w('David', '데이비드', 'David looks on a desk.'),             // 고유명사
    w('table', '책상', 'David looks on a desk.'),                // 문장에 없는 단어
    w('look', '보다', 'David looks on a desk.', 'verb'),          // 어형 변화 OK
    w('chair', '의자', 'Steve looks under a chair.'),
    w('seat', '의자', 'Steve looks under a chair.'),              // 뜻 겹침 + 문장에 없음
  ], distractors_ko: D });
  assert.deepEqual(r.words.map(x => x.word), ['desk', 'look', 'chair']);
});

test('10개 넘으면 10개까지만', () => {
  const many = Array.from({ length: 14 }, (_, i) => w('book', `책${i}`, 'Many books are on the desk.'));
  const words = ['umbrella', 'friends', 'desk', 'books', 'shoes', 'chair', 'lost', 'found', 'find', 'old', 'under', 'many'];
  const sent = { umbrella: "Jackie can't find her umbrella.", friends: 'Jackie and her friends go to the lost and found.', desk: 'David looks on a desk.', books: 'Many books are on the desk.',
    shoes: 'Old shoes are under the chair.', chair: 'Steve looks under a chair.', lost: 'Jackie and her friends go to the lost and found.', found: 'Jackie and her friends go to the lost and found.',
    find: "Jackie can't find her umbrella.", old: 'Old shoes are under the chair.', under: 'Steve looks under a chair.', many: 'Many books are on the desk.' };
  const ko = ['우산', '친구', '책상', '책', '신발', '의자', '잃어버린', '찾은', '발견하다', '낡은', '아래에', '많은'];
  const r = validateVocab(SCRIPT, { words: words.map((x, i) => w(x, ko[i], sent[x])), distractors_ko: D });
  assert.equal(r.words.length, 10);
  void many;
});

test('오답 보기는 정답 뜻과 겹치면 빠지고, 모자라면 오류', () => {
  const r = validateVocab(SCRIPT, { words: [w('desk', '책상', 'David looks on a desk.')], distractors_ko: ['책상', '큰 책상', '사과', '학교', '달리다'] });
  assert.deepEqual(r.distractors, ['사과', '학교', '달리다']);
  assert.throws(() => validateVocab(SCRIPT, { words: [w('desk', '책상', 'David looks on a desk.')], distractors_ko: ['책상', '사과'] }), /오답/);
});

test('형식이 틀리면 오류', () => {
  assert.throws(() => validateVocab(SCRIPT, { words: 'x' }), /형식/);
});

test('뜻 겹침 규칙', () => {
  assert.ok(meaningsOverlap('찾다', '찾아보다'));
  assert.ok(meaningsOverlap('행복한', '행복하다'));
  assert.ok(!meaningsOverlap('우산', '우유'));
  assert.ok(!meaningsOverlap('책상', '의자'));
});

test('단어-문장 포함 (어형 변화)', () => {
  assert.ok(wordInSentence('look', 'David looks on a desk.'));
  assert.ok(wordInSentence('shoe', 'Old shoes are under the chair.'));
  assert.ok(!wordInSentence('table', 'David looks on a desk.'));
  assert.ok(wordInSentence('lost and found', 'go to the lost and found.'));
});

test('테스트 모드 결과도 같은 검증을 통과해요', () => {
  const r = mockVocab(SCRIPT);
  assert.ok(r.words.length > 0 && r.words.length <= 10);
  for (const x of r.words) assert.ok(SCRIPT.includes(x.sentence));
});
