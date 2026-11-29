// 대본에서 중요한 단어 고르기 (Claude API) + 결과 검증
// - Claude에게는 JSON 스키마(structured outputs)로 받아요
// - 그래도 서버에서 한 번 더 검사해요: 단어 중복, 학습 가치 낮은 단어, 원문에 없는 예문, 퀴즈 보기 겹침
import Anthropic from '@anthropic-ai/sdk';

export const MAX_WORDS = 10;
export const MAX_SCRIPT_CHARS = 6000;
const POS = ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'pronoun', 'conjunction', 'interjection', 'phrase'];

// 학습 가치가 낮은 단어 (관사·대명사·be동사·아주 기본 기능어)
const STOP = new Set(`a an the i me my mine you your yours he him his she her hers it its we us our ours they them their theirs
this that these those is am are was were be been being do does did have has had will would shall should can could may might must
and or but so if then than to of in on at by for with from as into onto up down out off over under not no yes oh ok okay
there here what who whom whose which when where why how all some any each every very just also too`.split(/\s+/));

export const SCHEMA = {
  type: 'object',
  properties: {
    words: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string', description: 'Dictionary (base) form of the English word as it is studied, lowercase unless it must be capitalized.' },
          part_of_speech: { type: 'string', enum: POS },
          meaning_ko: { type: 'string', description: 'Short, easy Korean meaning that matches how the word is used in THIS script. 2-12 Korean characters.' },
          sentence: { type: 'string', description: 'The exact sentence from the script where the word appears, copied character for character.' },
          sentence_ko: { type: 'string', description: 'Easy Korean translation of that sentence for an elementary student.' },
        },
        required: ['word', 'part_of_speech', 'meaning_ko', 'sentence', 'sentence_ko'],
        additionalProperties: false,
      },
    },
    distractors_ko: {
      type: 'array',
      description: '10 short Korean meanings of OTHER common elementary English words (not in the list above). Each must clearly differ in meaning from every meaning_ko above, and from each other.',
      items: { type: 'string' },
    },
  },
  required: ['words', 'distractors_ko'],
  additionalProperties: false,
};

const SYSTEM = `You help Korean elementary school students (ages 7-12) learn English from a short reading script.
Pick the words that are most useful to study AND most important for understanding this script.
Rules:
- At most ${MAX_WORDS} words. If the script has fewer good words, return fewer. Never pad the list.
- Skip articles, pronouns, be-verbs, and other function words, and skip names of people or places unless the name itself is a useful common word.
- No duplicates: one entry per word, even if it appears in several forms (look/looks/looked → "look").
- "sentence" must be copied exactly from the script (one sentence or line that contains the word). Never write a new sentence.
- "meaning_ko" must fit how the word is used in this script, in simple Korean a child understands. Give each word a different meaning_ko.
- "distractors_ko": 10 Korean meanings of other simple English words, used as wrong choices in a quiz. None may mean the same as, or overlap with, any meaning_ko.`;

