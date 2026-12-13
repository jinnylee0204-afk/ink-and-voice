import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const R = createRequire(import.meta.url)('../../recording.js');
let ffmpeg = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpeg = false; }

test('실제 컨테이너·코덱 검사: AAC/Opus, 무음 트랙, 잘못된 확장자 구분', { skip: !ffmpeg }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'iv-formats-'));
  try {
    // 카톡용 MP4는 moov가 앞에 있어야(fast-start) 공유 가능으로 봐요 → 샘플 MP4도 fast-start로 만들어요
    const generate = (name, audio, faststart = name.endsWith('mp4')) => {
      const target = path.join(dir, name);
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=10',
        ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'] : []), '-t', '0.3',
        '-c:v', name.endsWith('webm') ? 'libvpx' : 'libx264', ...(audio ? ['-c:a', audio] : ['-an']),
        ...(faststart ? ['-movflags', '+faststart'] : []), '-y', target]);
      return new Blob([readFileSync(target)], { type: 'video/mp4' });
    };
    const aac = await R.inspect(generate('aac.mp4', 'aac'));
    assert.equal(aac.shareable, true); assert.equal(aac.hasAudio, true);
    const notFlat = await R.inspect(generate('aac-moov-last.mp4', 'aac', false));
    assert.equal(notFlat.hasAudio, true); assert.equal(notFlat.shareable, false);
    const opus = await R.inspect(generate('opus.mp4', 'libopus'));
    assert.equal(opus.container, 'mp4'); assert.equal(opus.hasAudio, true); assert.equal(opus.shareable, false);
    assert.equal(opus.tracks.find(t => t.kind === 'audio').codec, 'Opus');
    const videoOnly = await R.inspect(generate('video.mp4', null));
    assert.equal(videoOnly.hasAudio, false); assert.equal(videoOnly.shareable, false);
    const mislabeled = generate('original.webm', 'libopus');
    const normalized = await R.normalize(mislabeled);
    assert.equal(normalized.info.container, 'webm'); assert.equal(normalized.blob.type, 'video/webm');
    assert.equal(normalized.info.shareable, false);
    assert.deepEqual(await normalized.blob.arrayBuffer(), await mislabeled.arrayBuffer());
    assert.equal(R.filename('lesson.mp4', normalized.info), 'lesson.webm');
    assert.equal((await R.inspect(mislabeled.slice(0, 10))).shareable, false);
    assert.equal((await R.inspect(new Blob([]))).container, 'unknown');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('녹화 후보는 실제 지원 여부와 start 실패를 확인하고 대체 형식으로 진행', async () => {
  const old = globalThis.MediaRecorder, attempts = [];
  class Recorder {
    static isTypeSupported(type) { return !type.includes('424028'); }
    constructor(stream, options) { this.mimeType = options.mimeType || 'video/webm'; this.state = 'inactive'; attempts.push(this.mimeType); }
    start() { if (this.mimeType.includes('avc1,')) throw new Error('encoder unavailable'); this.state = 'recording'; }
    stop() { this.state = 'inactive'; queueMicrotask(() => { this.ondataavailable({ data: new Blob(['final bytes']) }); this.onstop(); }); }
  }
  globalThis.MediaRecorder = Recorder;
  const makeTrack = () => Object.assign(new EventTarget(), { readyState: 'live', enabled: true, muted: false, stop() { this.readyState = 'ended'; } });
  const video = makeTrack(), audio = makeTrack(), source = { getTracks: () => [video, audio], getVideoTracks: () => [video], getAudioTracks: () => [audio] };
  try {
    const capture = new R.Capture(source); capture.start();
    assert.deepEqual(attempts, ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4']);
    const first = capture.stop(), again = capture.stop(); assert.equal(first, again);
    assert.equal(await (await first).text(), 'final bytes');
    assert.equal(video.readyState, 'ended'); assert.equal(audio.readyState, 'live'); // owner releases camera/microphone after final chunk
    assert.throws(() => new R.Capture({ getAudioTracks: () => [] }).start(), { code: 'NO_AUDIO' });
    audio.muted = true; assert.throws(() => new R.Capture(source).start(), { code: 'NO_AUDIO' });
  } finally { globalThis.MediaRecorder = old; }
});

test('화면 오류·진단 로그에 원본 에러의 개인정보나 토큰을 넣지 않음', () => {
  const secret = 'private-script-token-student-data';
  assert.ok(!R.message({ message: secret }).includes(secret));
  assert.match(R.message({ status: 401, message: secret }), /로그인/);
  assert.match(R.message({ code: 'NO_AUDIO' }), /마이크/);
  assert.match(R.message({ status: 413 }), /용량/);
  const lines = [], old = console.warn; console.warn = (...args) => lines.push(args);
  try { R.log('save'); R.log(secret); } finally { console.warn = old; }
  assert.deepEqual(lines, [['[recording:save] failed']]);
});
