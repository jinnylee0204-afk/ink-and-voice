// Ink & Voice AI 서버
//   POST /api/tts    { text, rate: 'slow'|'normal', voice? }  → 음성 파일 (mp3)
//   POST /api/vocab  { script }                               → { words, distractors }
//   GET  /api/health                                          → 어떤 기능이 준비됐는지
// 그리고 프로젝트 폴더의 웹페이지도 같이 보여줘요 (http://localhost:8787/login.html)
//
// API 키는 이 서버의 환경변수(.env)에만 있고, 브라우저로는 절대 보내지 않아요.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { generateVocab, mockVocab, MAX_SCRIPT_CHARS } from './lib/vocab.mjs';
import { synthesizeAzure, mockTone, LruCache, MAX_TTS_CHARS, RATES, VOICE_RE } from './lib/tts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 8787;
const MOCK = process.env.MOCK_AI === '1';
const DEFAULT_VOICE = process.env.AZURE_TTS_VOICE || 'en-US-JennyNeural';
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const ready = () => ({
  tts: MOCK || !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
  vocab: MOCK || !!process.env.ANTHROPIC_API_KEY,
});

// ---------- 남용 막기: 주소(IP)별 1분당 요청 수 ----------
const hits = new Map();
function limited(ip, kind, max) {
  const now = Date.now(), k = `${kind}:${ip}`, h = (hits.get(k) || []).filter(t => now - t < 60_000);
  h.push(now); hits.set(k, h);
  return h.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (!h.some(t => now - t < 60_000)) hits.delete(k); }, 60_000).unref();

const ttsCache = new LruCache(300), vocabCache = new LruCache(100);
const sha = s => createHash('sha256').update(s).digest('hex');

function cors(req, res) {
  const o = req.headers.origin;
  if (!o) return true;
  const ok = ORIGINS.includes(o) || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o);
  if (ok) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  return ok;
}
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
async function readJson(req, limit = 64 * 1024) {
  let size = 0; const parts = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('요청이 너무 커요.'), { status: 413 }); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('JSON 형식이 아니에요.'), { status: 400 }); }
}

async function handleTts(req, res, ip) {
  if (!ready().tts) return json(res, 503, { error: 'AI 선생님 음성이 아직 설정되지 않았어요. (서버에 AZURE_SPEECH_KEY 필요)' });
  if (limited(ip, 'tts', 60)) return json(res, 429, { error: '음성 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.' });
  const { text, rate = 'normal', voice } = await readJson(req);
  const t = String(text || '').trim(), v = voice || DEFAULT_VOICE;
  if (!t) return json(res, 400, { error: '읽을 글이 없어요.' });
  if (t.length > MAX_TTS_CHARS) return json(res, 413, { error: `한 번에 ${MAX_TTS_CHARS}자까지만 읽을 수 있어요.` });
  if (!RATES[rate]) return json(res, 400, { error: '속도는 slow 또는 normal 이에요.' });
  if (!VOICE_RE.test(v)) return json(res, 400, { error: '음성 이름이 올바르지 않아요. (예: en-US-JennyNeural)' });
  const key = sha(`${MOCK ? 'mock' : 'azure'}|${v}|${rate}|${t}`);
  let out = ttsCache.get(key);
  if (!out) { out = MOCK ? mockTone(t) : await synthesizeAzure(t, { voice: v, rate }); ttsCache.set(key, out); }
  res.writeHead(200, { 'Content-Type': out.type, 'Cache-Control': 'private, max-age=86400', 'X-Mock': MOCK ? '1' : '0', 'X-Voice': v });
  res.end(out.audio);
}

