import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V20');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V20 账号同步设置与本机边界 E2E', () => {
  test('V20-1 & V20-4: 桌面 1440 与手机 390 检查同步默认关闭、边界说明与退出同步', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByTestId('open-settings-btn').click();
    await expect(page.getByTestId('sync-account-section')).toBeVisible();
    await expect(page.getByTestId('sync-status-note')).toContainText('默认仅本机保存');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v20-desktop-1440-sync.png'), fullPage: false });

    await page.getByTestId('toggle-sync-btn').click();
    await expect(page.getByTestId('sync-status-note')).toContainText('已启用可选私有同步');
    await page.getByTestId('toggle-sync-btn').click();
    await expect(page.getByTestId('sync-status-note')).toContainText('已退出同步');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v20-mobile-390-sync.png'), fullPage: false });
  });
});
