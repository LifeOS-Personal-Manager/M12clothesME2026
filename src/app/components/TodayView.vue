<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  activeOccasionContext,
  adoptRecommendation,
  appState,
  cloneOutfitToDraft,
  currentRecommendation,
  notify,
  recordWearForOutfit,
  replaceDraftSlotWithUndo,
  saveActiveDraft,
  selectOccasion,
  startBuildFromReference,
  switchSpace,
  toggleLockItem,
  undoDraftChange,
} from '@/app/store';
import { COLOR_PRESETS, OCCASIONS, OCCASION_MAP, SEASONS, SLOT_LABELS, SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import { evaluateOutfitCompleteness } from '@/outfits/service';
import { diffOutfitSlots, getSingleSlotAlternatives } from '@/recommend/engine';
import { weatherService, type WeatherViewResult } from '@/weather/service';
import { getLocalDateString } from '@/storage/id';
import type { SlotType } from '@/types/domain';
import StudioBoardModal from './StudioBoardModal.vue';

const activeSlot = ref<SlotType>('shoes');
const wearNote = ref('');
const errorMsg = ref('');
const showStudioBoard = ref(false);
const showWeatherBar = ref(false);
const weatherCity = ref('杭州');
const weatherDate = ref(getLocalDateString());
const weatherTemp = ref(16);
const weatherRainy = ref(false);
const weatherResult = ref<WeatherViewResult | null>(null);

function applyManualWeather() {
  weatherResult.value = weatherService.applyManualOverride(
    weatherCity.value || '本地城市',
    weatherDate.value,
    weatherTemp.value,
    weatherRainy.value,
  );
  ctx.value.rainy = weatherRainy.value;
  ctx.value.temperature = weatherTemp.value <= 12 ? 'cold' : weatherTemp.value >= 25 ? 'warm' : 'mild';
}

const ctx = activeOccasionContext;
const draft = computed(() => appState.activeDraft);
const recResult = currentRecommendation;

const completeness = computed(() => {
  if (!draft.value) return { complete: false, missingSlots: [] as SlotType[], reason: '' };
  return evaluateOutfitCompleteness(draft.value.slots);
});

const candidatesForActiveSlot = computed(() =>
  appState.wardrobe.filter((w) => w.slot === activeSlot.value && w.status === 'available'),
);

const unavailableCountForSlot = computed(() =>
  appState.wardrobe.filter((w) => w.slot === activeSlot.value && w.status === 'laundry').length,
);

const lastDiffs = computed(() => {
  if (!draft.value || appState.draftUndoStack.length === 0) return [];
  const prev = appState.draftUndoStack[appState.draftUndoStack.length - 1];
  return diffOutfitSlots(prev.slots, draft.value.slots);
});

function startBlankDraft() {
  const refLook = appState.references[0];
  if (refLook) {
    startBuildFromReference(refLook);
  }
}

function toggleAvoidColor(colorName: string) {
  const list = ctx.value.avoidColors;
  ctx.value.avoidColors = list.includes(colorName)
    ? list.filter((c) => c !== colorName)
    : [...list, colorName];
}

function quickSwapSingleSlot(slot: SlotType) {
  if (!draft.value) return;
  const { alternatives, lockedBlocked } = getSingleSlotAlternatives(
    draft.value.slots,
    slot,
    appState.wardrobe,
    appState.elements,
    appState.wearLogs,
    ctx.value,
  );
  if (lockedBlocked) {
    notify(`当前${SLOT_SHORT_LABELS[slot]}已锁定，请先解除锁定再替换`, 'error');
    return;
  }
  if (alternatives.length === 0) {
    notify(`没有其他可替换的${SLOT_SHORT_LABELS[slot]}，其余单品保持不变`, 'info');
    return;
  }
  replaceDraftSlotWithUndo(slot, alternatives[0]);
  notify(`已只换${SLOT_SHORT_LABELS[slot]}为「${alternatives[0].name}」，其余单品未变`, 'success');
}

async function handleSave(status: 'draft' | 'complete') {
  errorMsg.value = '';
  try {
    await saveActiveDraft(status);
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '保存失败，请重试';
    notify(errorMsg.value, 'error');
  }
}

async function handleWearNow() {
  errorMsg.value = '';
  if (!draft.value) return;
  try {
    const saved = await saveActiveDraft(completeness.value.complete ? 'complete' : 'draft');
    await recordWearForOutfit(saved, wearNote.value);
    wearNote.value = '';
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '记录实穿失败';
    notify(errorMsg.value, 'error');
  }
}
</script>

<template>
  <div>
    <div class="section-header">
      <div>
        <h2 class="section-title">今日穿搭</h2>
        <p class="section-desc">先选今天去哪、冷暖与硬性要求，可锁定一件单品，在最多三套有区分的组合里微调。</p>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap">
        <button type="button" class="btn" data-testid="toggle-weather-bar-btn" @click="showWeatherBar = !showWeatherBar">
          {{ showWeatherBar ? '收起天气辅助' : '手填城市天气（可选）' }}
        </button>
        <button type="button" class="btn" data-testid="new-draft-from-ref-btn" @click="startBlankDraft">
          从图鉴带入一套
        </button>
        <button
          v-if="appState.wardrobe.length === 0 && appState.spaceId === 'personal'"
          type="button"
          class="btn"
          data-testid="try-demo-from-today-btn"
          @click="switchSpace('demo')"
        >
          体验 20 件示例衣橱
        </button>
      </div>
    </div>

    <!-- V21-3: 可选城市天气与手动覆盖（绝不申请精确定位） -->
    <section v-if="showWeatherBar" class="panel-card" style="margin-bottom: 14px" data-testid="weather-bar">
      <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
        <label class="meta-line" for="w-city">城市</label>
        <input id="w-city" v-model="weatherCity" data-testid="weather-city-input" style="width: 110px; min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
        <label class="meta-line" for="w-date">日期</label>
        <input id="w-date" v-model="weatherDate" type="date" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
        <label class="meta-line" for="w-temp">温度(°C)</label>
        <input id="w-temp" v-model.number="weatherTemp" type="number" style="width: 72px; min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
        <button type="button" class="chip" :class="{ selected: weatherRainy }" data-testid="weather-rainy-toggle" @click="weatherRainy = !weatherRainy">
          {{ weatherRainy ? '降雨' : '无雨' }}
        </button>
        <button type="button" class="btn btn-sm btn-primary" data-testid="apply-weather-btn" @click="applyManualWeather">
          应用天气条件
        </button>
      </div>
      <div v-if="weatherResult?.record" class="meta-line" style="margin-top: 8px" data-testid="weather-hint">
        来源：{{ weatherResult.record.source }}（{{ weatherResult.record.city }} · {{ weatherResult.record.targetDate }}）·
        {{ weatherResult.shoeSwapHint }}
      </div>
    </section>

    <!-- V11-1: 十类场合与分场合偏好/硬约束 -->
    <section class="panel-card" style="margin-bottom: 16px" aria-label="场合与着装条件" data-testid="occasion-panel">
      <div class="filter-label">今天去哪？（十类场合独立保存偏好与锁定件）</div>
      <div class="chip-row" style="margin-bottom: 12px">
        <button
          v-for="o in OCCASIONS"
          :key="o.id"
          type="button"
          class="chip"
          :class="{ selected: appState.activeOccasionId === o.id }"
          :data-testid="`occasion-btn-${o.id}`"
          @click="selectOccasion(o.id)"
        >
          {{ o.label }}
        </button>
      </div>

      <div class="meta-line" style="margin-bottom: 10px">
        当前场合：<strong>{{ OCCASION_MAP[appState.activeOccasionId].label }}</strong> ·
        默认正式度 {{ OCCASION_MAP[appState.activeOccasionId].defaultFormality }}/5 ·
        常见活动：{{ OCCASION_MAP[appState.activeOccasionId].typicalActivity }}
      </div>

      <div class="form-grid two-col" style="margin-bottom: 10px">
        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
          <label class="meta-line" for="ctx-season">季节</label>
          <select id="ctx-season" v-model="ctx.season" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--surface)">
            <option v-for="se in SEASONS" :key="se" :value="se">{{ se }}</option>
          </select>

          <label class="meta-line" for="ctx-walk">步行量</label>
          <select id="ctx-walk" v-model="ctx.walkingLevel" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--surface)">
            <option value="low">室内少走</option>
            <option value="medium">适中</option>
            <option value="high">多走路 / 看展</option>
          </select>

          <button
            type="button"
            class="chip"
            :class="{ selected: ctx.rainy }"
            data-testid="toggle-rainy-btn"
            @click="ctx.rainy = !ctx.rainy"
          >
            {{ ctx.rainy ? '雨天（已开）' : '雨天' }}
          </button>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
          <span class="meta-line">硬性着装要求（优先于偏好）：</span>
          <button
            type="button"
            class="chip"
            :class="{ selected: Boolean(ctx.hardConstraints.requireCollar) }"
            data-testid="hc-collar-btn"
            @click="ctx.hardConstraints.requireCollar = !ctx.hardConstraints.requireCollar"
          >
            必须有领
          </button>
          <button
            type="button"
            class="chip"
            :class="{ selected: Boolean(ctx.hardConstraints.noSneakers) }"
            data-testid="hc-nosneakers-btn"
            @click="ctx.hardConstraints.noSneakers = !ctx.hardConstraints.noSneakers"
          >
            禁运动鞋
          </button>
          <button
            type="button"
            class="chip"
            :class="{ selected: Boolean(ctx.hardConstraints.requireRainFriendly) }"
            data-testid="hc-rain-btn"
            @click="ctx.hardConstraints.requireRainFriendly = !ctx.hardConstraints.requireRainFriendly"
          >
            必须耐雨
          </button>
        </div>
      </div>

      <!-- 锁定想穿的单品 + 避开颜色 -->
      <div style="display: flex; gap: 14px; flex-wrap: wrap; align-items: center">
        <div v-if="appState.wardrobe.length > 0" style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center">
          <span class="meta-line">想穿哪件（点按锁定）：</span>
          <button
            v-for="item in appState.wardrobe.filter((w) => w.slot === 'outer' || ctx.lockedItemIds.includes(w.id)).slice(0, 6)"
            :key="item.id"
            type="button"
            class="chip"
            :class="{ selected: ctx.lockedItemIds.includes(item.id) }"
            :data-testid="`lock-item-${item.demoCode || item.id}`"
            @click="toggleLockItem(item.id)"
          >
            <span class="swatch" :style="{ background: item.colorHex }" />
            {{ ctx.lockedItemIds.includes(item.id) ? '已锁 · ' : '' }}{{ item.name }}
          </button>
        </div>

        <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center">
          <span class="meta-line">避开颜色：</span>
          <button
            v-for="c in COLOR_PRESETS.slice(0, 5)"
            :key="c.name"
            type="button"
            class="chip"
            :class="{ selected: ctx.avoidColors.includes(c.name) }"
            @click="toggleAvoidColor(c.name)"
          >
            {{ c.name }}
          </button>
        </div>
      </div>
    </section>

    <!-- V11-2: 规则推荐（最多 3 套有实质区别的方案，或明确冲突说明） -->
    <section
      v-if="appState.wardrobe.length > 0"
      class="panel-card"
      style="margin-bottom: 16px"
      aria-label="今日推荐组合"
      data-testid="recommendation-section"
    >
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px">
        <strong style="font-family: var(--font-serif); font-size: 17px">
          可穿推荐（{{ recResult.outfits.length }} 套）
        </strong>
        <span class="meta-line">只用本空间标作可穿的单品，按场合、天气、元素与实穿反馈排序</span>
      </div>

      <div
        v-if="recResult.conflict"
        class="empty-box"
        style="border-color: var(--danger); text-align: left"
        data-testid="recommendation-conflict"
      >
        <h3 style="color: var(--danger)">当前条件暂无法直接出套</h3>
        <p style="color: var(--ink)">{{ recResult.conflict.message }}</p>
        <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: var(--ink-muted)">
          <li v-for="(act, i) in recResult.conflict.suggestedActions" :key="i">{{ act }}</li>
        </ul>
      </div>

      <div v-else class="wardrobe-grid" style="grid-template-columns: repeat(auto-fit, minmax(240px, 1fr))" data-testid="recommendation-cards">
        <article
          v-for="(rec, idx) in recResult.outfits"
          :key="rec.id"
          class="panel-card"
          style="background: var(--bg); display: flex; flex-direction: column; gap: 8px"
          :data-testid="`rec-card-${idx}`"
        >
          <div style="display: flex; justify-content: space-between; align-items: center">
            <strong style="font-family: var(--font-serif)">方案 {{ idx + 1 }}</strong>
            <span class="badge badge-brand">{{ OCCASION_MAP[rec.occasionId].label }}</span>
          </div>
          <div class="chip-row">
            <span v-for="s in rec.slots" :key="s.slot" class="badge">
              <span v-if="s.colorHexSnapshot" class="swatch" :style="{ background: s.colorHexSnapshot, marginRight: '4px' }" />
              {{ s.itemNameSnapshot }}
            </span>
          </div>
          <ul style="margin: 0; padding-left: 16px; font-size: 13px; color: var(--ink)">
            <li>{{ rec.reasons[0] }}</li>
            <li>{{ rec.reasons[1] }}</li>
          </ul>
          <div class="meta-line">可调整点：{{ rec.tradeoff }}</div>
          <div v-if="rec.feedbackWarnings.length" class="meta-line" style="color: var(--warn)">
            {{ rec.feedbackWarnings.join('；') }}
          </div>
          <button
            type="button"
            class="btn btn-sm btn-primary"
            style="margin-top: auto"
            :data-testid="`adopt-rec-${idx}`"
            @click="adoptRecommendation(rec)"
          >
            选这套微调
          </button>
        </article>
      </div>
    </section>

    <div v-if="!draft" class="empty-box" data-testid="today-empty">
      <h3>先选一套推荐方案，或从图鉴带入参考</h3>
      <p>没有完整衣橱也没关系，可以先保留参考草稿，等添入衣物再补全位置。</p>
      <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap">
        <button type="button" class="btn btn-primary" @click="startBlankDraft">照着第一套参考搭</button>
        <button type="button" class="btn" @click="appState.activeTab = 'catalog'">去风格图鉴挑选</button>
      </div>
    </div>

    <div v-else class="builder-grid" data-testid="today-builder">
      <!-- 左侧 / 上半屏：当前造型槽位 -->
      <section class="panel-card" aria-label="当前造型位置">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px">
          <div style="flex: 1; min-width: 180px">
            <label for="draft-name" class="sr-only">造型名称</label>
            <input
              id="draft-name"
              v-model="draft.name"
              data-testid="draft-name-input"
              style="width: 100%; min-height: 40px; padding: 6px 10px; border: 1px solid var(--line-strong); border-radius: 6px; font-weight: 600"
            />
          </div>
          <span class="badge" :class="completeness.complete ? 'badge-ok' : 'badge-warn'" data-testid="draft-status-badge">
            {{ completeness.complete ? '齐套可穿' : '草稿（缺必需件）' }}
          </span>
        </div>

        <div v-if="lastDiffs.length" class="meta-line" style="margin-bottom: 8px; color: var(--brand)" data-testid="draft-diff-banner">
          与上一版差异：{{ lastDiffs.join('；') }}
        </div>

        <div style="display: flex; flex-direction: column; gap: 8px">
          <div
            v-for="slotEntry in draft.slots"
            :key="slotEntry.slot"
            class="slot-row"
            :class="{ 'active-slot': activeSlot === slotEntry.slot }"
            :data-testid="`draft-slot-${slotEntry.slot}`"
          >
            <div style="min-width: 0">
              <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
                <span class="badge">{{ SLOT_SHORT_LABELS[slotEntry.slot] }}</span>
                <span v-if="slotEntry.colorHexSnapshot" class="swatch" :style="{ background: slotEntry.colorHexSnapshot }" />
                <strong>{{ slotEntry.itemNameSnapshot }}</strong>
                <span class="meta-line">({{ slotEntry.colorNameSnapshot }})</span>
                <span v-if="slotEntry.locked" class="badge badge-brand">已锁定</span>
              </div>
              <div v-if="slotEntry.substituteNote" class="meta-line" style="margin-top: 2px">
                {{ slotEntry.substituteNote }}
              </div>
            </div>
            <div style="display: flex; gap: 4px; flex-shrink: 0; flex-wrap: wrap">
              <button
                v-if="slotEntry.itemId"
                type="button"
                class="btn btn-sm"
                :data-testid="`lock-slot-${slotEntry.slot}`"
                @click="toggleLockItem(slotEntry.itemId)"
              >
                {{ slotEntry.locked ? '解锁' : '锁定' }}
              </button>
              <button
                type="button"
                class="btn btn-sm"
                :data-testid="`quick-swap-${slotEntry.slot}`"
                @click="quickSwapSingleSlot(slotEntry.slot)"
              >
                只换{{ SLOT_SHORT_LABELS[slotEntry.slot] }}
              </button>
              <button
                type="button"
                class="btn btn-sm"
                :data-testid="`select-slot-${slotEntry.slot}`"
                @click="activeSlot = slotEntry.slot"
              >
                挑选
              </button>
              <button
                v-if="slotEntry.itemId"
                type="button"
                class="btn btn-sm btn-ghost"
                :data-testid="`clear-slot-${slotEntry.slot}`"
                @click="replaceDraftSlotWithUndo(slotEntry.slot, null)"
              >
                留空
              </button>
            </div>
          </div>
        </div>

        <p v-if="!completeness.complete" class="meta-line" style="color: var(--warn); margin-top: 10px" data-testid="completeness-hint">
          {{ completeness.reason }}
        </p>
        <p v-if="errorMsg" class="meta-line" style="color: var(--danger); margin-top: 6px" role="alert">
          {{ errorMsg }}
        </p>

        <div class="field" style="margin-top: 12px">
          <label for="wear-note">实穿备注（可选）</label>
          <input id="wear-note" v-model="wearNote" placeholder="例如：室内空调正好，走路轻便" />
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px">
          <button
            type="button"
            class="btn"
            :disabled="appState.draftUndoStack.length === 0"
            data-testid="undo-draft-btn"
            @click="undoDraftChange"
          >
            撤销上一步
          </button>
          <button type="button" class="btn" data-testid="save-draft-btn" @click="handleSave('draft')">
            保存草稿
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!completeness.complete"
            data-testid="save-complete-btn"
            @click="handleSave('complete')"
          >
            保存为齐套造型
          </button>
          <button type="button" class="btn" data-testid="clone-draft-btn" @click="cloneOutfitToDraft(draft)">
            复制改搭
          </button>
          <button type="button" class="btn" data-testid="open-studio-board-btn" @click="showStudioBoard = true">
            造型板 / 试穿与分享
          </button>
          <button type="button" class="btn btn-primary" data-testid="wear-today-btn" @click="handleWearNow">
            今天穿了
          </button>
        </div>
      </section>

      <!-- 右侧 / 下半屏：替换单品 -->
      <section class="panel-card" aria-label="替换当前位置单品">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px">
          <strong style="font-family: var(--font-serif); font-size: 16px">
            为「{{ SLOT_LABELS[activeSlot] }}」选一件自有单品
          </strong>
          <span class="meta-line">可用 {{ candidatesForActiveSlot.length }} 件</span>
        </div>

        <div v-if="candidatesForActiveSlot.length === 0" class="empty-box" data-testid="slot-candidates-empty">
          <h3>当前空间还没有可穿的{{ SLOT_SHORT_LABELS[activeSlot] }}</h3>
          <p v-if="unavailableCountForSlot > 0">
            另外 {{ unavailableCountForSlot }} 件在待洗，先保留当前搭配或去衣橱恢复可穿？
          </p>
          <p v-else>不会虚构库存。你可以先保存草稿，或去衣橱添一件。</p>
          <button type="button" class="btn btn-primary" @click="appState.activeTab = 'wardrobe'">
            去衣橱添一件
          </button>
        </div>

        <div v-else style="display: flex; flex-direction: column; gap: 8px" data-testid="slot-candidates-list">
          <button
            v-for="item in candidatesForActiveSlot"
            :key="item.id"
            type="button"
            class="slot-row"
            style="width: 100%; text-align: left"
            :data-testid="`candidate-item-${item.id}`"
            @click="replaceDraftSlotWithUndo(activeSlot, item)"
          >
            <div style="display: flex; align-items: center; gap: 10px">
              <span class="swatch" :style="{ background: item.colorHex, width: '16px', height: '16px' }" />
              <div>
                <strong>{{ item.name }}</strong>
                <div class="meta-line">{{ item.colorName }} · {{ item.fit || item.material || '日常款' }}</div>
              </div>
            </div>
            <span class="badge badge-brand">选用</span>
          </button>
        </div>
      </section>
    </div>

    <StudioBoardModal v-if="showStudioBoard && draft" :outfit="draft" @close="showStudioBoard = false" />
  </div>
</template>
