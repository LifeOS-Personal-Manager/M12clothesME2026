import type {
  OccasionId,
  OutfitSlotEntry,
  SlotType,
  StyleElement,
  WardrobeItem,
  WearLog,
} from '@/types/domain';
import { OCCASION_MAP, SLOT_SHORT_LABELS, STATUS_LABELS } from '@/catalog/taxonomy';
import type {
  HardConstraints,
  OccasionContext,
  RecommendationResult,
  RecommendedOutfit,
} from './types';

/** 创建某个场合的默认上下文（十类场合各带默认正式度与活动量） */
export function createDefaultOccasionContext(occasionId: OccasionId): OccasionContext {
  const meta = OCCASION_MAP[occasionId];
  const highWalkOccasions: OccasionId[] = ['weekend_outing', 'outdoor_sport', 'business_travel'];
  return {
    occasionId,
    season: '春',
    temperature: 'mild',
    rainy: false,
    walkingLevel: highWalkOccasions.includes(occasionId) ? 'high' : 'medium',
    avoidColors: [],
    preferredElementIds: [],
    lockedItemIds: [],
    hardConstraints: {
      minFormality: meta.defaultFormality >= 4 ? meta.defaultFormality : undefined,
      requireCollar: occasionId === 'formal_conference' || occasionId === 'wedding_ceremony',
      noSneakers: occasionId === 'business_meeting' || occasionId === 'formal_conference' || occasionId === 'wedding_ceremony',
      requireRainFriendly: false,
    },
    draftOutfit: null,
  };
}

function isSneakerLike(item: WardrobeItem): boolean {
  const txt = `${item.name} ${item.tags.join(' ')}`.toLowerCase();
  return txt.includes('运动鞋') || txt.includes('步行鞋') || txt.includes('球鞋') || item.formality <= 1;
}

function hasCollar(item: WardrobeItem): boolean {
  const txt = `${item.name} ${item.tags.join(' ')} ${item.notes ?? ''}`.toLowerCase();
  return txt.includes('有领') || txt.includes('衬衫') || txt.includes('polo');
}

function violatesHardConstraint(item: WardrobeItem, hc: HardConstraints): string | null {
  if (item.slot === 'shoes' && hc.noSneakers && isSneakerLike(item)) {
    return `硬性着装要求不允许运动/步行鞋（${item.name}）`;
  }
  if (item.slot === 'top' && hc.requireCollar && !hasCollar(item)) {
    return `硬性着装要求上装必须有领（${item.name} 无领）`;
  }
  if (hc.requireRainFriendly && (item.slot === 'outer' || item.slot === 'shoes') && item.rainFriendly === false) {
    return `硬性防雨要求排除不耐雨单品（${item.name}）`;
  }
  if (hc.minFormality && item.slot !== 'accessory' && item.formality < hc.minFormality - 1) {
    return `正式度低于硬性门槛（${item.name}）`;
  }
  return null;
}

interface ItemFeedbackStats {
  wearCount: number;
  lastWornDate?: string;
  negativeCount: number;
  positiveCount: number;
  negativeReason?: string;
}

/** 从实穿记录汇总单品反馈（未评分不等于差评） */
export function buildFeedbackIndex(wearLogs: WearLog[]): Map<string, ItemFeedbackStats> {
  const map = new Map<string, ItemFeedbackStats>();
  for (const log of wearLogs) {
    for (const snap of log.itemSnapshots) {
      const cur = map.get(snap.itemId) ?? {
        wearCount: 0,
        negativeCount: 0,
        positiveCount: 0,
      };
      cur.wearCount += 1;
      if (!cur.lastWornDate || log.wornDate > cur.lastWornDate) {
        cur.lastWornDate = log.wornDate;
      }
      const isNegative =
        (typeof log.comfort === 'number' && log.comfort <= 2) ||
        (typeof log.appropriateness === 'number' && log.appropriateness <= 2) ||
        log.wouldRewear === false;
      const isPositive =
        (typeof log.comfort === 'number' && log.comfort >= 4) ||
        log.wouldRewear === true;

      if (isNegative) {
        cur.negativeCount += 1;
        cur.negativeReason =
          log.note?.trim() ||
          (typeof log.comfort === 'number' && log.comfort <= 2 ? '历史实穿标记不舒适' : '历史实穿标记不愿再穿');
      } else if (isPositive) {
        cur.positiveCount += 1;
      }
      map.set(snap.itemId, cur);
    }
  }
  return map;
}

