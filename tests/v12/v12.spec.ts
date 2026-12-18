import { describe, it, expect } from 'vitest';
import { createDemoWardrobeItems } from '@/catalog/seedData';
import {
  comparePlanWithActualWear,
  createPlanEntry,
  detectPlanConflicts,
  movePlanEntry,
} from '@/calendar/service';
import { createStyleProject, duplicateProjectWithPlans } from '@/projects/service';
import { buildPackingList } from '@/packing/service';
import { LocalRepository } from '@/storage/db';
import { generateId } from '@/storage/id';
import type { Outfit, PlanEntry, WardrobeItem, WearLog } from '@/types/domain';

function makeOutfitFromItems(name: string, items: WardrobeItem[]): Outfit {
  const now = '2026-12-18T00:00:00.000Z';
  return {
    id: generateId('outfit'),
    spaceId: 'demo',
    name,
    status: 'complete',
    occasionId: 'business_travel',
    slots: items.map((it) => ({
      slot: it.slot,
      itemId: it.id,
      itemNameSnapshot: it.name,
      colorNameSnapshot: it.colorName,
      colorHexSnapshot: it.colorHex,
      locked: false,
    })),
    missingSlots: [],
    notes: '',
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

describe('V12-1 日历移动、计划与实穿分离及冲突标记', () => {
  it('V12-1: 跨周末移动仅新日期出现且重开一致；计划不计实穿；临时换鞋原计划不变；待洗仅标冲突不静默覆盖', async () => {
    const repo = new LocalRepository(`test_v12_1_${generateId()}`);
    const wardrobe = createDemoWardrobeItems('demo');
    const byCode = new Map(wardrobe.map((w) => [w.demoCode!, w]));
    const outfit = makeOutfitFromItems('周五会面', [byCode.get('O1')!, byCode.get('T1')!, byCode.get('B1')!, byCode.get('S1')!]);

    // 1. 排入周五 2026-12-18，再跨周末移至下周一 2026-12-21
    const friPlan = createPlanEntry({ spaceId: 'demo', planDate: '2026-12-18', occasionId: 'business_meeting', outfit });
    await repo.put('plans', friPlan);
    const monPlan = movePlanEntry(friPlan, '2026-12-21');
    await repo.put('plans', monPlan);

    const reloaded = await repo.getAllBySpace<PlanEntry>('plans', 'demo');
    expect(reloaded.filter((p) => p.planDate === '2026-12-18').length).toBe(0);
    expect(reloaded.filter((p) => p.planDate === '2026-12-21').length).toBe(1);

    // 计划不计入实穿
    const wears = await repo.getAllBySpace<WearLog>('wearLogs', 'demo');
    expect(wears.length).toBe(0);

    // 临时换鞋记实穿后原计划不变，且能对照差异
    const actualWear: WearLog = {
      id: 'w-swap-shoe',
      spaceId: 'demo',
      outfitId: outfit.id,
      outfitNameSnapshot: outfit.name,
      planId: monPlan.id,
      wornDate: '2026-12-21',
      timezone: 'Asia/Shanghai',
      itemSnapshots: [
        { slot: 'outer', itemId: 'demo-O1', name: '藏青软肩西装', colorName: '藏青' },
        { slot: 'top', itemId: 'demo-T1', name: '浅蓝衬衫', colorName: '浅蓝' },
        { slot: 'bottom', itemId: 'demo-B1', name: '炭灰西裤', colorName: '炭灰' },
        { slot: 'shoes', itemId: 'demo-S2', name: '棕色乐福鞋', colorName: '焦糖棕' },
      ],
      createdAt: '2026-12-21T09:00:00.000Z',
      updatedAt: '2026-12-21T09:00:00.000Z',
      version: 1,
    };
    const cmp = comparePlanWithActualWear(monPlan, [actualWear]);
    expect(cmp.diffText).toContain('深棕德比鞋');
    expect(cmp.diffText).toContain('棕色乐福鞋');
    expect(monPlan.slots.find((s) => s.slot === 'shoes')?.itemId).toBe('demo-S1');

    // 待洗冲突仅标记，不静默替换原计划槽位
    const laundryWardrobe = wardrobe.map((w) => (w.id === 'demo-S1' ? { ...w, status: 'laundry' as const } : w));
    const conflicts = detectPlanConflicts([monPlan], laundryWardrobe);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].itemId).toBe('demo-S1');
    expect(monPlan.slots.find((s) => s.slot === 'shoes')?.itemId).toBe('demo-S1');
  });
});

