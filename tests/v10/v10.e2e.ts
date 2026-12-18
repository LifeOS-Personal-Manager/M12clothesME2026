import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EVIDENCE_DIR = path.resolve(process.cwd(), '.handoff/evidence/T-001/V10');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

test.describe('V10 全流程与四视口验收', () => {
  test('V10-1: 320/390/768/1440 px 无横向溢出、键盘关闭抽屉、失效 ID 返回入口', async ({ page }) => {
    const viewports = [
      { width: 320, height: 640 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ];

    await page.goto('/');
    await expect(page.getByTestId('look-grid')).toBeVisible();

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `视口 ${vp.width}px 不得横向溢出`).toBeLessThanOrEqual(1);
    }

    // 1440 桌面首屏截图
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v10-desktop-1440-catalog.png'), fullPage: false });

    // 打开详情抽屉，按 Esc 关闭
    await page.getByTestId('detail-btn-ref-01').click();
    await expect(page.getByTestId('reference-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reference-drawer')).toBeHidden();

    // 失效 ID 显示返回入口
    await page.goto('/#tab=catalog&ref=non-existent-id-999');
    await expect(page.getByTestId('missing-ref-fallback')).toBeVisible();
    await page.getByTestId('return-catalog-btn').click();
    await expect(page.getByTestId('look-grid')).toBeVisible();
  });

  test('V10-2~V10-5: 桌面 1440 主流程（搜索筛选→示例衣橱→照着搭→保存与防双击实穿）', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // V10-2 搜索命中与清空恢复 12 张
    await page.getByTestId('global-search-input').fill('藏青 短外套');
    await expect(page.getByTestId('look-card-ref-01')).toBeVisible();
    await page.getByTestId('filter-style-运动休闲').click();
    await expect(page.getByTestId('catalog-empty')).toBeVisible();
    await page.getByTestId('empty-reset-btn').click();
    await expect(page.getByTestId('catalog-result-count')).toContainText('12 / 12');

    // 切换到示例库体验 20 件演示单品
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('space-demo-btn').click();
    await page.getByTestId('close-settings-btn').click();

    // V10-4 从图鉴第一张点“照着搭”，保存为齐套并双击“今天穿了”验证只记一笔
    await page.getByTestId('build-btn-ref-01').click();
    await expect(page.getByTestId('today-builder')).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v10-desktop-1440-today.png'), fullPage: false });

    await page.getByTestId('save-complete-btn').click();
    await page.getByTestId('wear-today-btn').dblclick();
    await page.getByTestId('desktop-tab-plan').click();
    await expect(page.getByTestId('wear-logs-list').locator('article')).toHaveCount(1);
  });

  test('V10-1 & V10-3: 手机 390 触控主流程（底栏不挡按钮、新建无图单品刷新仍在）', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByTestId('look-grid')).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v10-mobile-390-catalog.png'), fullPage: false });

    await page.getByTestId('mobile-tab-wardrobe').click();
    await expect(page.getByTestId('wardrobe-empty')).toBeVisible();
    await page.getByTestId('empty-add-item-btn').click();
    await page.getByTestId('add-item-name').fill('手机新建白衬衫');
    await page.getByTestId('submit-add-item-btn').click();
    await expect(page.getByTestId('wardrobe-grid').getByText('手机新建白衬衫').first()).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'v10-mobile-390-wardrobe.png'), fullPage: false });

    // 刷新页面仍在
    await page.reload();
    await page.getByTestId('mobile-tab-wardrobe').click();
    await expect(page.getByTestId('wardrobe-grid').getByText('手机新建白衬衫').first()).toBeVisible();
  });
});