function scoreSingleItem(
  item: WardrobeItem,
  ctx: OccasionContext,
  elements: StyleElement[],
  fbMap: Map<string, ItemFeedbackStats>,
  respectSoftAvoidColor: boolean,
): { score: number; feedbackWarning?: string; uncertain?: string } {
  const meta = OCCASION_MAP[ctx.occasionId];
  let score = 0;
  let feedbackWarning: string | undefined;
  let uncertain: string | undefined;

  // 1. 场合直接匹配（核心权重）
  if (item.occasions.includes(ctx.occasionId)) {
    score += 40;
    // 场合列表越靠前说明越核心
    const rankIdx = item.occasions.indexOf(ctx.occasionId);
    score += Math.max(0, 12 - rankIdx * 3);
  }

  // 2. 正式度贴合场合默认正式度（不硬编码样例 ID，纯粹靠正式度与场合标签）
  const targetFormality = ctx.hardConstraints.minFormality ?? meta.defaultFormality;
  const diff = Math.abs(item.formality - targetFormality);
  score += Math.max(0, 24 - diff * 8);

  // 3. 天气与季节适宜度
  if (item.seasons.includes(ctx.season) || item.seasons.includes('四季')) {
    score += 12;
  } else {
    score -= 10;
  }

  if (ctx.rainy) {
    if (item.rainFriendly === true) score += 16;
    else if (item.rainFriendly === false) score -= 18;
    else if (item.slot === 'shoes' || item.slot === 'outer') {
      uncertain = `${item.name}未标明防雨性（待确认）`;
    }
  }

  if (ctx.walkingLevel === 'high' && item.slot === 'shoes') {
    if (item.walkingFriendly === true) score += 22;
    else if (item.walkingFriendly === false) score -= 14;
  }

  // 4. 偏好元素匹配
  if (ctx.preferredElementIds.length > 0) {
    const selectedEls = elements.filter((e) => ctx.preferredElementIds.includes(e.id));
    const itemText = `${item.name} ${item.colorName} ${item.material ?? ''} ${item.fit ?? ''} ${item.tags.join(' ')}`.toLowerCase();
    for (const el of selectedEls) {
      const hit =
        (el.colorName && item.colorName.includes(el.colorName)) ||
        el.tags.some((t) => itemText.includes(t.toLowerCase()));
      if (hit) score += 14;
    }
  }

  // 5. 软偏好：想避开的颜色（硬约束优先，软偏好作为降权）
  if (respectSoftAvoidColor && ctx.avoidColors.some((c) => item.colorName.includes(c))) {
    score -= 22;
  }

  // 6. 本人实穿反馈（无评分不扣分；不舒适/不愿再穿显著降权并说明原因）
  const fb = fbMap.get(item.id);
  if (fb) {
    if (fb.negativeCount > 0) {
      score -= 75 * fb.negativeCount;
      feedbackWarning = `${item.name}：${fb.negativeReason ?? '历史实穿反馈偏低'}，已降低排序`;
    } else if (fb.positiveCount > 0) {
      score += 6 * Math.min(3, fb.positiveCount);
    }
    // 平局倾向近期少穿
    score -= Math.min(4, fb.wearCount * 0.5);
  }

  return { score, feedbackWarning, uncertain };
}

