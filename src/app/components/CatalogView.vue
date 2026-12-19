<script setup lang="ts">
import { ref, computed } from 'vue';
import {
  addReferenceLook,
  addStyleElement,
  allActiveReferences,
  appState,
  filteredReferences,
  selectedElementLookup,
  setCatalogPack,
  startBuildFromReference,
  syncStateToHash,
} from '@/app/store';
import { getLookFallbackSvgUrl, getLookIllustrationUrl, LOOK_ILLUSTRATIONS } from '@/catalog/seedData';
import {
  AUDIENCE_TAGS,
  COLOR_PRESETS,
  ELEMENT_KIND_LABELS,
  OCCASIONS,
  OCCASION_MAP,
  REGION_TAGS,
  SEASONS,
  STYLE_TAGS,
} from '@/catalog/taxonomy';
import type { AudienceTag, ElementKind, OccasionId, ReferenceLook, RegionTag, SeasonTag, StyleTag } from '@/types/domain';

const showFiltersMobile = ref(false);
const showCollectModal = ref(false);
const showElementModal = ref(false);
const visibleLimit = ref(36);

const displayedReferences = computed(() => filteredReferences.value.slice(0, visibleLimit.value));

function getCardImageSrc(look: ReferenceLook): string {
  return look.externalImageUrl || getLookIllustrationUrl(look.illustrationKey);
}

function onCardImgError(e: Event, look: ReferenceLook) {
  const img = e.target as HTMLImageElement;
  const localPhoto = getLookIllustrationUrl(look.illustrationKey);
  if (!img.src.endsWith(localPhoto)) {
    img.src = localPhoto;
  } else {
    img.src = getLookFallbackSvgUrl(look.illustrationKey);
  }
}

const collectForm = ref({
  title: '',
  sourceName: '',
  sourceUrl: '',
  author: '',
  favoritePoint: '',
  style: '商务休闲' as StyleTag,
  occasion: 'business_meeting' as OccasionId,
  personalNote: '',
});

const elementForm = ref({
  kind: 'color' as ElementKind,
  name: '',
  clue: '',
  swapTip: '',
  colorName: '藏青',
  colorHex: '#22334A',
});

const hasActiveFilters = computed(
  () =>
    Boolean(appState.filter.query) ||
    (appState.filter.audiences?.length ?? 0) > 0 ||
    (appState.filter.regions?.length ?? 0) > 0 ||
    appState.filter.styles.length > 0 ||
    appState.filter.occasions.length > 0 ||
    appState.filter.seasons.length > 0 ||
    Boolean(appState.filter.elementId),
);

function toggleRegion(r: RegionTag) {
  const list = appState.filter.regions ?? [];
  appState.filter.regions = list.includes(r) ? list.filter((x) => x !== r) : [...list, r];
  syncStateToHash();
}

function toggleAudience(a: AudienceTag) {
  const list = appState.filter.audiences ?? [];
  appState.filter.audiences = list.includes(a) ? list.filter((x) => x !== a) : [...list, a];
  syncStateToHash();
}

function toggleStyle(s: StyleTag) {
  const list = appState.filter.styles;
  appState.filter.styles = list.includes(s) ? list.filter((x) => x !== s) : [...list, s];
  syncStateToHash();
}

function toggleOccasion(o: OccasionId) {
  const list = appState.filter.occasions;
  appState.filter.occasions = list.includes(o) ? list.filter((x) => x !== o) : [...list, o];
  syncStateToHash();
}

function toggleSeason(se: SeasonTag) {
  const list = appState.filter.seasons;
  appState.filter.seasons = list.includes(se) ? list.filter((x) => x !== se) : [...list, se];
  syncStateToHash();
}

function clearAllFilters() {
  appState.filter.query = '';
  appState.filter.audiences = [];
  appState.filter.regions = [];
  appState.filter.styles = [];
  appState.filter.occasions = [];
  appState.filter.seasons = [];
  appState.filter.elementId = undefined;
  syncStateToHash();
}

function openLookDetail(look: ReferenceLook) {
  appState.selectedReferenceId = look.id;
  syncStateToHash();
}

function selectElementForReverse(elId: string) {
  appState.selectedElementId = appState.selectedElementId === elId ? null : elId;
  syncStateToHash();
}

