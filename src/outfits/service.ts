import type {
  OccasionId,
  Outfit,
  OutfitSlotEntry,
  ReferenceLook,
  SlotType,
  SpaceId,
  WardrobeItem,
  WearItemSnapshot,
  WearLog,
} from '@/types/domain';
import { clonePlain, generateId, getLocalDateString, getLocalTimezone } from '@/storage/id';

export interface CompletenessResult {
  complete: boolean;
  missingSlots: SlotType[];
  reason?: string;
}

/**
 * 核对造型是否齐套（说明书 §2.8 & V10-4）：
 * 必需位置：（上装 + 下装，或连体衣）且必须有鞋履，且必需位置都绑定真实单品 ID。
 */
export function evaluateOutfitCompleteness(slots: OutfitSlotEntry[]): CompletenessResult {
  const filled = new Set<SlotType>();
  for (const s of slots) {
    if (s.itemId) {
      filled.add(s.slot);
    }
  }

  const missing: SlotType[] = [];
  const hasOnepiece = filled.has('onepiece');
  if (!hasOnepiece) {
    if (!filled.has('top')) missing.push('top');
    if (!filled.has('bottom')) missing.push('bottom');
  }
  if (!filled.has('shoes')) {
    missing.push('shoes');
  }

  if (missing.length > 0) {
    const labelMap: Record<SlotType, string> = {
      outer: '外套',
      top: '上装',
      bottom: '下装',
      onepiece: '连体衣',
      shoes: '鞋履',
      accessory: '配件',
    };
    return {
      complete: false,
      missingSlots: missing,
      reason: `缺少必需位置：${missing.map((m) => labelMap[m]).join('、')}，目前仅可保存为草稿`,
    };
  }

  return { complete: true, missingSlots: [] };
}

/** 从图鉴参考造型生成试搭草稿，尝试按位置与颜色关键词匹配自有可穿单品，找不到则留空待填 */
export function createDraftFromReference(
  look: ReferenceLook,
  wardrobe: WardrobeItem[],
  spaceId: SpaceId,
): Outfit {
  const available = wardrobe.filter((w) => w.status === 'available');
  const slots: OutfitSlotEntry[] = look.parts.map((part) => {
    const candidates = available.filter((w) => w.slot === part.slot);
    const best =
      candidates.find((w) => w.colorName === part.colorName) ??
      candidates.find((w) => part.label.includes(w.colorName) || w.name.includes(part.colorName)) ??
      candidates[0];

    if (best) {
      return {
        slot: part.slot,
        itemId: best.id,
        itemNameSnapshot: best.name,
        colorNameSnapshot: best.colorName,
        colorHexSnapshot: best.colorHex,
        locked: false,
        substituteNote: best.colorName === part.colorName ? '同色呼应' : `以${best.name}替代参考中的${part.label}`,
      };
    }

    return {
      slot: part.slot,
      itemId: undefined,
      itemNameSnapshot: `待补：${part.label}`,
      colorNameSnapshot: part.colorName,
      colorHexSnapshot: part.colorHex,
      locked: false,
      substituteNote: '当前衣橱暂无对应可穿单品，可先存草稿',
    };
  });

  const check = evaluateOutfitCompleteness(slots);
  const now = new Date().toISOString();
  return {
    id: generateId('outfit'),
    spaceId,
    name: `照着搭 · ${look.title}`,
    status: check.complete ? 'complete' : 'draft',
    referenceLookId: look.id,
    occasionId: look.occasions[0],
    slots,
    missingSlots: check.missingSlots,
    notes: `参考「${look.title}」的喜欢点：${look.favoritePoint}`,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

/** 复制一套造型用于改搭，确保原造型 ID 与内容完全不受影响 */
export function duplicateOutfit(source: Outfit, newName?: string): Outfit {
  const now = new Date().toISOString();
  return {
    ...clonePlain(source),
    id: generateId('outfit'),
    name: newName || `${source.name}（改搭版）`,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

/** 生成用于“今天穿了”防双击重复记账的去重键 */
export function buildWearDedupeKey(
  outfitId: string | undefined,
  wornDate: string,
  itemSnapshots: WearItemSnapshot[],
): string {
  const sortedIds = itemSnapshots
    .map((i) => i.itemId)
    .sort()
    .join(',');
  return `${wornDate}::${outfitId ?? 'adhoc'}::${sortedIds}`;
}

/** 构造一条实穿记录（仅存文字快照，不嵌入图片，归档单品后历史仍可读） */
export function createWearLogFromOutfit(
  outfit: Outfit,
  wardrobe: WardrobeItem[],
  options?: {
    wornDate?: string;
    occasionId?: OccasionId;
    note?: string;
    planId?: string;
    changedFromPlan?: string;
  },
): WearLog {
  const itemMap = new Map(wardrobe.map((w) => [w.id, w]));
  const snapshots: WearItemSnapshot[] = outfit.slots
    .filter((s) => Boolean(s.itemId))
    .map((s) => {
      const live = s.itemId ? itemMap.get(s.itemId) : undefined;
      return {
        slot: s.slot,
        itemId: s.itemId!,
        name: live?.name ?? s.itemNameSnapshot,
        colorName: live?.colorName ?? s.colorNameSnapshot,
        colorHex: live?.colorHex ?? s.colorHexSnapshot,
      };
    });

  if (snapshots.length === 0) {
    throw new Error('当前造型尚未绑定任何自有单品，请至少选入一件衣物后再记录实穿');
  }

  const wornDate = options?.wornDate ?? getLocalDateString();
  const now = new Date().toISOString();
  return {
    id: generateId('wear'),
    spaceId: outfit.spaceId,
    outfitId: outfit.id,
    outfitNameSnapshot: outfit.name,
    wornDate,
    timezone: getLocalTimezone(),
    occasionId: options?.occasionId ?? outfit.occasionId,
    itemSnapshots: snapshots,
    planId: options?.planId,
    changedFromPlan: options?.changedFromPlan,
    note: options?.note ?? '',
    dedupeKey: buildWearDedupeKey(outfit.id, wornDate, snapshots),
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}