function buildComboReasons(
  combo: WardrobeItem[],
  ctx: OccasionContext,
  lockedIds: Set<string>,
): { reasons: [string, string]; tradeoff: string } {
  const occLabel = OCCASION_MAP[ctx.occasionId].label;
  const outer = combo.find((i) => i.slot === 'outer');
  const top = combo.find((i) => i.slot === 'top');
  const bottom = combo.find((i) => i.slot === 'bottom');
  const shoes = combo.find((i) => i.slot === 'shoes');

  const r1 = outer && lockedIds.has(outer.id)
    ? `保留锁定的「${outer.name}」，以${top?.name ?? '内搭'}与${bottom?.name ?? '下装'}贴合${occLabel}分寸`
    : `围绕「${occLabel}」正式度与${ctx.season}季体感选出${top?.name ?? ''}${bottom ? ` + ${bottom.name}` : ''}`;

  const r2 = shoes
    ? ctx.walkingLevel === 'high' && shoes.walkingFriendly
      ? `${shoes.name}兼顾长距离步行舒适度，颜色与上身自然呼应`
      : ctx.rainy && shoes.rainFriendly
        ? `${shoes.name}耐雨防滑，适合当前降雨天气`
        : `${shoes.name}（${shoes.colorName}）在正式度与色系上稳住整套收尾`
    : '整体配色明暗均衡，单品均处于可穿状态';

  let tradeoff = '可点击「只换一件」微调鞋履或内搭，其余单品保持不变';
  if (ctx.walkingLevel === 'high' && shoes && shoes.walkingFriendly === false) {
    tradeoff = `为了保持${occLabel}体面选用了${shoes.name}，若步行超过半小时可点「只换鞋」`;
  } else if (ctx.rainy && outer && outer.rainFriendly === false) {
    tradeoff = `${outer.name}并非防雨面料，出门建议带伞或改换防泼水外套`;
  } else if (ctx.avoidColors.some((c) => combo.some((i) => i.colorName.includes(c)))) {
    tradeoff = '为了满足硬性着装或锁定件，放宽了避开颜色的软偏好';
  }

  return { reasons: [r1, r2], tradeoff };
}

/**
 * 规则推荐引擎（说明书 §2.8 & V11-1/V11-2/V11-3）：
 * - 绝不硬编码样例 ID，完全基于场合、正式度、天气、元素与实穿反馈计算。
 * - 锁定件不可穿时立即停止并提示解锁或换件，绝不静默替换。
 * - 最多返回 3 套在主件或轮廓上有实质区别的组合；若仅 1 套可用就只返回 1 套。
 */