async function submitCollect() {
  if (!collectForm.value.title.trim() || !collectForm.value.favoritePoint.trim()) return;
  await addReferenceLook({
    title: collectForm.value.title,
    sourceName: collectForm.value.sourceName,
    sourceUrl: collectForm.value.sourceUrl,
    author: collectForm.value.author,
    favoritePoint: collectForm.value.favoritePoint,
    styles: [collectForm.value.style],
    occasions: [collectForm.value.occasion],
    seasons: ['春', '秋'],
    personalNote: collectForm.value.personalNote,
  });
  collectForm.value = {
    title: '',
    sourceName: '',
    sourceUrl: '',
    author: '',
    favoritePoint: '',
    style: '商务休闲',
    occasion: 'business_meeting',
    personalNote: '',
  };
  showCollectModal.value = false;
}

async function submitElement() {
  if (!elementForm.value.name.trim() || !elementForm.value.clue.trim()) return;
  const created = await addStyleElement({
    kind: elementForm.value.kind,
    name: elementForm.value.name,
    clue: elementForm.value.clue,
    swapTip: elementForm.value.swapTip,
    colorName: elementForm.value.colorName,
    colorHex: elementForm.value.colorHex,
  });
  appState.selectedElementId = created.id;
  elementForm.value = {
    kind: 'color',
    name: '',
    clue: '',
    swapTip: '',
    colorName: '藏青',
    colorHex: '#22334A',
  };
  showElementModal.value = false;
}

const firstLook = computed(() => appState.references[0]);
</script>

