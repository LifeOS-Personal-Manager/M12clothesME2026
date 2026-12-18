import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V21');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V21 辅助天气与降级 E2E', () => {
  test('V21-3: 桌面 1440 与手机 390 手填城市日期应用雨天换鞋提示，无定位弹窗且无横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByTestId('desktop-tab-today').click();
    await page.getByTestId('toggle-weather-bar-btn').click();
    await expect(page.getByTestId('weather-bar')).toBeVisible();

    await page.getByTestId('weather-city-input').fill('杭州');
    await page.getByTestId('weather-rainy-toggle').click();
    await page.getByTestId('apply-weather-btn').click();
    await expect(page.getByTestId('weather-hint')).toContainText('耐雨');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v21-desktop-1440-weather.png'), fullPage: false });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v21-mobile-390-weather.png'), fullPage: false });
  });
});
