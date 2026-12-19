<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import {
  appState,
  isMissingReferenceId,
  selectedReference,
  startBuildFromReference,
  syncStateToHash,
} from '@/app/store';
import { getLookFallbackSvgUrl, getLookIllustrationUrl } from '@/catalog/seedData';
import { OCCASION_MAP, SLOT_SHORT_LABELS, sanitizeExternalUrl } from '@/catalog/taxonomy';

const isOpen = computed(() => Boolean(appState.selectedReferenceId));

const relatedElements = computed(() => {
  if (!selectedReference.value) return [];
  const ids = new Set(selectedReference.value.elementIds);
  return appState.elements.filter((e) => ids.has(e.id));
});

const safeSourceUrl = computed(() => sanitizeExternalUrl(selectedReference.value?.sourceUrl));

function closeDrawer() {
  appState.selectedReferenceId = null;
  syncStateToHash();
}

function goBackToCatalog() {
  appState.selectedReferenceId = null;
  appState.activeTab = 'catalog';
  syncStateToHash();
}

function openElementLookup(elId: string) {
  appState.selectedReferenceId = null;
  appState.selectedElementId = elId;
  syncStateToHash();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && isOpen.value) {
    closeDrawer();
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div
    v-if="isOpen"
    class="drawer-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="灵感参考详情"
    data-testid="reference-drawer"
    @click.self="closeDrawer"
  >
    <div class="drawer-panel">
      <div class="drawer-header">
        <button type="button" class="btn btn-sm" data-testid="drawer-back-btn" @click="closeDrawer">
          返回列表
        </button>
        <strong style="font-family: var(--font-serif); font-size: 16px; flex: 1; text-align: center">
          {{ selectedReference?.title ?? '未找到参考' }}
        </strong>
        <button type="button" class="btn btn-sm" data-testid="drawer-close-btn" @click="closeDrawer">
          关闭
        </button>
      </div>

      <!-- 失效 ID 降级返回入口（V10-1 验收项） -->
      <div v-if="isMissingReferenceId" class="drawer-body" data-testid="missing-ref-fallback">
        <div class="empty-box">
          <h3>这条参考造型不存在或已移除</h3>
          <p>当前编号（{{ appState.selectedReferenceId }}）在本地图鉴中找不到对应记录。</p>
          <button type="button" class="btn btn-primary" data-testid="return-catalog-btn" @click="goBackToCatalog">
            返回风格图鉴
          </button>
        </div>
      </div>

      <div v-else-if="selectedReference" class="drawer-body">
        <div style="max-width: 300px; margin: 0 auto; width: 100%; border-radius: 10px; overflow: hidden; border: 1px solid var(--line)">
          <img
            :src="selectedReference.externalImageUrl || getLookIllustrationUrl(selectedReference.illustrationKey)"
            :alt="selectedReference.title"
            style="width: 100%; aspect-ratio: 3 / 4; object-fit: cover; object-position: center top"
            @error="(e) => ((e.target as HTMLImageElement).src = getLookFallbackSvgUrl(selectedReference!.illustrationKey))"
          />
        </div>

        <!-- 详情先展示「我喜欢这一点」（说明书 §2.2） -->
        <div class="panel-card" style="border-left: 3px solid var(--brand)">
          <div class="meta-line" style="font-weight: 600; color: var(--brand); margin-bottom: 4px">我喜欢这一点</div>
          <p style="margin: 0; font-size: 15px">{{ selectedReference.favoritePoint }}</p>
        </div>

        <button
          type="button"
          class="btn btn-primary"
          data-testid="drawer-build-btn"
          @click="startBuildFromReference(selectedReference)"
        >
          照着搭 · 用自己的衣橱替换
        </button>

        <!-- 部件拆解 -->
        <div class="panel-card">
          <h4 style="margin: 0 0 10px; font-family: var(--font-serif)">单品拆解</h4>
          <div style="display: flex; flex-direction: column; gap: 8px">
            <div v-for="part in selectedReference.parts" :key="part.slot + part.label" class="slot-row">
              <div>
                <span class="badge" style="margin-right: 6px">{{ SLOT_SHORT_LABELS[part.slot] }}</span>
                <strong>{{ part.label }}</strong>
                <div class="meta-line" style="margin-top: 2px">{{ part.note }}</div>
              </div>
              <span style="display: inline-flex; align-items: center; gap: 5px; font-size: 13px; flex-shrink: 0">
                <span v-if="part.colorHex" class="swatch" :style="{ background: part.colorHex }" />
                {{ part.colorName }}
              </span>
            </div>
          </div>
        </div>

        <!-- 替换办法 -->
        <div class="panel-card">
          <h4 style="margin: 0 0 8px; font-family: var(--font-serif)">换成自己的衣服</h4>
          <ul style="margin: 0; padding-left: 18px">
            <li v-for="(tip, idx) in selectedReference.substitutions" :key="idx" style="margin-bottom: 4px">
              {{ tip }}
            </li>
          </ul>
          <p class="meta-line" style="margin: 10px 0 0">
            不适用情况：{{ selectedReference.notSuitableFor }}
          </p>
        </div>

        <!-- 可复用元素 -->
        <div v-if="relatedElements.length" class="panel-card">
          <h4 style="margin: 0 0 8px; font-family: var(--font-serif)">关联元素（点按反查衣橱）</h4>
          <div class="chip-row">
            <button
              v-for="el in relatedElements"
              :key="el.id"
              type="button"
              class="chip"
              @click="openElementLookup(el.id)"
            >
              <span v-if="el.colorHex" class="swatch" :style="{ background: el.colorHex }" />
              {{ el.name }}
            </button>
          </div>
        </div>

        <!-- 来源、授权与个人结论 -->
        <div class="panel-card">
          <h4 style="margin: 0 0 8px; font-family: var(--font-serif)">出处、场合与试穿结论</h4>
          <div v-if="selectedReference.audience" class="meta-line">适用人群：{{ selectedReference.audience }}</div>
          <div class="meta-line">风格：{{ selectedReference.styles.join(' · ') }}</div>
          <div class="meta-line">场合：{{ selectedReference.occasions.map((o) => OCCASION_MAP[o]?.label).join(' · ') }}</div>
          <div class="meta-line">季节：{{ selectedReference.seasons.join(' / ') }}</div>
          <div class="meta-line">作者：{{ selectedReference.author }} · 出处：{{ selectedReference.sourceName }}</div>
          <div class="meta-line">素材依据：{{ selectedReference.licenseBasis }}（记录日期 {{ selectedReference.accessedAt }}）</div>
          <div v-if="safeSourceUrl" style="margin-top: 6px">
            <a :href="safeSourceUrl" target="_blank" rel="noopener noreferrer" style="color: var(--brand); font-size: 13px">
              查看原文链接
            </a>
          </div>
          <div v-else-if="selectedReference.sourceUrl" class="meta-line" style="color: var(--danger); margin-top: 6px">
            已拦截不安全链接协议，仅保留文字笔记。
          </div>
          <p v-if="selectedReference.personalNote" style="margin: 8px 0 0; font-size: 14px">
            个人点评：{{ selectedReference.personalNote }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
