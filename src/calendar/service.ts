import type { OccasionId, Outfit, PlanEntry, SpaceId, WardrobeItem, WearLog } from '@/types/domain';
import { STATUS_LABELS } from '@/catalog/taxonomy';
import { clonePlain, generateId, getLocalDateString, getLocalTimezone } from '@/storage/id';

export interface PlanConflict {
  planId: string;
  itemId: string;
  itemName: string;
  reason: string;
}

/** 返回某日期所在周（周一至周日）的 7 个本地 YYYY-MM-DD 字符串 */
export function getWeekDates(anchorDateStr: string): string[] {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(y, m - 1, d + diffToMon);
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    out.push(getLocalDateString(cur));
  }
  return out;
}

/** 日期加减天（本地日历日期） */
export function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return getLocalDateString(new Date(y, m - 1, d + deltaDays));
}

/** 创建一条日程计划（不计入实穿记录） */
export function createPlanEntry(input: {
  spaceId: SpaceId;
  planDate: string | null;
  occasionId: OccasionId;
  outfit: Outfit;
  projectId?: string;
  isDepartureWear?: boolean;
  note?: string;
}): PlanEntry {
  const now = new Date().toISOString();
  return {
    id: generateId('plan'),
    spaceId: input.spaceId,
    planDate: input.planDate,
    timezone: getLocalTimezone(),
    occasionId: input.occasionId,
    outfitId: input.outfit.id,
    outfitNameSnapshot: input.outfit.name,
    slots: clonePlain(input.outfit.slots),
    projectId: input.projectId,
    isDepartureWear: Boolean(input.isDepartureWear),
    note: input.note?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

/** 移动日程到新日期（跨周/跨周末仅新日期出现） */
export function movePlanEntry(plan: PlanEntry, nextDate: string | null): PlanEntry {
  return {
    ...clonePlain(plan),
    planDate: nextDate,
    updatedAt: new Date().toISOString(),
    version: plan.version + 1,
  };
}

/** 复制日程到另一天（原日程不变） */
export function copyPlanEntry(plan: PlanEntry, targetDate: string | null): PlanEntry {
  const now = new Date().toISOString();
  return {
    ...clonePlain(plan),
    id: generateId('plan'),
    planDate: targetDate,
    isDepartureWear: false,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

/** 检测计划中引用的单品是否变为待洗/送修/归档（只标记冲突，绝不静默覆盖造型或计划） */
export function detectPlanConflicts(plans: PlanEntry[], wardrobe: WardrobeItem[]): PlanConflict[] {
  const itemMap = new Map(wardrobe.map((w) => [w.id, w]));
  const conflicts: PlanConflict[] = [];
  for (const plan of plans) {
    for (const s of plan.slots) {
      if (!s.itemId) continue;
      const item = itemMap.get(s.itemId);
      if (item && item.status !== 'available') {
        conflicts.push({
          planId: plan.id,
          itemId: item.id,
          itemName: item.name,
          reason: `「${item.name}」当前为${STATUS_LABELS[item.status]}，请手动调整该日计划或恢复可穿`,
        });
      }
    }
  }
  return conflicts;
}

/** 比较原计划与实穿记录之间的差异（临时换鞋时原计划不变） */
export function comparePlanWithActualWear(plan: PlanEntry, wearLogs: WearLog[]): {
  matchedLog?: WearLog;
  diffText?: string;
} {
  const matched = wearLogs.find((w) => w.planId === plan.id) ??
    (plan.planDate ? wearLogs.find((w) => w.wornDate === plan.planDate && w.outfitId === plan.outfitId) : undefined);
  if (!matched) return {};

  const planIds = new Map(plan.slots.filter((s) => s.itemId).map((s) => [s.slot, s.itemNameSnapshot]));
  const actualIds = new Map(matched.itemSnapshots.map((s) => [s.slot, s.name]));
  const changes: string[] = [];
  for (const [slot, pName] of planIds.entries()) {
    const aName = actualIds.get(slot);
    if (aName && aName !== pName) {
      changes.push(`原计划「${pName}」→ 实穿「${aName}」`);
    }
  }
  return {
    matchedLog: matched,
    diffText: changes.length > 0 ? changes.join('；') : '与原计划完全一致',
  };
}
