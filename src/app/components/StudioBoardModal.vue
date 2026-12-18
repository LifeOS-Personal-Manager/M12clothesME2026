<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import type { Outfit, SlotType } from '@/types/domain';
import { appState, notify } from '@/app/store';
import {
  buildSanitizedExportPreview,
  createBoardFromOutfit,
  moveBoardTile,
  replaceBoardTileItem,
  transformBoardTile,
  type BoardVersionState,
} from '@/studio/board';
import { DEFAULT_TRYON_CONFIG } from '@/studio/tryon';
import { buildPrivateShareDraft, type ShareExpiryDays } from '@/sharing/service';
import { SLOT_SHORT_LABELS } from '@/catalog/taxonomy';
import { clonePlain } from '@/storage/id';

const props = defineProps<{ outfit: Outfit }>();
const emit = defineEmits<{ close: [] }>();

const activeVersion = ref<'A' | 'B'>('A');
const boardA = ref<BoardVersionState>(createBoardFromOutfit(props.outfit, 'A'));
const boardB = ref<BoardVersionState>(createBoardFromOutfit(props.outfit, 'B'));
const undoStack = ref<BoardVersionState[]>([]);
const selectedSlot = ref<SlotType>(props.outfit.slots[0]?.slot ?? 'shoes');

// 本机叠图临时预览（绝不外发，退出自动清空）
const localOverlayUrl = ref<string | null>(null);
const tryonSwitch = ref(DEFAULT_TRYON_CONFIG.enabled);
const shareInvitee = ref('');
const shareDays = ref<ShareExpiryDays>(7);
const showExportPreview = ref(false);
const showSharePreview = ref(false);

const currentBoard = computed<BoardVersionState>({
  get: () => (activeVersion.value === 'A' ? boardA.value : boardB.value),
  set: (next) => {
    if (activeVersion.value === 'A') boardA.value = next;
    else boardB.value = next;
  },
});

const exportPreview = computed(() =>
  buildSanitizedExportPreview(props.outfit.name, currentBoard.value, false),
);

const shareDraft = computed(() =>
  buildPrivateShareDraft(props.outfit, shareInvitee.value || '受邀好友', shareDays.value),
);

const availableShoes = computed(() =>
  appState.wardrobe.filter((w) => w.slot === selectedSlot.value && w.status === 'available'),
);

function pushUndo() {
  undoStack.value = [...undoStack.value.slice(-10), clonePlain(currentBoard.value)];
}

function nudge(dx: number, dy: number) {
  pushUndo();
  currentBoard.value = moveBoardTile(currentBoard.value, selectedSlot.value, dx, dy);
}

function scale(delta: number) {
  pushUndo();
  currentBoard.value = transformBoardTile(currentBoard.value, selectedSlot.value, { scaleDelta: delta });
}

function zShift(delta: number) {
  pushUndo();
  currentBoard.value = transformBoardTile(currentBoard.value, selectedSlot.value, { zDelta: delta });
}

function undoBoard() {
  if (undoStack.value.length === 0) return;
  const prev = undoStack.value[undoStack.value.length - 1];
  undoStack.value = undoStack.value.slice(0, -1);
  currentBoard.value = prev;
}

function swapTile(itemId: string) {
  const item = appState.wardrobe.find((w) => w.id === itemId);
  if (!item) return;
  pushUndo();
  currentBoard.value = replaceBoardTileItem(currentBoard.value, selectedSlot.value, item);
  notify(`已在 ${activeVersion.value} 版替换为「${item.name}」，另一版本不受影响`, 'success');
}

function onTileKeydown(e: KeyboardEvent, slot: SlotType) {
  selectedSlot.value = slot;
  if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-12, 0); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(12, 0); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -12); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, 12); }
}

function onOverlayFile(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  if (localOverlayUrl.value) URL.revokeObjectURL(localOverlayUrl.value);
  localOverlayUrl.value = URL.createObjectURL(f);
  notify('已在本机加载临时叠图（不上传，关闭即清除）', 'info');
}

