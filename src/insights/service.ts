import type { OccasionId, WardrobeItem, WearLog } from '@/types/domain';
import { getLocalDateString } from '@/storage/id';

export type IdleThresholdDays = 30 | 90 | 180;
export type IdleBucket = 'active' | 'newly_added' | 'never_worn' | 'long_idle' | 'archived';

export interface ItemWearMetric {
  item: WardrobeItem;
  wearCount: number;
  lastWornDate: string | null;
  daysSinceLastWear: number | null;
  costPerWear: number | null; // null 表示暂无（未穿或缺失价格）
  costPerWearDisplay: string;
  idleBucket: IdleBucket;
  matchingLogIds: string[];
}

export interface FrequentCombo {
  key: string;
  names: string[];
  count: number;
  lastWornDate: string;
}

export interface OccasionColorSummary {
  occasionId: OccasionId;
  colorCounts: Array<{ colorName: string; count: number }>;
  avgComfort: number | null;
  rewearYesRate: number | null;
  sampleCount: number;
}

export interface WardrobeInsightsReport {
  totalWearLogs: number;
  isSmallSample: boolean; // 样本少于 5 次仅列事实，不做趋势结论
  smallSampleNotice?: string;
  items: ItemWearMetric[];
  buckets: Record<IdleBucket, ItemWearMetric[]>;
  frequentCombos: FrequentCombo[];
  occasionSummaries: OccasionColorSummary[];
}

/** 计算两个本地日历日期（YYYY-MM-DD）的天数差（to - from） */
export function daysBetweenLocalDates(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = toDate.slice(0, 10).split('-').map(Number);
  const utcFrom = Date.UTC(fy, fm - 1, fd);
  const utcTo = Date.UTC(ty, tm - 1, td);
  return Math.round((utcTo - utcFrom) / (24 * 60 * 60 * 1000));
}

/** 格式化单次成本（说明书 §2.8 & V13-1：未穿或无价显示「暂无」，0 元已穿显示「0」，保留两位小数或整元） */
export function formatCostPerWear(price: number | undefined, wearCount: number): { value: number | null; display: string } {
  if (wearCount <= 0 || price === undefined || price === null || Number.isNaN(price)) {
    return { value: null, display: '暂无' };
  }
  if (price === 0) {
    return { value: 0, display: '0 元/次' };
  }
  const cpw = Number((price / wearCount).toFixed(2));
  const formatted = Number.isInteger(cpw) ? String(cpw) : cpw.toFixed(2);
  return { value: cpw, display: `${formatted} 元/次` };
}

/**
 * 统计衣橱实穿、单次成本、闲置分类与场合偏好（说明书 §2.8 & V13-1/V13-2）：
 * - 仅统计已确认的 WearLog（计划、试穿、分享绝不计入）
 * - 每笔实穿记录内同一单品 ID 最多计 1 次
 * - 恰好 thresholdDays 天前最后穿着计入长期闲置，thresholdDays - 1 不计
 * - 新入库 <= 14 天且无实穿归入 newly_added，不列长期闲置
 * - 样本 < 5 次仅列原始事实
 */
