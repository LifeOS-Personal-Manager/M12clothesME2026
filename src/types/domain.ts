/**
 * 《衣有四时》核心领域类型定义
 * 统一服务 v1.0 至 v3.0，所有实体均具备稳定 UUID、时间戳与版本号。
 */

export type SpaceId = 'personal' | 'demo';

export type NavTab = 'catalog' | 'today' | 'plan' | 'wardrobe';

export type AudienceTag = '男士' | '女士' | '儿童' | '长辈' | '亲子家庭';

export type RegionTag = '东南亚' | '东亚' | '欧美全球';

export type StyleTag =
  | '经典商务'
  | '商务休闲'
  | '意式优雅'
  | '英伦绅士'
  | '日系简约'
  | '美式复古'
  | '法式松弛'
  | '极简主义'
  | '新中式'
  | '东方美学'
  | '城市户外'
  | '运动休闲';

export type OccasionId =
  | 'daily_commute'
  | 'business_meeting'
  | 'formal_conference'
  | 'business_banquet'
  | 'friends_gathering'
  | 'family_casual'
  | 'weekend_outing'
  | 'business_travel'
  | 'outdoor_sport'
  | 'wedding_ceremony';

export type SeasonTag = '春' | '夏' | '秋' | '冬' | '四季';

export type SlotType = 'outer' | 'top' | 'bottom' | 'onepiece' | 'shoes' | 'accessory';

export type ItemStatus = 'available' | 'laundry' | 'repair' | 'archived';

export type ElementKind = 'color' | 'silhouette' | 'material' | 'detail';

export interface BaseEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** 可复用搭配元素（配色、轮廓、材质、细节） */
export interface StyleElement extends BaseEntity {
  spaceId: SpaceId;
  kind: ElementKind;
  name: string;
  clue: string;
  swapTip: string;
  colorHex?: string;
  colorName?: string;
  tags: string[];
}

export interface ReferencePart {
  slot: SlotType;
  label: string;
  colorName: string;
  colorHex?: string;
  note: string;
}

/** 风格图鉴参考卡 */
export interface ReferenceLook extends BaseEntity {
  spaceId: SpaceId;
  title: string;
  subtitle: string;
  audience?: AudienceTag;
  region?: RegionTag;
  styles: StyleTag[];
  occasions: OccasionId[];
  seasons: SeasonTag[];
  author: string;
  sourceName: string;
  sourceUrl?: string;
  videoUrl?: string;
  licenseBasis: string;
  accessedAt: string;
  favoritePoint: string;
  parts: ReferencePart[];
  elementIds: string[];
  substitutions: string[];
  notSuitableFor: string;
  personalNote: string;
  illustrationKey?: string;
  externalImageUrl?: string;
  photoId?: string;
  isBuiltin: boolean;
}

/** 衣橱单品 */
export interface WardrobeItem extends BaseEntity {
  spaceId: SpaceId;
  demoCode?: string;
  name: string;
  slot: SlotType;
  colorName: string;
  colorHex: string;
  brand?: string;
  size?: string;
  fit?: string;
  material?: string;
  price?: number;
  currency?: string;
  seasons: SeasonTag[];
  occasions: OccasionId[];
  formality: 1 | 2 | 3 | 4 | 5;
  rainFriendly?: boolean;
  walkingFriendly?: boolean;
  status: ItemStatus;
  photoId?: string;
  thumbId?: string;
  illustrationKey?: string;
  notes?: string;
  tags: string[];
}

export interface OutfitSlotEntry {
  slot: SlotType;
  itemId?: string;
  itemNameSnapshot: string;
  colorNameSnapshot: string;
  colorHexSnapshot?: string;
  locked: boolean;
  substituteNote?: string;
}

/** 已保存的个人造型（草稿或齐套） */
export interface Outfit extends BaseEntity {
  spaceId: SpaceId;
  name: string;
  status: 'draft' | 'complete';
  referenceLookId?: string;
  occasionId?: OccasionId;
  slots: OutfitSlotEntry[];
  missingSlots: SlotType[];
  notes: string;
  reasons?: string[];
  tradeoff?: string;
}

