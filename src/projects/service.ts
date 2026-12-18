import type {
  PlanEntry,
  ProjectConstraints,
  ProjectKind,
  SpaceId,
  StyleProject,
} from '@/types/domain';
import { clonePlain, generateId } from '@/storage/id';

export const PROJECT_KIND_LABELS: Record<ProjectKind, string> = {
  trip: '出差旅行',
  seasonal: '换季整理',
  one_item_multi_wear: '一衣多搭',
  custom: '自定义主题',
};

export function createStyleProject(input: {
  spaceId: SpaceId;
  name: string;
  kind: ProjectKind;
  startDate?: string;
  endDate?: string;
  referenceIds?: string[];
  elementIds?: string[];
  outfitIds?: string[];
  constraints?: Partial<ProjectConstraints>;
  notes?: string;
}): StyleProject {
  const now = new Date().toISOString();
  return {
    id: generateId('proj'),
    spaceId: input.spaceId,
    name: input.name.trim(),
    kind: input.kind,
    startDate: input.startDate?.trim() || undefined,
    endDate: input.endDate?.trim() || undefined,
    referenceIds: [...(input.referenceIds ?? [])],
    elementIds: [...(input.elementIds ?? [])],
    outfitIds: [...(input.outfitIds ?? [])],
    constraints: {
      maxOuters: input.constraints?.maxOuters ?? 1,
      allowRewearBottoms: input.constraints?.allowRewearBottoms ?? true,
      allowRewearShoes: input.constraints?.allowRewearShoes ?? true,
      allowRewearTops: input.constraints?.allowRewearTops ?? false,
      rainExpected: input.constraints?.rainExpected ?? false,
      luggageNote: input.constraints?.luggageNote ?? '登机箱轻量打包',
    },
    checkedPackingItemIds: [],
    archived: false,
    notes: input.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

/**
 * 复制主题项目及其关联日程，确保修改副本（如更换外套）绝不影响原项目和原日程。
 */
export function duplicateProjectWithPlans(
  project: StyleProject,
  allPlans: PlanEntry[],
  newName?: string,
): { project: StyleProject; clonedPlans: PlanEntry[] } {
  const now = new Date().toISOString();
  const nextProjId = generateId('proj');
  const nextProject: StyleProject = {
    ...clonePlain(project),
    id: nextProjId,
    name: newName || `${project.name}（副本）`,
    archived: false,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };

  const ownedPlans = allPlans.filter((p) => p.projectId === project.id);
  const clonedPlans: PlanEntry[] = ownedPlans.map((p) => ({
    ...clonePlain(p),
    id: generateId('plan'),
    projectId: nextProjId,
    createdAt: now,
    updatedAt: now,
    version: 1,
  }));

  return { project: nextProject, clonedPlans };
}
