import type { Outfit } from '@/types/domain';
import { clonePlain } from '@/storage/id';

export type ShareExpiryDays = 1 | 7 | 30;

export interface PrivateShareDraft {
  outfitName: string;
  inviteeUsername: string;
  expiryDays: ShareExpiryDays;
  includePortrait: boolean;
  allowFeedback: boolean;
  snapshotSlots: Array<{ slot: string; name: string; colorName: string }>;
  recallWarning: string;
}

/** 构建默认私密的好友分享草稿（默认 7 天、不含人像、剥离价格与尺码、提醒对方另存无法收回） */
export function buildPrivateShareDraft(
  outfit: Outfit,
  inviteeUsername: string,
  expiryDays: ShareExpiryDays = 7,
): PrivateShareDraft {
  const cloned = clonePlain(outfit);
  return {
    outfitName: cloned.name,
    inviteeUsername: inviteeUsername.trim(),
    expiryDays,
    includePortrait: false,
    allowFeedback: true,
    snapshotSlots: cloned.slots.map((s) => ({
      slot: s.slot,
      name: s.itemNameSnapshot,
      colorName: s.colorNameSnapshot,
    })),
    recallWarning: '撤销后对方将无法再打开链接或图片，但对方已截图或另存到本地的内容无法远程收回。',
  };
}
