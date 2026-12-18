import type { Outfit, SlotType, WardrobeItem } from '@/types/domain';
import { clonePlain } from '@/storage/id';

export interface BoardTile {
  slot: SlotType;
  itemId?: string;
  name: string;
  colorName: string;
  colorHex: string;
  x: number;
  y: number;
  scale: number;
  zIndex: number;
}

export interface BoardVersionState {
  label: 'A' | 'B';
  tiles: BoardTile[];
  updatedAt: string;
}

export interface SanitizedExportPreview {
  outfitName: string;
  versionLabel: 'A' | 'B';
  items: Array<{ slot: SlotType; name: string; colorName: string; x: number; y: number; scale: number }>;
  hiddenFields: string[];
  portraitIncluded: boolean;
}

const DEFAULT_COORDS: Record<SlotType, { x: number; y: number; zIndex: number }> = {
  outer: { x: 40, y: 24, zIndex: 3 },
  top: { x: 140, y: 24, zIndex: 2 },
  bottom: { x: 90, y: 150, zIndex: 2 },
  onepiece: { x: 90, y: 40, zIndex: 2 },
  shoes: { x: 90, y: 270, zIndex: 4 },
  accessory: { x: 220, y: 130, zIndex: 5 },
};

/** 从造型初始化平铺造型板（无须人像照即可独立工作） */
export function createBoardFromOutfit(outfit: Outfit, label: 'A' | 'B' = 'A'): BoardVersionState {
  const tiles: BoardTile[] = outfit.slots.map((s) => {
    const pos = DEFAULT_COORDS[s.slot] ?? { x: 80, y: 80, zIndex: 1 };
    return {
      slot: s.slot,
      itemId: s.itemId,
      name: s.itemNameSnapshot,
      colorName: s.colorNameSnapshot,
      colorHex: s.colorHexSnapshot ?? '#263F57',
      x: pos.x,
      y: pos.y,
      scale: 1,
      zIndex: pos.zIndex,
    };
  });
  return {
    label,
    tiles,
    updatedAt: new Date().toISOString(),
  };
}

/** 移动造型板上的单品（触屏或键盘方向键均调用此纯函数） */
export function moveBoardTile(
  board: BoardVersionState,
  slot: SlotType,
  dx: number,
  dy: number,
): BoardVersionState {
  const next = clonePlain(board);
  const tile = next.tiles.find((t) => t.slot === slot);
  if (tile) {
    tile.x = Math.max(0, Math.min(280, tile.x + dx));
    tile.y = Math.max(0, Math.min(340, tile.y + dy));
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

/** 调整缩放比例与层级 */
export function transformBoardTile(
  board: BoardVersionState,
  slot: SlotType,
  patch: { scaleDelta?: number; zDelta?: number },
): BoardVersionState {
  const next = clonePlain(board);
  const tile = next.tiles.find((t) => t.slot === slot);
  if (tile) {
    if (patch.scaleDelta) {
      tile.scale = Number(Math.max(0.6, Math.min(1.6, tile.scale + patch.scaleDelta)).toFixed(2));
    }
    if (patch.zDelta) {
      tile.zIndex = Math.max(1, Math.min(20, tile.zIndex + patch.zDelta));
    }
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

/** 替换某版本的单品（返回新副本，确保替换 B 版的鞋绝不修改 A 版） */
export function replaceBoardTileItem(
  board: BoardVersionState,
  slot: SlotType,
  item: WardrobeItem,
): BoardVersionState {
  const next = clonePlain(board);
  const tile = next.tiles.find((t) => t.slot === slot);
  if (tile) {
    tile.itemId = item.id;
    tile.name = item.name;
    tile.colorName = item.colorName;
    tile.colorHex = item.colorHex;
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

/** 生成导出/分享前脱敏预览：严格隐藏价格、尺码与私人备注，默认不含人像 */
export function buildSanitizedExportPreview(
  outfitName: string,
  board: BoardVersionState,
  includePortrait = false,
): SanitizedExportPreview {
  return {
    outfitName,
    versionLabel: board.label,
    items: board.tiles.map((t) => ({
      slot: t.slot,
      name: t.name,
      colorName: t.colorName,
      x: t.x,
      y: t.y,
      scale: t.scale,
    })),
    hiddenFields: ['price', 'size', 'notes'],
    portraitIncluded: includePortrait,
  };
}
