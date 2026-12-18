import type { BackupBundle, SpaceId } from '@/types/domain';
import type { LocalRepository, SpaceSnapshot } from './db';
import { sha256Hex } from './id';

export const SUPPORTED_SCHEMA_VERSION = 1;
export const APP_VERSION = '1.0.0';

export interface ImportPreview {
  valid: true;
  bundle: BackupBundle;
  targetSpace: SpaceId;
  counts: BackupBundle['manifest']['counts'];
  conflicts: {
    references: number;
    elements: number;
    wardrobe: number;
    outfits: number;
    wearLogs: number;
    media: number;
  };
  totalConflicts: number;
}

/** 导出带 schemaVersion 与 SHA-256 校验清单的完整本地备份包 */
export async function exportSpaceBackup(repo: LocalRepository, spaceId: SpaceId): Promise<BackupBundle> {
  const snap = await repo.loadSpace(spaceId);
  const records = {
    references: snap.references,
    elements: snap.elements,
    wardrobe: snap.wardrobe,
    outfits: snap.outfits,
    wearLogs: snap.wearLogs,
  };
  const media = snap.media;

  const [recordsSha256, mediaSha256] = await Promise.all([
    sha256Hex(JSON.stringify(records)),
    sha256Hex(JSON.stringify(media)),
  ]);

  return {
    manifest: {
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      spaceId,
      counts: {
        references: records.references.length,
        elements: records.elements.length,
        wardrobe: records.wardrobe.length,
        outfits: records.outfits.length,
        wearLogs: records.wearLogs.length,
        media: media.length,
      },
      checksums: {
        recordsSha256,
        mediaSha256,
      },
    },
    records,
    media,
  };
}

/** 解析并校验备份包，生成导入预览（不改动任何现有数据） */
export async function inspectBackupJson(
  repo: LocalRepository,
  rawJson: string,
  targetSpace: SpaceId,
): Promise<ImportPreview> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('备份文件 JSON 已损坏，无法解析');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('备份文件结构无效');
  }

  const bundle = parsed as Partial<BackupBundle>;
  if (!bundle.manifest || !bundle.records || !Array.isArray(bundle.media)) {
    throw new Error('备份缺少清单、记录或图片段，拒绝导入');
  }

  const sv = bundle.manifest.schemaVersion;
  if (typeof sv !== 'number' || sv > SUPPORTED_SCHEMA_VERSION || sv < 1) {
    throw new Error(`不支持的备份版本（schemaVersion=${String(sv)}），当前应用仅支持 v${SUPPORTED_SCHEMA_VERSION}`);
  }

  const requiredRecordKeys: Array<keyof BackupBundle['records']> = [
    'references',
    'elements',
    'wardrobe',
    'outfits',
    'wearLogs',
  ];
  for (const key of requiredRecordKeys) {
    if (!Array.isArray(bundle.records[key])) {
      throw new Error(`备份记录段缺少 ${key} 数组，已中止`);
    }
  }

  const [actualRecordsHash, actualMediaHash] = await Promise.all([
    sha256Hex(JSON.stringify(bundle.records)),
    sha256Hex(JSON.stringify(bundle.media)),
  ]);

  if (
    actualRecordsHash !== bundle.manifest.checksums?.recordsSha256 ||
    actualMediaHash !== bundle.manifest.checksums?.mediaSha256
  ) {
    throw new Error('备份校验值不匹配（文件可能被篡改或传输损坏），原库保持不变');
  }

  // 逐张核对图片自身的 SHA-256
  for (const m of bundle.media) {
    const h = await sha256Hex(m.dataUrl);
    if (h !== m.sha256) {
      throw new Error(`图片 ${m.id} 校验值不一致，已中止导入`);
    }
  }

  const existing = await repo.loadSpace(targetSpace);
  const countOverlap = <T extends { id: string }>(a: T[], b: T[]): number => {
    const ids = new Set(a.map((x) => x.id));
    return b.filter((x) => ids.has(x.id)).length;
  };

  const conflicts = {
    references: countOverlap(existing.references, bundle.records.references),
    elements: countOverlap(existing.elements, bundle.records.elements),
    wardrobe: countOverlap(existing.wardrobe, bundle.records.wardrobe),
    outfits: countOverlap(existing.outfits, bundle.records.outfits),
    wearLogs: countOverlap(existing.wearLogs, bundle.records.wearLogs),
    media: countOverlap(existing.media, bundle.media),
  };
  const totalConflicts = Object.values(conflicts).reduce((sum, n) => sum + n, 0);

  return {
    valid: true,
    bundle: bundle as BackupBundle,
    targetSpace,
    counts: bundle.manifest.counts,
    conflicts,
    totalConflicts,
  };
}

/**
 * 确认恢复：先在隔离暂存副本校验（支持注入配额限制模拟），全部通过后再原子切换目标库。
 * 任何失败均保留原库完整不变。
 */
export async function commitBackupRestore(
  repo: LocalRepository,
  preview: ImportPreview,
  options?: { maxAllowedBytes?: number },
): Promise<SpaceSnapshot> {
  const serializedSize = JSON.stringify(preview.bundle).length;
  if (options?.maxAllowedBytes && serializedSize > options.maxAllowedBytes) {
    throw new Error('超出本地存储配额上限，恢复已取消且原库未受影响');
  }

  const staged: SpaceSnapshot = {
    references: preview.bundle.records.references.map((r) => ({ ...r, spaceId: preview.targetSpace })),
    elements: preview.bundle.records.elements.map((e) => ({ ...e, spaceId: preview.targetSpace })),
    wardrobe: preview.bundle.records.wardrobe.map((w) => ({ ...w, spaceId: preview.targetSpace })),
    outfits: preview.bundle.records.outfits.map((o) => ({ ...o, spaceId: preview.targetSpace })),
    wearLogs: preview.bundle.records.wearLogs.map((l) => ({ ...l, spaceId: preview.targetSpace })),
    plans: (preview.bundle.records.plans ?? []).map((p) => ({ ...p, spaceId: preview.targetSpace })),
    projects: (preview.bundle.records.projects ?? []).map((p) => ({ ...p, spaceId: preview.targetSpace })),
    wishlist: [],
    media: preview.bundle.media.map((m) => ({ ...m, spaceId: preview.targetSpace })),
  };

  // 先核对件数与清单一致
  const c = preview.bundle.manifest.counts;
  if (
    staged.references.length !== c.references ||
    staged.elements.length !== c.elements ||
    staged.wardrobe.length !== c.wardrobe ||
    staged.outfits.length !== c.outfits ||
    staged.wearLogs.length !== c.wearLogs ||
    staged.media.length !== c.media
  ) {
    throw new Error('暂存副本件数与清单不一致，恢复已回退');
  }

  await repo.replaceSpaceAtomic(preview.targetSpace, staged);
  return repo.loadSpace(preview.targetSpace);
}
