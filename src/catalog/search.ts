import type { AudienceTag, OccasionId, Outfit, ReferenceLook, RegionTag, SeasonTag, StyleElement, StyleTag, WardrobeItem, WearLog } from '@/types/domain';
import { AUDIENCE_ALIASES, OCCASION_MAP, REGION_ALIASES, resolveOccasionAliases } from './taxonomy';

export interface CatalogFilter {
  query: string;
  audiences?: AudienceTag[];
  regions?: RegionTag[];
  styles: StyleTag[];
  occasions: OccasionId[];
  seasons: SeasonTag[];
  elementId?: string;
}

/**
 * 组合筛选规则（说明书 §2.7）：
 * - 搜索按空格切词，词间取交集（AND），并支持场合别名（见客户→商务会面、看展→周末出游等）
 * - 同组多选取并集（OR），跨组取交集（AND）
 */
export function filterReferences(
  looks: ReferenceLook[],
  elements: StyleElement[],
  filter: CatalogFilter,
): ReferenceLook[] {
  const elMap = new Map(elements.map((e) => [e.id, e]));
  const tokens = filter.query
    .trim()
    .split(/\s+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  return looks.filter((look) => {
    if (filter.audiences && filter.audiences.length > 0 && (!look.audience || !filter.audiences.includes(look.audience))) {
      return false;
    }
    if (filter.regions && filter.regions.length > 0 && (!look.region || !filter.regions.includes(look.region))) {
      return false;
    }
    if (filter.styles.length > 0 && !filter.styles.some((s) => look.styles.includes(s))) {
      return false;
    }
    if (filter.occasions.length > 0 && !filter.occasions.some((o) => look.occasions.includes(o))) {
      return false;
    }
    if (filter.seasons.length > 0 && !filter.seasons.some((s) => look.seasons.includes(s))) {
      return false;
    }
    if (filter.elementId && !look.elementIds.includes(filter.elementId)) {
      return false;
    }
    if (tokens.length === 0) return true;

    const occasionLabels = look.occasions.map((o) => OCCASION_MAP[o]?.label ?? '').join(' ');
    const partText = look.parts.map((p) => `${p.label} ${p.colorName} ${p.note}`).join(' ');
    const elText = look.elementIds
      .map((id) => {
        const el = elMap.get(id);
        return el ? `${el.name} ${el.clue} ${el.swapTip} ${el.colorName ?? ''} ${el.tags.join(' ')}` : '';
      })
      .join(' ');

    const audienceAliases = look.audience ? AUDIENCE_ALIASES[look.audience].join(' ') : '';
    const regionAliases = look.region ? REGION_ALIASES[look.region].join(' ') : '';
    const haystack = [
      look.title,
      look.subtitle,
      look.audience ?? '',
      audienceAliases,
      look.region ?? '',
      regionAliases,
      look.styles.join(' '),
      occasionLabels,
      look.seasons.join(' '),
      look.favoritePoint,
      partText,
      elText,
      look.substitutions.join(' '),
      look.personalNote,
      look.author,
      look.sourceName,
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((token) => {
      if (haystack.includes(token)) return true;
      const aliasOccasions = resolveOccasionAliases(token);
      if (aliasOccasions.length > 0 && aliasOccasions.some((occ) => look.occasions.includes(occ))) {
        return true;
      }
      return false;
    });
  });
}

export interface ElementReverseLookup {
  element: StyleElement;
  references: ReferenceLook[];
  wardrobeItems: WardrobeItem[];
  outfits: Outfit[];
  wearLogs: WearLog[];
}

/** 从单个元素反查关联的参考图、我的衣橱单品、已保存造型与实穿记录 */
export function lookupByElement(
  element: StyleElement,
  references: ReferenceLook[],
  wardrobe: WardrobeItem[],
  outfits: Outfit[],
  wearLogs: WearLog[],
): ElementReverseLookup {
  const matchedRefs = references.filter((r) => r.elementIds.includes(element.id));
  const keywords = new Set(
    [
      element.colorName ?? '',
      ...element.tags,
      ...element.name.split(/[\s+、，,/]+/),
    ]
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 2),
  );

  const matchedItems = wardrobe.filter((item) => {
    if (item.status === 'archived') return false;
    const text = `${item.name} ${item.colorName} ${item.fit ?? ''} ${item.material ?? ''} ${item.tags.join(' ')} ${item.notes ?? ''}`.toLowerCase();
    for (const kw of keywords) {
      if (text.includes(kw)) return true;
    }
    return false;
  });

  const matchedItemIds = new Set(matchedItems.map((i) => i.id));
  const matchedRefIds = new Set(matchedRefs.map((r) => r.id));

  const matchedOutfits = outfits.filter(
    (o) =>
      (o.referenceLookId && matchedRefIds.has(o.referenceLookId)) ||
      o.slots.some((s) => s.itemId && matchedItemIds.has(s.itemId)),
  );

  const matchedWearLogs = wearLogs.filter((w) =>
    w.itemSnapshots.some((snap) => matchedItemIds.has(snap.itemId)),
  );

  return {
    element,
    references: matchedRefs,
    wardrobeItems: matchedItems,
    outfits: matchedOutfits,
    wearLogs: matchedWearLogs,
  };
}
