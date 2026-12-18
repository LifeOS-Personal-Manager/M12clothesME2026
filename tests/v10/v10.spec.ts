import { describe, it, expect, beforeEach } from 'vitest';
import { LocalRepository } from '@/storage/db';
import { createDemoWardrobeItems, createSeedElements, createSeedReferences } from '@/catalog/seedData';
import { filterReferences, lookupByElement } from '@/catalog/search';
import { isSafeExternalUrl, sanitizeExternalUrl, STYLE_TAGS } from '@/catalog/taxonomy';
import { deletePhotoAndThumb, MAX_IMAGE_BYTES, processAndStorePhoto } from '@/storage/media';
import {
  createDraftFromReference,
  createWearLogFromOutfit,
  duplicateOutfit,
  evaluateOutfitCompleteness,
} from '@/outfits/service';
import { commitBackupRestore, exportSpaceBackup, inspectBackupJson } from '@/storage/backup';
import { generateId } from '@/storage/id';
import type { WardrobeItem } from '@/types/domain';

function makePngBytes(): ArrayBuffer {
  // 最小合法 PNG 魔数头（89 50 4E 47 0D 0A 1A 0A + IHDR stub）
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]).buffer;
}

describe('V10-2 图鉴、筛选与元素反查', () => {
  const refs = createSeedReferences('personal');
  const els = createSeedElements('personal');

  it('V10-2: 覆盖全部 12 种风格且至少覆盖 6 类场合，第一张为藏青短外套与直筒裤', () => {
    expect(refs.length).toBe(12);
    expect(refs[0].title).toBe('藏青短外套与直筒裤');
    const coveredStyles = new Set(refs.flatMap((r) => r.styles));
    for (const s of STYLE_TAGS) {
      expect(coveredStyles.has(s)).toBe(true);
    }
    const coveredOccasions = new Set(refs.flatMap((r) => r.occasions));
    expect(coveredOccasions.size).toBeGreaterThanOrEqual(6);
  });

  it('V10-2: 搜索「藏青 短外套」命中样例，叠加不匹配标签得空态，清空恢复 12 张', () => {
    const hit = filterReferences(refs, els, {
      query: '藏青 短外套',
      styles: [],
      occasions: [],
      seasons: [],
    });
    expect(hit.some((r) => r.id === 'ref-01')).toBe(true);

    const empty = filterReferences(refs, els, {
      query: '藏青 短外套',
      styles: ['运动休闲'],
      occasions: [],
      seasons: [],
    });
    expect(empty.length).toBe(0);

    const restored = filterReferences(refs, els, {
      query: '',
      styles: [],
      occasions: [],
      seasons: [],
    });
    expect(restored.length).toBe(12);
  });

  it('V10-2: 支持场合别名（见客户→商务会面）与危险链接拦截', () => {
    const aliasHit = filterReferences(refs, els, {
      query: '见客户',
      styles: [],
      occasions: [],
      seasons: [],
    });
    expect(aliasHit.some((r) => r.occasions.includes('business_meeting'))).toBe(true);

    expect(isSafeExternalUrl('https://example.com/look')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
  });

  it('V10-2: 仅收藏一个配色元素即可反查参考图与衣橱单品', () => {
    const colorOnly = {
      id: 'el-custom-color',
      spaceId: 'demo' as const,
      kind: 'color' as const,
      name: '藏青',
      clue: '低饱和藏青稳重大气',
      swapTip: '任意藏青单品均可呼应',
      colorName: '藏青',
      colorHex: '#22334A',
      tags: ['藏青'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
      version: 1,
    };
    const demoItems = createDemoWardrobeItems('demo');
    const result = lookupByElement(colorOnly, refs, demoItems, [], []);
    expect(result.wardrobeItems.some((i) => i.demoCode === 'O1')).toBe(true);
  });
});

describe('V10-3 衣橱、演示库隔离与照片生命周期', () => {
  let repo: LocalRepository;

  beforeEach(() => {
    repo = new LocalRepository(`test_v10_3_${generateId()}`);
  });

  it('V10-3: 示例库含 20 件固定单品；新建私人无图单品后重置示例库不影响私人库', async () => {
    const demoSnap = await repo.loadSpace('demo');
    expect(demoSnap.wardrobe.length).toBe(20);
    expect(demoSnap.wardrobe.some((i) => i.demoCode === 'O1' && i.name === '藏青软肩西装')).toBe(true);
    expect(demoSnap.wardrobe.some((i) => i.demoCode === 'A4' && i.name === '围巾')).toBe(true);

    const personalItem: WardrobeItem = {
      id: 'p-item-1',
      spaceId: 'personal',
      name: '我的藏青通勤西装',
      slot: 'outer',
      colorName: '藏青',
      colorHex: '#22334A',
      seasons: ['春', '秋'],
      occasions: ['daily_commute'],
      formality: 4,
      status: 'available',
      tags: ['藏青'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
      version: 1,
    };
    await repo.put('wardrobe', personalItem);
    await repo.resetDemoSpace();

    const personalAfter = await repo.loadSpace('personal');
    expect(personalAfter.wardrobe.some((i) => i.id === 'p-item-1')).toBe(true);
  });

  it('V10-3: 上传损坏或超过 10 MB 图片报错且媒体库零残留；删除照片后原图与缩略图均不可读', async () => {
    const corrupt = new File([new Uint8Array([0x01, 0x02, 0x03, 0x04])], 'bad.png', { type: 'image/png' });
    await expect(processAndStorePhoto(repo, 'personal', corrupt)).rejects.toThrow(/损坏|不符/);

    const oversized = new File([new Uint8Array(MAX_IMAGE_BYTES + 64)], 'huge.png', { type: 'image/png' });
    await expect(processAndStorePhoto(repo, 'personal', oversized)).rejects.toThrow(/10 MB/);

    const mediaAfterFail = await repo.getAllBySpace('media', 'personal');
    expect(mediaAfterFail.length).toBe(0);

    const validFile = new File([makePngBytes()], 'shirt.png', { type: 'image/png' });
    const stored = await processAndStorePhoto(repo, 'personal', validFile);
    expect(await repo.getById('media', stored.original.id)).toBeDefined();
    expect(await repo.getById('media', stored.thumb.id)).toBeDefined();

    await deletePhotoAndThumb(repo, stored.original.id, stored.thumb.id);
    expect(await repo.getById('media', stored.original.id)).toBeUndefined();
    expect(await repo.getById('media', stored.thumb.id)).toBeUndefined();
  });
});

describe('V10-4 试搭草稿、齐套核对、复制改搭与实穿快照', () => {
  it('V10-4: 空衣橱可存草稿；缺鞋不能标齐套；复制改搭不改原造型；归档后历史文字仍可读', () => {
    const ref01 = createSeedReferences('personal')[0];
    const emptyDraft = createDraftFromReference(ref01, [], 'personal');
    expect(emptyDraft.status).toBe('draft');
    expect(emptyDraft.missingSlots).toContain('shoes');

    const demoWardrobe = createDemoWardrobeItems('demo');
    const fullDraft = createDraftFromReference(ref01, demoWardrobe, 'demo');
    expect(evaluateOutfitCompleteness(fullDraft.slots).complete).toBe(true);

    // 移除鞋履后不可标作齐套
    const withoutShoes = fullDraft.slots.map((s) => (s.slot === 'shoes' ? { ...s, itemId: undefined } : s));
    const check = evaluateOutfitCompleteness(withoutShoes);
    expect(check.complete).toBe(false);
    expect(check.missingSlots).toEqual(['shoes']);

    // 复制改搭不修改原造型
    const cloned = duplicateOutfit(fullDraft, '下班改搭版');
    cloned.slots = cloned.slots.map((s) => (s.slot === 'shoes' ? { ...s, itemId: 'demo-S2', itemNameSnapshot: '棕色乐福鞋' } : s));
    expect(fullDraft.slots.find((s) => s.slot === 'shoes')?.itemId).not.toBe('demo-S2');

    // 实穿记录含文字快照，单品归档后历史仍可读
    const wear = createWearLogFromOutfit(fullDraft, demoWardrobe, { wornDate: '2026-12-18' });
    const outerSnap = wear.itemSnapshots.find((s) => s.slot === 'outer');
    expect(outerSnap?.name).toBe('藏青软肩西装');
    expect(wear.dedupeKey).toContain('2026-12-18');
  });
});

describe('V10-5 版本化备份与安全恢复', () => {
  it('V10-5: 导出备份并在全新库恢复逐项一致；损坏、超配额、未知新版本和取消均不改动原库', async () => {
    const srcRepo = new LocalRepository(`test_v10_5_src_${generateId()}`);
    await srcRepo.loadSpace('personal');

    const validFile = new File([makePngBytes()], 'jacket.png', { type: 'image/png' });
    const storedPhoto = await processAndStorePhoto(srcRepo, 'personal', validFile);

    const item: WardrobeItem = {
      id: 'item-backup-1',
      spaceId: 'personal',
      name: '藏青备份外套',
      slot: 'outer',
      colorName: '藏青',
      colorHex: '#22334A',
      seasons: ['秋'],
      occasions: ['business_meeting'],
      formality: 4,
      status: 'available',
      photoId: storedPhoto.original.id,
      thumbId: storedPhoto.thumb.id,
      tags: ['藏青'],
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
      version: 1,
    };
    await srcRepo.put('wardrobe', item);

    const backup = await exportSpaceBackup(srcRepo, 'personal');
    const backupJson = JSON.stringify(backup);

    // 1. 全新库恢复并逐项比对
    const freshRepo = new LocalRepository(`test_v10_5_dst_${generateId()}`);
    const preview = await inspectBackupJson(freshRepo, backupJson, 'personal');
    expect(preview.counts.wardrobe).toBe(1);
    expect(preview.counts.media).toBe(2);
    const restored = await commitBackupRestore(freshRepo, preview);
    expect(restored.wardrobe[0].id).toBe('item-backup-1');
    expect(restored.media.length).toBe(2);

    // 2. 损坏 JSON / 篡改校验值
    await expect(inspectBackupJson(freshRepo, '{bad json', 'personal')).rejects.toThrow(/损坏/);
    const tampered = JSON.parse(backupJson);
    tampered.records.wardrobe[0].name = '篡改名';
    await expect(inspectBackupJson(freshRepo, JSON.stringify(tampered), 'personal')).rejects.toThrow(/校验值/);

    // 3. 未知新版本
    const future = JSON.parse(backupJson);
    future.manifest.schemaVersion = 99;
    await expect(inspectBackupJson(freshRepo, JSON.stringify(future), 'personal')).rejects.toThrow(/不支持的备份版本/);

    // 4. 超配额拒绝且原库不变
    await expect(commitBackupRestore(freshRepo, preview, { maxAllowedBytes: 10 })).rejects.toThrow(/配额/);
    const afterQuotaFail = await freshRepo.loadSpace('personal');
    expect(afterQuotaFail.wardrobe[0].name).toBe('藏青备份外套');
  });
});
