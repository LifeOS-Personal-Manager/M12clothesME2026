<script setup lang="ts">
import { appState, cloneOutfitToDraft, recordWearForOutfit } from '@/app/store';
import { OCCASION_MAP, SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import { clonePlain } from '@/storage/id';
import type { Outfit } from '@/types/domain';

function openOutfitInToday(outfit: Outfit) {
  appState.activeDraft = clonePlain(outfit);
  appState.activeTab = 'today';
}
</script>

<template>
  <div>
    <div class="section-header">
      <div>
        <h2 class="section-title">穿搭计划 · 已存造型清单</h2>
        <p class="section-desc">v1.0 先集中管理已存造型与实穿记录，后续版本在此扩展一周日历与差旅项目。</p>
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

      <!-- 实穿历史记录 -->
      <section class="panel-card" aria-label="实穿记录">
        <h3 style="margin: 0 0 12px; font-family: var(--font-serif); font-size: 18px">
          实穿记录（{{ appState.wearLogs.length }}）
        </h3>

        <div v-if="appState.wearLogs.length === 0" class="empty-box" data-testid="wear-logs-empty">
          <h3>还没有实穿记录</h3>
          <p>只有明确点击「今天穿了」才会记入实穿，方便后续复盘舒适度与复穿率。</p>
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
            <div v-if="log.note" class="meta-line" style="margin-top: 4px">备注：{{ log.note }}</div>
          </article>
        </div>
      </section>
    </div>
  </div>
</template>
