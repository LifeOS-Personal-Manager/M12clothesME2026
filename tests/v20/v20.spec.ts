import { describe, it, expect } from 'vitest';
import { OfflineSyncQueue, resolveConflictChoice, type SyncConflictItem } from '@/sync/engine';

describe('V20-2 前端离线队列隔离、幂等去重与冲突裁决', () => {
  it('V20-2: 切换账户队列完全隔离不串队；同 opId 幂等去重；仅确认回执才推进游标', () => {
    const queue = new OfflineSyncQueue();

    queue.enqueue({
      opId: 'op-a-1',
      userId: 'user-A',
      entityType: 'wardrobe',
      entityId: 'item-1',
      baseVersion: 0,
      deleted: false,
      payload: { name: 'A 的外套' },
    });
    // 同一 opId 重复入队不增加条数
    queue.enqueue({
      opId: 'op-a-1',
      userId: 'user-A',
      entityType: 'wardrobe',
      entityId: 'item-1',
      baseVersion: 0,
      deleted: false,
      payload: { name: 'A 的外套' },
    });

    queue.enqueue({
      opId: 'op-b-1',
      userId: 'user-B',
      entityType: 'wardrobe',
      entityId: 'item-2',
      baseVersion: 0,
      deleted: false,
      payload: { name: 'B 的衬衫' },
    });

    expect(queue.getPending('user-A').length).toBe(1);
    expect(queue.getPending('user-B').length).toBe(1);
    expect(queue.getPending('user-B')[0].entityId).toBe('item-2');

    // 收到成功回执才推进游标并出队
    expect(queue.getCursor('user-A')).toBe(0);
    queue.acknowledge('user-A', ['op-a-1'], 12);
    expect(queue.getPending('user-A').length).toBe(0);
    expect(queue.getCursor('user-A')).toBe(12);
    expect(queue.getCursor('user-B')).toBe(0);
  });

  it('V20-2: 冲突裁决支持保留服务端、保留本机与另存副本，删除墓碑冲突不会复活原 ID', () => {
    const tombstoneConflict: SyncConflictItem = {
      opId: 'op-stale',
      entityType: 'wardrobe',
      entityId: 'item-1',
      reason: 'deleted_tombstone_conflict',
      serverVersion: 3,
      serverDeleted: true,
      serverPayload: { name: '已删衬衫' },
      clientPayload: { name: '离线改色衬衫', colorName: '藏青' },
    };

    // 选 keep_mine 遇到服务端删除墓碑也不复活原件
    const kept = resolveConflictChoice(tombstoneConflict, 'keep_mine');
    expect(kept.deleted).toBe(true);

    // 选另存副本生成新 ID
    const copy = resolveConflictChoice(tombstoneConflict, 'keep_copy');
    expect(copy.resolvedEntityId).not.toBe('item-1');
    expect(copy.deleted).toBe(false);
  });
});
