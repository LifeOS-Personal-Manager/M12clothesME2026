<script setup lang="ts">
import { ref } from 'vue';
import {
  appState,
  cloneOutfitToDraft,
  recordWearForOutfit,
  removeWearLog,
  saveWearFeedback,
} from '@/app/store';
import { OCCASION_MAP, SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import { clonePlain } from '@/storage/id';
import type { Outfit, WearLog } from '@/types/domain';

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
        <h2 class="section-title">穿搭计划 · 造型与穿后反馈</h2>
        <p class="section-desc">管理已存造型，记录实穿后的舒适度、得体度与复穿意愿，持续优化后续推荐排序。</p>
      </div>
    </div>

    <div class="builder-grid">
      <!-- 已保存造型清单 -->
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
              <button type="button" class="btn btn-sm btn-primary" @click="recordWearForOutfit(outfit)">
                今天穿了
              </button>
            </div>
          </article>
        </div>
      </section>

      <!-- 实穿历史记录与穿后评价（V11-3） -->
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

            <!-- 评价编辑表单 -->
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
                <label>穿后感受（如：鞋磨脚、领口舒服）</label>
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
  </div>
</template>