export function recommendOutfits(
  wardrobe: WardrobeItem[],
  elements: StyleElement[],
  wearLogs: WearLog[],
  ctx: OccasionContext,
): RecommendationResult {
  const itemById = new Map(wardrobe.map((w) => [w.id, w]));
  const lockedSet = new Set(ctx.lockedItemIds);

  // 1. 先检查所有锁定件是否处于可穿状态（不可穿则停下并提示，绝不静默换掉）
  for (const lockedId of ctx.lockedItemIds) {
    const lockedItem = itemById.get(lockedId);
    if (!lockedItem) continue;
    if (lockedItem.status !== 'available') {
      return {
        outfits: [],
        conflict: {
          code: 'LOCKED_UNAVAILABLE',
          message: `已锁定的「${lockedItem.name}」当前状态为「${STATUS_LABELS[lockedItem.status]}」，无法直接搭配。`,
          blockingItemIds: [lockedItem.id],
          suggestedActions: ['解除该单品锁定后重新推荐', '或去我的衣橱将其状态改回可穿'],
        },
      };
    }
    const hcViolation = violatesHardConstraint(lockedItem, ctx.hardConstraints);
    if (hcViolation) {
      return {
        outfits: [],
        conflict: {
          code: 'HARD_CONSTRAINT_CONFLICT',
          message: `已锁定的「${lockedItem.name}」与硬性要求冲突：${hcViolation}`,
          blockingItemIds: [lockedItem.id],
          suggestedActions: ['放宽该场合的硬性着装要求', '或解除该单品锁定'],
        },
      };
    }
  }

  const fbMap = buildFeedbackIndex(wearLogs);

  const buildPool = (slot: SlotType, respectSoftAvoid: boolean): WardrobeItem[] => {
    const lockedInSlot = ctx.lockedItemIds
      .map((id) => itemById.get(id))
      .filter((i): i is WardrobeItem => Boolean(i && i.slot === slot));
    if (lockedInSlot.length > 0) return lockedInSlot;

    return wardrobe
      .filter((w) => w.slot === slot && w.status === 'available' && !violatesHardConstraint(w, ctx.hardConstraints))
      .sort((a, b) => {
        const sa = scoreSingleItem(a, ctx, elements, fbMap, respectSoftAvoid).score;
        const sb = scoreSingleItem(b, ctx, elements, fbMap, respectSoftAvoid).score;
        if (sb !== sa) return sb - sa;
        return a.id.localeCompare(b.id);
      });
  };

  let tops = buildPool('top', true);
  let bottoms = buildPool('bottom', true);
  let shoes = buildPool('shoes', true);
  let outers = buildPool('outer', true);

  // 如果软偏好把候选全排低不影响池子大小；如果硬约束导致某必需槽为空，汇报确切缺口
  const missingSlots: SlotType[] = [];
  if (tops.length === 0) missingSlots.push('top');
  if (bottoms.length === 0) missingSlots.push('bottom');
  if (shoes.length === 0) missingSlots.push('shoes');

  if (missingSlots.length > 0) {
    return {
      outfits: [],
      conflict: {
        code: 'MISSING_REQUIRED_SLOT',
        message: `在当前硬性要求下缺少可穿的：${missingSlots.map((s) => SLOT_SHORT_LABELS[s]).join('、')}`,
        missingSlots,
        suggestedActions: ['检查是否有单品处于待洗/送修', '放宽当前场合的硬性要求', '或去衣橱添置/保存草稿'],
      },
    };
  }

  // 外套：若用户锁定了外套则必带；否则在 mild/cold 时从前 2 件里搭配（若无外套也可不穿外套）
  const lockedOuter = outers.filter((o) => lockedSet.has(o.id));
  const outerChoices: Array<WardrobeItem | null> =
    lockedOuter.length > 0
      ? lockedOuter
      : ctx.temperature === 'warm'
        ? [null]
        : outers.length > 0
          ? outers.slice(0, 2)
          : [null];

  const topChoices = tops.slice(0, 4);
  const bottomChoices = bottoms.slice(0, 4);
  const shoeChoices = shoes.slice(0, 4);

  interface Candidate {
    items: WardrobeItem[];
    setKey: string;
    score: number;
    feedbackWarnings: string[];
    uncertainNotes: string[];
  }

  const candidates: Candidate[] = [];
  const seenKeys = new Set<string>();

  for (const outer of outerChoices) {
    for (const top of topChoices) {
      for (const bottom of bottomChoices) {
        for (const shoe of shoeChoices) {
          const items = [outer, top, bottom, shoe].filter((x): x is WardrobeItem => Boolean(x));
          const setKey = items.map((i) => i.id).sort().join('|');
          if (seenKeys.has(setKey)) continue;
          seenKeys.add(setKey);

          let total = 0;
          const feedbackWarnings: string[] = [];
          const uncertainNotes: string[] = [];

          for (const it of items) {
            const res = scoreSingleItem(it, ctx, elements, fbMap, true);
            total += res.score;
            if (res.feedbackWarning) feedbackWarnings.push(res.feedbackWarning);
            if (res.uncertain) uncertainNotes.push(res.uncertain);
          }

          // 色彩与质感协调加分（纯粹按色系首尾呼应、正式度衔接与廓形一致度）
          if (outer && top && outer.colorName !== top.colorName) total += 6; // 深浅/异色层次
          if (outer && Math.abs(outer.formality - top.formality) <= 1) total += 14; // 外套与内搭正式度衔接
          if (top.colorName === shoe.colorName) total += 12; // 上衣与鞋履首尾呼应
          if (top.formality === bottom.formality) total += 5;
          if (bottom.formality === shoe.formality) total += 5;

          candidates.push({ items, setKey, score: total, feedbackWarnings, uncertainNotes });
        }
      }
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.setKey.localeCompare(b.setKey);
  });

  // 多样性去重：最多 3 套，优先选上装或下装或鞋履有实质差异的方案
  const picked: Candidate[] = [];
  for (const cand of candidates) {
    if (picked.length === 0) {
      picked.push(cand);
    } else if (picked.length < 3) {
      const differsEnough = picked.every((p) => {
        const pIds = new Set(p.items.map((i) => i.id));
        const diffCount = cand.items.filter((i) => !pIds.has(i.id)).length;
        return diffCount >= 2 || candidates.length <= 3;
      });
      if (differsEnough) {
        picked.push(cand);
      }
    }
    if (picked.length >= 3) break;
  }

  const outfits: RecommendedOutfit[] = picked.map((cand, index) => {
    const slots: OutfitSlotEntry[] = cand.items.map((item) => ({
      slot: item.slot,
      itemId: item.id,
      itemNameSnapshot: item.name,
      colorNameSnapshot: item.colorName,
      colorHexSnapshot: item.colorHex,
      locked: lockedSet.has(item.id),
    }));
    const { reasons, tradeoff } = buildComboReasons(cand.items, ctx, lockedSet);
    return {
      id: `rec-${ctx.occasionId}-${index + 1}`,
      occasionId: ctx.occasionId,
      slots,
      score: cand.score,
      reasons,
      tradeoff,
      uncertainNotes: cand.uncertainNotes,
      feedbackWarnings: cand.feedbackWarnings,
    };
  });

  return { outfits };
}

