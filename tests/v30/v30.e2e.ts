import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V30');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V30 造型板、试衣提示、分享预览与整体验收 E2E', () => {
  test('V30-1~V30-4: 桌面 1440 与手机 390 完整走查造型板 A/B、脱敏预览、未接入试衣提示与好友视角', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 切示例库并从图鉴进入今日穿搭
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('space-demo-btn').click();
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId('build-btn-ref-01').click();
    await expect(page.getByTestId('today-builder')).toBeVisible();

    // 打开造型板
    await page.getByTestId('open-studio-board-btn').click();
    await expect(page.getByTestId('studio-modal')).toBeVisible();

    // 切到 B 版，移动鞋履并替换为棕色乐福鞋，验证 A 版不受影响
    await page.getByTestId('board-tab-B').click();
    await page.getByTestId('board-tile-shoes').click();
    await page.getByTestId('move-right-btn').click();
    await page.getByTestId('board-swap-S2').click();
    await expect(page.getByTestId('board-tile-shoes')).toContainText('棕色乐福鞋');

    await page.getByTestId('board-tab-A').click();
    await expect(page.getByTestId('board-tile-shoes')).not.toContainText('棕色乐福鞋');

    // 打开脱敏预览、试衣开关提示与好友视角预览
    await page.getByTestId('toggle-export-preview-btn').click();
    await expect(page.getByTestId('export-preview-box')).toContainText('价格、尺码、私人备注');

    await page.getByTestId('tryon-switch-btn').click();
    await expect(page.getByTestId('tryon-unconfigured-notice')).toContainText('未接入真实虚拟试衣引擎');

    await page.getByTestId('toggle-share-preview-btn').click();
    await expect(page.getByTestId('share-preview-box')).toContainText('无法远程收回');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v30-desktop-1440-studio.png'), fullPage: false });

    // 手机 390 视口无横向溢出校验与截图
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v30-mobile-390-studio.png'), fullPage: false });
  });
});