export function computeWardrobeInsights(
  wardrobe: WardrobeItem[],
  wearLogs: WearLog[],
  options?: {
    todayDate?: string;
    thresholdDays?: IdleThresholdDays;
    fromDate?: string;
    toDate?: string;
    newItemGraceDays?: number;
  },
): WardrobeInsightsReport {
  const todayDate = options?.todayDate ?? getLocalDateString();
  const thresholdDays = options?.thresholdDays ?? 90;
  const graceDays = options?.newItemGraceDays ?? 14;

  const filteredLogs = wearLogs.filter((log) => {
    if (options?.fromDate && log.wornDate < options.fromDate) return false;
    if (options?.toDate && log.wornDate > options.toDate) return false;
    return true;
  });

  // 按单品聚合（每笔记录同一 itemId 去重只计一次）
  const perItemLogs = new Map<string, WearLog[]>();
  const comboMap = new Map<string, { names: string[]; count: number; lastWornDate: string }>();

  for (const log of filteredLogs) {
    const seenInLog = new Set<string>();
    const comboIds: string[] = [];
    const comboNames: string[] = [];

    for (const snap of log.itemSnapshots) {
      if (seenInLog.has(snap.itemId)) continue;
      seenInLog.add(snap.itemId);
      const list = perItemLogs.get(snap.itemId) ?? [];
      list.push(log);
      perItemLogs.set(snap.itemId, list);
      comboIds.push(snap.itemId);
      comboNames.push(snap.name);
    }

    if (comboIds.length >= 2) {
      const key = [...comboIds].sort().join('|');
      const existing = comboMap.get(key);
      if (existing) {
        existing.count += 1;
        if (log.wornDate > existing.lastWornDate) existing.lastWornDate = log.wornDate;
      } else {
        comboMap.set(key, { names: comboNames, count: 1, lastWornDate: log.wornDate });
      }
    }
  }

  const buckets: Record<IdleBucket, ItemWearMetric[]> = {
    active: [],
    newly_added: [],
    never_worn: [],
    long_idle: [],
    archived: [],
  };

  const items: ItemWearMetric[] = wardrobe.map((item) => {
    const logs = perItemLogs.get(item.id) ?? [];
    const wearCount = logs.length;
    const lastWornDate = logs.reduce<string | null>(
      (latest, l) => (!latest || l.wornDate > latest ? l.wornDate : latest),
      null,
    );
    const daysSinceLastWear = lastWornDate ? daysBetweenLocalDates(lastWornDate, todayDate) : null;
    const cpw = formatCostPerWear(item.price, wearCount);

    let idleBucket: IdleBucket;
    if (item.status === 'archived') {
      idleBucket = 'archived';
    } else if (wearCount === 0) {
      const createdDate = item.createdAt.slice(0, 10);
      const daysSinceAdded = daysBetweenLocalDates(createdDate, todayDate);
      idleBucket = daysSinceAdded <= graceDays ? 'newly_added' : 'never_worn';
    } else if (daysSinceLastWear !== null && daysSinceLastWear >= thresholdDays) {
      idleBucket = 'long_idle';
    } else {
      idleBucket = 'active';
    }

    const metric: ItemWearMetric = {
      item,
      wearCount,
      lastWornDate,
      daysSinceLastWear,
      costPerWear: cpw.value,
      costPerWearDisplay: cpw.display,
      idleBucket,
      matchingLogIds: logs.map((l) => l.id),
    };
    buckets[idleBucket].push(metric);
    return metric;
  });

  items.sort((a, b) => b.wearCount - a.wearCount || a.item.id.localeCompare(b.item.id));

  const frequentCombos: FrequentCombo[] = [...comboMap.entries()]
    .map(([key, val]) => ({ key, ...val }))
    .sort((a, b) => b.count - a.count || b.lastWornDate.localeCompare(a.lastWornDate))
    .slice(0, 8);

  // 按场合统计颜色分布与复穿评价
  const occGroup = new Map<OccasionId, WearLog[]>();
  for (const log of filteredLogs) {
    if (!log.occasionId) continue;
    const arr = occGroup.get(log.occasionId) ?? [];
    arr.push(log);
    occGroup.set(log.occasionId, arr);
  }

  const occasionSummaries: OccasionColorSummary[] = [...occGroup.entries()].map(([occasionId, logs]) => {
    const colorCounter = new Map<string, number>();
    let comfortSum = 0;
    let comfortCount = 0;
    let rewearYes = 0;
    let rewearRated = 0;

    for (const log of logs) {
      for (const s of log.itemSnapshots) {
        colorCounter.set(s.colorName, (colorCounter.get(s.colorName) ?? 0) + 1);
      }
      if (typeof log.comfort === 'number') {
        comfortSum += log.comfort;
        comfortCount += 1;
      }
      if (typeof log.wouldRewear === 'boolean') {
        rewearRated += 1;
        if (log.wouldRewear) rewearYes += 1;
      }
    }

    return {
      occasionId,
      colorCounts: [...colorCounter.entries()]
        .map(([colorName, count]) => ({ colorName, count }))
        .sort((a, b) => b.count - a.count),
      avgComfort: comfortCount > 0 ? Number((comfortSum / comfortCount).toFixed(1)) : null,
      rewearYesRate: rewearRated > 0 ? Math.round((rewearYes / rewearRated) * 100) : null,
      sampleCount: logs.length,
    };
  });

  const isSmallSample = filteredLogs.length < 5;
  return {
    totalWearLogs: filteredLogs.length,
    isSmallSample,
    smallSampleNotice: isSmallSample
      ? `当前仅有 ${filteredLogs.length} 条实穿记录（少于 5 次），仅展示原始实穿事实，不推导风格偏好结论。`
      : undefined,
    items,
    buckets,
    frequentCombos,
    occasionSummaries,
  };
}
