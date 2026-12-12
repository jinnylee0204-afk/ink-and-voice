// Local conversion only. Requires ffmpeg and ffprobe on PATH; no server or paid service.
// node scripts/convert-share-video.cjs input.webm output-share.mp4
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
function probe(file) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=format_name:stream=codec_type,codec_name', '-of', 'json', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
}
function convert(input, output) {
  if (!input || !output || path.resolve(input) === path.resolve(output) || path.extname(output).toLowerCase() !== '.mp4') throw new Error('서로 다른 원본 경로와 새 .mp4 출력 경로를 지정해 주세요.');
  if (fs.existsSync(output)) throw new Error('출력 파일이 이미 있어요. 원본과 기존 파일은 덮어쓰지 않습니다. 새 파일 이름을 지정해 주세요.');
  const original = probe(input);
  if (!original.streams.some(s => s.codec_type === 'video') || !original.streams.some(s => s.codec_type === 'audio')) throw new Error('원본에 영상과 오디오 트랙이 모두 있어야 합니다. 없는 소리를 변환으로 복원할 수는 없습니다.');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-n', '-i', input, '-map', '0:v:0', '-map', '0:a:0',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', output], { stdio: ['ignore', 'pipe', 'pipe'] });
  const result = probe(output);
  if (!result.format.format_name.includes('mp4') || !result.streams.some(s => s.codec_type === 'video' && s.codec_name === 'h264') || !result.streams.some(s => s.codec_type === 'audio' && s.codec_name === 'aac')) throw new Error('변환 파일의 형식을 확인하지 못했습니다. 공유 전에 파일을 확인해 주세요.');
  return result;
}
if (require.main === module) {
  try { console.log(JSON.stringify(convert(process.argv[2], process.argv[3]), null, 2)); }
  catch (error) {
    // ffmpeg stderr includes input paths/metadata. Do not log it or the raw exception.
    console.error(error.code || error.status !== undefined ? '변환하지 못했습니다. FFmpeg 설치, 원본 파일과 출력 폴더를 확인해 주세요. 생성된 출력 파일은 공유 전에 확인해야 합니다.' : error.message);
    process.exitCode = 1;
  }
}
module.exports = { convert };
