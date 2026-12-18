import { describe, it, expect } from 'vitest';
import { createDemoWardrobeItems, createSeedElements } from '@/catalog/seedData';
import { OCCASIONS } from '@/catalog/taxonomy';
import {
  createDefaultOccasionContext,
  getSingleSlotAlternatives,
  recommendOutfits,
} from '@/recommend/engine';
import type { WearLog } from '@/types/domain';

describe('V11-1 场合与偏好隔离', () => {
  it('V11-1: 十类场合均有默认正式度与活动，修改商务会面硬约束不影响朋友聚会，硬约束优先于软偏好', () => {
    expect(OCCASIONS.length).toBe(10);
    const biz = createDefaultOccasionContext('business_meeting');
    const gather = createDefaultOccasionContext('friends_gathering');

    biz.hardConstraints.requireCollar = true;
    biz.lockedItemIds = ['demo-O1'];
    gather.lockedItemIds = ['demo-O3'];

    expect(gather.hardConstraints.requireCollar).toBe(false);
    expect(gather.lockedItemIds).toEqual(['demo-O3']);

    // 硬约束优先于软偏好：商务会面要求有领 + 禁运动鞋，即使避开浅蓝/深棕，仍优先满足硬约束产出合规搭配
    const wardrobe = createDemoWardrobeItems('demo');
    const elements = createSeedElements('demo');
    biz.avoidColors = ['浅蓝', '纯白'];
    const res = recommendOutfits(wardrobe, elements, [], biz);
    expect(res.outfits.length).toBeGreaterThan(0);
    for (const rec of res.outfits) {
      const top = rec.slots.find((s) => s.slot === 'top');
      expect(top?.itemNameSnapshot).toMatch(/衬衫/);
      const shoes = rec.slots.find((s) => s.slot === 'shoes');
      expect(shoes?.itemNameSnapshot).not.toMatch(/运动鞋|步行鞋/);
    }
  });
});

describe('V11-2 一件藏青外套三场合搭配、只换鞋与锁定待洗冲突', () => {
  const wardrobe = createDemoWardrobeItems('demo');
  const elements = createSeedElements('demo');

  it('V11-2: 锁定 O1 藏青软肩西装，分别在商务会面、朋友聚会、周末出游生成目标首选搭配', () => {
    // 1. 商务会面 -> 优先 T1 浅蓝衬衫 / B1 炭灰西裤 / S1 深棕德比鞋
    const bizCtx = createDefaultOccasionContext('business_meeting');
    bizCtx.lockedItemIds = ['demo-O1'];
    bizCtx.season = '春';
    const bizRes = recommendOutfits(wardrobe, elements, [], bizCtx);
    expect(bizRes.outfits.length).toBeGreaterThan(0);
    expect(bizRes.outfits.length).toBeLessThanOrEqual(3);
    const bizIds = bizRes.outfits[0].slots.map((s) => s.itemId);
    expect(bizIds).toContain('demo-O1');
    expect(bizIds).toContain('demo-T1');
    expect(bizIds).toContain('demo-B1');
    expect(bizIds).toContain('demo-S1');

    // 2. 朋友聚会（下班聚餐）-> 优先 T2 米白细针织 / B2 深蓝牛仔裤 / S2 棕色乐福鞋
    const gatherCtx = createDefaultOccasionContext('friends_gathering');
    gatherCtx.lockedItemIds = ['demo-O1'];
    gatherCtx.season = '春';
    const gatherRes = recommendOutfits(wardrobe, elements, [], gatherCtx);
    const gatherIds = gatherRes.outfits[0].slots.map((s) => s.itemId);
    expect(gatherIds).toContain('demo-O1');
    expect(gatherIds).toContain('demo-T2');
    expect(gatherIds).toContain('demo-B2');
    expect(gatherIds).toContain('demo-S2');

    // 3. 周末出游（看展）-> 优先 T3 白 T / B3 卡其直筒裤 / S3 白色步行鞋
    const outCtx = createDefaultOccasionContext('weekend_outing');
    outCtx.lockedItemIds = ['demo-O1'];
    outCtx.season = '春';
    outCtx.walkingLevel = 'high';
    const outRes = recommendOutfits(wardrobe, elements, [], outCtx);
    const outIds = outRes.outfits[0].slots.map((s) => s.itemId);
    expect(outIds).toContain('demo-O1');
    expect(outIds).toContain('demo-T3');
    expect(outIds).toContain('demo-B3');
    expect(outIds).toContain('demo-S3');
  });

  it('V11-2: 只换鞋时其余槽位 ID 完全相同；仅有一套可用时只返回一套；锁定件待洗提示解锁且不静默换掉', () => {
    const bizCtx = createDefaultOccasionContext('business_meeting');
    bizCtx.lockedItemIds = ['demo-O1'];
    const res = recommendOutfits(wardrobe, elements, [], bizCtx);
    const first = res.outfits[0];

    const alt = getSingleSlotAlternatives(first.slots, 'shoes', wardrobe, elements, [], bizCtx);
    expect(alt.alternatives.length).toBeGreaterThan(0);
    const swapped = first.slots.map((s) => (s.slot === 'shoes' ? { ...s, itemId: alt.alternatives[0].id } : s));
    for (const s of first.slots) {
      if (s.slot !== 'shoes') {
        expect(swapped.find((x) => x.slot === s.slot)?.itemId).toBe(s.itemId);
      }
    }

    // 仅有一套可用时只返回 1 套
    const minimalWardrobe = wardrobe.filter((w) => ['demo-O1', 'demo-T1', 'demo-B1', 'demo-S1'].includes(w.id));
    const singleRes = recommendOutfits(minimalWardrobe, elements, [], bizCtx);
    expect(singleRes.outfits.length).toBe(1);

    // 锁定件待洗：停止并提示解除锁定，绝不静默替换
    const laundryWardrobe = wardrobe.map((w) => (w.id === 'demo-O1' ? { ...w, status: 'laundry' as const } : w));
    const conflictRes = recommendOutfits(laundryWardrobe, elements, [], bizCtx);
    expect(conflictRes.outfits.length).toBe(0);
    expect(conflictRes.conflict?.code).toBe('LOCKED_UNAVAILABLE');
    expect(conflictRes.conflict?.message).toContain('藏青软肩西装');
  });
});