describe('V12-2 主题项目（无日期、共享元素删除隔离、复制互不影响）', () => {
  it('V12-2: 无日期项目可保存；删其一保留另一项目与元素；复制项目换外套不影响原件', async () => {
    const repo = new LocalRepository(`test_v12_2_${generateId()}`);
    await repo.loadSpace('demo');

    const p1 = createStyleProject({
      spaceId: 'demo',
      name: '春季一衣多搭',
      kind: 'one_item_multi_wear',
      elementIds: ['el-navy-light-contrast'],
    });
    const p2 = createStyleProject({
      spaceId: 'demo',
      name: '春季衣橱整理',
      kind: 'seasonal',
      elementIds: ['el-navy-light-contrast'],
    });
    expect(p1.startDate).toBeUndefined();
    await repo.putMany('projects', [p1, p2]);

    // 删除 p1 后，p2 和元素 el-navy-light-contrast 完好保留
    await repo.delete('projects', p1.id);
    const snap = await repo.loadSpace('demo');
    expect(snap.projects.some((p) => p.id === p2.id)).toBe(true);
    expect(snap.elements.some((e) => e.id === 'el-navy-light-contrast')).toBe(true);

    // 复制项目并更改副本外套不影响原项目计划
    const wardrobe = createDemoWardrobeItems('demo');
    const byCode = new Map(wardrobe.map((w) => [w.demoCode!, w]));
    const plan = createPlanEntry({
      spaceId: 'demo',
      planDate: '2026-12-21',
      occasionId: 'business_travel',
      outfit: makeOutfitFromItems('D1', [byCode.get('O1')!, byCode.get('T3')!, byCode.get('B2')!, byCode.get('S3')!]),
      projectId: p2.id,
    });
    const dup = duplicateProjectWithPlans(p2, [plan], '副本换风衣');
    dup.clonedPlans[0].slots = dup.clonedPlans[0].slots.map((s) =>
      s.slot === 'outer' ? { ...s, itemId: 'demo-O2', itemNameSnapshot: '卡其风衣' } : s,
    );
    expect(plan.slots.find((s) => s.slot === 'outer')?.itemId).toBe('demo-O1');
  });
});

describe('V12-3 杭州三天差旅 8 件样例与同名单品/禁复穿核对', () => {
  it('V12-3: 三天样例共 8 件（穿 4 装 4）；第二天改第一天的鞋变 7 件（穿 4 装 3）；同名不同 ID 独立计数；禁复穿标冲突', () => {
    const wardrobe = createDemoWardrobeItems('demo');
    const byCode = new Map(wardrobe.map((w) => [w.demoCode!, w]));

    const trip = createStyleProject({
      spaceId: 'demo',
      name: '杭州差旅',
      kind: 'trip',
      startDate: '2026-12-21',
      endDate: '2026-12-23',
      constraints: { maxOuters: 1, allowRewearBottoms: true, allowRewearShoes: true, allowRewearTops: false },
    });

    const day1 = createPlanEntry({
      spaceId: 'demo',
      planDate: '2026-12-21',
      occasionId: 'business_travel',
      outfit: makeOutfitFromItems('Day1', [byCode.get('O1')!, byCode.get('T3')!, byCode.get('B2')!, byCode.get('S3')!]),
      projectId: trip.id,
      isDepartureWear: true,
    });
    const day2 = createPlanEntry({
      spaceId: 'demo',
      planDate: '2026-12-22',
      occasionId: 'business_meeting',
      outfit: makeOutfitFromItems('Day2', [byCode.get('O1')!, byCode.get('T1')!, byCode.get('B1')!, byCode.get('S1')!]),
      projectId: trip.id,
    });
    const day3 = createPlanEntry({
      spaceId: 'demo',
      planDate: '2026-12-23',
      occasionId: 'business_travel',
      outfit: makeOutfitFromItems('Day3', [byCode.get('O1')!, byCode.get('T2')!, byCode.get('B2')!, byCode.get('S3')!]),
      projectId: trip.id,
    });

    const list8 = buildPackingList(trip, [day1, day2, day3], wardrobe);
    expect(list8.totalUniqueCount).toBe(8);
    expect(list8.wornOnDeparture.length).toBe(4);
    expect(list8.packedInBag.length).toBe(4);
    expect(list8.rewearConflicts.length).toBe(0);

    // 第二天改用第一天的鞋 S3 -> 共 7 件，穿 4 装 3，diff 标出移除 demo-S1
    const prevIds = [...list8.wornOnDeparture, ...list8.packedInBag].map((r) => r.itemId);
    const day2Swapped: PlanEntry = {
      ...day2,
      slots: day2.slots.map((s) => (s.slot === 'shoes' ? { ...s, itemId: 'demo-S3', itemNameSnapshot: '白色步行鞋' } : s)),
    };
    const list7 = buildPackingList(trip, [day1, day2Swapped, day3], wardrobe, prevIds);
    expect(list7.totalUniqueCount).toBe(7);
    expect(list7.wornOnDeparture.length).toBe(4);
    expect(list7.packedInBag.length).toBe(3);
    expect(list7.diff?.removedIds).toEqual(['demo-S1']);

    // 两件同名单品（不同 ID）独立计数
    const secondWhiteTee: WardrobeItem = { ...byCode.get('T3')!, id: 'demo-T3-second' };
    const day3WithSecondTee: PlanEntry = {
      ...day3,
      slots: day3.slots.map((s) => (s.slot === 'top' ? { ...s, itemId: secondWhiteTee.id, itemNameSnapshot: secondWhiteTee.name } : s)),
    };
    const listSameName = buildPackingList(trip, [day1, day2, day3WithSecondTee], [...wardrobe, secondWhiteTee]);
    expect(listSameName.totalUniqueCount).toBe(8);

    // 禁止鞋履复穿时，S3 出现在多天则标出冲突
    const strictTrip = { ...trip, constraints: { ...trip.constraints, allowRewearShoes: false } };
    const strictList = buildPackingList(strictTrip, [day1, day2, day3], wardrobe);
    expect(strictList.rewearConflicts.some((c) => c.includes('白色步行鞋'))).toBe(true);
  });
});
