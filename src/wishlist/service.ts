import type { OccasionId, SlotType, SpaceId, WardrobeItem, WishlistCandidate } from '@/types/domain';
import { clonePlain, generateId } from '@/storage/id';

export function buildGapKey(slot: SlotType, colorName: string, name: string): string {
  return `${slot}::${colorName.trim().toLowerCase()}::${name.trim().toLowerCase()}`;
}

/**
 * 从搭配或项目缺口创建/合并添置候选（V13-3）：
 * 同一缺口来自两个项目时只建一项，并保留全部来源记录。
 */
export function upsertWishlistGap(
  existingList: WishlistCandidate[],
  input: {
    spaceId: SpaceId;
    name: string;
    slot: SlotType;
    colorName: string;
    colorHex: string;
    budget?: number;
    occasions: OccasionId[];
    sourceRef: string;
    notes?: string;
  },
): { candidate: WishlistCandidate; merged: boolean } {
  const gapKey = buildGapKey(input.slot, input.colorName, input.name);
  const found = existingList.find((c) => c.gapKey === gapKey && c.status === 'candidate');
  const now = new Date().toISOString();

  if (found) {
    const mergedSources = found.sourceRefs.includes(input.sourceRef)
      ? found.sourceRefs
      : [...found.sourceRefs, input.sourceRef];
    const mergedOccasions = Array.from(new Set([...found.occasions, ...input.occasions]));
    const updated: WishlistCandidate = {
      ...clonePlain(found),
      sourceRefs: mergedSources,
      occasions: mergedOccasions,
      budget: input.budget ?? found.budget,
      updatedAt: now,
      version: found.version + 1,
    };
    return { candidate: updated, merged: true };
  }

  const created: WishlistCandidate = {
    id: generateId('wish'),
    spaceId: input.spaceId,
    gapKey,
    name: input.name.trim(),
    slot: input.slot,
    colorName: input.colorName.trim(),
    colorHex: input.colorHex || '#263F57',
    budget: input.budget,
    currency: 'CNY',
    occasions: input.occasions.length ? input.occasions : ['daily_commute'],
    sourceRefs: [input.sourceRef],
    status: 'candidate',
    notes: input.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  return { candidate: created, merged: false };
}

/** 优先在现有衣橱中找同品类可替代单品 */
export function findWardrobeAlternativesForCandidate(
  candidate: WishlistCandidate,
  wardrobe: WardrobeItem[],
): WardrobeItem[] {
  return wardrobe.filter(
    (w) =>
      w.status === 'available' &&
      w.slot === candidate.slot &&
      (w.colorName === candidate.colorName ||
        w.occasions.some((o) => candidate.occasions.includes(o))),
  );
}

export interface SimulatedNewCombo {
  key: string;
  items: Array<{ id: string; name: string; slot: SlotType }>;
  dependsOnItemNames: string[];
}

export interface CandidateSimulationResult {
  candidateId: string;
  newCompleteComboCount: number;
  sampleCombos: SimulatedNewCombo[];
  dependentExistingItems: string[];
}

/**
 * 添置模拟（说明书 §2.8 & V13-3）：
 * 只统计「包含该候选且可穿」的新增去重完整组合（上装+下装+鞋履，若候选是外套则含该外套），
 * 并明示依赖哪些已有单品。绝不把候选写入真实衣橱或统计。
 */
export function simulateCandidateOutfits(
  candidate: WishlistCandidate,
  wardrobe: WardrobeItem[],
): CandidateSimulationResult {
  const available = wardrobe.filter((w) => w.status === 'available');
  const tops = available.filter((w) => w.slot === 'top');
  const bottoms = available.filter((w) => w.slot === 'bottom');
  const shoes = available.filter((w) => w.slot === 'shoes');

  const sampleCombos: SimulatedNewCombo[] = [];
  const seen = new Set<string>();
  const dependentSet = new Set<string>();

  const pushCombo = (items: Array<{ id: string; name: string; slot: SlotType }>) => {
    const key = items.map((i) => i.id).sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);
    const deps = items.filter((i) => i.id !== candidate.id).map((i) => i.name);
    for (const d of deps) dependentSet.add(d);
    if (sampleCombos.length < 12) {
      sampleCombos.push({ key, items, dependsOnItemNames: deps });
    }
  };

  if (candidate.slot === 'top') {
    for (const b of bottoms) {
      for (const s of shoes) {
        pushCombo([
          { id: candidate.id, name: candidate.name, slot: 'top' },
          { id: b.id, name: b.name, slot: 'bottom' },
          { id: s.id, name: s.name, slot: 'shoes' },
        ]);
      }
    }
  } else if (candidate.slot === 'bottom') {
    for (const t of tops) {
      for (const s of shoes) {
        pushCombo([
          { id: t.id, name: t.name, slot: 'top' },
          { id: candidate.id, name: candidate.name, slot: 'bottom' },
          { id: s.id, name: s.name, slot: 'shoes' },
        ]);
      }
    }
  } else if (candidate.slot === 'shoes') {
    for (const t of tops) {
      for (const b of bottoms) {
        pushCombo([
          { id: t.id, name: t.name, slot: 'top' },
          { id: b.id, name: b.name, slot: 'bottom' },
          { id: candidate.id, name: candidate.name, slot: 'shoes' },
        ]);
      }
    }
  } else if (candidate.slot === 'outer') {
    for (const t of tops) {
      for (const b of bottoms) {
        for (const s of shoes) {
          pushCombo([
            { id: candidate.id, name: candidate.name, slot: 'outer' },
            { id: t.id, name: t.name, slot: 'top' },
            { id: b.id, name: b.name, slot: 'bottom' },
            { id: s.id, name: s.name, slot: 'shoes' },
          ]);
        }
      }
    }
  } else if (candidate.slot === 'onepiece') {
    for (const s of shoes) {
      pushCombo([
        { id: candidate.id, name: candidate.name, slot: 'onepiece' },
        { id: s.id, name: s.name, slot: 'shoes' },
      ]);
    }
  }

  return {
    candidateId: candidate.id,
    newCompleteComboCount: seen.size,
    sampleCombos,
    dependentExistingItems: Array.from(dependentSet),
  };
}

/** 将候选一次性转为真实衣橱单品（不会重复转入） */
export function buildWardrobeItemFromCandidate(candidate: WishlistCandidate): WardrobeItem {
  const now = new Date().toISOString();
  return {
    id: generateId('item'),
    spaceId: candidate.spaceId,
    name: candidate.name,
    slot: candidate.slot,
    colorName: candidate.colorName,
    colorHex: candidate.colorHex,
    price: candidate.budget,
    currency: candidate.currency,
    seasons: ['春', '秋'],
    occasions: candidate.occasions,
    formality: 3,
    status: 'available',
    notes: candidate.notes || `由添置清单转入（来源：${candidate.sourceRefs.join('、')}）`,
    tags: [candidate.colorName],
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}
