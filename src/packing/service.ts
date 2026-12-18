import type { PlanEntry, SlotType, StyleProject, WardrobeItem } from '@/types/domain';
import { SLOT_SHORT_LABELS, STATUS_LABELS } from '@/catalog/taxonomy';

export interface PackingItemRow {
  itemId: string;
  name: string;
  slot: SlotType;
  colorName: string;
  colorHex?: string;
  unitLabel: string; // 鞋履按“1 双”，其余按“1 件”
  wornDaysCount: number;
  checked: boolean;
}

export interface PackingDiff {
  addedIds: string[];
  removedIds: string[];
}

export interface PackingListResult {
  totalUniqueCount: number;
  wornOnDeparture: PackingItemRow[];
  packedInBag: PackingItemRow[];
  extraReminders: string[];
  gaps: string[];
  rewearConflicts: string[];
  diff?: PackingDiff;
}

/**
 * 行李清单派生引擎（说明书 §2.4 & V12-3）：
 * - 严格按单品 ID 合并去重（两件同名单品因 ID 不同独立计数）
 * - 鞋履按双计，区分「出发身上穿」与「另装箱」
 * - 贴身衣物、袜子、雨具另列提醒
 * - 禁止复穿的品类在多日出现同一 ID 时标出复穿冲突
 * - 保留未变项目勾选，并在传入上一版 itemId 集合时计算差异
 */
export function buildPackingList(
  project: StyleProject,
  projectPlans: PlanEntry[],
  wardrobe: WardrobeItem[],
  previousAllItemIds?: string[],
): PackingListResult {
  const itemMap = new Map(wardrobe.map((w) => [w.id, w]));
  const checkedSet = new Set(project.checkedPackingItemIds);

  // 按日期排序以确定出发日
  const sortedPlans = [...projectPlans].sort((a, b) => (a.planDate ?? '9999').localeCompare(b.planDate ?? '9999'));
  const departurePlan = sortedPlans.find((p) => p.isDepartureWear) ?? sortedPlans[0];
  const departureItemIds = new Set<string>();
  if (departurePlan) {
    for (const s of departurePlan.slots) {
      if (s.itemId) departureItemIds.add(s.itemId);
    }
  }

  const dayUsage = new Map<string, Set<string>>();
  const metaByItemId = new Map<
    string,
    { name: string; slot: SlotType; colorName: string; colorHex?: string }
  >();
  const gaps: string[] = [];

  for (let idx = 0; idx < sortedPlans.length; idx++) {
    const plan = sortedPlans[idx];
    const dayKey = plan.planDate ?? `unscheduled-${idx}`;
    for (const s of plan.slots) {
      if (!s.itemId) {
        gaps.push(`${plan.planDate ?? '待安排'}（${plan.outfitNameSnapshot}）缺少${SLOT_SHORT_LABELS[s.slot]}`);
        continue;
      }
      const live = itemMap.get(s.itemId);
      if (live && live.status !== 'available') {
        gaps.push(`「${live.name}」当前${STATUS_LABELS[live.status]}，出行前需处理或替换`);
      }
      if (!metaByItemId.has(s.itemId)) {
        metaByItemId.set(s.itemId, {
          name: live?.name ?? s.itemNameSnapshot,
          slot: live?.slot ?? s.slot,
          colorName: live?.colorName ?? s.colorNameSnapshot,
          colorHex: live?.colorHex ?? s.colorHexSnapshot,
        });
      }
      const set = dayUsage.get(s.itemId) ?? new Set<string>();
      set.add(dayKey);
      dayUsage.set(s.itemId, set);
    }
  }

  const wornOnDeparture: PackingItemRow[] = [];
  const packedInBag: PackingItemRow[] = [];
  const rewearConflicts: string[] = [];

  for (const [itemId, meta] of metaByItemId.entries()) {
    const daysCount = dayUsage.get(itemId)?.size ?? 1;
    const row: PackingItemRow = {
      itemId,
      name: meta.name,
      slot: meta.slot,
      colorName: meta.colorName,
      colorHex: meta.colorHex,
      unitLabel: meta.slot === 'shoes' ? '1 双' : '1 件',
      wornDaysCount: daysCount,
      checked: checkedSet.has(itemId),
    };

    if (departureItemIds.has(itemId)) {
      wornOnDeparture.push(row);
    } else {
      packedInBag.push(row);
    }

    // 复穿冲突核对
    if (daysCount > 1) {
      if (meta.slot === 'top' && !project.constraints.allowRewearTops) {
        rewearConflicts.push(`内搭「${meta.name}」在 ${daysCount} 天重复出现，但项目设置为内搭不复穿`);
      }
      if (meta.slot === 'bottom' && !project.constraints.allowRewearBottoms) {
        rewearConflicts.push(`下装「${meta.name}」在 ${daysCount} 天重复出现，但项目禁止下装复穿`);
      }
      if (meta.slot === 'shoes' && !project.constraints.allowRewearShoes) {
        rewearConflicts.push(`鞋履「${meta.name}」在 ${daysCount} 天重复出现，但项目禁止鞋履复穿`);
      }
    }
  }

  // 外套数量限制检查
  const outerCount = [...metaByItemId.values()].filter((m) => m.slot === 'outer').length;
  if (project.constraints.maxOuters && outerCount > project.constraints.maxOuters) {
    rewearConflicts.push(`共用到 ${outerCount} 件外套，超过项目上限（${project.constraints.maxOuters} 件）`);
  }

  const dayCount = Math.max(1, new Set(sortedPlans.map((p, i) => p.planDate ?? `d-${i}`)).size);
  const extraReminders = [
    `贴身衣物：建议备足 ${dayCount} 套（另加 1 套备用）`,
    `袜子：建议携带 ${dayCount} 双`,
    project.constraints.rainExpected ? '雨具提醒：行程有降雨预期，请携带折叠伞或防泼水外层' : '雨具提醒：出发前再核对一次当地天气决定是否带伞',
  ];

  const currentIds = Array.from(metaByItemId.keys());
  let diff: PackingDiff | undefined;
  if (previousAllItemIds) {
    const prevSet = new Set(previousAllItemIds);
    const curSet = new Set(currentIds);
    diff = {
      addedIds: currentIds.filter((id) => !prevSet.has(id)),
      removedIds: previousAllItemIds.filter((id) => !curSet.has(id)),
    };
  }

  return {
    totalUniqueCount: currentIds.length,
    wornOnDeparture,
    packedInBag,
    extraReminders,
    gaps,
    rewearConflicts,
    diff,
  };
}