async function handleVocab(req, res, ip) {
  if (!ready().vocab) return json(res, 503, { error: '단어 만들기가 아직 설정되지 않았어요. (서버에 ANTHROPIC_API_KEY 필요)' });
  if (limited(ip, 'vocab', 10)) return json(res, 429, { error: '단어 요청이 너무 많아요. 1분 뒤 다시 시도해 주세요.' });
  const { script } = await readJson(req);
  const s = String(script || '').trim();
  if (!/[A-Za-z]{2}/.test(s)) return json(res, 400, { error: '영어 대본이 비어 있어요.' });
  if (s.length > MAX_SCRIPT_CHARS) return json(res, 413, { error: `대본이 너무 길어요. ${MAX_SCRIPT_CHARS}자까지 가능해요.` });
  const key = sha(`${MOCK ? 'mock' : 'claude'}|${s}`);
  let out = vocabCache.get(key);
  if (!out) {
    out = MOCK ? mockVocab(s) : await generateVocab(s);
    if (out.dropped?.length) console.log('[vocab] 버린 단어:', out.dropped);
    vocabCache.set(key, out);
  }
  json(res, 200, { words: out.words, distractors: out.distractors, mock: MOCK, model: out.model });
}

// ---------- 정적 파일 (웹페이지) ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };
async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname); if (p === '/') p = '/login.html';
  const file = path.resolve(ROOT, '.' + p), ext = path.extname(file);
  if (!file.startsWith(ROOT + path.sep) || file.includes(`${path.sep}server${path.sep}`) || path.basename(file).startsWith('.') || !TYPES[ext]) {
    res.writeHead(404); return res.end('Not found');
  }
  try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': TYPES[ext], 'Cache-Control': 'no-cache' }); res.end(data); }
  catch { res.writeHead(404); res.end('Not found'); }
}

const server = http.createServer(async (req, res) => {
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
  try {
    if (!req.url.startsWith('/api/')) return await serveStatic(req, res);
    if (!cors(req, res)) return json(res, 403, { error: '허용되지 않은 사이트에서 온 요청이에요.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Expose-Headers': 'X-Mock, X-Voice', 'Access-Control-Max-Age': '86400' });
      return res.end();
    }
    res.setHeader('Access-Control-Expose-Headers', 'X-Mock, X-Voice');
    if (req.method === 'GET' && req.url === '/api/health') return json(res, 200, { ...ready(), mock: MOCK, voice: DEFAULT_VOICE });
    if (req.method === 'POST' && req.url === '/api/tts') return await handleTts(req, res, ip);
    if (req.method === 'POST' && req.url === '/api/vocab') return await handleVocab(req, res, ip);
    json(res, 404, { error: '없는 주소예요.' });
  } catch (err) {
    // Claude API 오류는 종류별로 (재시도 가능한지 브라우저가 알 수 있게)
    let status = err.status || 500, msg = err.message;
    if (err instanceof Anthropic.AuthenticationError) { status = 502; msg = 'Claude API 키가 올바르지 않아요.'; }
    else if (err instanceof Anthropic.RateLimitError) { status = 429; msg = 'AI 요청이 몰려 있어요. 잠시 뒤 다시 시도해 주세요.'; }
    else if (err instanceof Anthropic.APIError) { status = 502; msg = `Claude API 오류 (${err.status ?? '연결'})`; }
    if (status >= 500) console.error('[error]', err);
    if (!res.headersSent) json(res, status, { error: msg || '서버 오류가 났어요.' });
    else res.end();
  }
});

server.listen(PORT, () => {
  const r = ready();
  console.log(`Ink & Voice AI 서버: http://localhost:${PORT}/login.html`);
  console.log(MOCK ? '⚠ 테스트 모드(MOCK_AI=1): 진짜 AI 대신 가짜 응답을 보내요.'
    : `AI 선생님 음성: ${r.tts ? '준비됨 (' + DEFAULT_VOICE + ')' : '설정 필요 (AZURE_SPEECH_KEY, AZURE_SPEECH_REGION)'} / 단어 카드: ${r.vocab ? '준비됨' : '설정 필요 (ANTHROPIC_API_KEY)'}`);
});
