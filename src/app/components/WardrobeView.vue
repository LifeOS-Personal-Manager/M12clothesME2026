<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  addWardrobeItem,
  appState,
  deleteWardrobeItem,
  notify,
  removeItemPhoto,
  resetDemoLibrary,
  selectedWardrobeItem,
  switchSpace,
  syncStateToHash,
  updateWardrobeItemStatus,
  uploadItemPhoto,
} from '@/app/store';
import { COLOR_PRESETS, SEASONS, SLOT_LABELS, SLOT_SHORT_LABELS, STATUS_LABELS } from '@/catalog/taxonomy';
import type { ItemStatus, SeasonTag, SlotType, WardrobeItem } from '@/types/domain';
import InsightsWishlistPanel from './InsightsWishlistPanel.vue';

const wardrobeSubTab = ref<'items' | 'insights' | 'wishlist'>('items');

const activeSlotFilter = ref<SlotType | 'all'>('all');
const showArchived = ref(false);
const showAddModal = ref(false);
const uploadError = ref('');

const addForm = ref({
  name: '',
  slot: 'top' as SlotType,
  colorName: '浅蓝',
  colorHex: '#B8CFE3',
  brand: '',
  size: '',
  fit: '',
  material: '',
  price: '',
  seasons: ['春', '秋'] as SeasonTag[],
  notes: '',
  rotationDeg: 0 as 0 | 90 | 180 | 270,
});
const pendingPhotoFile = ref<File | null>(null);

const visibleItems = computed(() =>
  appState.wardrobe.filter((item) => {
    if (!showArchived.value && item.status === 'archived') return false;
    if (activeSlotFilter.value !== 'all' && item.slot !== activeSlotFilter.value) return false;
    return true;
  }),
);

function getItemImageUrl(item: WardrobeItem): string | null {
  if (item.thumbId && appState.mediaMap[item.thumbId]) {
    return appState.mediaMap[item.thumbId].dataUrl;
  }
  if (item.photoId && appState.mediaMap[item.photoId]) {
    return appState.mediaMap[item.photoId].dataUrl;
  }
  if (item.illustrationKey) {
    return item.illustrationKey;
  }
  return null;
}

function getItemWearStats(itemId: string) {
  const logs = appState.wearLogs.filter((l) => l.itemSnapshots.some((s) => s.itemId === itemId));
  return {
    count: logs.length,
    recentDate: logs[0]?.wornDate ?? '暂未穿过',
  };
}

function onPhotoSelected(e: Event) {
  const input = e.target as HTMLInputElement;
  pendingPhotoFile.value = input.files?.[0] ?? null;
  uploadError.value = '';
}

function toggleAddSeason(se: SeasonTag) {
  const list = addForm.value.seasons;
  addForm.value.seasons = list.includes(se) ? list.filter((x) => x !== se) : [...list, se];
}

async function submitAddItem() {
  uploadError.value = '';
  try {
    const parsedPrice = addForm.value.price.trim() ? Number(addForm.value.price) : undefined;
    await addWardrobeItem({
      name: addForm.value.name,
      slot: addForm.value.slot,
      colorName: addForm.value.colorName,
      colorHex: addForm.value.colorHex,
      brand: addForm.value.brand,
      size: addForm.value.size,
      fit: addForm.value.fit,
      material: addForm.value.material,
      price: parsedPrice,
      seasons: addForm.value.seasons,
      notes: addForm.value.notes,
      photoFile: pendingPhotoFile.value,
      rotationDeg: addForm.value.rotationDeg,
    });
    addForm.value = {
      name: '',
      slot: 'top',
      colorName: '浅蓝',
      colorHex: '#B8CFE3',
      brand: '',
      size: '',
      fit: '',
      material: '',
      price: '',
      seasons: ['春', '秋'],
      notes: '',
      rotationDeg: 0,
    };
    pendingPhotoFile.value = null;
    showAddModal.value = false;
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '保存失败';
    notify(uploadError.value, 'error');
  }
}

async function handleDetailPhotoUpload(e: Event, item: WardrobeItem) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  uploadError.value = '';
  try {
    await uploadItemPhoto(item.id, file, 0);
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '照片处理失败';
    notify(uploadError.value, 'error');
  } finally {
    input.value = '';
  }
}

function openItemDetail(item: WardrobeItem) {
  appState.selectedItemId = item.id;
  syncStateToHash();
}

function closeItemDetail() {
  appState.selectedItemId = null;
  uploadError.value = '';
  syncStateToHash();
}

