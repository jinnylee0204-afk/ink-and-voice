// 녹화 파일의 실제 바이트를 검사합니다. 확장자 변경은 변환이 아닙니다.
const Recording = (() => {
  const MIME_TYPES = [
    'video/mp4;codecs=avc1.424028,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm',
  ];
  const MAX_BYTES = 48 * 1024 * 1024;
  const fault = code => Object.assign(new Error(code), { code });
  const text = (bytes, a, b) => String.fromCharCode(...bytes.subarray(a, b));
  function boxes(bytes, from = 0, end = bytes.length) {
    const result = [], v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let p = from; p + 8 <= end;) {
      let size = v.getUint32(p), header = 8;
      if (size === 1) { if (p + 16 > end) break; size = Number(v.getBigUint64(p + 8)); header = 16; }
      if (size === 0) size = end - p;
      if (size < header || p + size > end || !Number.isSafeInteger(size)) break;
      result.push({ type: text(bytes, p + 4, p + 8), start: p, data: p + header, end: p + size });
      p += size;
    }
    return result;
  }
  // ES_Descriptor -> DecoderConfigDescriptor: 0x40 is MPEG-4 Audio, ASC type 2 is AAC-LC.
  function isAAC(bytes, esds) {
    let p = esds.data + 4;
    const descriptor = () => {
      const tag = bytes[p++]; let size = 0, n = 0, b;
      do { if (p >= esds.end || n++ === 4) return null; b = bytes[p++]; size = size * 128 + (b & 127); } while (b & 128);
      return p + size <= esds.end ? { tag, end: p + size } : null;
    };
    let d = descriptor(); if (!d || d.tag !== 3) return false;
    p += 2; const flags = bytes[p++];
    if (flags & 128) p += 2;
    if (flags & 64) p += 1 + bytes[p];
    if (flags & 32) p += 2;
    d = descriptor(); if (!d || d.tag !== 4 || bytes[p] !== 0x40) return false;
    p += 13; d = descriptor();
    return !!d && d.tag === 5 && (bytes[p] >> 3) === 2;
  }
  function mp4Tracks(bytes) {
    const tracks = [];
    const child = (box, type) => box && boxes(bytes, box.data, box.end).find(b => b.type === type);
    const moov = boxes(bytes).find(b => b.type === 'moov');
    if (!moov) return tracks;
    for (const trak of boxes(bytes, moov.data, moov.end).filter(b => b.type === 'trak')) {
      const mdia = child(trak, 'mdia'), hdlr = child(mdia, 'hdlr');
      const stsd = child(child(child(mdia, 'minf'), 'stbl'), 'stsd');
      if (!hdlr || !stsd) continue;
      const kind = text(bytes, hdlr.data + 8, hdlr.data + 12);
      for (const entry of boxes(bytes, stsd.data + 8, stsd.end)) {
        let codec = entry.type;
        if (codec === 'mp4a') {
          const esds = boxes(bytes, entry.data + 28, entry.end).find(b => b.type === 'esds');
          codec = esds && isAAC(bytes, esds) ? 'aac' : 'mp4a-unknown';
        }
        tracks.push({ kind: kind === 'soun' ? 'audio' : kind === 'vide' ? 'video' : 'other', codec });
      }
    }
    return tracks;
  }
  function webmTracks(bytes) {
    const vint = (p, id = false) => {
      const first = bytes[p]; if (!first) return null;
      let n = 1, mask = 128; while (!(first & mask)) { n++; mask >>= 1; }
      if (n > 8 || p + n > bytes.length) return null;
      let value = id ? first : first & (mask - 1);
      let unknown = !id && value === mask - 1;
      for (let i = 1; i < n; i++) { value = value * 256 + bytes[p + i]; unknown = unknown && bytes[p + i] === 255; }
      return { n, value, unknown };
    };
    function elements(start, end) {
      const out = [];
      for (let p = start; p < end;) {
        const id = vint(p, true); if (!id) break;
        const size = vint(p + id.n); if (!size) break;
        const data = p + id.n + size.n, stop = size.unknown ? end : data + size.value;
        out.push({ id: id.value, data, end: Math.min(stop, end) });
        if (stop <= p) break; p = stop;
      }
      return out;
    }
    const seg = elements(0, bytes.length).find(e => e.id === 0x18538067);
    const trackBox = seg && elements(seg.data, seg.end).find(e => e.id === 0x1654ae6b);
    if (!trackBox) return [];
    return elements(trackBox.data, trackBox.end).filter(e => e.id === 0xae).map(entry => {
      const fields = elements(entry.data, entry.end), type = fields.find(e => e.id === 0x83), codec = fields.find(e => e.id === 0x86);
      return { kind: type && bytes[type.data] === 2 ? 'audio' : type && bytes[type.data] === 1 ? 'video' : 'other', codec: codec ? text(bytes, codec.data, codec.end) : 'unknown' };
    });
  }
  async function inspect(blob) {
    const head = new Uint8Array(await blob.slice(0, 1024 * 1024).arrayBuffer());
    let container = 'unknown', tracks = [];
    let flat = false;
    if (head.length >= 12 && text(head, 4, 8) === 'ftyp') {
      container = 'mp4';
      // 맨 위 상자들의 머리만 훑어요 (큰 영상 데이터는 건너뛰어요). 목차(moov)가 영상 데이터(mdat)보다 앞에 있고
      // 조각(moof)이 없는 일반 MP4여야 휴대폰·카톡·윈도우 어디서나 바로 재생돼요.
      const seen = [];
      for (let p = 0; p + 8 <= blob.size;) {
        const h = new Uint8Array(await blob.slice(p, p + 16).arrayBuffer());
        const v = new DataView(h.buffer); let size = v.getUint32(0);
        if (size === 1) { if (h.length < 16) break; size = Number(v.getBigUint64(8)); }
        if (size === 0) size = blob.size - p;
        if (size < 8 || p + size > blob.size || !Number.isSafeInteger(size)) break;
        const type = text(h, 4, 8); seen.push(type);
        if (type === 'moov' && !tracks.length && size <= 8 * 1024 * 1024) tracks = mp4Tracks(new Uint8Array(await blob.slice(p, p + size).arrayBuffer()));
        if (type === 'moof') break;
        p += size;
      }
      const moov = seen.indexOf('moov'), mdat = seen.indexOf('mdat');
      flat = moov >= 0 && mdat > moov && !seen.includes('moof');
    } else if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
      container = 'webm'; tracks = webmTracks(head);
    }
    const videos = tracks.filter(t => t.kind === 'video'), audios = tracks.filter(t => t.kind === 'audio');
    return { container, mime: container === 'unknown' ? 'application/octet-stream' : `video/${container}`,
      extension: container === 'unknown' ? 'bin' : container, tracks,
      hasAudio: tracks.length ? audios.length > 0 : null,
      shareable: container === 'mp4' && flat && videos.length > 0 && audios.length > 0 &&
        videos.every(t => ['avc1', 'avc3'].includes(t.codec)) && audios.every(t => t.codec === 'aac') };
  }
  async function normalize(blob) {
    const info = await inspect(blob);
    return { info, blob: blob.slice(0, blob.size, info.mime) }; // bytes stay identical; MIME follows actual container
  }
  // 어디서나 재생되는 영상(카톡·아이폰·안드로이드·윈도우): 어떤 원본이든 휴대폰·카톡이 확실히 여는 일반 MP4(H.264 영상 + AAC 소리, 앞쪽에 목차)로 만들어요.
  // 이미 H.264/AAC면 다시 압축하지 않고 포장만 바꿔서 몇 초면 끝나요. 예전 Opus/VP9 영상은 이 컴퓨터에서 변환해요(서버로 보내지 않아요).
  const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/';
  let ffmpegReady = null;
  async function blobURL(url, type) {
    const res = await fetch(url); if (!res.ok) throw fault('CONVERT_LOAD');
    return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
  }
  function loadFFmpeg() {
    return ffmpegReady ??= (async () => {
      const { FFmpeg } = await import(new URL('vendor/ffmpeg/index.js', document.baseURI).href);
      const ff = new FFmpeg();
      await ff.load({ coreURL: await blobURL(CORE + 'ffmpeg-core.js', 'text/javascript'), wasmURL: await blobURL(CORE + 'ffmpeg-core.wasm', 'application/wasm') });
      return ff;
    })().catch(error => { ffmpegReady = null; throw error.code ? error : fault('CONVERT_LOAD'); });
  }
  let converting = Promise.resolve();
  function toShare(blob, info, onStatus = () => {}) {
    const job = converting.then(async () => {
      if (info.hasAudio === false) throw fault('NO_AUDIO_TRACK');
      onStatus('영상 정리 준비 중… (처음 한 번은 1분 정도 걸려요)');
      const ff = await loadFFmpeg();
      const v = info.tracks.find(t => t.kind === 'video'), a = info.tracks.find(t => t.kind === 'audio');
      const copyV = !!v && ['avc1', 'avc3'].includes(v.codec), copyA = !!a && a.codec === 'aac';
      const input = 'in.' + (info.extension === 'bin' ? 'mp4' : info.extension), output = 'out.mp4';
      const progress = ({ progress }) => { if (progress > 0 && progress <= 1) onStatus(`어디서나 재생되는 영상으로 바꾸는 중… ${Math.round(progress * 100)}%`); };
      ff.on('progress', progress);
      try {
        onStatus(copyV && copyA ? '영상 정리 중…' : '어디서나 재생되는 영상으로 바꾸는 중… (예전 형식이라 몇 분 걸릴 수 있어요)');
        await ff.writeFile(input, new Uint8Array(await blob.arrayBuffer()));
        const code = await ff.exec(['-i', input, '-map', '0:v:0', '-map', '0:a:0',
          ...(copyV ? ['-c:v', 'copy'] : ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p']),
          ...(copyA ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '128k']), '-movflags', '+faststart', output]);
        if (code !== 0) throw fault('CONVERT_FAILED');
        const out = new Blob([await ff.readFile(output)], { type: 'video/mp4' }), outInfo = await inspect(out);
        if (!outInfo.shareable) throw fault('CONVERT_FAILED');
        return { blob: out, info: outInfo };
      } finally {
        ff.off('progress', progress);
        await ff.deleteFile(input).catch(() => {}); await ff.deleteFile(output).catch(() => {});
      }
    });
    converting = job.catch(() => {});
    return job;
  }
  // 어디서나 재생되는 영상: 이미 일반 MP4(H.264 + AAC)면 그대로, 아니면 바꿔서 돌려줘요.
  async function universal(blob, onStatus) {
    const info = await inspect(blob);
    return info.shareable ? { blob: blob.slice(0, blob.size, 'video/mp4'), info } : toShare(blob, info, onStatus);
  }
  const preload = () => { loadFFmpeg().catch(() => {}); };
  function filename(name, info) { return String(name || 'recording').replace(/\.(mp4|webm|mov|bin)$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.' + info.extension; }
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function message(error) {
    const code = String(error?.code || error?.name || ''), status = Number(error?.status || error?.statusCode);
    if (code === 'AUTH_REQUIRED' || status === 401 || code === 'PGRST301' || code === 'PGRST303') return '로그인이 만료됐어요. 아래 ‘다시 로그인’을 누른 뒤 같은 영상으로 저장을 다시 시도해 주세요.';
    if (code === 'WRONG_ACCOUNT') return '녹화한 학생 계정으로 다시 로그인해 주세요. 영상은 그대로 보관하고 있어요.';
    if (code === 'NotAllowedError' || code === 'SecurityError') return '카메라·마이크 권한이 꺼져 있어요. 주소창의 사이트 권한에서 둘 다 허용한 뒤 초기화 버튼을 눌러 주세요.';
    if (code === 'NotFoundError' || code === 'NotReadableError') return '카메라·마이크를 찾거나 사용할 수 없어요. 연결을 확인하고 다른 녹화 앱을 닫은 뒤 초기화 버튼을 눌러 주세요.';
    if (code === 'NO_AUDIO') return '마이크 소리를 받을 수 없어요. 마이크 연결과 사이트 권한을 확인한 뒤 초기화 버튼을 눌러 주세요.';
    if (code === 'TOO_LARGE' || status === 413) return '온라인 저장 용량을 넘었어요. ‘영상 다운로드’로 먼저 보관하고 선생님께 문의해 주세요.';
    if (code === 'NO_AUDIO_TRACK') return '이 영상에는 소리가 녹음되지 않았어요.';
    if (code === 'CONVERT_LOAD') return '영상 변환 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.';
    if (code === 'CONVERT_FAILED') return '영상을 바꾸지 못했어요. 다시 눌러 보고, 계속 안 되면 선생님께 알려 주세요.';
    if (code === 'NO_DATA') return '저장할 영상 데이터가 없어요. 카메라·마이크를 확인하고 다시 녹화해 주세요.';
    if (status === 403 || code === '42501') return '저장 권한을 확인하지 못했어요. 녹화한 계정으로 다시 로그인해 주세요. 계속 실패하면 영상을 내려받고 선생님께 문의해 주세요.';
    return '연결 또는 저장에 문제가 있어요. 영상은 이 창에 유지됩니다. 인터넷 연결을 확인하고 ‘저장’을 다시 눌러 주세요. ‘영상 다운로드’로도 보관할 수 있어요.';
  }
  // Only allowlisted event labels are logged, never errors, URLs, blobs or student data.
  function log(event) { if (['capture', 'save', 'draft', 'playback', 'download', 'list', 'auth'].includes(event)) console.warn(`[recording:${event}] failed`); }
  class Capture {
    constructor(source, onInterrupted = () => {}) { this.source = source; this.onInterrupted = onInterrupted; this.recorder = null; }
    start() {
      const audio = this.source.getAudioTracks();
      if (!audio.some(t => t.readyState === 'live' && t.enabled && !t.muted)) throw fault('NO_AUDIO');
      const chunks = []; let resolve;
      this.done = new Promise(r => resolve = r);
      const remove = () => this.source.getTracks().forEach(t => { t.removeEventListener('ended', interrupted); t.removeEventListener('mute', interrupted); });
      const interrupted = () => { this.onInterrupted(); this.stop(); };
      for (const mime of [...MIME_TYPES.filter(m => MediaRecorder.isTypeSupported(m)), '']) {
        let rec;
        try {
          rec = new MediaRecorder(this.source, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 2000000, audioBitsPerSecond: 128000 });
          let bytes = 0;
          // 온라인 저장 한도(50MB)를 넘기 전에 멈추고, 받은 부분까지 보관해요 (약 3분)
          rec.ondataavailable = e => { if (!e.data.size) return; chunks.push(e.data); bytes += e.data.size; if (bytes > MAX_BYTES && rec.state === 'recording') interrupted(); };
          rec.onerror = () => { this.failed = true; this.onInterrupted(); if (rec.state !== 'inactive') rec.stop(); };
          rec.onstop = () => {
            remove(); this.source.getVideoTracks().forEach(t => t.stop());
            resolve(new Blob(chunks, { type: rec.mimeType || chunks[0]?.type || '' }));
          };
          rec.start(1000); this.recorder = rec;
          this.source.getTracks().forEach(t => { t.addEventListener('ended', interrupted); t.addEventListener('mute', interrupted); });
          return rec;
        } catch { if (rec) rec.ondataavailable = rec.onerror = rec.onstop = null; }
      }
      this.source.getVideoTracks().forEach(t => t.stop()); throw fault('NotSupportedError');
    }
    stop() { if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop(); return this.done; }
  }
  const Drafts = (() => {
    let opening;
    function open() {
      return opening ??= new Promise((resolve, reject) => {
        const req = indexedDB.open('ink-voice-drafts', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('drafts');
        req.onsuccess = () => resolve(req.result); req.onerror = () => { opening = null; reject(req.error); };
      });
    }
    async function run(uid, mode, operation) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('drafts', mode), req = operation(tx.objectStore('drafts'), uid);
        tx.oncomplete = () => resolve(req.result); tx.onabort = tx.onerror = () => reject(tx.error || fault('DRAFT_FAILED'));
      });
    }
    return { get: uid => run(uid, 'readonly', (s, k) => s.get(k)), put: (uid, value) => run(uid, 'readwrite', (s, k) => s.put(value, k)), remove: uid => run(uid, 'readwrite', (s, k) => s.delete(k)) };
  })();
  return { MIME_TYPES, inspect, normalize, toShare, universal, preload, filename, download, message, log, Capture, Drafts, fault };
})();
if (typeof module !== 'undefined') module.exports = Recording;
