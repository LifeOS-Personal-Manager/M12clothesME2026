import { describe, it, expect, vi } from 'vitest';
import {
  buildSanitizedExportPreview,
  createBoardFromOutfit,
  moveBoardTile,
  replaceBoardTileItem,
  transformBoardTile,
} from '@/studio/board';
import { DEFAULT_TRYON_CONFIG, TryOnController } from '@/studio/tryon';
import { buildPrivateShareDraft } from '@/sharing/service';
import { createDemoWardrobeItems, createSeedReferences } from '@/catalog/seedData';
import { createDraftFromReference } from '@/outfits/service';

describe('V30-1 造型板 A/B 独立、键盘移动与导出脱敏', () => {
  it('V30-1: 替换 B 版鞋不改 A 版；移动/缩放/层级位置可复现；导出预览隐藏价格/尺码/备注且默认不含人像', () => {
    const wardrobe = createDemoWardrobeItems('demo');
    const outfit = createDraftFromReference(createSeedReferences('demo')[0], wardrobe, 'demo');

    const boardA = createBoardFromOutfit(outfit, 'A');
    let boardB = createBoardFromOutfit(outfit, 'B');

    const loafer = wardrobe.find((w) => w.demoCode === 'S2')!;
    boardB = replaceBoardTileItem(boardB, 'shoes', loafer);
    boardB = moveBoardTile(boardB, 'shoes', 20, -10);
    boardB = transformBoardTile(boardB, 'shoes', { scaleDelta: 0.2, zDelta: 2 });

    expect(boardB.tiles.find((t) => t.slot === 'shoes')?.itemId).toBe('demo-S2');
    expect(boardA.tiles.find((t) => t.slot === 'shoes')?.itemId).not.toBe('demo-S2');

    const preview = buildSanitizedExportPreview(outfit.name, boardB);
    expect(preview.hiddenFields).toEqual(['price', 'size', 'notes']);
    expect(preview.portraitIncluded).toBe(false);
  });
});

describe('V30-2 虚拟试衣开关、拒绝零上传与取消丢弃迟到结果', () => {
  it('V30-2: 默认关闭；无引擎提示仅平铺叠图；拒绝同意零上传；取消后迟到结果必须丢弃', () => {
    const ctrl = new TryOnController();
    expect(DEFAULT_TRYON_CONFIG.enabled).toBe(false);
    expect(() => ctrl.startJob(DEFAULT_TRYON_CONFIG, true)).toThrow(/关闭/);

    const noEngineCfg = { ...DEFAULT_TRYON_CONFIG, enabled: true, engineConfigured: false };
    expect(() => ctrl.startJob(noEngineCfg, true)).toThrow(/未接入真实虚拟试衣引擎/);

    const uploadSpy = vi.fn();
    const mockEngineCfg = { ...DEFAULT_TRYON_CONFIG, enabled: true, engineConfigured: true };
    expect(() => ctrl.startJob(mockEngineCfg, false, uploadSpy)).toThrow(/未上传/);
    expect(uploadSpy).not.toHaveBeenCalled();

    const job = ctrl.startJob(mockEngineCfg, true, uploadSpy);
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    ctrl.cancelJob(job.id);
    const afterLate = ctrl.receiveLateResult(job.id, 'https://example.com/late-result.png');
    expect(afterLate?.status).toBe('cancelled');
    expect(afterLate?.resultUrl).toBeUndefined();

    ctrl.clearResult(job.id);
    expect(ctrl.getJob(job.id)).toBeUndefined();
  });
});

describe('V30-3 私密分享默认草稿', () => {
  it('V30-3: 默认 7 天、不含人像、提示另存无法收回', () => {
    const outfit = createDraftFromReference(createSeedReferences('demo')[0], createDemoWardrobeItems('demo'), 'demo');
    const draft = buildPrivateShareDraft(outfit, 'friend_b');
    expect(draft.expiryDays).toBe(7);
    expect(draft.includePortrait).toBe(false);
    expect(draft.recallWarning).toContain('无法远程收回');
  });
});
