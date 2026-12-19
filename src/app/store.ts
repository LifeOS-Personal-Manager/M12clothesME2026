import { reactive, computed } from 'vue';
import type {
  ItemStatus,
  MediaRecord,
  NavTab,
  OccasionId,
  Outfit,
  OutfitSlotEntry,
  PlanEntry,
  ProjectKind,
  ReferenceLook,
  SeasonTag,
  SlotType,
  SpaceId,
  StyleElement,
  StyleProject,
  StyleTag,
  WardrobeItem,
  WearLog,
  WishlistCandidate,
} from '@/types/domain';
import { localRepo } from '@/storage/db';
import { clonePlain, generateId } from '@/storage/id';
import { deletePhotoAndThumb, processAndStorePhoto } from '@/storage/media';
import {
  commitBackupRestore,
  exportSpaceBackup,
  inspectBackupJson,
  type ImportPreview,
} from '@/storage/backup';
import { filterReferences, lookupByElement, type CatalogFilter } from '@/catalog/search';
import { sanitizeExternalUrl } from '@/catalog/taxonomy';
import {
  createDraftFromReference,
  createWearLogFromOutfit,
  duplicateOutfit,
  evaluateOutfitCompleteness,
} from '@/outfits/service';
import {
  createDefaultOccasionContext,
  recommendOutfits,
} from '@/recommend/engine';
import type { OccasionContext, RecommendedOutfit } from '@/recommend/types';
import { OCCASIONS } from '@/catalog/taxonomy';
import { deleteWearLog, updateWearLogFeedback, type WearFeedbackUpdate } from '@/wear/service';
import { copyPlanEntry, createPlanEntry, movePlanEntry } from '@/calendar/service';
import { createStyleProject, duplicateProjectWithPlans } from '@/projects/service';
import { buildWardrobeItemFromCandidate, upsertWishlistGap } from '@/wishlist/service';

export interface AppState {
  ready: boolean;
  spaceId: SpaceId;
  activeTab: NavTab;
  catalogPack: 'core' | 'full';
  extendedReferences: ReferenceLook[];
  extendedLoaded: boolean;
  references: ReferenceLook[];
  elements: StyleElement[];
  wardrobe: WardrobeItem[];
  outfits: Outfit[];
  wearLogs: WearLog[];
  plans: PlanEntry[];
  projects: StyleProject[];
  wishlist: WishlistCandidate[];
  planUndoStack: PlanEntry[][];
  mediaMap: Record<string, MediaRecord>;
  filter: CatalogFilter;
  selectedReferenceId: string | null;
  selectedElementId: string | null;
  selectedItemId: string | null;
  activeDraft: Outfit | null;
  draftUndoStack: Outfit[];
  activeOccasionId: OccasionId;
  occasionContexts: Record<OccasionId, OccasionContext>;
  lastToast: { kind: 'info' | 'success' | 'error'; message: string } | null;
  wearPendingKey: string | null;
  lastWearTimestamp: Record<string, number>;
}

export const appState = reactive<AppState>({
  ready: false,
  spaceId: 'personal',
  activeTab: 'catalog',
  catalogPack: 'core',
  extendedReferences: [],
  extendedLoaded: false,
  references: [],
  elements: [],
  wardrobe: [],
  outfits: [],
  wearLogs: [],
  plans: [],
  projects: [],
  wishlist: [],
  planUndoStack: [],
  mediaMap: {},
  filter: {
    query: '',
    audiences: [],
    regions: [],
    styles: [],
    occasions: [],
    seasons: [],
    elementId: undefined,
  },
  selectedReferenceId: null,
  selectedElementId: null,
  selectedItemId: null,
  activeDraft: null,
  draftUndoStack: [],
  activeOccasionId: 'business_meeting',
  occasionContexts: Object.fromEntries(
    OCCASIONS.map((o) => [o.id, createDefaultOccasionContext(o.id)]),
  ) as Record<OccasionId, OccasionContext>,
  lastToast: null,
  wearPendingKey: null,
  lastWearTimestamp: {},
});

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function notify(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  appState.lastToast = { kind, message };
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    appState.lastToast = null;
  }, 3600);
}

