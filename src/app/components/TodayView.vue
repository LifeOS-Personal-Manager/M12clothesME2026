<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  appState,
  cloneOutfitToDraft,
  notify,
  recordWearForOutfit,
  replaceDraftSlot,
  saveActiveDraft,
  startBuildFromReference,
  switchSpace,
} from '@/app/store';
import { OCCASIONS, SLOT_LABELS, SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import { evaluateOutfitCompleteness } from '@/outfits/service';
import type { SlotType } from '@/types/domain';

const activeSlot = ref<SlotType>('shoes');
const wearNote = ref('');
const errorMsg = ref('');

const draft = computed(() => appState.activeDraft);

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

function startBlankDraft() {
  const refLook = appState.references[0];
  if (refLook) {
    startBuildFromReference(refLook);
  }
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
        <p class="section-desc">按参考模板把位置替换成自己的衣服，支持空衣橱存草稿、复制改搭与记录实穿。</p>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap">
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

    <div v-if="!draft" class="empty-box" data-testid="today-empty">
      <h3>先选一套参考，或从已存造型里继续改搭</h3>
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

        <div class="field" style="margin-bottom: 12px">
          <label for="draft-occ">适用场合</label>
          <select id="draft-occ" v-model="draft.occasionId">
            <option v-for="o in OCCASIONS" :key="o.id" :value="o.id">{{ o.label }}</option>
          </select>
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
              </div>
              <div v-if="slotEntry.substituteNote" class="meta-line" style="margin-top: 2px">
                {{ slotEntry.substituteNote }}
              </div>
            </div>
            <div style="display: flex; gap: 6px; flex-shrink: 0">
              <button
                type="button"
                class="btn btn-sm"
                :data-testid="`select-slot-${slotEntry.slot}`"
                @click="activeSlot = slotEntry.slot"
              >
                替换
              </button>
              <button
                v-if="slotEntry.itemId"
                type="button"
                class="btn btn-sm btn-ghost"
                :data-testid="`clear-slot-${slotEntry.slot}`"
                @click="replaceDraftSlot(slotEntry.slot, null)"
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
          <button
            type="button"
            class="btn"
            data-testid="clone-draft-btn"
            @click="cloneOutfitToDraft(draft)"
          >
            复制改搭
          </button>
          <button
            type="button"
            class="btn btn-primary"
            data-testid="wear-today-btn"
            @click="handleWearNow"
          >
            今天穿了
          </button>
        </div>
      </section>

      <!-- 右侧 / 下半屏：横向或列表替换单品 -->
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
            @click="replaceDraftSlot(activeSlot, item)"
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
  </div>
</template>
