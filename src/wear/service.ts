import type { WearLog } from '@/types/domain';
import type { LocalRepository } from '@/storage/db';
import { clonePlain } from '@/storage/id';

export interface WearFeedbackUpdate {
  comfort?: 1 | 2 | 3 | 4 | 5;
  appropriateness?: 1 | 2 | 3 | 4 | 5;
  wouldRewear?: boolean;
  note?: string;
}

/** 更新单条实穿记录的穿后反馈（不改动任何原计划或造型） */
export async function updateWearLogFeedback(
  repo: LocalRepository,
  log: WearLog,
  patch: WearFeedbackUpdate,
): Promise<WearLog> {
  const updated: WearLog = {
    ...clonePlain(log),
    comfort: patch.comfort,
    appropriateness: patch.appropriateness,
    wouldRewear: patch.wouldRewear,
    note: patch.note !== undefined ? patch.note.trim() : log.note,
    updatedAt: new Date().toISOString(),
    version: log.version + 1,
  };
  await repo.put('wearLogs', updated);
  return updated;
}

/** 撤销/删除一条实穿记录（不改动任何原计划，随后由调用方重算统计与推荐排序） */
export async function deleteWearLog(repo: LocalRepository, logId: string): Promise<void> {
  await repo.delete('wearLogs', logId);
}
