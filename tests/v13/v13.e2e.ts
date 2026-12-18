import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V13');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V13 衣橱分析与添置判断 E2E', () => {
  test('V13-1~V13-3: 桌面 1440 与手机 390 查看实穿闲置分析与添置模拟转入衣橱', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 切到示例库
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('space-demo-btn').click();
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId('desktop-tab-wardrobe').click();
    await page.getByTestId('wardrobe-subtab-insights').click();
    await expect(page.getByTestId('insights-view')).toBeVisible();
    await expect(page.getByTestId('small-sample-notice')).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v13-desktop-1440-insights.png'), fullPage: false });

    // 添置判断：新增候选 -> 查看模拟组合数 -> 转入真实衣橱
    await page.getByTestId('wardrobe-subtab-wishlist').click();
    await expect(page.getByTestId('wishlist-view')).toBeVisible();
    await page.getByTestId('wish-name-input').fill('防水切尔西短靴');
    await page.getByTestId('submit-wish-btn').click();
    await expect(page.getByTestId('wish-sim-count')).toContainText('20');
    await page.getByTestId('promote-wish-btn').click();

    // 手机 390 视口无横向溢出
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('wardrobe-subtab-insights').click();
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v13-mobile-390-insights.png'), fullPage: false });
  });
});