describe('V11-3 实穿反馈影响排序与撤销恢复', () => {
  it('V11-3: 标记某鞋不舒适后排序降低并展示原因，删除评价后恢复；无评分不等于差评', () => {
    const wardrobe = createDemoWardrobeItems('demo');
    const elements = createSeedElements('demo');
    const ctx = createDefaultOccasionContext('business_meeting');
    ctx.lockedItemIds = ['demo-O1'];

    // 无评分的实穿记录不视为差评
    const unratedLog: WearLog = {
      id: 'w-unrated',
      spaceId: 'demo',
      outfitNameSnapshot: '商务测试',
      wornDate: '2026-12-17',
      timezone: 'Asia/Shanghai',
      itemSnapshots: [{ slot: 'shoes', itemId: 'demo-S1', name: '深棕德比鞋', colorName: '深棕' }],
      createdAt: '2026-12-17T08:00:00.000Z',
      updatedAt: '2026-12-17T08:00:00.000Z',
      version: 1,
    };
    const resUnrated = recommendOutfits(wardrobe, elements, [unratedLog], ctx);
    expect(resUnrated.outfits[0].slots.find((s) => s.slot === 'shoes')?.itemId).toBe('demo-S1');
    expect(resUnrated.outfits[0].feedbackWarnings.length).toBe(0);

    // 标记 S1 德比鞋磨脚不舒适（comfort=1, wouldRewear=false）-> 排序下降，棕色乐福鞋 S2 升至第一
    const badShoeLog: WearLog = {
      ...unratedLog,
      id: 'w-bad-shoe',
      comfort: 1,
      wouldRewear: false,
      note: '鞋后跟磨脚',
    };
    const resAfterBad = recommendOutfits(wardrobe, elements, [badShoeLog], ctx);
    expect(resAfterBad.outfits[0].slots.find((s) => s.slot === 'shoes')?.itemId).toBe('demo-S2');

    // 删除该评价后恢复 S1 首位
    const resRestored = recommendOutfits(wardrobe, elements, [], ctx);
    expect(resRestored.outfits[0].slots.find((s) => s.slot === 'shoes')?.itemId).toBe('demo-S1');
  });
});
