<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  addPlanForOutfit,
  addProject,
  appState,
  cloneOutfitToDraft,
  cloneProject,
  copyPlanToDate,
  movePlanToDate,
  recordWearForOutfit,
  removeProjectKeepAssets,
  removeWearLog,
  saveWearFeedback,
  togglePackingCheck,
  undoPlanChange,
} from '@/app/store';
import { OCCASIONS, OCCASION_MAP, SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import {
  comparePlanWithActualWear,
  detectPlanConflicts,
  getWeekDates,
  shiftLocalDate,
} from '@/calendar/service';
import { PROJECT_KIND_LABELS } from '@/projects/service';
import { buildPackingList } from '@/packing/service';
import { clonePlain, generateId, getLocalDateString } from '@/storage/id';
import type { OccasionId, Outfit, PlanEntry, ProjectKind, WearLog } from '@/types/domain';

const subTab = ref<'saved' | 'calendar' | 'projects'>('saved');

// V11-3 反馈编辑
const editingLogId = ref<string | null>(null);
const fbForm = ref<{
  comfort: 1 | 2 | 3 | 4 | 5 | undefined;
  appropriateness: 1 | 2 | 3 | 4 | 5 | undefined;
  wouldRewear: boolean | undefined;
  note: string;
}>({
  comfort: undefined,
  appropriateness: undefined,
  wouldRewear: undefined,
  note: '',
});

// V12-1 周日历
const weekAnchor = ref<string>(getLocalDateString());
const weekDates = computed(() => getWeekDates(weekAnchor.value));
const weekLabels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const scheduleDate = ref<string>(getLocalDateString());
const scheduleOutfitId = ref<string>('');
const scheduleOccasion = ref<OccasionId>('daily_commute');

const planConflicts = computed(() => detectPlanConflicts(appState.plans, appState.wardrobe));
const unscheduledPlans = computed(() => appState.plans.filter((p) => !p.planDate));

function plansOnDate(dateStr: string): PlanEntry[] {
  return appState.plans.filter((p) => p.planDate === dateStr);
}

function conflictForPlan(planId: string) {
  return planConflicts.value.filter((c) => c.planId === planId);
}

async function handleScheduleOutfit() {
  const outfit = appState.outfits.find((o) => o.id === scheduleOutfitId.value) ?? appState.outfits[0];
  if (!outfit) return;
  await addPlanForOutfit({
    planDate: scheduleDate.value || null,
    occasionId: scheduleOccasion.value,
    outfit,
  });
}

// V12-2 & V12-3 主题项目与行李清单
const selectedProjectId = ref<string | null>(null);
const projectForm = ref({
  name: '',
  kind: 'trip' as ProjectKind,
  startDate: '',
  endDate: '',
  notes: '',
});

const activeProject = computed(() =>
  appState.projects.find((p) => p.id === selectedProjectId.value) ?? appState.projects[0] ?? null,
);

const activeProjectPlans = computed(() => {
  if (!activeProject.value) return [];
  return appState.plans.filter((p) => p.projectId === activeProject.value!.id);
});

const activePackingList = computed(() => {
  if (!activeProject.value) return null;
  return buildPackingList(activeProject.value, activeProjectPlans.value, appState.wardrobe);
});

async function submitNewProject() {
  if (!projectForm.value.name.trim()) return;
  const created = await addProject({
    name: projectForm.value.name,
    kind: projectForm.value.kind,
    startDate: projectForm.value.startDate || undefined,
    endDate: projectForm.value.endDate || undefined,
    notes: projectForm.value.notes || undefined,
  });
  selectedProjectId.value = created.id;
  projectForm.value = { name: '', kind: 'trip', startDate: '', endDate: '', notes: '' };
}

/** 一键载入说明书 §2.4 杭州三天两夜样例（需在示例库下使用 O1/T1-T3/B1-B2/S1/S3） */
async function createHangzhouDemoTrip() {
  const byCode = new Map(appState.wardrobe.filter((w) => w.demoCode).map((w) => [w.demoCode!, w]));
  const O1 = byCode.get('O1');
  const T1 = byCode.get('T1');
  const T2 = byCode.get('T2');
  const T3 = byCode.get('T3');
  const B1 = byCode.get('B1');
  const B2 = byCode.get('B2');
  const S1 = byCode.get('S1');
  const S3 = byCode.get('S3');
  if (!O1 || !T1 || !T2 || !T3 || !B1 || !B2 || !S1 || !S3) return;

  const proj = await addProject({
    name: '杭州差旅 · 三天两夜',
    kind: 'trip',
    startDate: '2026-12-21',
    endDate: '2026-12-23',
    notes: '只带一件藏青外套，允许裤鞋复穿，内搭每天换',
  });
  selectedProjectId.value = proj.id;

  const mkOutfit = (name: string, occ: OccasionId, items: typeof O1[]): Outfit => ({
    id: generateId('outfit'),
    spaceId: appState.spaceId,
    name,
    status: 'complete',
    occasionId: occ,
    slots: items.map((it) => ({
      slot: it.slot,
      itemId: it.id,
      itemNameSnapshot: it.name,
      colorNameSnapshot: it.colorName,
      colorHexSnapshot: it.colorHex,
      locked: it.demoCode === 'O1',
    })),
    missingSlots: [],
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
  });

  await addPlanForOutfit({
    planDate: '2026-12-21',
    occasionId: 'business_travel',
    outfit: mkOutfit('第一天 · 到达', 'business_travel', [O1, T3, B2, S3]),
    projectId: proj.id,
    isDepartureWear: true,
    note: '设为出发时穿着',
  });
  await addPlanForOutfit({
    planDate: '2026-12-22',
    occasionId: 'business_meeting',
    outfit: mkOutfit('第二天 · 会面', 'business_meeting', [O1, T1, B1, S1]),
    projectId: proj.id,
    note: '衬衫防皱，确认场合允许分体西装',
  });
  await addPlanForOutfit({
    planDate: '2026-12-23',
    occasionId: 'business_travel',
    outfit: mkOutfit('第三天 · 返程', 'business_travel', [O1, T2, B2, S3]),
    projectId: proj.id,
    note: '复用第一天牛仔裤与步行鞋',
  });
}

function openOutfitInToday(outfit: Outfit) {
  appState.activeDraft = clonePlain(outfit);
  appState.activeTab = 'today';
}

function startEditFeedback(log: WearLog) {
  editingLogId.value = log.id;
  fbForm.value = {
    comfort: log.comfort,
    appropriateness: log.appropriateness,
    wouldRewear: log.wouldRewear,
    note: log.note ?? '',
  };
}

async function submitFeedback(logId: string) {
  await saveWearFeedback(logId, {
    comfort: fbForm.value.comfort,
    appropriateness: fbForm.value.appropriateness,
    wouldRewear: fbForm.value.wouldRewear,
    note: fbForm.value.note,
  });
  editingLogId.value = null;
}
</script>

<template>
  <div>
    <div class="section-header">
      <div>
        <h2 class="section-title">穿搭计划与项目</h2>
        <p class="section-desc">管理已存造型与实穿评价，排入一周日历或差旅主题项目，并自动生成跨天去重行李清单。</p>
      </div>
      <div class="chip-row">
        <button type="button" class="chip" :class="{ selected: subTab === 'saved' }" data-testid="plan-subtab-saved" @click="subTab = 'saved'">
          造型与实穿
        </button>
        <button type="button" class="chip" :class="{ selected: subTab === 'calendar' }" data-testid="plan-subtab-calendar" @click="subTab = 'calendar'">
          一周日历（{{ appState.plans.length }}）
        </button>
        <button type="button" class="chip" :class="{ selected: subTab === 'projects' }" data-testid="plan-subtab-projects" @click="subTab = 'projects'">
          主题项目与行李单（{{ appState.projects.length }}）
        </button>
      </div>
    </div>

    <!-- 子页 1：已存造型与实穿（保留全部 V10/V11 验收钩子） -->
    <div v-if="subTab === 'saved'" class="builder-grid">
      <section class="panel-card" aria-label="已保存造型">
        <h3 style="margin: 0 0 12px; font-family: var(--font-serif); font-size: 18px">
          已保存造型（{{ appState.outfits.length }}）
        </h3>

        <div v-if="appState.outfits.length === 0" class="empty-box" data-testid="saved-outfits-empty">
          <h3>还没有保存过的造型</h3>
          <p>去风格图鉴选一套喜欢的，点「照着搭」保存你的第一套搭配。</p>
          <button type="button" class="btn btn-primary" @click="appState.activeTab = 'catalog'">
            去风格图鉴
          </button>
        </div>

        <div v-else style="display: flex; flex-direction: column; gap: 10px" data-testid="saved-outfits-list">
          <article v-for="outfit in appState.outfits" :key="outfit.id" class="slot-row" style="flex-direction: column; align-items: stretch">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
              <strong>{{ outfit.name }}</strong>
              <span class="badge" :class="outfit.status === 'complete' ? 'badge-ok' : 'badge-warn'">
                {{ outfit.status === 'complete' ? '齐套' : '草稿' }}
              </span>
            </div>
            <div class="meta-line">
              {{ outfit.occasionId ? OCCASION_MAP[outfit.occasionId]?.label : '通用场合' }} ·
              {{ outfit.slots.map((s) => `${SLOT_SHORT_LABELS[s.slot]}:${s.itemNameSnapshot}`).join(' / ') }}
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px">
              <button type="button" class="btn btn-sm" @click="openOutfitInToday(outfit)">编辑</button>
              <button type="button" class="btn btn-sm" @click="cloneOutfitToDraft(outfit)">复制改搭</button>
              <button type="button" class="btn btn-sm" @click="addPlanForOutfit({ planDate: getLocalDateString(), occasionId: outfit.occasionId ?? 'daily_commute', outfit })">
                排入今天日历
              </button>
              <button type="button" class="btn btn-sm btn-primary" @click="recordWearForOutfit(outfit)">
                今天穿了
              </button>
            </div>
          </article>
        </div>
      </section>

      <section class="panel-card" aria-label="实穿记录">
        <h3 style="margin: 0 0 12px; font-family: var(--font-serif); font-size: 18px">
          实穿记录与穿后评价（{{ appState.wearLogs.length }}）
        </h3>

        <div v-if="appState.wearLogs.length === 0" class="empty-box" data-testid="wear-logs-empty">
          <h3>还没有实穿记录</h3>
          <p>只有明确点击「今天穿了」才会记入实穿；评分非必填，未评分不视为差评。</p>
        </div>

        <div v-else style="display: flex; flex-direction: column; gap: 10px" data-testid="wear-logs-list">
          <article v-for="log in appState.wearLogs" :key="log.id" class="slot-row" style="flex-direction: column; align-items: stretch">
            <div style="display: flex; justify-content: space-between; gap: 8px">
              <strong>{{ log.outfitNameSnapshot }}</strong>
              <span class="meta-line">{{ log.wornDate }}</span>
            </div>
            <div class="chip-row" style="margin-top: 4px">
              <span v-for="snap in log.itemSnapshots" :key="snap.itemId + snap.slot" class="badge">
                <span v-if="snap.colorHex" class="swatch" :style="{ background: snap.colorHex, marginRight: '4px' }" />
                {{ snap.name }}（{{ snap.colorName }}）
              </span>
            </div>
            <div class="meta-line" style="margin-top: 4px">
              舒适：{{ log.comfort ? `${log.comfort}/5` : '未评' }} ·
              得体：{{ log.appropriateness ? `${log.appropriateness}/5` : '未评' }} ·
              愿再穿：{{ log.wouldRewear === undefined ? '未评' : log.wouldRewear ? '愿意' : '不愿再穿' }}
            </div>
            <div v-if="log.note" class="meta-line">备注：{{ log.note }}</div>

            <div v-if="editingLogId === log.id" class="panel-card" style="background: var(--surface); margin-top: 8px">
              <div class="form-grid two-col">
                <div class="field">
                  <label>舒适度 (1-5)</label>
                  <select v-model.number="fbForm.comfort">
                    <option :value="undefined">暂不评</option>
                    <option v-for="n in [5, 4, 3, 2, 1]" :key="n" :value="n">{{ n }} 分</option>
                  </select>
                </div>
                <div class="field">
                  <label>得体度 (1-5)</label>
                  <select v-model.number="fbForm.appropriateness">
                    <option :value="undefined">暂不评</option>
                    <option v-for="n in [5, 4, 3, 2, 1]" :key="n" :value="n">{{ n }} 分</option>
                  </select>
                </div>
              </div>
              <div class="chip-row" style="margin: 8px 0">
                <button type="button" class="chip" :class="{ selected: fbForm.wouldRewear === true }" @click="fbForm.wouldRewear = true">愿意再穿</button>
                <button type="button" class="chip" :class="{ selected: fbForm.wouldRewear === false }" @click="fbForm.wouldRewear = false">不愿再穿</button>
              </div>
              <div class="field">
                <label>穿后感受</label>
                <input v-model="fbForm.note" placeholder="一句具体原因" />
              </div>
              <div style="display: flex; gap: 8px; margin-top: 8px">
                <button type="button" class="btn btn-sm btn-primary" data-testid="save-feedback-btn" @click="submitFeedback(log.id)">保存评价</button>
                <button type="button" class="btn btn-sm" @click="editingLogId = null">取消</button>
              </div>
            </div>

            <div v-else style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px">
              <button type="button" class="btn btn-sm" data-testid="edit-feedback-btn" @click="startEditFeedback(log)">
                记穿后感受
              </button>
              <button type="button" class="btn btn-sm btn-danger" data-testid="delete-wear-log-btn" @click="removeWearLog(log.id)">
                撤销记录
              </button>
            </div>
          </article>
        </div>
      </section>
    </div>

    <!-- 子页 2：一周日历（V12-1） -->
    <div v-else-if="subTab === 'calendar'" data-testid="calendar-view">
      <div class="panel-card" style="margin-bottom: 14px">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px">
          <div style="display: flex; gap: 8px; align-items: center">
            <button type="button" class="btn btn-sm" @click="weekAnchor = shiftLocalDate(weekAnchor, -7)">上一周</button>
            <strong>{{ weekDates[0] }} 至 {{ weekDates[6] }}</strong>
            <button type="button" class="btn btn-sm" @click="weekAnchor = shiftLocalDate(weekAnchor, 7)">下一周</button>
          </div>
          <button type="button" class="btn btn-sm" :disabled="appState.planUndoStack.length === 0" data-testid="undo-plan-btn" @click="undoPlanChange">
            撤销计划调整
          </button>
        </div>

        <div v-if="appState.outfits.length > 0" style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
          <select v-model="scheduleOutfitId" style="min-height: 38px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px">
            <option value="">选一套已存造型（默认最新）</option>
            <option v-for="o in appState.outfits" :key="o.id" :value="o.id">{{ o.name }}</option>
          </select>
          <input v-model="scheduleDate" type="date" style="min-height: 38px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
          <select v-model="scheduleOccasion" style="min-height: 38px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px">
            <option v-for="o in OCCASIONS" :key="o.id" :value="o.id">{{ o.label }}</option>
          </select>
          <button type="button" class="btn btn-sm btn-primary" data-testid="add-calendar-plan-btn" @click="handleScheduleOutfit">
            排入日程
          </button>
        </div>
        <div v-else class="meta-line">先在「今日穿搭」保存至少一套造型，即可排入一周日历。</div>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px">
        <div v-for="(dateStr, idx) in weekDates" :key="dateStr" class="panel-card" style="padding: 12px">
          <div style="display: flex; justify-content: space-between; margin-bottom: 8px">
            <strong>{{ weekLabels[idx] }}</strong>
            <span class="meta-line">{{ dateStr }}</span>
          </div>
          <div v-if="plansOnDate(dateStr).length === 0" class="meta-line">暂无安排</div>
          <div v-else style="display: flex; flex-direction: column; gap: 8px">
            <article v-for="p in plansOnDate(dateStr)" :key="p.id" class="slot-row" style="flex-direction: column; align-items: stretch; padding: 8px">
              <div style="display: flex; justify-content: space-between; gap: 4px">
                <strong style="font-size: 13px">{{ p.outfitNameSnapshot }}</strong>
                <span class="badge">{{ OCCASION_MAP[p.occasionId]?.label }}</span>
              </div>
              <div v-for="c in conflictForPlan(p.id)" :key="c.itemId" class="meta-line" style="color: var(--danger)">
                冲突：{{ c.reason }}
              </div>
              <div v-if="comparePlanWithActualWear(p, appState.wearLogs).diffText" class="meta-line" style="color: var(--brand)">
                实穿对照：{{ comparePlanWithActualWear(p, appState.wearLogs).diffText }}
              </div>
              <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px">
                <button type="button" class="btn btn-sm" @click="movePlanToDate(p.id, shiftLocalDate(dateStr, 1))">移到次日</button>
                <button type="button" class="btn btn-sm" @click="copyPlanToDate(p.id, shiftLocalDate(dateStr, 7))">复制到下周</button>
              </div>
            </article>
          </div>
        </div>
      </div>

      <div v-if="unscheduledPlans.length" class="panel-card" style="margin-top: 14px">
        <strong style="font-family: var(--font-serif)">待安排区（{{ unscheduledPlans.length }}）</strong>
        <div class="chip-row" style="margin-top: 8px">
          <span v-for="p in unscheduledPlans" :key="p.id" class="badge">{{ p.outfitNameSnapshot }}</span>
        </div>
      </div>
    </div>

    <!-- 子页 3：主题项目与去重行李清单（V12-2 & V12-3） -->
    <div v-else class="builder-grid" data-testid="projects-view">
      <section class="panel-card">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px">
          <h3 style="margin: 0; font-family: var(--font-serif)">主题项目</h3>
          <button
            v-if="appState.spaceId === 'demo'"
            type="button"
            class="btn btn-sm btn-primary"
            data-testid="create-hangzhou-demo-btn"
            @click="createHangzhouDemoTrip"
          >
            载入「杭州三天差旅」样例
          </button>
        </div>

        <form class="form-grid" style="margin-bottom: 14px" @submit.prevent="submitNewProject">
          <div class="form-grid two-col">
            <div class="field">
              <label for="proj-name">项目名称 *</label>
              <input id="proj-name" v-model="projectForm.name" required data-testid="project-name-input" placeholder="如：杭州差旅 / 春季衣橱整理" />
            </div>
            <div class="field">
              <label for="proj-kind">类型</label>
              <select id="proj-kind" v-model="projectForm.kind">
                <option v-for="(label, k) in PROJECT_KIND_LABELS" :key="k" :value="k">{{ label }}</option>
              </select>
            </div>
          </div>
          <div class="form-grid two-col">
            <div class="field">
              <label for="proj-start">开始日期（可留空）</label>
              <input id="proj-start" v-model="projectForm.startDate" type="date" />
            </div>
            <div class="field">
              <label for="proj-end">结束日期（可留空）</label>
              <input id="proj-end" v-model="projectForm.endDate" type="date" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" data-testid="create-project-btn">新建项目</button>
        </form>

        <div v-if="appState.projects.length === 0" class="empty-box">
          <h3>还没有主题项目</h3>
          <p>支持带日期的出差行程，也支持无日期的「一衣多搭」「春季衣橱整理」。</p>
        </div>
        <div v-else style="display: flex; flex-direction: column; gap: 8px">
          <div
            v-for="proj in appState.projects"
            :key="proj.id"
            class="slot-row"
            :class="{ 'active-slot': activeProject?.id === proj.id }"
            style="flex-direction: column; align-items: stretch"
          >
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px">
              <button type="button" class="btn btn-sm btn-ghost" style="padding: 0; font-weight: 700" @click="selectedProjectId = proj.id">
                {{ proj.name }}
              </button>
              <span class="badge">{{ PROJECT_KIND_LABELS[proj.kind] }}</span>
            </div>
            <div class="meta-line">
              {{ proj.startDate ? `${proj.startDate} ~ ${proj.endDate || '待定'}` : '长期主题（无日期）' }}
            </div>
            <div style="display: flex; gap: 6px; margin-top: 6px">
              <button type="button" class="btn btn-sm" @click="selectedProjectId = proj.id">查看行李单</button>
              <button type="button" class="btn btn-sm" @click="cloneProject(proj.id)">复制项目</button>
              <button type="button" class="btn btn-sm btn-danger" @click="removeProjectKeepAssets(proj.id)">删除项目</button>
            </div>
          </div>
        </div>
      </section>

      <!-- 右侧：去重行李清单 -->
      <section class="panel-card" data-testid="packing-panel">
        <h3 style="margin: 0 0 10px; font-family: var(--font-serif)">跨天去重行李清单</h3>
        <div v-if="!activeProject || !activePackingList" class="empty-box">
          <h3>请选择或创建一个主题项目</h3>
        </div>
        <div v-else>
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 10px">
            <strong>{{ activeProject.name }}</strong>
            <span class="badge badge-brand" data-testid="packing-summary-badge">
              共 {{ activePackingList.totalUniqueCount }} 件（出发穿 {{ activePackingList.wornOnDeparture.length }} · 装箱 {{ activePackingList.packedInBag.length }}）
            </span>
          </div>

          <div v-if="activePackingList.rewearConflicts.length" class="panel-card" style="background: var(--danger-soft); margin-bottom: 10px">
            <div v-for="(c, i) in activePackingList.rewearConflicts" :key="i" style="color: var(--danger); font-size: 13px">
              {{ c }}
            </div>
          </div>

          <div class="filter-label">出发身上穿（{{ activePackingList.wornOnDeparture.length }}）</div>
          <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px">
            <label v-for="row in activePackingList.wornOnDeparture" :key="row.itemId" class="slot-row" style="cursor: pointer">
              <span style="display: flex; align-items: center; gap: 8px">
                <input type="checkbox" :checked="row.checked" @change="togglePackingCheck(activeProject.id, row.itemId)" />
                <span>{{ row.name }}（{{ row.colorName }}）</span>
              </span>
              <span class="meta-line">{{ row.unitLabel }} · 穿 {{ row.wornDaysCount }} 天</span>
            </label>
          </div>

          <div class="filter-label">另装箱（{{ activePackingList.packedInBag.length }}）</div>
          <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px">
            <label v-for="row in activePackingList.packedInBag" :key="row.itemId" class="slot-row" style="cursor: pointer">
              <span style="display: flex; align-items: center; gap: 8px">
                <input type="checkbox" :checked="row.checked" @change="togglePackingCheck(activeProject.id, row.itemId)" />
                <span>{{ row.name }}（{{ row.colorName }}）</span>
              </span>
              <span class="meta-line">{{ row.unitLabel }} · 穿 {{ row.wornDaysCount }} 天</span>
            </label>
          </div>

          <div class="filter-label">额外提醒</div>
          <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: var(--ink-muted)">
            <li v-for="(tip, i) in activePackingList.extraReminders" :key="i">{{ tip }}</li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>
