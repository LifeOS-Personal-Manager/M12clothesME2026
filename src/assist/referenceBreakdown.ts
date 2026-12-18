import type { ElementKind, SpaceId, StyleElement, WardrobeItem } from '@/types/domain';
import { isSafeExternalUrl } from '@/catalog/taxonomy';
import { generateId } from '@/storage/id';

export interface BreakdownCandidate {
  id: string;
  kind: ElementKind;
  name: string;
  clue: string;
  swapTip: string;
  colorName?: string;
  colorHex?: string;
  decision: 'pending' | 'accepted' | 'rejected';
}

export interface BreakdownReviewResult {
  acceptedElements: StyleElement[];
  matchedWardrobeItems: WardrobeItem[];
  gaps: string[];
}

/**
 * V21-2: 将参考图/说明拆解为配色、轮廓与细节三条候选，支持逐项编辑、接受或拒绝。
 * 对无权限或不可直达的外链，仅保留来源地址与笔记，绝不尝试绕过限制。
 */
export function proposeReferenceBreakdown(input: {
  title: string;
  sourceUrl?: string;
  restrictedAccess?: boolean;
  primaryColorName?: string;
  primaryColorHex?: string;
}): { candidates: BreakdownCandidate[]; accessNotice?: string } {
  const colorName = input.primaryColorName ?? '藏青';
  const colorHex = input.primaryColorHex ?? '#22334A';

  if (input.restrictedAccess) {
    return {
      candidates: [],
      accessNotice: isSafeExternalUrl(input.sourceUrl)
        ? '该原文链接受权限限制，已仅保留来源链接与笔记，未尝试绕过限制。可手动摘录元素。'
        : '来源受限，已仅保留文字笔记。',
    };
  }

  return {
    candidates: [
      {
        id: generateId('cand'),
        kind: 'color',
        name: `${colorName}主调配色`,
        clue: `以${colorName}稳定大面积视觉，用浅色内搭提亮领口`,
        swapTip: '衣橱无同色时用相近明度的深浅对比替代',
        colorName,
        colorHex,
        decision: 'pending',
      },
      {
        id: generateId('cand'),
        kind: 'silhouette',
        name: '上短下直利落轮廓',
        clue: '上装下摆贴近腰线，配直筒下装拉出纵线',
        swapTip: '长外套可敞穿并将内搭下摆收入裤腰',
        decision: 'pending',
      },
      {
        id: generateId('cand'),
        kind: 'detail',
        name: '鞋履与配件同色收尾',
        clue: '用深棕或同色系鞋履与腰带/表带前后呼应',
        swapTip: '保留一处即可，不必另购配件',
        decision: 'pending',
      },
    ],
  };
}

/** 只把用户明确标记 accepted 的候选写入元素库，并立即反查衣橱匹配与缺口 */
export function commitBreakdownReview(
  candidates: BreakdownCandidate[],
  wardrobe: WardrobeItem[],
  spaceId: SpaceId,
): BreakdownReviewResult {
  const now = new Date().toISOString();
  const acceptedElements: StyleElement[] = candidates
    .filter((c) => c.decision === 'accepted')
    .map((c) => ({
      id: generateId('el'),
      spaceId,
      kind: c.kind,
      name: c.name.trim(),
      clue: c.clue.trim(),
      swapTip: c.swapTip.trim(),
      colorName: c.colorName,
      colorHex: c.colorHex,
      tags: [c.colorName ?? '', c.name].filter(Boolean),
      createdAt: now,
      updatedAt: now,
      version: 1,
    }));

  const available = wardrobe.filter((w) => w.status === 'available');
  const matchedSet = new Map<string, WardrobeItem>();
  const gaps: string[] = [];

  for (const el of acceptedElements) {
    const hits = available.filter((item) => {
      const txt = `${item.name} ${item.colorName} ${item.fit ?? ''} ${item.tags.join(' ')}`.toLowerCase();
      return (el.colorName && item.colorName.includes(el.colorName)) || txt.includes(el.name.slice(0, 2).toLowerCase());
    });
    if (hits.length === 0) {
      gaps.push(`元素「${el.name}」在当前衣橱暂无直接匹配单品，可先尝试替代色或记入添置清单`);
    } else {
      for (const h of hits) matchedSet.set(h.id, h);
    }
  }

  return {
    acceptedElements,
    matchedWardrobeItems: Array.from(matchedSet.values()),
    gaps,
  };
}
