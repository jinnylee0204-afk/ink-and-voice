// AI 선생님 음성 (Azure Speech, 신경망 TTS)
// - 한 번에 보내는 글자 수를 제한해요 (긴 대본은 브라우저가 문단 단위로 나눠서 차례로 요청해요)
// - 같은 글·음성·속도는 서버 메모리에 잠깐 보관해서 다시 부르지 않아요
export const MAX_TTS_CHARS = 1500;
export const RATES = { slow: '-25%', normal: '-8%' };          // 어린이용: '보통'도 살짝 느리게
export const VOICE_RE = /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural$/;

const xml = s => s.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

// 줄바꿈은 짧게, 빈 줄(문단)은 조금 길게 쉬어요
export function buildSsml(text, voice, rate) {
  const body = text.trim().split(/\n\s*\n/).map(p => p.split('\n').map(l => xml(l.trim())).filter(Boolean).join('<break time="350ms"/>'))
    .filter(Boolean).join('<break time="700ms"/>');
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><voice name="${voice}"><prosody rate="${RATES[rate]}">${body}</prosody></voice></speak>`;
}

export async function synthesizeAzure(text, { voice, rate, key = process.env.AZURE_SPEECH_KEY, region = process.env.AZURE_SPEECH_REGION, signal }) {
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST', signal,
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'ink-and-voice',
    },
    body: buildSsml(text, voice, rate),
  });
  if (!res.ok) {
    const err = new Error(res.status === 401 ? 'Azure Speech 키가 올바르지 않아요.' : res.status === 429 ? '음성 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.' : `Azure Speech 오류 (${res.status})`);
    err.status = res.status === 429 ? 429 : 502; throw err;
  }
  return { audio: Buffer.from(await res.arrayBuffer()), type: 'audio/mpeg' };
}

// 테스트 모드: 글 길이에 비례한 짧은 '삐' 소리 (WAV). 진짜 음성이 아니에요.
export function mockTone(text) {
  const rate = 16000, secs = Math.min(6, 0.4 + text.length * 0.02), n = Math.floor(rate * secs);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 6000 * Math.min(1, (n - i) / 800, i / 800)), 44 + i * 2);
  return { audio: buf, type: 'audio/wav' };
}

// 작은 메모리 캐시 (최근 것부터 남겨요)
export class LruCache {
  constructor(max = 200) { this.max = max; this.map = new Map(); }
  get(k) { const v = this.map.get(k); if (v) { this.map.delete(k); this.map.set(k, v); } return v; }
  set(k, v) { this.map.delete(k); this.map.set(k, v); while (this.map.size > this.max) this.map.delete(this.map.keys().next().value); }
}
