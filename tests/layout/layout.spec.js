// 배치 검사: 모든 화면 크기 × 모든 브라우저에서 가로 스크롤, 화면 밖으로 잘린 요소, 겹쳐서 가려진 버튼,
// 이미지 원본 해상도·비율, 로고 크기·위치, 폰트 적용을 검사해요. (그림 비교가 아니라 수치로 확인)
const { test, expect } = require('@playwright/test');
const { VIEWPORTS, STATES, serve, prepare, watchErrors, openState, expectNoErrors } = require('../helpers');

// 로고 기준 (기존 디자인 그대로): 머리글 로고 높이, 로그인·가입 화면 로고 높이
const LOGO_RULES = {
  'index.html': { desktop: 76, mobileMax: 52, mobileMin: 40 },
  'login.html': { desktop: 84, mobile: 52 },
  'signup.html': { desktop: 84, mobile: 52 },
};

for (const vp of VIEWPORTS) {
  for (const state of STATES) {
    test(`${state.name} @ ${vp.name}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, hasTouch: !!vp.mobile });
      await serve(context); await prepare(context, state);
      const page = await context.newPage(); const errors = watchErrors(page);
      await openState(page, state);

      const report = await page.evaluate(() => {
        const out = { hscroll: 0, offscreen: [], covered: [], images: [], font: null };
        const de = document.documentElement;
        out.hscroll = Math.max(de.scrollWidth, document.body.scrollWidth) - de.clientWidth;
        const visible = el => { const s = getComputedStyle(el), r = el.getBoundingClientRect();
          return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 && r.width > 1 && r.height > 1 && !el.closest('[hidden]'); };
        const label = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '')) + (el.textContent ? ` "${el.textContent.trim().slice(0, 20)}"` : '');
        // 열린 창(모달·결과 화면)이 있으면 그 안의 요소만 검사해요 (뒤에 깔린 화면은 가려지는 게 정상)
        const layer = [...document.querySelectorAll('.modal.open, #feedback:not([hidden]), #review:not([hidden])')].filter(visible).pop() || document.body;
        const W = de.clientWidth;
        for (const el of layer.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, img, h1, h2, h3, label')) {
          if (!visible(el)) continue;
          const r = el.getBoundingClientRect(), sx = window.scrollX;
          if (r.right + sx > W + 1 || r.left + sx < -1) {
            // 가로로 스크롤되는 표·목록 칸 안에 있는 건 정상
            let p = el.parentElement, scrollable = false;
            while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') { scrollable = true; break; } p = p.parentElement; }
            if (!scrollable) out.offscreen.push(label(el));
          }
        }
        for (const el of layer.querySelectorAll('button, a[href], input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea')) {
          if (!visible(el) || el.disabled) continue;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) continue;
          const pts = [[r.left + r.width / 2, r.top + r.height / 2]];
          const hit = pts.every(([x, y]) => { const t = document.elementFromPoint(x, y); return !t || t === el || el.contains(t) || t.contains(el) || t.closest('label')?.contains(el); });
          if (!hit) { const t = document.elementFromPoint(...pts[0]); out.covered.push(`${label(el)} ← ${t ? label(t) : '?'}`); }
        }
        window.scrollTo(0, 0);
        for (const img of document.images) {
          if (!visible(img)) continue;
          const r = img.getBoundingClientRect();
          out.images.push({ src: img.currentSrc.split('/').pop().split('?')[0], cls: img.className, complete: img.complete, nw: img.naturalWidth, nh: img.naturalHeight, w: r.width, h: r.height, top: r.top + window.scrollY, left: r.left });
        }
        out.font = document.fonts.check('16px "Noto Serif KR"') ? 'Noto Serif KR' : getComputedStyle(document.body).fontFamily;
        out.bodyFont = getComputedStyle(document.body).fontFamily;
        return out;
      });

      const problems = [];
      if (report.hscroll > 1) problems.push(`가로 스크롤 ${report.hscroll}px`);
      for (const o of report.offscreen) problems.push(`화면 밖으로 잘림: ${o}`);
      for (const c of report.covered) problems.push(`다른 요소에 가려짐: ${c}`);
      for (const img of report.images) {
        if (!img.complete || !img.nw) { problems.push(`이미지 로딩 실패: ${img.src}`); continue; }
        // 저해상도 확대 금지: 표시 크기가 원본보다 크면 흐려져요 (deviceScaleFactor 1 기준)
        if (img.w > img.nw + 0.5 || img.h > img.nh + 0.5) problems.push(`이미지 확대(흐려짐): ${img.src} 원본 ${img.nw}x${img.nh} → 표시 ${Math.round(img.w)}x${Math.round(img.h)}`);
        // 비율 보존: 원본 가로세로 비율과 표시 비율 차이 2% 이내 (object-fit: cover 사진 칸은 제외)
        const ratio = (img.w / img.h) / (img.nw / img.nh);
        if (!/avatar|photo/.test(img.cls) && Math.abs(ratio - 1) > 0.02) problems.push(`이미지 비율 변형: ${img.src} ${(ratio * 100 - 100).toFixed(1)}%`);
      }
      // 로고: 원본 비율 그대로, 정해진 높이, 화면 위쪽에
      const rule = LOGO_RULES[state.path];
      const logo = report.images.find(i => /brand-logo/.test(i.cls));
      if (rule) {
        if (!logo) problems.push('로고가 보이지 않음');
        else {
          const h = Math.round(logo.h);
          if (vp.width > 640 && rule.desktop && state.name !== 'student-review' && Math.abs(h - rule.desktop) > 1) problems.push(`로고 높이 ${h}px (기준 ${rule.desktop}px)`);
          if (vp.width <= 480 && rule.mobile && Math.abs(h - rule.mobile) > 1) problems.push(`로고 높이 ${h}px (기준 ${rule.mobile}px)`);
          if (vp.width <= 640 && rule.mobileMax && (h > rule.mobileMax + 1 || h < rule.mobileMin - 1)) problems.push(`로고 높이 ${h}px (기준 ${rule.mobileMin}~${rule.mobileMax}px)`);
          // 머리글 로고는 맨 위, 로그인·가입 화면은 가운데 정렬 카드라 화면 위쪽 절반 안에 있으면 돼요
          const limit = state.path === 'index.html' ? 200 : vp.height / 2;
          if (logo.top > limit) problems.push(`로고가 위쪽에 있지 않음 (top ${Math.round(logo.top)}px, 기준 ${Math.round(limit)}px 이내)`);
        }
      }
      // 폰트: 기존 디자인 폰트(Noto Serif KR)가 지정돼 있고 실제로 불러와져야 해요
      if (!/Noto Serif KR/.test(report.bodyFont)) problems.push(`본문 폰트 지정이 바뀜: ${report.bodyFont}`);
      if (report.font !== 'Noto Serif KR') problems.push('Noto Serif KR 폰트를 불러오지 못함 (대체 글꼴로 보임)');

      expect(problems, problems.join('\n')).toEqual([]);
      await expectNoErrors(errors);
      await context.close();
    });
  }
}
