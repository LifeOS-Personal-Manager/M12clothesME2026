import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V12');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V12 一周日历与杭州三天差旅项目 E2E', () => {
  test('V12-1~V12-3: 桌面 1440 与手机 390 载入杭州三天差旅验证 8 件（穿 4 装 4）与无横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 切换示例库
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('space-demo-btn').click();
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId('desktop-tab-plan').click();
    await page.getByTestId('plan-subtab-projects').click();
    await expect(page.getByTestId('projects-view')).toBeVisible();

    await page.getByTestId('create-hangzhou-demo-btn').click();
    await expect(page.getByTestId('packing-summary-badge')).toContainText('共 8 件（出发穿 4 · 装箱 4）');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v12-desktop-1440-packing.png'), fullPage: false });

    // 切换到一周日历视图确认无异常
    await page.getByTestId('plan-subtab-calendar').click();
    await expect(page.getByTestId('calendar-view')).toBeVisible();

    // 手机 390 视口校验无横向溢出并截图
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('plan-subtab-projects').click();
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v12-mobile-390-packing.png'), fullPage: false });
  });
});
