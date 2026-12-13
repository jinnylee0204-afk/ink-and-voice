// 카메라 효과: 뽀샵(피부 보정) + 배경 바꾸기 + 머리띠 + 얼굴 가운데 맞추기
// 배경 분리와 얼굴 위치 찾기는 MediaPipe(구글) 모델을 인터넷에서 불러와 사용해요.
const FX = (() => {
  const VER = '0.10.14';
  const SOURCES = [
    `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`,
    `https://unpkg.com/@mediapipe/tasks-vision@${VER}`,
  ];
  // 머리카락·얼굴·옷을 따로 구분하는 정밀 모델 (실패하면 기본 모델로)
  const SEG_MODEL_HQ = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
  const SEG_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
  let segKind = 'basic', prevMask = null;
  const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

  const DEFAULTS = { bg: 'none', band: 'none', smooth: 0.35, bright: 1.05, glow: 1.1, blush: 0.3, hair: 0.6, autoframe: true };
  const settings = { ...DEFAULTS };
  let video, canvas, octx, scanvas, ctx, pcanvas, pctx, mcanvas, mctx, maskData, fcanvas, fctx, hasMask = false;
  let segmenter = null, landmarker = null, mlState = 'idle', onStatus = () => {};
  let running = false, raf = 0, lastTs = 0, frameNo = 0, invertMask = false;
  let head = null, lostFrames = 0;
  let videoCallback = null, lastFrameTime = -1, lastRenderTime = -Infinity;
  let lastFaceTime = -Infinity, cachedLandmarks = null, lastSegTime = -Infinity;
  let beautyCanvas, beautyCtx;
  // 화질과 부드러움: PC는 풀HD(긴 쪽 1920), 휴대폰은 HD(긴 쪽 1280)로 처리해요.
  //  휴대폰에서 풀HD로 효과를 매 장면 처리하면 버거워서 영상이 뚝뚝 끊겼어요.
  //  녹화 전 미리보기에서 실제로 1초에 몇 장 그리는지 재서, 22장보다 적으면 한 단계 낮춰요 (1920 → 1280 → 960).
  //  녹화가 시작되면 크기를 고정해요 (녹화 도중에 크기가 바뀌면 영상이 깨질 수 있어요)
  const MOBILE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const START_DIM = MOBILE ? 1280 : 1920;
  let maxDim = START_DIM, frameGap = 0, gapFrames = 0, sizeLocked = false;
  const FRAME_INTERVAL = 1000 / 30;

  function cancelLoop() {
    cancelAnimationFrame(raf);
    if (videoCallback !== null) video?.cancelVideoFrameCallback?.(videoCallback);
    videoCallback = null;
  }
  let view = null, faceLost = 0;   // 얼굴 가운데 맞추기: 지금 잘라 보여 주는 영역 { cx, cy, z }

  async function create(Task, fileset, model, extra) {
    for (const delegate of ['GPU', 'CPU']) {
      try { return await Task.createFromOptions(fileset, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', ...extra }); }
      catch (e) { if (delegate === 'CPU') throw e; }
    }
  }
  async function loadML() {
    if (mlState === 'loading' || (segmenter && landmarker)) return;
    mlState = 'loading'; onStatus(mlState);
    // WASM 모델을 동시에 초기화하면 일부 브라우저에서 런타임이 충돌해요.
    // 성공한 기능은 유지하고, 실패한 기능만 다음 배포 경로에서 재시도해요.
    for (const source of SOURCES) {
      try {
        const v = await import(`${source}/vision_bundle.mjs`);
        const fs = await v.FilesetResolver.forVisionTasks(`${source}/wasm`);
        if (!segmenter) {
          const opts = { outputConfidenceMasks: true, outputCategoryMask: false };
          try {
            // 실시간 녹화에는 가벼운 인물 모델을 우선 사용해요.
            segmenter = await create(v.ImageSegmenter, fs, SEG_MODEL, opts);
            segKind = 'basic'; invertMask = false;
          } catch (e) {
            try {
              segmenter = await create(v.ImageSegmenter, fs, SEG_MODEL_HQ, opts);
              segKind = 'multiclass';
            } catch (error) { console.warn('[FX] 배경 모델 로드 실패'); }
          }
        }
        if (!landmarker) {
          try { landmarker = await create(v.FaceLandmarker, fs, FACE_MODEL, { numFaces: 1 }); }
          catch (error) { console.warn('[FX] 얼굴 모델 로드 실패'); }
        }
        if (segmenter && landmarker) break;
      } catch (error) { console.warn('[FX] 실행 파일 로드 실패'); }
    }
    mlState = segmenter && landmarker ? 'ready' : segmenter || landmarker ? 'partial' : 'failed';
    onStatus(mlState);
  }

  function sizeCanvases() {
    const vw = video.videoWidth || 640, vh = video.videoHeight || 480, k = Math.min(1, maxDim / Math.max(vw, vh));
    const W = Math.round(vw * k), H = Math.round(vh * k);
    // 캔버스마다 따로 확인해요. (예전엔 화면 캔버스만 봐서, 녹화 창을 닫았다 다시 열면
    //  새로 만든 작업 캔버스가 기본 크기(300×150)로 남아 사람이 잘려 안 보였어요)
    for (const c of [canvas, scanvas, pcanvas, fcanvas]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  }

  function updateMask(mask) {
    const w = mask.width, h = mask.height, d = mask.getAsFloat32Array();
    if (mcanvas.width !== w || mcanvas.height !== h) { mcanvas.width = w; mcanvas.height = h; maskData = null; prevMask = null; }
    hasMask = true;
    if (!maskData) { maskData = mctx.createImageData(w, h); maskData.data.fill(255); }
    if (!prevMask) prevMask = new Float32Array(w * h);
    if (segKind === 'multiclass') invertMask = true; // 0번 채널 = 배경 → 사람 = 1 - 배경
    else if (frameNo % 30 === 1) {
      // 기본 모델: 모서리(배경)가 가운데(사람)보다 값이 높으면 방향을 뒤집어요
      const at = (x, y) => d[Math.floor(y) * w + Math.floor(x)];
      const edge = (at(2, 2) + at(w - 3, 2)) / 2, center = at(w / 2, h * 0.55);
      if (Math.abs(edge - center) > 0.3) invertMask = edge > center;
    }
    // 머리카락 살리기: 값이 클수록 경계 기준을 낮춰 머리카락·잔머리를 더 남겨요
    // (너무 낮으면 움직일 때 흐릿한 부분에 진짜 배경이 비쳐 보여서 기준을 조금 높였어요)
    const hair = Number.isFinite(+settings.hair) ? +settings.hair : DEFAULTS.hair;
    const lo = 0.58 - 0.35 * hair, hi = lo + 0.22, span = hi - lo;
    const px = maskData.data;
    for (let i = 0; i < d.length; i++) {
      let p = invertMask ? 1 - d[i] : d[i];
      p = (p - lo) / span; p = p < 0 ? 0 : p > 1 ? 1 : p * p * (3 - 2 * p);   // 부드러운 경계
      // 깜빡임 줄이기: 사람 영역이 '생길 때'만 살짝 부드럽게, '없어질 때'는 바로 따라가요
      // (예전에는 둘 다 늦게 따라가서 손을 흔들면 지나간 자리에 진짜 배경이 잔상처럼 남았어요)
      if (p > prevMask[i]) p = prevMask[i] * 0.2 + p * 0.8;
      prevMask[i] = p;
      px[i * 4 + 3] = p * 255;
    }
    mctx.putImageData(maskData, 0, 0);
  }

  function drawCover(img, W, H) {
    const iw = img.naturalWidth || W, ih = img.naturalHeight || H, k = Math.max(W / iw, H / ih);
    ctx.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k);
  }

  function render() {
    sizeCanvases();
    const W = canvas.width, H = canvas.height;
    let ts = performance.now(); if (ts <= lastTs) ts = lastTs + 1; lastTs = ts; frameNo++;
    const bg = EFFECTS.backgrounds.find(b => b.id === settings.bg);
    const band = EFFECTS.headbands.find(b => b.id === settings.band);
    const hasBand = !!(band && band.parts);
    const useSeg = !!segmenter && bg && bg.type !== 'none';          // 배경 바꾸기
    const runSeg = !!segmenter && (useSeg || hasBand);               // 머리띠도 머리 윤곽을 알아야 해요
    const useFace = !!landmarker && (hasBand || settings.blush > 0 || settings.autoframe);

    // 지금 프레임을 한 장 찍어 두고, 인물 분리·얼굴 찾기·화면 그리기에 모두 같은 장면을 써요.
    // (분리하는 사이 카메라가 다음 장면으로 넘어가면 움직이는 손·몸 가장자리가 어긋나서 진짜 배경이 보였어요)
    fctx.drawImage(video, 0, 0, W, H);
    const frame = fcanvas;

    // 얼굴 위치는 15fps로 갱신하고, 영상과 배경 마스크는 같은 최신 프레임을 사용해요.
    if (!useFace) cachedLandmarks = null;
    if (useFace && ts - lastFaceTime >= (MOBILE ? 1000 / 10 : 1000 / 15)) {
      lastFaceTime = ts;
      const r = landmarker.detectForVideo(frame, ts);
      const f = r.faceLandmarks && r.faceLandmarks[0];
      cachedLandmarks = f ? f.map(p => ({ x: (1 - p.x) * W, y: p.y * H })) : null; // 거울 모드 좌표
    }
    const lm = cachedLandmarks;
    // 휴대폰: 인물 분리는 1초에 15번만 (그 사이엔 직전 윤곽을 써요). 매 장면 분리하면 휴대폰이 밀려서 화면이 멈춘 것처럼 보였어요
    if (runSeg && ts - lastSegTime >= (MOBILE ? 1000 / 15 : 0)) {
      lastSegTime = ts;
      const r = segmenter.segmentForVideo(frame, ts);
      try {
        if (r.confidenceMasks && r.confidenceMasks[0]) updateMask(r.confidenceMasks[0]);
      } finally { r.close && r.close(); }
    }

    // 1) 사람 레이어: 거울 모드 + 뽀샵
    pctx.save();
    pctx.clearRect(0, 0, W, H);
    pctx.translate(W, 0); pctx.scale(-1, 1);
    pctx.filter = `brightness(${settings.bright}) contrast(1.03) saturate(${settings.glow})`;
    pctx.drawImage(frame, 0, 0, W, H);
    if (settings.smooth > 0) {
      // 흐림 효과만 작은 화면에서 계산해 고해상도 전체 화면 필터 비용을 줄여요.
      const bw = Math.max(1, Math.round(W / 3)), bh = Math.max(1, Math.round(H / 3));
      if (beautyCanvas.width !== bw || beautyCanvas.height !== bh) { beautyCanvas.width = bw; beautyCanvas.height = bh; }
      beautyCtx.filter = `blur(${Math.max(2, Math.round(W / 150)) / 3}px) brightness(${settings.bright * 1.04}) saturate(${settings.glow})`;
      beautyCtx.drawImage(frame, 0, 0, bw, bh);
      pctx.globalCompositeOperation = 'lighten';
      pctx.globalAlpha = settings.smooth;
      pctx.filter = 'none';
      pctx.drawImage(beautyCanvas, 0, 0, W, H);
    }
    pctx.restore();

    // 볼터치
    if (lm && settings.blush > 0) {
      const fw = Math.hypot(lm[454].x - lm[234].x, lm[454].y - lm[234].y);
      for (const i of [50, 280]) {
        const g = pctx.createRadialGradient(lm[i].x, lm[i].y, 0, lm[i].x, lm[i].y, fw * 0.14);
        g.addColorStop(0, `rgba(255, 110, 145, ${0.4 * settings.blush})`); g.addColorStop(1, 'rgba(255, 110, 145, 0)');
        pctx.fillStyle = g; pctx.beginPath(); pctx.arc(lm[i].x, lm[i].y, fw * 0.14, 0, Math.PI * 2); pctx.fill();
      }
    }

    // 배경 자르기 (인물 윤곽을 아직 못 받았으면 자르지 않아요 → 사람이 통째로 사라지는 일 방지)
    const cut = useSeg && hasMask;
    if (cut) {
      pctx.save();
      pctx.globalCompositeOperation = 'destination-in';
      pctx.filter = MOBILE ? 'none' : `blur(${Math.max(1, W / 640)}px)`;
      pctx.translate(W, 0); pctx.scale(-1, 1);
      pctx.drawImage(mcanvas, 0, 0, W, H);
      pctx.restore();
    }

    // 2) 최종 화면
    ctx.clearRect(0, 0, W, H);
    if (cut) {
      if (bg.type === 'color') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, W, H); }
      else if (bg.img.complete) drawCover(bg.img, W, H);
    }
    ctx.drawImage(pcanvas, 0, 0);

    // 3) 머리띠
    if (hasBand && useFace) {
      if (lm) {
        const next = measureHead(lm, W, H, runSeg && prevMask);
        head = head ? Object.fromEntries(Object.keys(next).map(k => [k, head[k] + (next[k] - head[k]) * 0.45])) : next;
        lostFrames = 0;
      } else if (++lostFrames > 10) head = null;
      if (head) drawHeadband(band, head);
    }

    // 4) 얼굴 가운데 맞추기: 다 그린 장면에서 얼굴 둘레만 잘라 크게 보여 줘요 (녹화 파일에도 이대로 들어가요)
    //    휴대폰으로 대본을 보려고 화면을 내리면 휴대폰 각도가 바뀌어 얼굴이 아래로 빠지고 머리만 찍히던 문제를 막아요.
    frameFace(settings.autoframe && landmarker ? lm : null, W, H);
  }

  function frameFace(lm, W, H) {
    const full = { cx: W / 2, cy: H / 2, z: 1 };
    let target = null;
    if (lm) {
      faceLost = 0;
      const top = lm[10], chin = lm[152];
      const fw = Math.hypot(lm[454].x - lm[234].x, lm[454].y - lm[234].y);
      const fh = Math.hypot(chin.x - top.x, chin.y - top.y);
      // 얼굴(이마~턱)이 화면 높이의 1/3쯤 되게. 확대할수록 흐려지니 최대 1.4배까지만 (선명하게)
      const z = Math.max(1, Math.min(1.4, 0.34 * H / fh, 0.5 * W / fw));
      // 얼굴 가운데가 화면 정가운데보다 아주 살짝 위에 오게 (머리띠 자리까지 보이도록)
      target = { cx: (lm[234].x + lm[454].x) / 2, cy: (top.y + chin.y) / 2 + (H / z) * 0.03, z };
    } else if (!settings.autoframe || !landmarker || ++faceLost > 45) {
      target = full;   // 얼굴을 1.5초 넘게 못 찾으면 천천히 전체 화면으로 돌아가요
    }
    if (!view) view = { ...full };
    if (target) {
      // 천천히 따라가서 화면이 흔들리지 않게
      const k = 0.08;
      view.cx += (target.cx - view.cx) * k; view.cy += (target.cy - view.cy) * k; view.z += (target.z - view.z) * 0.05;
    }
    const cw = W / view.z, ch = H / view.z;
    const sx = Math.max(0, Math.min(W - cw, view.cx - cw / 2)), sy = Math.max(0, Math.min(H - ch, view.cy - ch / 2));
    octx.clearRect(0, 0, W, H);
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(scanvas, sx, sy, cw, ch, 0, 0, W, H);
  }

  // 마스크(사람 영역) 값 읽기 — 화면은 거울 모드라 x를 뒤집어서 읽어요
  function maskAt(x, y, W, H) {
    const mw = mcanvas.width, mh = mcanvas.height;
    const mx = Math.floor((1 - x / W) * mw), my = Math.floor(y / H * mh);
    if (mx < 0 || my < 0 || mx >= mw || my >= mh) return 0;
    return prevMask[my * mw + mx];
  }
  // from에서 dir 방향으로 가면서 사람 영역이 끝나는 거리 찾기
  function scanEdge(fx, fy, dx, dy, max, W, H) {
    let last = 0;
    for (let s = 0; s <= max; s += 2) {
      if (maskAt(fx + dx * s, fy + dy * s, W, H) >= 0.5) last = s;
      else if (s - last > 10) break;
    }
    return last;
  }
  // 얼굴 점 + 머리 윤곽으로 머리(타원) 크기 재기
  function measureHead(lm, W, H, haveMask) {
    const top = lm[10], chin = lm[152];
    const fw = Math.hypot(lm[454].x - lm[234].x, lm[454].y - lm[234].y);
    const fh = Math.hypot(chin.x - top.x, chin.y - top.y);
    let a = Math.atan2(lm[263].y - lm[33].y, lm[263].x - lm[33].x);
    if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
    const ux = Math.sin(a), uy = -Math.cos(a), rx_ = Math.cos(a), ry_ = Math.sin(a); // 위쪽, 오른쪽 방향
    // 타원 중심: 이마 위쪽 점에서 살짝 아래 (관자놀이 높이)
    const cx = top.x - ux * fh * 0.08, cy = top.y - uy * fh * 0.08;
    let crown = fh * 0.5, half = fw * 0.56;
    if (haveMask) {
      const up = scanEdge(cx, cy, ux, uy, fh * 1.1, W, H);
      const l = scanEdge(cx, cy, -rx_, -ry_, fw, W, H), r = scanEdge(cx, cy, rx_, ry_, fw, W, H);
      if (up > fh * 0.3) crown = Math.min(up, fh * 0.9);
      if (l > fw * 0.35 && r > fw * 0.35) half = Math.min((l + r) / 2, fw * 0.75);
    }
    // 띠가 머리카락 표면 위에 얹히도록 윤곽보다 살짝 안쪽
    return { x: cx, y: cy, a, rx: half * 0.96, ry: crown * 0.95 };
  }
  function drawHeadband(band, g) {
    const drawPart = p => {
      if (!p.img.complete) return;
      const t = p.angle * Math.PI / 180;
      const px = g.rx * Math.sin(t), py = -g.ry * Math.cos(t);
      const normal = Math.atan2(g.ry * Math.sin(t), g.rx * Math.cos(t)); // 머리 곡선에 수직인 방향
      const w = g.rx * 2 * p.w, h = w * p.ratio;
      ctx.save(); ctx.translate(px, py); ctx.rotate(normal + (p.tilt || 0) * Math.PI / 180);
      ctx.drawImage(p.img, -w / 2, -h * p.ay, w, h);
      ctx.restore();
    };
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.a);
    band.parts.filter(p => !p.front).forEach(drawPart);      // 귀·더듬이는 띠 뒤에
    if (band.bandColor) {
      const t = Math.max(4, g.rx * 0.11), from = Math.PI + 0.32, to = Math.PI * 2 - 0.32;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(0, 0, g.rx, g.ry, 0, from, to);
      ctx.strokeStyle = band.bandEdge || 'rgba(0,0,0,.25)'; ctx.lineWidth = t + 4; ctx.stroke();
      ctx.strokeStyle = band.bandColor; ctx.lineWidth = t; ctx.stroke();
      // 윗부분 하이라이트로 입체감
      ctx.beginPath(); ctx.ellipse(0, 0, g.rx - t * 0.2, g.ry - t * 0.2, 0, Math.PI * 1.3, Math.PI * 1.7);
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = t * 0.25; ctx.stroke();
    }
    band.parts.filter(p => p.front).forEach(drawPart);       // 리본·티아라·왕관은 앞에
    ctx.restore();
  }

  // 우리 로고: 녹화되는 영상의 오른쪽 위 끝에 작게 (투명 배경 PNG라 로고만 보여요). PC 가로 영상·휴대폰 세로 영상 모두 같은 자리예요
  const logo = new Image(); logo.src = 'logo-knowhow.png';
  function drawLogo() {
    if (!logo.complete || !logo.naturalWidth) return;
    const W = canvas.width, H = canvas.height, s = Math.min(W, H);
    const w = Math.round(s * 0.14), h = w * logo.naturalHeight / logo.naturalWidth, m = Math.round(s * 0.035);
    octx.save(); octx.globalAlpha = 0.95; octx.drawImage(logo, W - w - m, m, w, h); octx.restore();
  }

  function loop(now = performance.now(), metadata) {
    videoCallback = null;
    if (!running) return;
    if (video.paused && video.srcObject) video.play().catch(() => {});
    const frameTime = metadata ? metadata.mediaTime : video.currentTime;
    // 60/120Hz 화면에서도 같은 카메라 프레임의 AI 분석을 반복하지 않아요.
    if (video.readyState >= 2 && frameTime !== lastFrameTime && now - lastRenderTime >= FRAME_INTERVAL - 2) {
      const gap = now - lastRenderTime;
      lastFrameTime = frameTime; lastRenderTime = now;
      try { render(); drawLogo(); } catch (e) { console.warn('[FX] 화면 처리 실패'); }
      // 효과 모델을 불러오는 동안은 잠깐 느려지니 재지 않아요 (괜히 화질을 낮추지 않게)
      if (!sizeLocked && mlState !== 'loading' && maxDim > 960 && gap < 1000) {
        frameGap = gapFrames++ ? frameGap * 0.95 + gap * 0.05 : gap;
        if (gapFrames > 60 && frameGap > 45) { maxDim = maxDim > 1280 ? 1280 : 960; gapFrames = 0; }
      }
    }
    // 아이폰 사파리는 화면에 안 보이게 숨긴 카메라 영상에서 '새 장면' 알림을 잘 안 보내서 화면이 멈춘 것처럼 보일 수 있어요.
    // 휴대폰은 화면 새로 그릴 때마다(requestAnimationFrame) 카메라 장면이 바뀌었는지 직접 확인해요.
    if (!MOBILE && typeof video.requestVideoFrameCallback === 'function') videoCallback = video.requestVideoFrameCallback(loop);
    else raf = requestAnimationFrame(loop);
  }

  return {
    settings, DEFAULTS,
    retry: loadML,
    get capabilities() { return { background: !!segmenter, face: !!landmarker }; },
    get state() { return mlState; },
    start(v, c, statusCb) {
      cancelLoop();
      lastFrameTime = -1; lastRenderTime = lastFaceTime = lastSegTime = -Infinity; cachedLandmarks = null;
      maxDim = START_DIM; frameGap = 0; gapFrames = 0; sizeLocked = false;
      video = v; canvas = c; octx = c.getContext('2d');
      scanvas = document.createElement('canvas'); ctx = scanvas.getContext('2d');   // 효과를 다 그리는 작업 화면
      view = null; faceLost = 0;
      pcanvas = document.createElement('canvas'); pctx = pcanvas.getContext('2d');
      mcanvas = document.createElement('canvas'); mctx = mcanvas.getContext('2d', { willReadFrequently: true });
      fcanvas = document.createElement('canvas'); fctx = fcanvas.getContext('2d');
      beautyCanvas = document.createElement('canvas'); beautyCtx = beautyCanvas.getContext('2d');
      hasMask = false; prevMask = null; maskData = null;
      onStatus = statusCb || onStatus; onStatus(mlState);
      running = true; loop();
      loadML();
    },
    stop() { running = false; cancelLoop(); head = null; cachedLandmarks = null; },
    // 초기화: 인물 윤곽·머리띠 위치를 비우고 캔버스 크기를 다시 맞춰요. 모델을 못 불러왔으면 다시 시도해요.
    reset() {
      cachedLandmarks = null; lastFaceTime = -Infinity; lastFrameTime = -1;
      head = null; lostFrames = 0; view = null; faceLost = 0; prevMask = null; maskData = null; hasMask = false; frameNo = 0;
      if (pcanvas) { pcanvas.width = pcanvas.height = 0; }
      if (fcanvas) { fcanvas.width = fcanvas.height = 0; }
      if (scanvas) { scanvas.width = scanvas.height = 0; }
      if (mcanvas) { mcanvas.width = mcanvas.height = 0; }
      if (mlState === 'failed' || mlState === 'partial') loadML();
    },
    outputStream(audioStream, fps = 30) {
      const tracks = audioStream.getAudioTracks().filter(t => t.readyState === 'live' && t.enabled);
      if (!tracks.length || tracks.every(t => t.muted)) throw Recording.fault('NO_AUDIO');
      sizeLocked = true;
      const s = canvas.captureStream(fps);
      tracks.forEach(t => s.addTrack(t));
      return s;
    },
  };
})();
