// 화면 비교 테스트: 승인된 기준 이미지와 지금 화면을 픽셀 단위로 비교해요.
// 다르면 qa-results/artifacts 에 기준(expected)·지금(actual)·차이(diff) 이미지가 남아요 → npm run report 로 확인.
const { test, expect } = require('@playwright/test');
const { VIEWPORTS, STATES, serve, prepare, watchErrors, openState, expectNoErrors } = require('../helpers');

test.describe.configure({ mode: 'parallel' });

for (const vp of VIEWPORTS) {
  for (const state of STATES) {
    test(`${state.name} @ ${vp.name}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, hasTouch: !!vp.mobile });
      await serve(context); await prepare(context, state);
      const page = await context.newPage(); const errors = watchErrors(page);
      await openState(page, state);
      await expect(page).toHaveScreenshot(`${state.name}-${vp.name}.png`, {
        // 화면 위에 덮이는 창(결과 화면·녹화 창)은 보이는 그대로, 나머지는 페이지 전체를 찍어요
        fullPage: !state.overlay,
        mask: (state.mask || []).map(s => page.locator(s)),
      });
      await expectNoErrors(errors);
      await context.close();
    });
  }
}
