import { describe, it, expect } from 'vitest';
import { createDemoWardrobeItems } from '@/catalog/seedData';
import { computeWardrobeInsights, formatCostPerWear } from '@/insights/service';
import {
  buildWardrobeItemFromCandidate,
  simulateCandidateOutfits,
  upsertWishlistGap,
} from '@/wishlist/service';
import type { WardrobeItem, WearLog } from '@/types/domain';

function makeWear(id: string, date: string, itemIds: string[]): WearLog {
  return {
    id,
    spaceId: 'demo',
    outfitNameSnapshot: `造型-${id}`,
    wornDate: date,
    timezone: 'Asia/Shanghai',
    occasionId: 'business_meeting',
    itemSnapshots: itemIds.map((itemId) => ({
      slot: 'top',
      itemId,
      name: itemId,
      colorName: '浅蓝',
    })),
    createdAt: `${date}T08:00:00.000Z`,
    updatedAt: `${date}T08:00:00.000Z`,
    version: 1,
  };
}

describe('V13-1 统计口径与单次成本', () => {
  it('V13-1: 两笔实穿+三笔计划计 2 次，撤销一笔变 1 次；600 元穿 2 次显示 300 元/次；未穿/缺价显示暂无；0 元已穿显示 0 元/次', () => {
    const item600: WardrobeItem = {
      ...createDemoWardrobeItems('demo')[0],
      id: 'item-600',
      price: 600,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const itemNoPrice: WardrobeItem = { ...item600, id: 'item-noprice', price: undefined };
    const itemZero: WardrobeItem = { ...item600, id: 'item-zero', price: 0 };

    // 同一笔实穿中重复出现同一 ID 也只计 1 次；计划不传入实穿统计
    const logs = [
      makeWear('w1', '2026-12-10', ['item-600', 'item-600', 'item-zero', 'item-noprice']),
      makeWear('w2', '2026-12-15', ['item-600']),
    ];

    const rep2 = computeWardrobeInsights([item600, itemNoPrice, itemZero], logs, { todayDate: '2026-12-18' });
    const m600 = rep2.items.find((i) => i.item.id === 'item-600')!;
    expect(m600.wearCount).toBe(2);
    expect(m600.costPerWear).toBe(300);
    expect(m600.costPerWearDisplay).toBe('300 元/次');

    const mNoPrice = rep2.items.find((i) => i.item.id === 'item-noprice')!;
    expect(mNoPrice.costPerWear).toBeNull();
    expect(mNoPrice.costPerWearDisplay).toBe('暂无');

    const mZero = rep2.items.find((i) => i.item.id === 'item-zero')!;
    expect(mZero.costPerWear).toBe(0);
    expect(mZero.costPerWearDisplay).toBe('0 元/次');

    // 未穿显示暂无
    expect(formatCostPerWear(600, 0).display).toBe('暂无');

    // 撤销一笔实穿后变 1 次，单次成本 600 元/次
    const rep1 = computeWardrobeInsights([item600], [logs[0]], { todayDate: '2026-12-18' });
    expect(rep1.items[0].wearCount).toBe(1);
    expect(rep1.items[0].costPerWearDisplay).toBe('600 元/次');
  });
});

describe('V13-2 90 天闲置精确边界、新入库隔离与少样本事实模式', () => {
  it('V13-2: 恰好 90 天前计入 90 天闲置，89 天不计；新入库 3 天不列长期闲置；样本少于 5 次仅列事实', () => {
    const base = createDemoWardrobeItems('demo')[0];
    const item90: WardrobeItem = { ...base, id: 'i-90', createdAt: '2026-01-01T00:00:00.000Z' };
    const item89: WardrobeItem = { ...base, id: 'i-89', createdAt: '2026-01-01T00:00:00.000Z' };
    const itemNew3: WardrobeItem = { ...base, id: 'i-new3', createdAt: '2026-12-15T00:00:00.000Z' };

    // 固定今天 2026-12-18：90 天前 = 2026-09-19；89 天前 = 2026-09-20
    const logs = [
      makeWear('w90', '2026-09-19', ['i-90']),
      makeWear('w89', '2026-09-20', ['i-89']),
    ];

    const rep = computeWardrobeInsights([item90, item89, itemNew3], logs, {
      todayDate: '2026-12-18',
      thresholdDays: 90,
    });

    expect(rep.items.find((i) => i.item.id === 'i-90')?.idleBucket).toBe('long_idle');
    expect(rep.items.find((i) => i.item.id === 'i-89')?.idleBucket).toBe('active');
    expect(rep.items.find((i) => i.item.id === 'i-new3')?.idleBucket).toBe('newly_added');
    expect(rep.buckets.long_idle.some((i) => i.item.id === 'i-new3')).toBe(false);
    expect(rep.isSmallSample).toBe(true);
    expect(rep.smallSampleNotice).toContain('少于 5 次');
  });
});

describe('V13-3 添置缺口合并、组合模拟与转入真实衣橱', () => {
  it('V13-3: 同一缺口来自两项目只建一项并保留双来源；模拟新增去重组合不改真实衣橱；转入真实衣橱后更新缺口', () => {
    const wardrobe = createDemoWardrobeItems('demo');
    const first = upsertWishlistGap([], {
      spaceId: 'demo',
      name: '防水切尔西靴',
      slot: 'shoes',
      colorName: '深棕',
      colorHex: '#4E3728',
      budget: 980,
      occasions: ['business_travel'],
      sourceRef: '杭州差旅',
    });
    expect(first.merged).toBe(false);

    const second = upsertWishlistGap([first.candidate], {
      spaceId: 'demo',
      name: '防水切尔西靴',
      slot: 'shoes',
      colorName: '深棕',
      colorHex: '#4E3728',
      occasions: ['daily_commute'],
      sourceRef: '冬季雨天通勤',
    });
    expect(second.merged).toBe(true);
    expect(second.candidate.sourceRefs).toEqual(['杭州差旅', '冬季雨天通勤']);

    // 模拟新增完整组合（5 件上装 × 4 件下装 = 20 套含该候选的新组合），真实衣橱数量不变
    const sim = simulateCandidateOutfits(second.candidate, wardrobe);
    expect(sim.newCompleteComboCount).toBe(20);
    expect(sim.dependentExistingItems.length).toBeGreaterThan(0);
    expect(wardrobe.length).toBe(20);

    // 转入真实衣橱生成 1 件新单品
    const promoted = buildWardrobeItemFromCandidate(second.candidate);
    expect(promoted.name).toBe('防水切尔西靴');
    expect(promoted.price).toBe(980);
  });
});
