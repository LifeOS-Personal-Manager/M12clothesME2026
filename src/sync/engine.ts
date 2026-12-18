import type { SpaceId } from '@/types/domain';
import { clonePlain, generateId } from '@/storage/id';

export interface SyncQueueOp {
  opId: string;
  userId: string;
  entityType: 'references' | 'elements' | 'wardrobe' | 'outfits' | 'wearLogs' | 'plans' | 'projects';
  entityId: string;
  baseVersion: number;
  deleted: boolean;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SyncConflictItem {
  opId: string;
  entityType: string;
  entityId: string;
  reason: 'version_mismatch' | 'deleted_tombstone_conflict';
  serverVersion: number;
  serverDeleted: boolean;
  serverPayload: Record<string, unknown>;
  clientPayload: Record<string, unknown>;
}

export interface MigrationPreview {
  targetUserId: string;
  targetUsername: string;
  sourceSpace: SpaceId;
  counts: {
    wardrobe: number;
    outfits: number;
    wearLogs: number;
    plans: number;
    projects: number;
    media: number;
  };
  estimatedConflicts: number;
  backupExportedFirst: boolean;
}

/**
 * 离线变更队列与同步状态机（V20-2）：
 * - 严格按 userId 隔离队列，切换账户绝不串队列
 * - 按 opId 去重，重试不重复累加
 * - 仅在收到服务端成功回执后推进游标
 */
export class OfflineSyncQueue {
  private queues = new Map<string, SyncQueueOp[]>();
  private cursors = new Map<string, number>();

  enqueue(op: Omit<SyncQueueOp, 'opId' | 'createdAt'> & { opId?: string }): SyncQueueOp {
    const entry: SyncQueueOp = {
      ...clonePlain(op),
      opId: op.opId ?? generateId('op'),
      createdAt: new Date().toISOString(),
    };
    const list = this.queues.get(entry.userId) ?? [];
    if (!list.some((x) => x.opId === entry.opId)) {
      list.push(entry);
      this.queues.set(entry.userId, list);
    }
    return entry;
  }

  getPending(userId: string): SyncQueueOp[] {
    return clonePlain(this.queues.get(userId) ?? []);
  }

  acknowledge(userId: string, appliedOpIds: string[], nextCursor?: number): void {
    const appliedSet = new Set(appliedOpIds);
    const remaining = (this.queues.get(userId) ?? []).filter((op) => !appliedSet.has(op.opId));
    this.queues.set(userId, remaining);
    if (typeof nextCursor === 'number') {
      this.cursors.set(userId, Math.max(this.cursors.get(userId) ?? 0, nextCursor));
    }
  }

  getCursor(userId: string): number {
    return this.cursors.get(userId) ?? 0;
  }

  clearUserQueue(userId: string): void {
    this.queues.delete(userId);
    this.cursors.delete(userId);
  }
}

/** 冲突三选一裁决辅助：保留服务端 / 保留本机 / 另存副本 */
export function resolveConflictChoice(
  conflict: SyncConflictItem,
  choice: 'keep_server' | 'keep_mine' | 'keep_copy',
): { resolvedEntityId: string; payload: Record<string, unknown>; deleted: boolean } {
  if (choice === 'keep_server' || (conflict.serverDeleted && choice !== 'keep_copy')) {
    return {
      resolvedEntityId: conflict.entityId,
      payload: clonePlain(conflict.serverPayload),
      deleted: conflict.serverDeleted,
    };
  }
  if (choice === 'keep_copy') {
    return {
      resolvedEntityId: generateId('copy'),
      payload: { ...clonePlain(conflict.clientPayload), name: `${String(conflict.clientPayload.name ?? '副本')}（冲突副本）` },
      deleted: false,
    };
  }
  return {
    resolvedEntityId: conflict.entityId,
    payload: clonePlain(conflict.clientPayload),
    deleted: false,
  };
}
