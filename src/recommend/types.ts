import type { OccasionId, Outfit, OutfitSlotEntry, SeasonTag, SlotType } from '@/types/domain';

export type TemperatureBand = 'cold' | 'mild' | 'warm';
export type WalkingLevel = 'low' | 'medium' | 'high';

export interface HardConstraints {
  minFormality?: 1 | 2 | 3 | 4 | 5;
  requireCollar?: boolean;
  noSneakers?: boolean;
  requireRainFriendly?: boolean;
  customRuleNote?: string;
}

/** 分场合独立保存的偏好、硬约束与锁定件 */
export interface OccasionContext {
  occasionId: OccasionId;
  season: SeasonTag;
  temperature: TemperatureBand;
  rainy: boolean;
  walkingLevel: WalkingLevel;
  avoidColors: string[];
  preferredElementIds: string[];
  lockedItemIds: string[];
  hardConstraints: HardConstraints;
  draftOutfit?: Outfit | null;
}

export interface RecommendedOutfit {
  id: string;
  occasionId: OccasionId;
  slots: OutfitSlotEntry[];
  score: number;
  reasons: [string, string];
  tradeoff: string;
  uncertainNotes: string[];
  feedbackWarnings: string[];
}

export interface RecommendationConflict {
  code: 'LOCKED_UNAVAILABLE' | 'HARD_CONSTRAINT_CONFLICT' | 'MISSING_REQUIRED_SLOT';
  message: string;
  blockingItemIds?: string[];
  missingSlots?: SlotType[];
  suggestedActions: string[];
}

export interface RecommendationResult {
  outfits: RecommendedOutfit[];
  conflict?: RecommendationConflict;
}
