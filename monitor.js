// 오류 감시: 페이지에서 생긴 오류를 콘솔에 "[ink:종류]" 꼬리표로 남겨 원인을 찾기 쉽게 해요.
// 개인정보 보호: 오류 메시지·주소의 내용(이름, 아이디, 토큰 등)은 남기지 않고, 종류와 파일 이름·줄 번호만 남겨요.
(() => {
  const file = url => { try { return new URL(url, location.href).pathname.split('/').pop() || '(page)'; } catch { return '(unknown)'; } };
  const seen = new Set();
  const report = (kind, where) => {
    const key = kind + where; if (seen.has(key) || seen.size > 50) return; seen.add(key);
    console.error(`[ink:${kind}] ${where}`);
  };
  // 자바스크립트 실행 오류 + 이미지·스크립트·스타일 로딩 실패 (capture 단계에서만 잡혀요)
  window.addEventListener('error', e => {
    const t = e.target;
    if (t && t !== window && (t.tagName === 'IMG' || t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
      report('load-failed', `${t.tagName.toLowerCase()} ${file(t.src || t.href)}`);
      // 로고를 못 불러오면 깨진 그림 대신 감춰요 (옆의 글자 로고는 그대로 보여요)
      if (t.tagName === 'IMG' && t.classList.contains('brand-logo')) t.style.display = 'none';
      return;
    }
    if (t && t !== window && t.nodeType === 1) {
      // 영상·소리 요소: 주소를 비울 때(src='')도 오류 신호가 와요 → 실제 주소가 있을 때만 기록해요
      if ((t.tagName === 'VIDEO' || t.tagName === 'AUDIO') && t.getAttribute('src')) console.warn(`[ink:media-failed] ${t.id || t.tagName.toLowerCase()}`);
      return;
    }
    report('js-error', `${e.error?.name || 'Error'} at ${file(e.filename)}:${e.lineno || 0}`);
  }, true);
  window.addEventListener('unhandledrejection', e => report('promise-error', e.reason?.name || e.reason?.code || 'rejection'));
  // 웹폰트를 못 불러오면 대체 글꼴로 보여요 (글자는 그대로 읽혀요) → 원인 추적용으로만 알려요
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => setTimeout(() => {
      if (!document.fonts.check('16px "Noto Serif KR"')) console.warn('[ink:font-fallback] Noto Serif KR 대신 대체 글꼴 사용 중');
    }, 3000)).catch(() => {});
  }
})();