<template>
  <div>
    <!-- 首屏引导（符合说明书 §2.6 首屏文案规范） -->
    <section class="hero-strip" aria-label="风格图鉴导语">
      <div>
        <h2>从一套喜欢的穿搭开始</h2>
        <p>先说出这套好看在哪儿，再把喜欢的颜色、比例或材质，换成自己衣橱里的版本。</p>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap">
        <button
          v-if="firstLook"
          type="button"
          class="btn btn-primary"
          data-testid="hero-copy-look-btn"
          @click="startBuildFromReference(firstLook)"
        >
          照着搭
        </button>
        <button type="button" class="btn" data-testid="open-collect-btn" @click="showCollectModal = true">
          收藏参考
        </button>
        <button type="button" class="btn" data-testid="open-element-btn" @click="showElementModal = true">
          只摘一处元素
        </button>
      </div>
    </section>

    <div class="catalog-layout">
      <!-- 左侧筛选栏（桌面常驻，窄屏可折叠） -->
      <aside class="filter-panel" aria-label="风格图鉴筛选">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px">
          <strong style="font-size: 14px">筛选与元素</strong>
          <div style="display: flex; gap: 6px">
            <button
              v-if="hasActiveFilters"
              type="button"
              class="btn btn-sm btn-ghost"
              data-testid="clear-filters-btn"
              @click="clearAllFilters"
            >
              清空
            </button>
            <button
              type="button"
              class="btn btn-sm filter-mobile-toggle"
              @click="showFiltersMobile = !showFiltersMobile"
            >
              {{ showFiltersMobile ? '收起' : '展开筛选' }}
            </button>
          </div>
        </div>

        <div :class="['filter-body', { open: showFiltersMobile }]">
          <div class="filter-group">
            <span class="filter-label">地域风格（东南亚为主 · 全球覆盖）</span>
            <div class="chip-row">
              <button
                v-for="r in REGION_TAGS"
                :key="r"
                type="button"
                class="chip"
                :class="{ selected: (appState.filter.regions ?? []).includes(r) }"
                :data-testid="`filter-region-${r}`"
                @click="toggleRegion(r)"
              >
                {{ r }}
              </button>
            </div>
          </div>

          <div class="filter-group">
            <span class="filter-label">人群 / 家人（全人群覆盖）</span>
            <div class="chip-row">
              <button
                v-for="a in AUDIENCE_TAGS"
                :key="a"
                type="button"
                class="chip"
                :class="{ selected: (appState.filter.audiences ?? []).includes(a) }"
                :data-testid="`filter-audience-${a}`"
                @click="toggleAudience(a)"
              >
                {{ a }}
              </button>
            </div>
          </div>

          <div class="filter-group">
            <span class="filter-label">风格（可多选）</span>
            <div class="chip-row">
              <button
                v-for="s in STYLE_TAGS"
                :key="s"
                type="button"
                class="chip"
                :class="{ selected: appState.filter.styles.includes(s) }"
                :data-testid="`filter-style-${s}`"
                @click="toggleStyle(s)"
              >
                {{ s }}
              </button>
            </div>
          </div>

          <div class="filter-group">
            <span class="filter-label">场合</span>
            <div class="chip-row">
              <button
                v-for="o in OCCASIONS"
                :key="o.id"
                type="button"
                class="chip"
                :class="{ selected: appState.filter.occasions.includes(o.id) }"
                :data-testid="`filter-occasion-${o.id}`"
                @click="toggleOccasion(o.id)"
              >
                {{ o.label }}
              </button>
            </div>
          </div>

          <div class="filter-group">
            <span class="filter-label">季节</span>
            <div class="chip-row">
              <button
                v-for="se in SEASONS"
                :key="se"
                type="button"
                class="chip"
                :class="{ selected: appState.filter.seasons.includes(se) }"
                @click="toggleSeason(se)"
              >
                {{ se }}
              </button>
            </div>
          </div>

          <hr class="divider" />

          <div class="filter-group">
            <span class="filter-label">已存元素（点按反查）</span>
            <div class="chip-row">
              <button
                v-for="el in appState.elements"
                :key="el.id"
                type="button"
                class="chip"
                :class="{ selected: appState.selectedElementId === el.id }"
                :data-testid="`element-chip-${el.id}`"
                @click="selectElementForReverse(el.id)"
              >
                <span v-if="el.colorHex" class="swatch" :style="{ background: el.colorHex }" />
                {{ el.name }}
              </button>
            </div>
          </div>
        </div>
      </aside>

      <!-- 中央画廊 -->
      <section aria-label="参考造型画廊">
        <!-- 元素反查结果面板 -->
        <div
          v-if="selectedElementLookup"
          class="panel-card"
          style="margin-bottom: 14px; border-left: 3px solid var(--brand)"
          data-testid="element-reverse-panel"
        >
          <div style="display: flex; justify-content: space-between; gap: 8px; align-items: flex-start">
            <div>
              <span class="badge badge-brand">{{ ELEMENT_KIND_LABELS[selectedElementLookup.element.kind] }}</span>
              <h3 style="margin: 6px 0 4px; font-family: var(--font-serif); font-size: 17px">
                {{ selectedElementLookup.element.name }}
              </h3>
              <p class="meta-line" style="margin: 0">
                线索：{{ selectedElementLookup.element.clue }} · 替换：{{ selectedElementLookup.element.swapTip }}
              </p>
            </div>
            <button type="button" class="btn btn-sm" @click="appState.selectedElementId = null">关闭反查</button>
          </div>
          <div style="display: flex; gap: 14px; flex-wrap: wrap; margin-top: 10px; font-size: 13px">
            <span>关联参考图：<strong>{{ selectedElementLookup.references.length }}</strong> 套</span>
            <span>匹配我的单品：<strong>{{ selectedElementLookup.wardrobeItems.length }}</strong> 件</span>
            <span>关联造型：<strong>{{ selectedElementLookup.outfits.length }}</strong> 套</span>
            <span>已穿记录：<strong>{{ selectedElementLookup.wearLogs.length }}</strong> 次</span>
          </div>
          <div v-if="selectedElementLookup.wardrobeItems.length" class="chip-row" style="margin-top: 8px">
            <span v-for="wi in selectedElementLookup.wardrobeItems" :key="wi.id" class="badge">
              <span class="swatch" :style="{ background: wi.colorHex, marginRight: '4px' }" />
              {{ wi.name }}（{{ wi.colorName }}）
            </span>
          </div>
        </div>

        <div class="section-header" style="margin-bottom: 10px">
          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
            <div class="chip-row">
              <button
                type="button"
                class="chip"
                :class="{ selected: appState.catalogPack === 'core' }"
                data-testid="pack-core-btn"
                @click="setCatalogPack('core'); visibleLimit = 36"
              >
                精选 12 套
              </button>
              <button
                type="button"
                class="chip"
                :class="{ selected: appState.catalogPack === 'full' }"
                data-testid="pack-full-btn"
                @click="setCatalogPack('full'); visibleLimit = 36"
              >
                全库真人实拍（东南亚为主 · 全球四季）
              </button>
            </div>
            <span class="meta-line" data-testid="catalog-result-count">
              当前显示 {{ filteredReferences.length }} / {{ allActiveReferences.length }} 套参考（参考库与个人衣橱分离）
            </span>
          </div>
        </div>

        <!-- 空态：提供逐个撤销条件 -->
        <div v-if="filteredReferences.length === 0" class="empty-box" data-testid="catalog-empty">
          <h3>没有同时满足这些条件的参考造型</h3>
          <p>可以逐个撤销筛选条件，或清空搜索词恢复全部图鉴。</p>
          <div class="chip-row" style="justify-content: center; margin-bottom: 12px">
            <button
              v-if="appState.filter.query"
              type="button"
              class="chip"
              @click="appState.filter.query = ''"
            >
              撤销关键词「{{ appState.filter.query }}」×
            </button>
            <button
              v-for="s in appState.filter.styles"
              :key="s"
              type="button"
              class="chip"
              @click="toggleStyle(s)"
            >
              撤销风格「{{ s }}」×
            </button>
            <button
              v-for="o in appState.filter.occasions"
              :key="o"
              type="button"
              class="chip"
              @click="toggleOccasion(o)"
            >
              撤销场合「{{ OCCASION_MAP[o].label }}」×
            </button>
          </div>
          <button type="button" class="btn btn-primary" data-testid="empty-reset-btn" @click="clearAllFilters">
            恢复全部参考
          </button>
        </div>

        <div v-else class="look-grid" data-testid="look-grid">
          <article v-for="look in displayedReferences" :key="look.id" class="look-card" :data-testid="`look-card-${look.id}`">
            <div class="look-media" role="button" tabindex="0" @click="openLookDetail(look)" @keydown.enter="openLookDetail(look)">
              <img
                :src="getCardImageSrc(look)"
                :alt="`${look.title} 全身搭配参考图`"
                loading="lazy"
                style="object-position: center top"
                @error="onCardImgError($event, look)"
              />
              <div class="look-badge-row">
                <span class="badge">{{ look.styles[0] }}</span>
                <span class="badge badge-brand">{{ look.audience || (look.isBuiltin ? '实拍参考' : '个人收藏') }}</span>
              </div>
              <div
                v-if="look.illustrationKey && LOOK_ILLUSTRATIONS[look.illustrationKey]"
                style="position: absolute; left: 8px; bottom: 8px; display: flex; gap: 4px; background: rgba(255,253,249,0.88); padding: 4px 6px; border-radius: 6px; border: 1px solid rgba(36,37,34,0.12)"
              >
                <span
                  v-for="sw in LOOK_ILLUSTRATIONS[look.illustrationKey].swatches"
                  :key="sw.name"
                  class="swatch"
                  :title="sw.name"
                  :style="{ background: sw.hex, width: '12px', height: '12px' }"
                />
              </div>
            </div>
            <div class="look-body">
              <h3 class="look-title">{{ look.title }}</h3>
              <p class="look-note">{{ look.favoritePoint }}</p>
              <div class="meta-line">
                {{ look.occasions.slice(0, 2).map((o) => OCCASION_MAP[o]?.label).join(' · ') }}
              </div>
              <div class="look-actions">
                <button type="button" class="btn btn-sm" :data-testid="`detail-btn-${look.id}`" @click="openLookDetail(look)">
                  看拆解
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  :data-testid="`build-btn-${look.id}`"
                  @click="startBuildFromReference(look)"
                >
                  照着搭
                </button>
              </div>
            </div>
          </article>
        </div>

        <div
          v-if="filteredReferences.length > visibleLimit"
          style="display: flex; justify-content: center; gap: 10px; margin-top: 16px"
        >
          <button type="button" class="btn" data-testid="load-more-looks-btn" @click="visibleLimit += 36">
            加载更多（已显示 {{ displayedReferences.length }} / {{ filteredReferences.length }}）
          </button>
          <button type="button" class="btn btn-ghost" @click="visibleLimit = filteredReferences.length">
            展开全部
          </button>
        </div>
      </section>

      <!-- 桌面右侧当前试搭停靠栏 -->
      <aside class="dock-panel desktop-only-dock" aria-label="当前试搭摘要">
        <strong style="font-family: var(--font-serif); font-size: 16px">当前试搭</strong>
        <p class="meta-line" style="margin: 4px 0 12px">
          从图鉴点「照着搭」，把参考部件映射成自己衣橱里的单品。
        </p>
        <div v-if="appState.activeDraft">
          <div style="font-weight: 600; margin-bottom: 8px">{{ appState.activeDraft.name }}</div>
          <div style="display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px">
            <div v-for="s in appState.activeDraft.slots" :key="s.slot" class="meta-line" style="display: flex; align-items: center; gap: 6px">
              <span v-if="s.colorHexSnapshot" class="swatch" :style="{ background: s.colorHexSnapshot }" />
              <span>{{ s.itemNameSnapshot }}</span>
            </div>
          </div>
          <button type="button" class="btn btn-primary" style="width: 100%" @click="appState.activeTab = 'today'">
            继续在今日穿搭调整
          </button>
        </div>
        <div v-else class="meta-line">
          尚未选择参考模板。已保存造型 {{ appState.outfits.length }} 套。
        </div>
      </aside>
    </div>

    <!-- 收藏参考弹层 -->
    <div v-if="showCollectModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="收藏参考造型" @click.self="showCollectModal = false">
      <div class="modal-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
          <h3 style="margin: 0; font-family: var(--font-serif)">收藏一条参考穿搭</h3>
          <button type="button" class="btn btn-sm" @click="showCollectModal = false">关闭</button>
        </div>
        <form class="form-grid" @submit.prevent="submitCollect">
          <div class="field">
            <label for="col-title">标题 *</label>
            <input id="col-title" v-model="collectForm.title" required placeholder="例如：灰蓝短外套配卡其直筒裤" />
          </div>
          <div class="field">
            <label for="col-fav">我喜欢这一点 *</label>
            <textarea id="col-fav" v-model="collectForm.favoritePoint" required placeholder="写一句具体喜欢的地方（配色、轮廓、材质或细节）" />
          </div>
          <div class="form-grid two-col">
            <div class="field">
              <label for="col-style">风格</label>
              <select id="col-style" v-model="collectForm.style">
                <option v-for="s in STYLE_TAGS" :key="s" :value="s">{{ s }}</option>
              </select>
            </div>
            <div class="field">
              <label for="col-occ">主要场合</label>
              <select id="col-occ" v-model="collectForm.occasion">
                <option v-for="o in OCCASIONS" :key="o.id" :value="o.id">{{ o.label }}</option>
              </select>
            </div>
          </div>
          <div class="form-grid two-col">
            <div class="field">
              <label for="col-author">作者（可选）</label>
              <input id="col-author" v-model="collectForm.author" placeholder="保留真实作者，无则留空" />
            </div>
            <div class="field">
              <label for="col-source">出处名称（可选）</label>
              <input id="col-source" v-model="collectForm.sourceName" placeholder="如：杂志期号、街拍专栏" />
            </div>
          </div>
          <div class="field">
            <label for="col-url">原文或视频链接（仅允许 http/https）</label>
            <input id="col-url" v-model="collectForm.sourceUrl" placeholder="https://..." />
          </div>
          <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px">
            <button type="button" class="btn" @click="showCollectModal = false">取消</button>
            <button type="submit" class="btn btn-primary" data-testid="submit-collect-btn">保存参考</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 只摘一处元素弹层 -->
    <div v-if="showElementModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="摘录搭配元素" @click.self="showElementModal = false">
      <div class="modal-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
          <h3 style="margin: 0; font-family: var(--font-serif)">只摘一处细节或配色</h3>
          <button type="button" class="btn btn-sm" @click="showElementModal = false">关闭</button>
        </div>
        <form class="form-grid" @submit.prevent="submitElement">
          <div class="form-grid two-col">
            <div class="field">
              <label for="el-kind">元素类型</label>
              <select id="el-kind" v-model="elementForm.kind">
                <option value="color">配色</option>
                <option value="silhouette">轮廓与比例</option>
                <option value="material">材质反差</option>
                <option value="detail">细节呼应</option>
              </select>
            </div>
            <div class="field">
              <label for="el-color">代表色（配色旁附文字名）</label>
              <select
                id="el-color"
                v-model="elementForm.colorName"
                @change="elementForm.colorHex = COLOR_PRESETS.find((c) => c.name === elementForm.colorName)?.hex ?? '#263F57'"
              >
                <option v-for="c in COLOR_PRESETS" :key="c.name" :value="c.name">{{ c.name }}</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="el-name">元素名称 *</label>
            <input id="el-name" v-model="elementForm.name" required placeholder="例如：灰蓝 + 棕色皮革呼应" />
          </div>
          <div class="field">
            <label for="el-clue">从图里读到的线索 *</label>
            <input id="el-clue" v-model="elementForm.clue" required placeholder="为什么这个细节好看？" />
          </div>
          <div class="field">
            <label for="el-swap">换成自己衣服的办法</label>
            <input id="el-swap" v-model="elementForm.swapTip" placeholder="例如：用现有藏青外套与棕色皮带模拟" />
          </div>
          <div style="display: flex; justify-content: flex-end; gap: 8px">
            <button type="button" class="btn" @click="showElementModal = false">取消</button>
            <button type="submit" class="btn btn-primary" data-testid="submit-element-btn">保存元素</button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.filter-mobile-toggle {
  display: inline-flex;
}
.filter-body {
  display: none;
}
.filter-body.open {
  display: block;
}
.desktop-only-dock {
  display: none;
}
@media (min-width: 1200px) {
  .filter-mobile-toggle {
    display: none;
  }
  .filter-body {
    display: block;
  }
  .desktop-only-dock {
    display: block;
  }
}
</style>