const statusOptions: ItemStatus[] = ['available', 'laundry', 'repair', 'archived'];
</script>

<template>
  <div>
    <div class="section-header">
      <div>
        <h2 class="section-title">
          我的衣橱
          <span class="badge" :class="appState.spaceId === 'demo' ? 'badge-warn' : 'badge-ok'" style="margin-left: 8px; vertical-align: middle">
            {{ appState.spaceId === 'demo' ? '示例库（20 件演示）' : '私人库' }}
          </span>
        </h2>
        <p class="section-desc">名称、品类、颜色三项即可入库，无照片也能用文字卡参与搭配。</p>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap">
        <button type="button" class="chip" :class="{ selected: wardrobeSubTab === 'items' }" data-testid="wardrobe-subtab-items" @click="wardrobeSubTab = 'items'">
          单品库
        </button>
        <button type="button" class="chip" :class="{ selected: wardrobeSubTab === 'insights' }" data-testid="wardrobe-subtab-insights" @click="wardrobeSubTab = 'insights'">
          实穿与闲置分析
        </button>
        <button type="button" class="chip" :class="{ selected: wardrobeSubTab === 'wishlist' }" data-testid="wardrobe-subtab-wishlist" @click="wardrobeSubTab = 'wishlist'">
          添置判断（{{ appState.wishlist.filter((w) => w.status === 'candidate').length }}）
        </button>
        <button type="button" class="btn btn-primary" data-testid="add-item-btn" @click="showAddModal = true">
          添一件
        </button>
        <button
          v-if="appState.spaceId === 'demo'"
          type="button"
          class="btn"
          data-testid="reset-demo-btn"
          @click="resetDemoLibrary"
        >
          重置 20 件示例库
        </button>
        <button
          v-else
          type="button"
          class="btn"
          data-testid="switch-demo-btn"
          @click="switchSpace('demo')"
        >
          体验示例库
        </button>
      </div>
    </div>

    <InsightsWishlistPanel v-if="wardrobeSubTab !== 'items'" :mode="wardrobeSubTab" />

    <!-- 品类筛选条 -->
    <template v-else>
    <div class="chip-row" style="margin-bottom: 14px">
      <button type="button" class="chip" :class="{ selected: activeSlotFilter === 'all' }" @click="activeSlotFilter = 'all'">
        全部（{{ appState.wardrobe.filter((w) => showArchived || w.status !== 'archived').length }}）
      </button>
      <button
        v-for="slot in (['outer', 'top', 'bottom', 'onepiece', 'shoes', 'accessory'] as SlotType[])"
        :key="slot"
        type="button"
        class="chip"
        :class="{ selected: activeSlotFilter === slot }"
        @click="activeSlotFilter = slot"
      >
        {{ SLOT_SHORT_LABELS[slot] }}
      </button>
      <button type="button" class="chip" :class="{ selected: showArchived }" @click="showArchived = !showArchived">
        {{ showArchived ? '隐藏已归档' : '显示已归档' }}
      </button>
    </div>

    <!-- 空衣橱首屏文案（说明书 §2.6） -->
    <div v-if="appState.wardrobe.length === 0" class="empty-box" data-testid="wardrobe-empty">
      <h3>先记下今天穿的第一件</h3>
      <p>不用一次拍完整个衣橱，只写名称、品类和颜色就能开始试搭；也可以先切到示例库体验 20 件演示单品。</p>
      <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap">
        <button type="button" class="btn btn-primary" data-testid="empty-add-item-btn" @click="showAddModal = true">
          添一件
        </button>
        <button type="button" class="btn" @click="switchSpace('demo')">体验 20 件示例库</button>
      </div>
    </div>

    <div v-else-if="visibleItems.length === 0" class="empty-box">
      <h3>这个品类下还没有单品</h3>
      <button type="button" class="btn btn-primary" @click="showAddModal = true">添一件</button>
    </div>

    <div v-else class="wardrobe-grid" data-testid="wardrobe-grid">
      <article v-for="item in visibleItems" :key="item.id" class="item-card" :data-testid="`wardrobe-item-${item.id}`">
        <div class="item-thumb" role="button" tabindex="0" @click="openItemDetail(item)" @keydown.enter="openItemDetail(item)">
          <img v-if="getItemImageUrl(item)" :src="getItemImageUrl(item)!" :alt="item.name" loading="lazy" />
          <div v-else class="item-text-fallback">
            <span class="swatch" :style="{ background: item.colorHex, width: '32px', height: '32px', borderRadius: '8px' }" />
            <strong style="font-family: var(--font-serif)">{{ item.name }}</strong>
            <span class="meta-line">{{ SLOT_SHORT_LABELS[item.slot] }} · {{ item.colorName }}</span>
          </div>
          <div class="look-badge-row">
            <span v-if="item.demoCode" class="badge">{{ item.demoCode }}</span>
            <span
              class="badge"
              :class="{
                'badge-ok': item.status === 'available',
                'badge-warn': item.status === 'laundry' || item.status === 'repair',
                'badge-danger': item.status === 'archived',
              }"
            >
              {{ STATUS_LABELS[item.status] }}
            </span>
          </div>
        </div>
        <div class="item-body">
          <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 6px">
            <strong style="font-size: 15px">{{ item.name }}</strong>
            <span class="meta-line">{{ SLOT_SHORT_LABELS[item.slot] }}</span>
          </div>
          <div class="meta-line" style="display: flex; align-items: center; gap: 6px">
            <span class="swatch" :style="{ background: item.colorHex }" />
            <span>{{ item.colorName }}</span>
            <span v-if="item.material">· {{ item.material }}</span>
          </div>
          <div class="meta-line">
            实穿 {{ getItemWearStats(item.id).count }} 次 · 最近 {{ getItemWearStats(item.id).recentDate }}
          </div>
          <div style="margin-top: auto; padding-top: 6px">
            <button type="button" class="btn btn-sm" style="width: 100%" @click="openItemDetail(item)">
              详情与状态
            </button>
          </div>
        </div>
      </article>
    </div>
    </template>

    <!-- 新增单品弹层 -->
    <div v-if="showAddModal" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="新增单品" @click.self="showAddModal = false">
      <div class="modal-card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
          <h3 style="margin: 0; font-family: var(--font-serif)">添一件衣橱单品</h3>
          <button type="button" class="btn btn-sm" @click="showAddModal = false">关闭</button>
        </div>
        <form class="form-grid" @submit.prevent="submitAddItem">
          <div class="field">
            <label for="item-name">单品名称 *</label>
            <input id="item-name" v-model="addForm.name" required data-testid="add-item-name" placeholder="例如：浅蓝牛津纺衬衫" />
          </div>
          <div class="form-grid two-col">
            <div class="field">
              <label for="item-slot">品类 *</label>
              <select id="item-slot" v-model="addForm.slot" data-testid="add-item-slot">
                <option v-for="(label, key) in SLOT_LABELS" :key="key" :value="key">{{ label }}</option>
              </select>
            </div>
            <div class="field">
              <label for="item-color">颜色 *</label>
              <select
                id="item-color"
                v-model="addForm.colorName"
                data-testid="add-item-color"
                @change="addForm.colorHex = COLOR_PRESETS.find((c) => c.name === addForm.colorName)?.hex ?? '#263F57'"
              >
                <option v-for="c in COLOR_PRESETS" :key="c.name" :value="c.name">{{ c.name }}</option>
              </select>
            </div>
          </div>

          <div class="form-grid two-col">
            <div class="field">
              <label for="item-brand">品牌（可选）</label>
              <input id="item-brand" v-model="addForm.brand" placeholder="可选" />
            </div>
            <div class="field">
              <label for="item-size">尺码（可选）</label>
              <input id="item-size" v-model="addForm.size" placeholder="如 L / 32 / 42" />
            </div>
          </div>

          <div class="form-grid two-col">
            <div class="field">
              <label for="item-fit">版型（可选）</label>
              <input id="item-fit" v-model="addForm.fit" placeholder="如 直筒 / 软肩 / 微宽松" />
            </div>
            <div class="field">
              <label for="item-material">材质（可选）</label>
              <input id="item-material" v-model="addForm.material" placeholder="如 精纺羊毛 / 纯棉" />
            </div>
          </div>

          <div class="form-grid two-col">
            <div class="field">
              <label for="item-price">购入价 CNY（可选）</label>
              <input id="item-price" v-model="addForm.price" type="number" min="0" step="1" placeholder="用于后续单次成本统计" />
            </div>
            <div class="field">
              <label for="item-rot">照片旋转</label>
              <select id="item-rot" v-model.number="addForm.rotationDeg">
                <option :value="0">保持原方向 (0°)</option>
                <option :value="90">顺时针 90°</option>
                <option :value="180">旋转 180°</option>
                <option :value="270">逆时针 90°</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label>适用季节</label>
            <div class="chip-row">
              <button
                v-for="se in SEASONS"
                :key="se"
                type="button"
                class="chip"
                :class="{ selected: addForm.seasons.includes(se) }"
                @click="toggleAddSeason(se)"
              >
                {{ se }}
              </button>
            </div>
          </div>

          <div class="field">
            <label for="item-photo">单品照片（可选，≤ 10 MB，自动去定位信息）</label>
            <input id="item-photo" type="file" accept="image/*" data-testid="add-item-photo" @change="onPhotoSelected" />
          </div>

          <p v-if="uploadError" style="color: var(--danger); margin: 0; font-size: 13px" role="alert" data-testid="upload-error">
            {{ uploadError }}
          </p>

          <div style="display: flex; justify-content: flex-end; gap: 8px">
            <button type="button" class="btn" @click="showAddModal = false">取消</button>
            <button type="submit" class="btn btn-primary" data-testid="submit-add-item-btn">保存到衣橱</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 单品详情抽屉 -->
    <div
      v-if="selectedWardrobeItem"
      class="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="单品详情"
      data-testid="item-detail-drawer"
      @click.self="closeItemDetail"
    >
      <div class="drawer-panel">
        <div class="drawer-header">
          <button type="button" class="btn btn-sm" @click="closeItemDetail">返回衣橱</button>
          <strong style="font-family: var(--font-serif)">{{ selectedWardrobeItem.name }}</strong>
          <button type="button" class="btn btn-sm" @click="closeItemDetail">关闭</button>
        </div>

        <div class="drawer-body">
          <div style="max-width: 260px; margin: 0 auto; width: 100%; border-radius: 10px; overflow: hidden; border: 1px solid var(--line); background: var(--surface-soft); aspect-ratio: 1/1; display: flex; align-items: center; justify-content: center">
            <img
              v-if="getItemImageUrl(selectedWardrobeItem)"
              :src="getItemImageUrl(selectedWardrobeItem)!"
              :alt="selectedWardrobeItem.name"
              style="width: 100%; height: 100%; object-fit: cover"
            />
            <div v-else class="item-text-fallback">
              <span class="swatch" :style="{ background: selectedWardrobeItem.colorHex, width: '36px', height: '36px' }" />
              <strong>{{ selectedWardrobeItem.name }}</strong>
              <span class="meta-line">无照片文字卡</span>
            </div>
          </div>

          <div class="panel-card">
            <div class="filter-label">可用状态（互斥）</div>
            <div class="chip-row">
              <button
                v-for="st in statusOptions"
                :key="st"
                type="button"
                class="chip"
                :class="{ selected: selectedWardrobeItem.status === st }"
                :data-testid="`status-btn-${st}`"
                @click="updateWardrobeItemStatus(selectedWardrobeItem.id, st)"
              >
                {{ STATUS_LABELS[st] }}
              </button>
            </div>
          </div>

          <div class="panel-card">
            <div class="meta-line">品类：{{ SLOT_LABELS[selectedWardrobeItem.slot] }} · 颜色：{{ selectedWardrobeItem.colorName }}</div>
            <div v-if="selectedWardrobeItem.brand || selectedWardrobeItem.size" class="meta-line">
              品牌：{{ selectedWardrobeItem.brand || '—' }} · 尺码：{{ selectedWardrobeItem.size || '—' }}
            </div>
            <div v-if="selectedWardrobeItem.fit || selectedWardrobeItem.material" class="meta-line">
              版型：{{ selectedWardrobeItem.fit || '—' }} · 材质：{{ selectedWardrobeItem.material || '—' }}
            </div>
            <div class="meta-line">
              实穿次数：{{ getItemWearStats(selectedWardrobeItem.id).count }} 次 · 最近穿过：{{ getItemWearStats(selectedWardrobeItem.id).recentDate }}
            </div>
          </div>

          <div class="panel-card">
            <div class="filter-label">照片管理（本机重编码去定位）</div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
              <input type="file" accept="image/*" @change="(e) => handleDetailPhotoUpload(e, selectedWardrobeItem!)" />
              <button
                v-if="selectedWardrobeItem.photoId || selectedWardrobeItem.thumbId"
                type="button"
                class="btn btn-sm btn-danger"
                data-testid="remove-photo-btn"
                @click="removeItemPhoto(selectedWardrobeItem.id)"
              >
                彻底删除照片与缩略图
              </button>
            </div>
            <p v-if="uploadError" style="color: var(--danger); margin: 6px 0 0; font-size: 13px">{{ uploadError }}</p>
          </div>

          <button
            type="button"
            class="btn btn-danger"
            data-testid="delete-item-btn"
            @click="deleteWardrobeItem(selectedWardrobeItem.id)"
          >
            删除该单品
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