function cleanupOverlayAndClose() {
  if (localOverlayUrl.value) {
    URL.revokeObjectURL(localOverlayUrl.value);
    localOverlayUrl.value = null;
  }
  emit('close');
}

onUnmounted(() => {
  if (localOverlayUrl.value) URL.revokeObjectURL(localOverlayUrl.value);
});
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="造型板与试穿分享" data-testid="studio-modal" @click.self="cleanupOverlayAndClose">
    <div class="modal-card" style="max-width: 780px">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; flex-wrap: wrap">
        <div>
          <h3 style="margin: 0; font-family: var(--font-serif)">造型板 · A/B 比较、试穿与私密分享</h3>
          <div class="meta-line">无需人像即可平铺比较颜色与比例；支持方向键与触控微调位置、缩放与层级。</div>
        </div>
        <button type="button" class="btn btn-sm" data-testid="close-studio-btn" @click="cleanupOverlayAndClose">关闭</button>
      </div>

      <!-- A/B 版本切换 -->
      <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px">
        <button type="button" class="chip" :class="{ selected: activeVersion === 'A' }" data-testid="board-tab-A" @click="activeVersion = 'A'">
          A 版
        </button>
        <button type="button" class="chip" :class="{ selected: activeVersion === 'B' }" data-testid="board-tab-B" @click="activeVersion = 'B'">
          B 版（独立修改不改 A）
        </button>
        <button type="button" class="btn btn-sm" :disabled="undoStack.length === 0" data-testid="board-undo-btn" @click="undoBoard">
          撤销
        </button>
        <button type="button" class="btn btn-sm" data-testid="toggle-export-preview-btn" @click="showExportPreview = !showExportPreview">
          导出前脱敏预览
        </button>
        <button type="button" class="btn btn-sm" data-testid="toggle-share-preview-btn" @click="showSharePreview = !showSharePreview">
          好友视角预览
        </button>
      </div>

      <div class="builder-grid">
        <!-- 平铺画布 -->
        <div
          class="panel-card"
          style="position: relative; height: 360px; background: var(--bg); overflow: hidden; padding: 0"
          data-testid="flatlay-canvas"
        >
          <img
            v-if="localOverlayUrl"
            :src="localOverlayUrl"
            alt="本机临时叠图背景（不外发）"
            style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0.35; pointer-events: none"
          />
          <button
            v-for="tile in currentBoard.tiles"
            :key="tile.slot"
            type="button"
            :data-testid="`board-tile-${tile.slot}`"
            :style="{
              position: 'absolute',
              left: `${tile.x}px`,
              top: `${tile.y}px`,
              zIndex: tile.zIndex,
              transform: `scale(${tile.scale})`,
              transformOrigin: 'top left',
              padding: '8px 10px',
              borderRadius: '8px',
              border: selectedSlot === tile.slot ? '2px solid var(--brand)' : '1px solid var(--line-strong)',
              background: 'var(--surface)',
              boxShadow: 'var(--shadow-sm)',
              textAlign: 'left',
              minWidth: '104px',
            }"
            @click="selectedSlot = tile.slot"
            @keydown="onTileKeydown($event, tile.slot)"
          >
            <div style="display: flex; align-items: center; gap: 6px; font-size: 12px">
              <span class="swatch" :style="{ background: tile.colorHex }" />
              <strong>{{ SLOT_SHORT_LABELS[tile.slot] }}</strong>
            </div>
            <div style="font-size: 13px; margin-top: 2px">{{ tile.name }}</div>
          </button>
        </div>

        <!-- 右侧控制面板 -->
        <div style="display: flex; flex-direction: column; gap: 10px">
          <div class="panel-card" style="padding: 12px">
            <div class="filter-label">选中位置：{{ SLOT_SHORT_LABELS[selectedSlot] }}（支持键盘方向键或按钮移动）</div>
            <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px">
              <button type="button" class="btn btn-sm" data-testid="move-left-btn" @click="nudge(-16, 0)">左移</button>
              <button type="button" class="btn btn-sm" data-testid="move-right-btn" @click="nudge(16, 0)">右移</button>
              <button type="button" class="btn btn-sm" @click="nudge(0, -16)">上移</button>
              <button type="button" class="btn btn-sm" @click="nudge(0, 16)">下移</button>
              <button type="button" class="btn btn-sm" @click="scale(0.1)">放大</button>
              <button type="button" class="btn btn-sm" @click="scale(-0.1)">缩小</button>
              <button type="button" class="btn btn-sm" @click="zShift(1)">上移一层</button>
            </div>

            <div v-if="availableShoes.length" class="field">
              <label>在 {{ activeVersion }} 版替换为其他可穿单品</label>
              <div class="chip-row">
                <button
                  v-for="cand in availableShoes.slice(0, 5)"
                  :key="cand.id"
                  type="button"
                  class="chip"
                  :data-testid="`board-swap-${cand.demoCode || cand.id}`"
                  @click="swapTile(cand.id)"
                >
                  {{ cand.name }}
                </button>
              </div>
            </div>
          </div>

          <div class="panel-card" style="padding: 12px">
            <div class="filter-label">本机叠图与虚拟试衣（默认关闭，未接入外部引擎）</div>
            <label class="btn btn-sm" style="cursor: pointer; margin-bottom: 8px">
              选择本机参考图叠穿（不上传，退出即清）
              <input type="file" accept="image/*" class="sr-only" @change="onOverlayFile" />
            </label>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <button type="button" class="chip" :class="{ selected: tryonSwitch }" data-testid="tryon-switch-btn" @click="tryonSwitch = !tryonSwitch">
                {{ tryonSwitch ? '虚拟试衣开关：已开' : '虚拟试衣开关：默认关闭' }}
              </button>
            </div>
            <p v-if="tryonSwitch" class="meta-line" style="color: var(--warn); margin: 6px 0 0" data-testid="tryon-unconfigured-notice">
              当前未接入真实虚拟试衣引擎，仅提供本机平铺造型板与叠图预览（不承诺真实尺码或合身度）。
            </p>
          </div>
        </div>
      </div>

      <!-- 脱敏导出预览 -->
      <div v-if="showExportPreview" class="panel-card" style="margin-top: 12px; background: var(--bg)" data-testid="export-preview-box">
        <strong>导出范围预览（{{ exportPreview.versionLabel }} 版）</strong>
        <div class="meta-line">
          已自动隐藏敏感字段：价格、尺码、私人备注；含人像：{{ exportPreview.portraitIncluded ? '是' : '否（默认不含）' }}
        </div>
        <div class="meta-line">
          导出单品：{{ exportPreview.items.map((i) => `${i.name}(${i.colorName})`).join(' · ') }}
        </div>
      </div>

      <!-- 私密好友分享预览 -->
      <div v-if="showSharePreview" class="panel-card" style="margin-top: 12px; background: var(--bg)" data-testid="share-preview-box">
        <strong>私密好友只读快照预览（不开放公开广场）</strong>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0">
          <input v-model="shareInvitee" placeholder="指定已登录好友用户名" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px" />
          <select v-model.number="shareDays" style="min-height: 36px; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 6px">
            <option :value="1">有效期 1 天</option>
            <option :value="7">有效期 7 天（默认）</option>
            <option :value="30">有效期 30 天</option>
          </select>
        </div>
        <div class="meta-line">
          受邀好友将看到（只读）：{{ shareDraft.outfitName }} — {{ shareDraft.snapshotSlots.map((s) => `${s.name}(${s.colorName})`).join(' / ') }}
        </div>
        <div class="meta-line" style="color: var(--warn); margin-top: 4px">{{ shareDraft.recallWarning }}</div>
      </div>
    </div>
  </div>
</template>