// ---------- 검증 ----------
const norm = s => String(s || '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const lowerNorm = s => norm(s).toLowerCase();
const koKey = s => String(s || '').replace(/[\s.,·!?~()\[\]"'“”‘’\-]/g, '');   // 한국어 뜻 비교용

// 두 한국어 뜻이 겹치나? 같거나, 끝말(-다/-하다/-한/-의…)을 뗀 줄기가 서로를 포함하면 겹친다고 봐요 (찾다 / 찾아보다)
const koStem = s => koKey(s).replace(/(하다|하는|하게|한|히|다|의|는|은|게)$/, '');
export function meaningsOverlap(a, b) {
  const x = koKey(a), y = koKey(b);
  if (!x || !y) return true;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const sx = koStem(a), sy = koStem(b);
  return !!sx && !!sy && (sx.includes(sy) || sy.includes(sx));
}

// 단어가 문장 안에 (어형 변화 포함) 들어 있나: look → looks, looked / happy → happily 는 아님
export function wordInSentence(word, sentence) {
  const w = lowerNorm(word), toks = lowerNorm(sentence).split(/[^a-z']+/).filter(Boolean);
  if (!w) return false;
  if (w.includes(' ')) return lowerNorm(sentence).includes(w);
  const stem = w.length > 4 ? w.replace(/(e|y)$/, '') : w;
  return toks.some(t => t === w || t.replace(/'s$/, '') === w || (t.startsWith(stem) && t.length - stem.length <= 3));
}

// 고유명사 판단
function isProperNoun(word, script) {
  const re = new RegExp(`(^|[^A-Za-z])(${word.replace(/[^A-Za-z]/g, '')})(?=[^A-Za-z]|$)`, 'gi');
  let m, mid = 0, lower = 0;
  while ((m = re.exec(script))) {
    const before = script.slice(0, m.index + m[1].length).trimEnd();
    const sentenceStart = !before || /[.!?"“\n]$/.test(before);
    if (/^[a-z]/.test(m[2])) lower++; else if (!sentenceStart) mid++;
  }
  // 소문자로는 한 번도 안 나오고, 문장 중간에 대문자로 나오거나 AI가 대문자로 적었으면 고유명사 (David, Jackie)
  return lower === 0 && (mid > 0 || /^[A-Z]/.test(word));
}

// Claude 응답 → 검증된 단어 목록. 버린 이유도 같이 돌려줘요 (로그용)
export function validateVocab(script, raw) {
  const dropped = [];
  if (!raw || !Array.isArray(raw.words) || !Array.isArray(raw.distractors_ko)) throw new Error('AI 응답 형식이 올바르지 않아요.');
  const scriptN = lowerNorm(script), seen = new Set(), words = [];
  for (const w of raw.words) {
    const word = norm(w?.word), key = word.toLowerCase();
    const why = !word ? 'empty'
      : !/^[A-Za-z][A-Za-z' -]*$/.test(word) ? 'not-english'
      : STOP.has(key) ? 'stopword'
      : seen.has(key) ? 'duplicate'
      : !POS.includes(w.part_of_speech) ? 'bad-pos'
      : !norm(w.meaning_ko) || !/[가-힣]/.test(w.meaning_ko) ? 'no-korean-meaning'
      : !norm(w.sentence_ko) || !/[가-힣]/.test(w.sentence_ko) ? 'no-korean-sentence'
      : !scriptN.includes(lowerNorm(w.sentence)) ? 'sentence-not-in-script'
      : !wordInSentence(word, w.sentence) ? 'word-not-in-sentence'
      : isProperNoun(word, script) ? 'proper-noun'
      : words.some(x => meaningsOverlap(x.meaning, w.meaning_ko)) ? 'same-meaning'
      : null;
    if (why) { dropped.push({ word, why }); continue; }
    seen.add(key);
    words.push({ word, pos: w.part_of_speech, meaning: norm(w.meaning_ko), sentence: norm(w.sentence), sentenceKo: norm(w.sentence_ko) });
    if (words.length >= MAX_WORDS) break;
  }
  // 오답 보기: 정답 뜻들과 겹치지 않고 서로도 겹치지 않는 것만
  const distractors = [];
  for (const d of raw.distractors_ko) {
    const t = norm(d);
    if (!t || !/[가-힣]/.test(t)) continue;
    if (words.some(w => meaningsOverlap(w.meaning, t)) || distractors.some(x => meaningsOverlap(x, t))) continue;
    distractors.push(t);
  }
  // 퀴즈 보기 4개(정답 1 + 오답 3)를 모든 문제에 만들 수 있어야 해요
  const pool = words.length - 1 + distractors.length;
  if (words.length && pool < 3) throw new Error('퀴즈 보기를 만들 만큼 오답이 모자라요. 다시 시도해 주세요.');
  return { words, distractors, dropped };
}

// ---------- Claude 호출 ----------
let client;
export async function generateVocab(script, { model = process.env.CLAUDE_MODEL || 'claude-opus-5-5', signal } = {}) {
  client ??= new Anthropic();   // ANTHROPIC_API_KEY 환경변수를 읽어요
  const response = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    // 안전 분류기가 요청을 거절하면 서버에서 다른 모델로 자동 재시도 (Opus 5.5 권장 설정)
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: `Script:\n"""\n${script}\n"""` }],
  }, { signal });
  if (response.stop_reason === 'refusal') throw new Error('AI가 이 대본으로는 단어를 만들 수 없다고 했어요.');
  if (response.stop_reason === 'max_tokens') throw new Error('AI 응답이 너무 길어서 잘렸어요. 다시 시도해 주세요.');
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('AI 응답(JSON)을 읽지 못했어요.'); }
  return { ...validateVocab(script, raw), model: response.model };
}

// ---------- 테스트 모드 (MOCK_AI=1): 진짜 AI 없이 형식만 같은 가짜 결과 ----------
export function mockVocab(script) {
  const sentences = script.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
  const seen = new Set(), words = [];
  for (const s of sentences) for (const t of s.split(/[^A-Za-z']+/)) {
    const k = t.toLowerCase();
    if (k.length < 4 || STOP.has(k) || seen.has(k) || /^[A-Z]/.test(t) || words.length >= 6) continue;
    seen.add(k);
    words.push({ word: k, part_of_speech: 'noun', meaning_ko: `가짜뜻${words.length + 1}`, sentence: s, sentence_ko: '(테스트 모드) 가짜 해석이에요.' });
  }
  const raw = { words, distractors_ko: ['사과', '학교', '달리다', '파란', '행복한', '고양이', '먹다', '창문', '빠르게', '노래하다'] };
  return { ...validateVocab(script, raw), model: 'mock' };
}
