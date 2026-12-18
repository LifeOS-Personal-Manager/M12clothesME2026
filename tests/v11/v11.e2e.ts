import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V11');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V11 一件衣服多种场合 E2E', () => {
  test('V11-1~V11-3: 桌面 1440 与手机 390 锁定藏青西装、切场合、只换鞋与撤销', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // 切换到示例库（20 件单品）
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('space-demo-btn').click();
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId('desktop-tab-today').click();
    await expect(page.getByTestId('occasion-panel')).toBeVisible();

    // 锁定 O1 藏青软肩西装，查看商务会面推荐
    await page.getByTestId('lock-item-O1').click();
    await expect(page.getByTestId('rec-card-0')).toContainText('浅蓝衬衫');
    await expect(page.getByTestId('rec-card-0')).toContainText('炭灰西裤');
    await expect(page.getByTestId('rec-card-0')).toContainText('深棕德比鞋');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v11-desktop-1440-business.png'), fullPage: false });

    // 采纳第一套 -> 点击「只换鞋履」-> 验证差异提示与撤销按钮可用
    await page.getByTestId('adopt-rec-0').click();
    await page.getByTestId('quick-swap-shoes').click();
    await expect(page.getByTestId('draft-diff-banner')).toBeVisible();
    await page.getByTestId('undo-draft-btn').click();

    // 切换朋友聚会，锁定 O1 验证独立场合推荐
    await page.getByTestId('occasion-btn-friends_gathering').click();
    await page.getByTestId('lock-item-O1').click();
    await expect(page.getByTestId('rec-card-0')).toContainText('米白细针织');

    // 手机 390 视口无横向溢出检查 + 截图
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v11-mobile-390-today.png'), fullPage: false });
  });
});
