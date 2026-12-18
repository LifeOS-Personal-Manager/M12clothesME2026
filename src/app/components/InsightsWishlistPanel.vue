<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  addWishlistCandidate,
  appState,
  promoteWishlistToWardrobe,
  removeWishlistCandidate,
} from '@/app/store';
import { COLOR_PRESETS, OCCASIONS, OCCASION_MAP, SLOT_LABELS, SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import { computeWardrobeInsights, type IdleThresholdDays } from '@/insights/service';
import { findWardrobeAlternativesForCandidate, simulateCandidateOutfits } from '@/wishlist/service';
import type { OccasionId, SlotType } from '@/types/domain';

const props = defineProps<{ mode: 'insights' | 'wishlist' }>();

const thresholdDays = ref<IdleThresholdDays>(90);
const fromDate = ref('');
const toDate = ref('');
const ignorePreferences = ref(false);

const report = computed(() =>
  computeWardrobeInsights(appState.wardrobe, appState.wearLogs, {
    thresholdDays: thresholdDays.value,
    fromDate: fromDate.value || undefined,
    toDate: toDate.value || undefined,
  }),
);

// 添置候选表单
const wishForm = ref({
  name: '',
  slot: 'shoes' as SlotType,
  colorName: '深棕',
  colorHex: '#4E3728',
  budget: '800',
  occasion: 'business_meeting' as OccasionId,
  sourceRef: '日常搭配缺口',
});

async function submitWish() {
  if (!wishForm.value.name.trim()) return;
  await addWishlistCandidate({
    name: wishForm.value.name,
    slot: wishForm.value.slot,
    colorName: wishForm.value.colorName,
    colorHex: wishForm.value.colorHex,
    budget: wishForm.value.budget ? Number(wishForm.value.budget) : undefined,
    occasions: [wishForm.value.occasion],
    sourceRef: wishForm.value.sourceRef.trim() || '日常搭配缺口',
  });
  wishForm.value.name = '';
}

const activeCandidates = computed(() => appState.wishlist.filter((w) => w.status === 'candidate'));
</script>

<template>
  <!-- 实穿统计与闲置（V13-1 & V13-2） -->
  <div v-if="props.mode === 'insights'" data-testid="insights-view">
    <div class="panel-card" style="margin-bottom: 14px">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap">
        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap">
          <span class="meta-line">闲置口径：</span>
          <button
            v-for="d in ([30, 90, 180] as IdleThresholdDays[])"
            :key="d"
            type="button"
            class="chip"
            :class="{ selected: thresholdDays === d }"
            :data-testid="`idle-days-${d}`"
            @click="thresholdDays = d"
          >
            {{ d }} 天未穿
          </button>
        </div>
        <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
          <input v-model="fromDate" type="date" aria-label="开始日期" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
          <span class="meta-line">至</span>
          <input v-model="toDate" type="date" aria-label="结束日期" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
          <button type="button" class="chip" :class="{ selected: ignorePreferences }" @click="ignorePreferences = !ignorePreferences">
            {{ ignorePreferences ? '已忽略偏好摘要' : '忽略偏好摘要' }}
          </button>
        </div>
      </div>

      <p
        v-if="report.isSmallSample"
        class="meta-line"
        style="margin: 10px 0 0; color: var(--brand)"
        data-testid="small-sample-notice"
      >
        {{ report.smallSampleNotice }}
      </p>
    </div>

    <div class="builder-grid">
      <section class="panel-card">
        <h3 style="margin: 0 0 10px; font-family: var(--font-serif)">单品实穿与单次成本（仅计已确认实穿）</h3>
        <div v-if="report.items.length === 0" class="empty-box">
          <h3>衣橱暂无单品</h3>
        </div>
        <div v-else style="display: flex; flex-direction: column; gap: 8px">
          <div v-for="m in report.items" :key="m.item.id" class="slot-row">
            <div>
              <strong>{{ m.item.name }}</strong>
              <span class="meta-line" style="margin-left: 6px">{{ SLOT_SHORT_LABELS[m.item.slot] }} · {{ m.item.colorName }}</span>
              <div class="meta-line">
                实穿 {{ m.wearCount }} 次 · 最近 {{ m.lastWornDate ?? '从未穿过' }} · 单次成本 <strong>{{ m.costPerWearDisplay }}</strong>
              </div>
            </div>
            <span
              class="badge"
              :class="{
                'badge-ok': m.idleBucket === 'active',
                'badge-brand': m.idleBucket === 'newly_added',
                'badge-warn': m.idleBucket === 'long_idle' || m.idleBucket === 'never_worn',
                'badge-danger': m.idleBucket === 'archived',
              }"
            >
              {{
                m.idleBucket === 'active'
                  ? '近期常穿'
                  : m.idleBucket === 'newly_added'
                    ? '新入库'
                    : m.idleBucket === 'never_worn'
                      ? '从未穿'
                      : m.idleBucket === 'long_idle'
                        ? `${thresholdDays}天闲置`
                        : '已归档'
              }}
            </span>
          </div>
        </div>
      </section>

      <section class="panel-card">
        <h3 style="margin: 0 0 10px; font-family: var(--font-serif)">闲置分区与场合事实</h3>
        <div class="meta-line" style="margin-bottom: 10px">
          近期常穿 {{ report.buckets.active.length }} · 新入库 {{ report.buckets.newly_added.length }} ·
          从未穿 {{ report.buckets.never_worn.length }} · {{ thresholdDays }}天闲置 {{ report.buckets.long_idle.length }} ·
          已归档 {{ report.buckets.archived.length }}
        </div>

        <div v-if="!ignorePreferences && !report.isSmallSample && report.occasionSummaries.length">
          <div class="filter-label">按场合颜色分布与复穿率</div>
          <div style="display: flex; flex-direction: column; gap: 8px">
            <div v-for="occ in report.occasionSummaries" :key="occ.occasionId" class="slot-row" style="flex-direction: column; align-items: stretch">
              <strong>{{ OCCASION_MAP[occ.occasionId]?.label }}（{{ occ.sampleCount }} 次实穿）</strong>
              <div class="meta-line">
                常见色：{{ occ.colorCounts.slice(0, 3).map((c) => `${c.colorName}(${c.count})`).join('、') }}
              </div>
              <div class="meta-line">
                平均舒适 {{ occ.avgComfort ?? '暂无' }} · 愿再穿率 {{ occ.rewearYesRate !== null ? `${occ.rewearYesRate}%` : '暂无' }}
              </div>
            </div>
          </div>
        </div>
        <div v-else class="meta-line">
          {{ ignorePreferences ? '已选择忽略偏好分析。' : '累计 5 次及以上实穿后将在此汇总场合颜色与复穿分布。' }}
        </div>
      </section>
    </div>
  </div>

  <!-- 添置清单与搭配模拟（V13-3） -->
  <div v-else class="builder-grid" data-testid="wishlist-view">
    <section class="panel-card">
      <h3 style="margin: 0 0 10px; font-family: var(--font-serif)">从缺口建立添置候选</h3>
      <p class="meta-line" style="margin: 0 0 12px">
        候选单品仅用于模拟新增组合，绝不会混入真实推荐或实穿统计；同名同色同品类缺口自动合并并保留全部来源。
      </p>
      <form class="form-grid" @submit.prevent="submitWish">
        <div class="field">
          <label for="w-name">候选单品名称 *</label>
          <input id="w-name" v-model="wishForm.name" required data-testid="wish-name-input" placeholder="如：防水短靴 / 浅灰羊绒针织" />
        </div>
        <div class="form-grid two-col">
          <div class="field">
            <label for="w-slot">品类</label>
            <select id="w-slot" v-model="wishForm.slot">
              <option v-for="(label, k) in SLOT_LABELS" :key="k" :value="k">{{ label }}</option>
            </select>
          </div>
          <div class="field">
            <label for="w-color">颜色</label>
            <select
              id="w-color"
              v-model="wishForm.colorName"
              @change="wishForm.colorHex = COLOR_PRESETS.find((c) => c.name === wishForm.colorName)?.hex ?? '#263F57'"
            >
              <option v-for="c in COLOR_PRESETS" :key="c.name" :value="c.name">{{ c.name }}</option>
            </select>
          </div>
        </div>
        <div class="form-grid two-col">
          <div class="field">
            <label for="w-budget">预算 (CNY)</label>
            <input id="w-budget" v-model="wishForm.budget" type="number" min="0" />
          </div>
          <div class="field">
            <label for="w-occ">主要使用场合</label>
            <select id="w-occ" v-model="wishForm.occasion">
              <option v-for="o in OCCASIONS" :key="o.id" :value="o.id">{{ o.label }}</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="w-source">缺口来源（如项目名）</label>
          <input id="w-source" v-model="wishForm.sourceRef" placeholder="例如：杭州差旅 / 冬季通勤" />
        </div>
        <button type="submit" class="btn btn-primary" data-testid="submit-wish-btn">加入添置候选</button>
      </form>
    </section>

    <section class="panel-card">
      <h3 style="margin: 0 0 10px; font-family: var(--font-serif)">添置候选与新增组合模拟（{{ activeCandidates.length }}）</h3>
      <div v-if="activeCandidates.length === 0" class="empty-box">
        <h3>当前没有待评估的添置候选</h3>
        <p>先在现有衣橱里寻找替代方案，确有缺口再加入候选模拟。</p>
      </div>
      <div v-else style="display: flex; flex-direction: column; gap: 10px">
        <article v-for="cand in activeCandidates" :key="cand.id" class="slot-row" style="flex-direction: column; align-items: stretch">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
            <strong>{{ cand.name }}（{{ cand.colorName }}）</strong>
            <span class="badge">{{ cand.budget ? `预算 ¥${cand.budget}` : '预算未定' }}</span>
          </div>
          <div class="meta-line">来源：{{ cand.sourceRefs.join(' · ') }}</div>
          <div class="meta-line">
            衣橱现有可替代：
            {{
              findWardrobeAlternativesForCandidate(cand, appState.wardrobe)
                .map((w) => w.name)
                .join('、') || '暂无直接替代'
            }}
          </div>
          <div class="meta-line" style="color: var(--brand)" data-testid="wish-sim-count">
            模拟加入后可新增去重完整组合：<strong>{{ simulateCandidateOutfits(cand, appState.wardrobe).newCompleteComboCount }}</strong> 套
            （依赖：{{ simulateCandidateOutfits(cand, appState.wardrobe).dependentExistingItems.slice(0, 4).join('、') || '暂无可穿搭配件' }}）
          </div>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px">
            <button type="button" class="btn btn-sm btn-primary" data-testid="promote-wish-btn" @click="promoteWishlistToWardrobe(cand.id)">
              购入并转入真实衣橱
            </button>
            <button type="button" class="btn btn-sm btn-danger" @click="removeWishlistCandidate(cand.id)">
              移除候选
            </button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