function hydrateSnapshot(snap: Awaited<ReturnType<typeof localRepo.loadSpace>>): void {
  appState.references = snap.references.sort((a, b) => a.id.localeCompare(b.id));
  appState.elements = snap.elements.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  appState.wardrobe = snap.wardrobe.sort((a, b) => (a.demoCode ?? a.createdAt).localeCompare(b.demoCode ?? b.createdAt));
  appState.outfits = snap.outfits.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  appState.wearLogs = snap.wearLogs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  appState.plans = (snap.plans ?? []).sort((a, b) => (a.planDate ?? '9999').localeCompare(b.planDate ?? '9999'));
  appState.projects = (snap.projects ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  appState.wishlist = (snap.wishlist ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  appState.mediaMap = Object.fromEntries(snap.media.map((m) => [m.id, m]));
}

/** 启动应用并按说明书规则决定首次默认页（存过一套后默认进今日穿搭） */
export async function bootstrapApp(): Promise<void> {
  const savedSpace = (await localRepo.getMeta<SpaceId>('active_space')) ?? 'personal';
  appState.spaceId = savedSpace;
  const snap = await localRepo.loadSpace(savedSpace);
  hydrateSnapshot(snap);

  // 从 URL hash 恢复路由状态
  applyHashToState();
  if (appState.catalogPack === 'full') {
    void loadExtendedCatalog();
  }
  if (!window.location.hash) {
    appState.activeTab = appState.outfits.length > 0 ? 'today' : 'catalog';
  }
  appState.ready = true;
}

export function syncStateToHash(): void {
  const params = new URLSearchParams();
  params.set('tab', appState.activeTab);
  if (appState.catalogPack === 'full') params.set('pack', 'full');
  if (appState.selectedReferenceId) params.set('ref', appState.selectedReferenceId);
  if (appState.selectedElementId) params.set('el', appState.selectedElementId);
  if (appState.selectedItemId) params.set('item', appState.selectedItemId);
  if (appState.filter.query) params.set('q', appState.filter.query);
  if (appState.filter.styles.length) params.set('styles', appState.filter.styles.join(','));
  if (appState.filter.occasions.length) params.set('occasions', appState.filter.occasions.join(','));
  const nextHash = `#${params.toString()}`;
  if (window.location.hash !== nextHash) {
    window.history.pushState({ scrollY: window.scrollY }, '', nextHash);
  }
}

export function applyHashToState(): void {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) return;
  const params = new URLSearchParams(raw);
  const tab = params.get('tab') as NavTab | null;
  if (tab && ['catalog', 'today', 'plan', 'wardrobe'].includes(tab)) {
    appState.activeTab = tab;
  }
  appState.catalogPack = params.get('pack') === 'full' ? 'full' : 'core';
  if (appState.catalogPack === 'full' && !appState.extendedLoaded) {
    void loadExtendedCatalog();
  }
  appState.selectedReferenceId = params.get('ref');
  appState.selectedElementId = params.get('el');
  appState.selectedItemId = params.get('item');
  appState.filter.query = params.get('q') ?? '';
  const styles = params.get('styles');
  appState.filter.styles = styles ? (styles.split(',').filter(Boolean) as StyleTag[]) : [];
  const occasions = params.get('occasions');
  appState.filter.occasions = occasions ? (occasions.split(',').filter(Boolean) as OccasionId[]) : [];
}

export async function switchSpace(spaceId: SpaceId): Promise<void> {
  appState.spaceId = spaceId;
  await localRepo.setMeta('active_space', spaceId);
  const snap = await localRepo.loadSpace(spaceId);
  hydrateSnapshot(snap);
  appState.activeDraft = null;
  appState.selectedReferenceId = null;
  appState.selectedElementId = null;
  appState.selectedItemId = null;
  notify(spaceId === 'demo' ? '已切换到示例库（20 件演示单品，与私人库隔离）' : '已切换到我的私人库', 'info');
}

export async function resetDemoLibrary(): Promise<void> {
  const snap = await localRepo.resetDemoSpace();
  if (appState.spaceId === 'demo') {
    hydrateSnapshot(snap);
    appState.activeDraft = null;
  }
  notify('示例库已恢复初始 20 件演示单品，私人库未受影响', 'success');
}

export const allActiveReferences = computed(() =>
  appState.catalogPack === 'full'
    ? [...appState.references, ...appState.extendedReferences]
    : appState.references,
);

export const filteredReferences = computed(() =>
  filterReferences(allActiveReferences.value, appState.elements, appState.filter),
);

export const selectedReference = computed(() => {
  if (!appState.selectedReferenceId) return null;
  return allActiveReferences.value.find((r) => r.id === appState.selectedReferenceId) ?? null;
});

/** 懒加载 280+ 套全人群/四季/十场合开放授权实拍扩展图鉴 */
export async function loadExtendedCatalog(): Promise<void> {
  if (appState.extendedLoaded) return;
  try {
    const resp = await fetch('/samples/catalog-extended.json');
    if (!resp.ok) return;
    const data = (await resp.json()) as ReferenceLook[];
    appState.extendedReferences = data;
    appState.extendedLoaded = true;
  } catch {
    // 断网时保持核心 12 套离线可读
  }
}

export async function setCatalogPack(pack: 'core' | 'full'): Promise<void> {
  appState.catalogPack = pack;
  if (pack === 'full') {
    await loadExtendedCatalog();
  }
  syncStateToHash();
}

export const isMissingReferenceId = computed(() =>
  Boolean(appState.selectedReferenceId && !selectedReference.value),
);

export const selectedElementLookup = computed(() => {
  if (!appState.selectedElementId) return null;
  const el = appState.elements.find((e) => e.id === appState.selectedElementId);
  if (!el) return null;
  return lookupByElement(el, appState.references, appState.wardrobe, appState.outfits, appState.wearLogs);
});

export const selectedWardrobeItem = computed(() => {
  if (!appState.selectedItemId) return null;
  return appState.wardrobe.find((i) => i.id === appState.selectedItemId) ?? null;
});

/** 收藏新的参考卡（支持只贴链接 + 点评，拒绝危险链接） */
export async function addReferenceLook(input: {
  title: string;
  sourceName: string;
  sourceUrl?: string;
  author?: string;
  favoritePoint: string;
  styles: StyleTag[];
  occasions: OccasionId[];
  seasons: SeasonTag[];
  personalNote?: string;
}): Promise<ReferenceLook> {
  const now = new Date().toISOString();
  const safeUrl = sanitizeExternalUrl(input.sourceUrl);
  const look: ReferenceLook = {
    id: generateId('ref'),
    spaceId: appState.spaceId,
    title: input.title.trim(),
    subtitle: input.personalNote?.trim() || '个人收藏参考',
    styles: input.styles.length ? input.styles : ['商务休闲'],
    occasions: input.occasions.length ? input.occasions : ['daily_commute'],
    seasons: input.seasons.length ? input.seasons : ['春', '秋'],
    author: input.author?.trim() || '未注明作者',
    sourceName: input.sourceName.trim() || '个人随手收藏（未填出处）',
    sourceUrl: safeUrl,
    licenseBasis: safeUrl ? '仅保存原文链接与个人笔记' : '个人文字笔记（未假造出处）',
    accessedAt: now.slice(0, 10),
    favoritePoint: input.favoritePoint.trim(),
    parts: [
      { slot: 'outer', label: '参考外套（待拆解）', colorName: '藏青', colorHex: '#22334A', note: '' },
      { slot: 'top', label: '参考内搭（待拆解）', colorName: '米白', colorHex: '#EFECE3', note: '' },
      { slot: 'bottom', label: '参考下装（待拆解）', colorName: '炭灰', colorHex: '#43464B', note: '' },
      { slot: 'shoes', label: '参考鞋履（待拆解）', colorName: '深棕', colorHex: '#4E3728', note: '' },
    ],
    elementIds: [],
    substitutions: ['可在试搭页按自有单品逐一替换'],
    notSuitableFor: '按实际场合微调',
    personalNote: input.personalNote?.trim() || '',
    illustrationKey: 'look-01',
    isBuiltin: false,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  await localRepo.put('references', look);
  appState.references = [...appState.references, look];
  notify('已收藏到风格图鉴', 'success');
  return look;
}

/** 只摘一处元素（如单独存一个配色或细节） */
export async function addStyleElement(input: {
  kind: StyleElement['kind'];
  name: string;
  clue: string;
  swapTip: string;
  colorName?: string;
  colorHex?: string;
  tags?: string[];
}): Promise<StyleElement> {
  const now = new Date().toISOString();
  const el: StyleElement = {
    id: generateId('el'),
    spaceId: appState.spaceId,
    kind: input.kind,
    name: input.name.trim(),
    clue: input.clue.trim(),
    swapTip: input.swapTip.trim() || '先用衣橱相近色调替代',
    colorName: input.colorName?.trim() || undefined,
    colorHex: input.colorHex || undefined,
    tags: input.tags?.length ? input.tags : [input.colorName || input.name].filter(Boolean) as string[],
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  await localRepo.put('elements', el);
  appState.elements = [...appState.elements, el];
  notify(`已摘录元素「${el.name}」`, 'success');
  return el;
}

/** 新建衣橱单品（名称、品类、颜色必填，照片可选） */
export async function addWardrobeItem(input: {
  name: string;
  slot: SlotType;
  colorName: string;
  colorHex: string;
  brand?: string;
  size?: string;
  fit?: string;
  material?: string;
  price?: number;
  seasons?: SeasonTag[];
  occasions?: OccasionId[];
  formality?: 1 | 2 | 3 | 4 | 5;
  notes?: string;
  photoFile?: File | null;
  rotationDeg?: 0 | 90 | 180 | 270;
}): Promise<WardrobeItem> {
  if (!input.name.trim()) throw new Error('请填写单品名称');
  if (!input.colorName.trim()) throw new Error('请填写单品颜色');

  let photoId: string | undefined;
  let thumbId: string | undefined;
  if (input.photoFile) {
    const processed = await processAndStorePhoto(localRepo, appState.spaceId, input.photoFile, input.rotationDeg ?? 0);
    photoId = processed.original.id;
    thumbId = processed.thumb.id;
    appState.mediaMap[processed.original.id] = processed.original;
    appState.mediaMap[processed.thumb.id] = processed.thumb;
  }

  const now = new Date().toISOString();
  const item: WardrobeItem = {
    id: generateId('item'),
    spaceId: appState.spaceId,
    name: input.name.trim(),
    slot: input.slot,
    colorName: input.colorName.trim(),
    colorHex: input.colorHex || '#263F57',
    brand: input.brand?.trim() || undefined,
    size: input.size?.trim() || undefined,
    fit: input.fit?.trim() || undefined,
    material: input.material?.trim() || undefined,
    price: typeof input.price === 'number' && !Number.isNaN(input.price) ? input.price : undefined,
    currency: 'CNY',
    seasons: input.seasons?.length ? input.seasons : ['春', '秋'],
    occasions: input.occasions?.length ? input.occasions : ['daily_commute'],
    formality: input.formality ?? 3,
    status: 'available',
    photoId,
    thumbId,
    notes: input.notes?.trim() || undefined,
    tags: [input.colorName.trim(), input.material?.trim() || '', input.fit?.trim() || ''].filter(Boolean),
    createdAt: now,
    updatedAt: now,
    version: 1,
  };

  await localRepo.put('wardrobe', item);
  appState.wardrobe = [item, ...appState.wardrobe];
  notify(`已添入衣橱：${item.name}`, 'success');
  return item;
}

export async function updateWardrobeItemStatus(itemId: string, status: ItemStatus): Promise<void> {
  const idx = appState.wardrobe.findIndex((i) => i.id === itemId);
  if (idx === -1) return;
  const updated: WardrobeItem = {
    ...appState.wardrobe[idx],
    status,
    updatedAt: new Date().toISOString(),
    version: appState.wardrobe[idx].version + 1,
  };
  await localRepo.put('wardrobe', updated);
  appState.wardrobe.splice(idx, 1, updated);
  notify(`已更新状态`, 'info');
}

export async function uploadItemPhoto(
  itemId: string,
  file: File,
  rotationDeg: 0 | 90 | 180 | 270 = 0,
): Promise<void> {
  const idx = appState.wardrobe.findIndex((i) => i.id === itemId);
  if (idx === -1) throw new Error('单品不存在');
  const existing = appState.wardrobe[idx];

  const processed = await processAndStorePhoto(localRepo, appState.spaceId, file, rotationDeg);
  // 替换成功后清理旧图
  if (existing.photoId || existing.thumbId) {
    await deletePhotoAndThumb(localRepo, existing.photoId, existing.thumbId);
    if (existing.photoId) delete appState.mediaMap[existing.photoId];
    if (existing.thumbId) delete appState.mediaMap[existing.thumbId];
  }

  appState.mediaMap[processed.original.id] = processed.original;
  appState.mediaMap[processed.thumb.id] = processed.thumb;

  const updated: WardrobeItem = {
    ...existing,
    photoId: processed.original.id,
    thumbId: processed.thumb.id,
    updatedAt: new Date().toISOString(),
    version: existing.version + 1,
  };
  await localRepo.put('wardrobe', updated);
  appState.wardrobe.splice(idx, 1, updated);
  notify('照片已重编码去定位并保存', 'success');
}

export async function removeItemPhoto(itemId: string): Promise<void> {
  const idx = appState.wardrobe.findIndex((i) => i.id === itemId);
  if (idx === -1) return;
  const existing = appState.wardrobe[idx];
  await deletePhotoAndThumb(localRepo, existing.photoId, existing.thumbId);
  if (existing.photoId) delete appState.mediaMap[existing.photoId];
  if (existing.thumbId) delete appState.mediaMap[existing.thumbId];

  const updated: WardrobeItem = {
    ...existing,
    photoId: undefined,
    thumbId: undefined,
    updatedAt: new Date().toISOString(),
    version: existing.version + 1,
  };
  await localRepo.put('wardrobe', updated);
  appState.wardrobe.splice(idx, 1, updated);
  notify('已彻底删除原图副本与缩略图', 'info');
}

export async function deleteWardrobeItem(itemId: string): Promise<void> {
  const existing = appState.wardrobe.find((i) => i.id === itemId);
  if (!existing) return;
  await deletePhotoAndThumb(localRepo, existing.photoId, existing.thumbId);
  if (existing.photoId) delete appState.mediaMap[existing.photoId];
  if (existing.thumbId) delete appState.mediaMap[existing.thumbId];
  await localRepo.delete('wardrobe', itemId);
  appState.wardrobe = appState.wardrobe.filter((i) => i.id !== itemId);
  if (appState.selectedItemId === itemId) appState.selectedItemId = null;
  notify(`已删除单品「${existing.name}」`, 'info');
}

/** 从图鉴一键「照着搭」进入今日试搭 */
export function startBuildFromReference(look: ReferenceLook): void {
  appState.activeDraft = createDraftFromReference(look, appState.wardrobe, appState.spaceId);
  appState.selectedReferenceId = null;
  appState.activeTab = 'today';
  syncStateToHash();
  notify(`已带入「${look.title}」，可按位置替换自有单品`, 'info');
}

/** 替换当前草稿中某一位置的单品 */
export function replaceDraftSlot(slot: SlotType, item: WardrobeItem | null): void {
  if (!appState.activeDraft) return;
  const nextSlots: OutfitSlotEntry[] = appState.activeDraft.slots.map((s) => {
    if (s.slot !== slot) return s;
    if (!item) {
      return {
        ...s,
        itemId: undefined,
        itemNameSnapshot: '待补单品',
        colorNameSnapshot: '未定',
        colorHexSnapshot: undefined,
      };
    }
    return {
      ...s,
      itemId: item.id,
      itemNameSnapshot: item.name,
      colorNameSnapshot: item.colorName,
      colorHexSnapshot: item.colorHex,
      substituteNote: `已选用 ${item.name}`,
    };
  });
  const check = evaluateOutfitCompleteness(nextSlots);
  appState.activeDraft = {
    ...appState.activeDraft,
    slots: nextSlots,
    missingSlots: check.missingSlots,
    status: check.complete ? 'complete' : 'draft',
    updatedAt: new Date().toISOString(),
  };
}

/** 保存当前试搭为草稿或齐套造型 */
export async function saveActiveDraft(requestedStatus: 'draft' | 'complete'): Promise<Outfit> {
  if (!appState.activeDraft) {
    throw new Error('当前没有可保存的搭配草稿');
  }
  const check = evaluateOutfitCompleteness(appState.activeDraft.slots);
  if (requestedStatus === 'complete' && !check.complete) {
    throw new Error(check.reason ?? '缺少必需单品，不能标作齐套');
  }

  const now = new Date().toISOString();
  const toSave: Outfit = {
    ...clonePlain(appState.activeDraft),
    status: requestedStatus === 'complete' && check.complete ? 'complete' : 'draft',
    missingSlots: check.missingSlots,
    updatedAt: now,
    version: appState.activeDraft.version + 1,
  };
  await localRepo.put('outfits', toSave);
  const idx = appState.outfits.findIndex((o) => o.id === toSave.id);
  if (idx >= 0) {
    appState.outfits.splice(idx, 1, toSave);
  } else {
    appState.outfits = [toSave, ...appState.outfits];
  }
  appState.activeDraft = clonePlain(toSave);
  notify(toSave.status === 'complete' ? `已保存齐套造型「${toSave.name}」` : `已保存草稿「${toSave.name}」`, 'success');
  return toSave;
}

/** 复制已有造型进入试搭改搭（不改变原造型） */
export function cloneOutfitToDraft(outfit: Outfit): void {
  appState.activeDraft = duplicateOutfit(outfit);
  appState.activeTab = 'today';
  syncStateToHash();
  notify(`已复制「${outfit.name}」用于改搭，原造型保持不变`, 'info');
}

/** 记录“今天穿了”（含防双击去重） */
export async function recordWearForOutfit(outfit: Outfit, note = ''): Promise<WearLog | null> {
  const log = createWearLogFromOutfit(outfit, appState.wardrobe, { note });
  const key = log.dedupeKey!;
  const nowMs = Date.now();
  const lastMs = appState.lastWearTimestamp[key] ?? 0;

  // 防双击：5 秒内同套同日重复点击只记一笔
  if (appState.wearPendingKey === key || nowMs - lastMs < 5000) {
    return null;
  }

  appState.wearPendingKey = key;
  appState.lastWearTimestamp[key] = nowMs;
  try {
    await localRepo.put('wearLogs', log);
    appState.wearLogs = [log, ...appState.wearLogs];
    notify(`已记入实穿：${log.outfitNameSnapshot}`, 'success');
    return log;
  } finally {
    appState.wearPendingKey = null;
  }
}

export async function exportCurrentSpaceJson(): Promise<string> {
  const bundle = await exportSpaceBackup(localRepo, appState.spaceId);
  return JSON.stringify(bundle, null, 2);
}

export async function previewBackupImport(rawJson: string): Promise<ImportPreview> {
  return inspectBackupJson(localRepo, rawJson, appState.spaceId);
}

export async function confirmBackupImport(preview: ImportPreview): Promise<void> {
  const snap = await commitBackupRestore(localRepo, preview);
  hydrateSnapshot(snap);
  appState.activeDraft = null;
  notify('备份校验通过，已原子恢复至当前空间', 'success');
}

/** V11: 当前场合上下文 */
export const activeOccasionContext = computed<OccasionContext>(
  () => appState.occasionContexts[appState.activeOccasionId],
);

/** V11: 切换场合（独立保存当前场合草稿，互不覆盖） */
export function selectOccasion(occasionId: OccasionId): void {
  appState.occasionContexts[appState.activeOccasionId].draftOutfit = appState.activeDraft
    ? clonePlain(appState.activeDraft)
    : null;
  appState.activeOccasionId = occasionId;
  const savedDraft = appState.occasionContexts[occasionId].draftOutfit;
  appState.activeDraft = savedDraft ? clonePlain(savedDraft) : null;
  appState.draftUndoStack = [];
}

/** V11: 锁定/解锁单品（支持多件锁定） */
export function toggleLockItem(itemId: string): void {
  const ctx = appState.occasionContexts[appState.activeOccasionId];
  if (ctx.lockedItemIds.includes(itemId)) {
    ctx.lockedItemIds = ctx.lockedItemIds.filter((id) => id !== itemId);
  } else {
    ctx.lockedItemIds = [...ctx.lockedItemIds, itemId];
  }
  if (appState.activeDraft) {
    appState.activeDraft.slots = appState.activeDraft.slots.map((s) => ({
      ...s,
      locked: Boolean(s.itemId && ctx.lockedItemIds.includes(s.itemId)),
    }));
  }
}

/** V11: 实时规则推荐结果 */
export const currentRecommendation = computed(() =>
  recommendOutfits(appState.wardrobe, appState.elements, appState.wearLogs, activeOccasionContext.value),
);

/** V11: 采纳某套推荐方案进入当前草稿（记录撤销栈） */
export function adoptRecommendation(rec: RecommendedOutfit): void {
  if (appState.activeDraft) {
    appState.draftUndoStack = [...appState.draftUndoStack.slice(-9), clonePlain(appState.activeDraft)];
  }
  const now = new Date().toISOString();
  const check = evaluateOutfitCompleteness(rec.slots);
  appState.activeDraft = {
    id: generateId('outfit'),
    spaceId: appState.spaceId,
    name: `${OCCASIONS.find((o) => o.id === rec.occasionId)?.label ?? '今日'}搭配`,
    status: check.complete ? 'complete' : 'draft',
    occasionId: rec.occasionId,
    slots: clonePlain(rec.slots),
    missingSlots: check.missingSlots,
    notes: rec.reasons.join('；'),
    reasons: rec.reasons,
    tradeoff: rec.tradeoff,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  appState.occasionContexts[appState.activeOccasionId].draftOutfit = clonePlain(appState.activeDraft);
}

/** V11: 替换单个槽位并推入撤销栈 */
export function replaceDraftSlotWithUndo(slot: SlotType, item: WardrobeItem | null): void {
  if (appState.activeDraft) {
    appState.draftUndoStack = [...appState.draftUndoStack.slice(-9), clonePlain(appState.activeDraft)];
  }
  replaceDraftSlot(slot, item);
  if (appState.activeDraft) {
    appState.occasionContexts[appState.activeOccasionId].draftOutfit = clonePlain(appState.activeDraft);
  }
}

/** V11: 撤销上一次搭配改动 */
export function undoDraftChange(): void {
  if (appState.draftUndoStack.length === 0) return;
  const prev = appState.draftUndoStack[appState.draftUndoStack.length - 1];
  appState.draftUndoStack = appState.draftUndoStack.slice(0, -1);
  appState.activeDraft = clonePlain(prev);
  appState.occasionContexts[appState.activeOccasionId].draftOutfit = clonePlain(prev);
  notify('已撤销上一次搭配改动', 'info');
}

/** V11-3: 更新实穿反馈 */
export async function saveWearFeedback(logId: string, patch: WearFeedbackUpdate): Promise<void> {
  const idx = appState.wearLogs.findIndex((l) => l.id === logId);
  if (idx === -1) return;
  const updated = await updateWearLogFeedback(localRepo, appState.wearLogs[idx], patch);
  appState.wearLogs.splice(idx, 1, updated);
  notify('已保存穿后评价，后续推荐将参考该反馈', 'success');
}

/** V11-3: 撤销/删除一条实穿记录 */
export async function removeWearLog(logId: string): Promise<void> {
  await deleteWearLog(localRepo, logId);
  appState.wearLogs = appState.wearLogs.filter((l) => l.id !== logId);
  notify('已撤销该条实穿记录，不影响原计划', 'info');
}

/** V12-1: 添加穿搭计划（不计入实穿） */
export async function addPlanForOutfit(input: {
  planDate: string | null;
  occasionId: OccasionId;
  outfit: Outfit;
  projectId?: string;
  isDepartureWear?: boolean;
  note?: string;
}): Promise<PlanEntry> {
  appState.planUndoStack = [...appState.planUndoStack.slice(-9), clonePlain(appState.plans)];
  const entry = createPlanEntry({ spaceId: appState.spaceId, ...input });
  await localRepo.put('plans', entry);
  appState.plans = [...appState.plans, entry];
  notify(entry.planDate ? `已安排到 ${entry.planDate}` : '已加入待安排区', 'success');
  return entry;
}

/** V12-1: 移动计划日期（支持跨周末） */
export async function movePlanToDate(planId: string, nextDate: string | null): Promise<void> {
  const idx = appState.plans.findIndex((p) => p.id === planId);
  if (idx === -1) return;
  appState.planUndoStack = [...appState.planUndoStack.slice(-9), clonePlain(appState.plans)];
  const updated = movePlanEntry(appState.plans[idx], nextDate);
  await localRepo.put('plans', updated);
  appState.plans.splice(idx, 1, updated);
  notify(nextDate ? `已移至 ${nextDate}` : '已移回待安排区', 'info');
}

/** V12-1: 复制计划到另一天 */
export async function copyPlanToDate(planId: string, targetDate: string | null): Promise<void> {
  const src = appState.plans.find((p) => p.id === planId);
  if (!src) return;
  appState.planUndoStack = [...appState.planUndoStack.slice(-9), clonePlain(appState.plans)];
  const copied = copyPlanEntry(src, targetDate);
  await localRepo.put('plans', copied);
  appState.plans = [...appState.plans, copied];
  notify(`已复制到 ${targetDate ?? '待安排区'}`, 'success');
}

/** V12-1: 撤销上一次日历计划调整 */
export async function undoPlanChange(): Promise<void> {
  if (appState.planUndoStack.length === 0) return;
  const prev = appState.planUndoStack[appState.planUndoStack.length - 1];
  appState.planUndoStack = appState.planUndoStack.slice(0, -1);
  // 同步回 IndexedDB
  const curIds = new Set(appState.plans.map((p) => p.id));
  const prevIds = new Set(prev.map((p) => p.id));
  for (const id of curIds) {
    if (!prevIds.has(id)) await localRepo.delete('plans', id);
  }
  await localRepo.putMany('plans', prev);
  appState.plans = clonePlain(prev);
  notify('已撤销上一次计划变动', 'info');
}

/** V12-2: 创建主题项目（日期可空） */
export async function addProject(input: {
  name: string;
  kind: ProjectKind;
  startDate?: string;
  endDate?: string;
  elementIds?: string[];
  notes?: string;
}): Promise<StyleProject> {
  const proj = createStyleProject({ spaceId: appState.spaceId, ...input });
  await localRepo.put('projects', proj);
  appState.projects = [proj, ...appState.projects];
  notify(`已创建项目「${proj.name}」`, 'success');
  return proj;
}

/** V12-2: 复制项目及关联日程 */
export async function cloneProject(projectId: string): Promise<StyleProject | null> {
  const src = appState.projects.find((p) => p.id === projectId);
  if (!src) return null;
  const { project, clonedPlans } = duplicateProjectWithPlans(src, appState.plans);
  await localRepo.put('projects', project);
  await localRepo.putMany('plans', clonedPlans);
  appState.projects = [project, ...appState.projects];
  appState.plans = [...appState.plans, ...clonedPlans];
  notify(`已复制项目「${project.name}」，修改不影响原项目`, 'success');
  return project;
}

/** V12-2: 删除项目（仅解除计划关联，保留所有元素、单品、造型与实穿历史） */
export async function removeProjectKeepAssets(projectId: string): Promise<void> {
  await localRepo.delete('projects', projectId);
  appState.projects = appState.projects.filter((p) => p.id !== projectId);
  for (let i = 0; i < appState.plans.length; i++) {
    if (appState.plans[i].projectId === projectId) {
      const unlinked: PlanEntry = { ...clonePlain(appState.plans[i]), projectId: undefined };
      await localRepo.put('plans', unlinked);
      appState.plans.splice(i, 1, unlinked);
    }
  }
  notify('已移除项目，关联的元素、单品与历史记录均已保留', 'info');
}

/** V12-3: 切换行李清单单品勾选状态（按单品 ID 保存） */
export async function togglePackingCheck(projectId: string, itemId: string): Promise<void> {
  const idx = appState.projects.findIndex((p) => p.id === projectId);
  if (idx === -1) return;
  const proj = clonePlain(appState.projects[idx]);
  const exists = proj.checkedPackingItemIds.includes(itemId);
  proj.checkedPackingItemIds = exists
    ? proj.checkedPackingItemIds.filter((id) => id !== itemId)
    : [...proj.checkedPackingItemIds, itemId];
  proj.updatedAt = new Date().toISOString();
  proj.version += 1;
  await localRepo.put('projects', proj);
  appState.projects.splice(idx, 1, proj);
}

/** V13-3: 新增或合并添置候选（不写入真实衣橱） */
export async function addWishlistCandidate(input: {
  name: string;
  slot: SlotType;
  colorName: string;
  colorHex: string;
  budget?: number;
  occasions: OccasionId[];
  sourceRef: string;
  notes?: string;
}): Promise<WishlistCandidate> {
  const { candidate, merged } = upsertWishlistGap(appState.wishlist, {
    spaceId: appState.spaceId,
    ...input,
  });
  await localRepo.put('wishlist', candidate);
  if (merged) {
    const idx = appState.wishlist.findIndex((w) => w.id === candidate.id);
    if (idx >= 0) appState.wishlist.splice(idx, 1, candidate);
    notify(`同类缺口已合并，并保留来源「${input.sourceRef}」`, 'info');
  } else {
    appState.wishlist = [candidate, ...appState.wishlist];
    notify(`已加入添置清单：${candidate.name}（不会进入真实推荐）`, 'success');
  }
  return candidate;
}

/** V13-3: 将候选一次性转入真实衣橱 */
export async function promoteWishlistToWardrobe(candidateId: string): Promise<WardrobeItem | null> {
  const idx = appState.wishlist.findIndex((w) => w.id === candidateId);
  if (idx === -1) return null;
  const cand = appState.wishlist[idx];
  if (cand.status === 'promoted') return null;

  const newItem = buildWardrobeItemFromCandidate(cand);
  await localRepo.put('wardrobe', newItem);
  appState.wardrobe = [newItem, ...appState.wardrobe];

  const updatedCand: WishlistCandidate = {
    ...clonePlain(cand),
    status: 'promoted',
    promotedItemId: newItem.id,
    updatedAt: new Date().toISOString(),
    version: cand.version + 1,
  };
  await localRepo.put('wishlist', updatedCand);
  appState.wishlist.splice(idx, 1, updatedCand);
  notify(`已将「${newItem.name}」正式转入衣橱并更新缺口`, 'success');
  return newItem;
}

export async function removeWishlistCandidate(candidateId: string): Promise<void> {
  await localRepo.delete('wishlist', candidateId);
  appState.wishlist = appState.wishlist.filter((w) => w.id !== candidateId);
  notify('已移除该添置候选，衣橱未受影响', 'info');
}
