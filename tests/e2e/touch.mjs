/** Skutečné vícedotykové události přes DevTools protokol. */
export async function touches(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  return {
    async tap(x, y) { await send('touchStart', [{ x, y }]); await send('touchEnd', []); await page.waitForTimeout(60); },
    /** paths: pole [od, do] pro každý prst */
    async gesture(paths, steps = 12, hold = 0) {
      await send('touchStart', [paths[0][0]]);
      if (paths[1]) await send('touchStart', paths.map((p) => p[0]));
      for (let i = 1; i <= steps; i++) { await send('touchMove', paths.map(([a, b]) => lerp(a, b, i / steps))); await page.waitForTimeout(8); }
      if (hold) await page.waitForTimeout(hold);
      await send('touchEnd', []);
      await page.waitForTimeout(60);
    },
  };
}