export interface WearItemSnapshot {
  slot: SlotType;
  itemId: string;
  name: string;
  colorName: string;
  colorHex?: string;
}

/** 实穿记录（仅确认“今天穿了”才写入，与计划独立） */
export interface WearLog extends BaseEntity {
  spaceId: SpaceId;
  outfitId?: string;
  outfitNameSnapshot: string;
  wornDate: string; // YYYY-MM-DD local calendar date
  timezone: string;
  occasionId?: OccasionId;
  itemSnapshots: WearItemSnapshot[];
  planId?: string;
  changedFromPlan?: string;
  comfort?: 1 | 2 | 3 | 4 | 5;
  appropriateness?: 1 | 2 | 3 | 4 | 5;
  wouldRewear?: boolean;
  note?: string;
  dedupeKey?: string;
}

/** 本地媒体二进制记录（原图副本与缩略图分开存储） */
export interface MediaRecord {
  id: string;
  spaceId: SpaceId;
  kind: 'original' | 'thumb';
  mimeType: string;
  dataUrl: string;
  bytes: number;
  width: number;
  height: number;
  sha256: string;
  createdAt: string;
}

/** 备份清单 */
export interface BackupManifest {
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  spaceId: SpaceId;
  counts: {
    references: number;
    elements: number;
    wardrobe: number;
    outfits: number;
    wearLogs: number;
    media: number;
  };
  checksums: {
    recordsSha256: string;
    mediaSha256: string;
  };
}

export interface BackupBundle {
  manifest: BackupManifest;
  records: {
    references: ReferenceLook[];
    elements: StyleElement[];
    wardrobe: WardrobeItem[];
    outfits: Outfit[];
    wearLogs: WearLog[];
    plans?: PlanEntry[];
    projects?: StyleProject[];
  };
  media: MediaRecord[];
}

/** V12-1: 日历穿搭计划（与实穿记录独立，未排日期进待安排区） */
export interface PlanEntry extends BaseEntity {
  spaceId: SpaceId;
  planDate: string | null; // YYYY-MM-DD local date, or null for unscheduled pool
  timezone: string;
  occasionId: OccasionId;
  outfitId?: string;
  outfitNameSnapshot: string;
  slots: OutfitSlotEntry[];
  projectId?: string;
  isDepartureWear?: boolean;
  note?: string;
}

export type ProjectKind = 'trip' | 'seasonal' | 'one_item_multi_wear' | 'custom';

export interface ProjectConstraints {
  maxOuters?: number;
  allowRewearBottoms: boolean;
  allowRewearShoes: boolean;
  allowRewearTops: boolean;
  rainExpected?: boolean;
  luggageNote?: string;
}

/** V12-2: 主题穿搭项目（出差、换季、一衣多搭、自定义；日期可空） */
export interface StyleProject extends BaseEntity {
  spaceId: SpaceId;
  name: string;
  kind: ProjectKind;
  startDate?: string;
  endDate?: string;
  referenceIds: string[];
  elementIds: string[];
  outfitIds: string[];
  constraints: ProjectConstraints;
  checkedPackingItemIds: string[];
  archived: boolean;
  notes?: string;
}

/** V13-3: 添置候选清单（独立于真实衣橱，绝不混入真实推荐与实穿统计） */
export interface WishlistCandidate extends BaseEntity {
  spaceId: SpaceId;
  gapKey: string;
  name: string;
  slot: SlotType;
  colorName: string;
  colorHex: string;
  budget?: number;
  currency: string;
  occasions: OccasionId[];
  sourceRefs: string[]; // 来源项目/搭配缺口说明，合并去重
  status: 'candidate' | 'promoted' | 'removed';
  promotedItemId?: string;
  notes?: string;
}
