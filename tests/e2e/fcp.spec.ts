import { expect, test } from '@playwright/test';

test('cold production FCP is under two seconds', async ({ page }) => {
  await page.addInitScript(() => {
    const marker = window as unknown as { __comclassFcp?: number };
    marker.__comclassFcp = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') marker.__comclassFcp = entry.startTime;
      }
    }).observe({ type: 'paint', buffered: true });
  });

  await page.goto('/', { waitUntil: 'load' });
  const readFcp = () =>
    page.evaluate(
      () =>
        (window as unknown as { __comclassFcp?: number }).__comclassFcp ??
        Number.POSITIVE_INFINITY,
    );

  await expect.poll(readFcp).toBeGreaterThan(0);
  const fcp = await readFcp();
  console.log(`cold production FCP: ${fcp.toFixed(1)}ms`);
  expect(fcp).toBeLessThan(2000);
});