/**
 * 「只换这一件」（如只换鞋）：严格保持其余所有槽位 itemId 完全不变，返回按规则排序的替代单品列表。
 */
export function getSingleSlotAlternatives(
  currentSlots: OutfitSlotEntry[],
  targetSlot: SlotType,
  wardrobe: WardrobeItem[],
  elements: StyleElement[],
  wearLogs: WearLog[],
  ctx: OccasionContext,
): { alternatives: WardrobeItem[]; lockedBlocked?: boolean } {
  const currentEntry = currentSlots.find((s) => s.slot === targetSlot);
  if (currentEntry?.locked) {
    return { alternatives: [], lockedBlocked: true };
  }
  const fbMap = buildFeedbackIndex(wearLogs);
  const alternatives = wardrobe
    .filter(
      (w) =>
        w.slot === targetSlot &&
        w.status === 'available' &&
        w.id !== currentEntry?.itemId &&
        !violatesHardConstraint(w, ctx.hardConstraints),
    )
    .sort((a, b) => {
      const sa = scoreSingleItem(a, ctx, elements, fbMap, true).score;
      const sb = scoreSingleItem(b, ctx, elements, fbMap, true).score;
      if (sb !== sa) return sb - sa;
      return a.id.localeCompare(b.id);
    });

  return { alternatives };
}

/** 计算前后两套槽位的直观差异列表 */
export function diffOutfitSlots(prevSlots: OutfitSlotEntry[], nextSlots: OutfitSlotEntry[]): string[] {
  const diffs: string[] = [];
  const allSlots = new Set<SlotType>([...prevSlots.map((s) => s.slot), ...nextSlots.map((s) => s.slot)]);
  for (const slot of allSlots) {
    const a = prevSlots.find((s) => s.slot === slot);
    const b = nextSlots.find((s) => s.slot === slot);
    if (a?.itemId !== b?.itemId) {
      diffs.push(`${SLOT_SHORT_LABELS[slot]}：${a?.itemNameSnapshot ?? '无'} → ${b?.itemNameSnapshot ?? '无'}`);
    }
  }
  return diffs;
}
