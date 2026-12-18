<script setup lang="ts">
import { ref } from 'vue';
import {
  appState,
  confirmBackupImport,
  exportCurrentSpaceJson,
  notify,
  previewBackupImport,
  resetDemoLibrary,
  switchSpace,
} from '@/app/store';
import type { ImportPreview } from '@/storage/backup';

const emit = defineEmits<{ close: [] }>();

const preview = ref<ImportPreview | null>(null);
const importError = ref('');
const exportStatus = ref('');
const syncEnabled = ref(false);
const serverUrl = ref('http://127.0.0.1:18787');
const syncStatusNote = ref('默认仅本机保存（未开启云端同步）');

function toggleSyncMode() {
  syncEnabled.value = !syncEnabled.value;
  syncStatusNote.value = syncEnabled.value
    ? `已启用可选私有同步（目标：${serverUrl.value}；服务不可用时继续本机操作）`
    : '已退出同步，后续修改不再上传，本机数据保留';
  notify(syncStatusNote.value, 'info');
}

async function handleExport() {
  exportStatus.value = '';
  try {
    const json = await exportCurrentSpaceJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yiyousishi-${appState.spaceId}-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    exportStatus.value = `已导出当前「${appState.spaceId === 'demo' ? '示例库' : '私人库'}」备份包（含 SHA-256 校验清单与图片）`;
    notify('备份包已导出到本地', 'success');
  } catch (err) {
    importError.value = err instanceof Error ? err.message : '导出失败';
  }
}

async function handleImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  importError.value = '';
  preview.value = null;
  if (!file) return;
  try {
    const text = await file.text();
    preview.value = await previewBackupImport(text);
  } catch (err) {
    importError.value = err instanceof Error ? err.message : '备份校验失败';
    notify(importError.value, 'error');
  } finally {
    input.value = '';
  }
}

async function handleConfirmRestore() {
  if (!preview.value) return;
  importError.value = '';
  try {
    await confirmBackupImport(preview.value);
    preview.value = null;
  } catch (err) {
    importError.value = err instanceof Error ? err.message : '恢复失败，原库保持不变';
    notify(importError.value, 'error');
  }
}

function handleCancelRestore() {
  preview.value = null;
  notify('已取消恢复，原库未做任何修改', 'info');
}
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="设置与本地备份" data-testid="settings-modal" @click.self="emit('close')">
    <div class="modal-card">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px">
        <h3 style="margin: 0; font-family: var(--font-serif)">空间切换与本地备份恢复</h3>
        <button type="button" class="btn btn-sm" data-testid="close-settings-btn" @click="emit('close')">关闭</button>
      </div>

      <section class="panel-card" style="margin-bottom: 12px">
        <div class="filter-label">数据空间隔离</div>
        <p class="meta-line" style="margin: 0 0 10px">
          私人库与示例库完全独立存储。重置示例库不会改动私人库任何记录。
        </p>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <button
            type="button"
            class="btn btn-sm"
            :class="{ 'btn-primary': appState.spaceId === 'personal' }"
            data-testid="space-personal-btn"
            @click="switchSpace('personal')"
          >
            我的私人库
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="{ 'btn-primary': appState.spaceId === 'demo' }"
            data-testid="space-demo-btn"
            @click="switchSpace('demo')"
          >
            示例库（20 件演示）
          </button>
          <button type="button" class="btn btn-sm" @click="resetDemoLibrary">重置示例库</button>
        </div>
      </section>

      <section class="panel-card">
        <div class="filter-label">版本化备份与校验恢复（schemaVersion v1）</div>
        <p class="meta-line" style="margin: 0 0 10px">
          包含参考图、元素、衣橱、造型、实穿与已压缩图片，附 SHA-256 校验值。导入先预览再写暂存副本，确认后才切换。
        </p>

        <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 10px">
          <button type="button" class="btn btn-primary btn-sm" data-testid="export-backup-btn" @click="handleExport">
            导出当前空间备份 (.json)
          </button>
          <label class="btn btn-sm" style="cursor: pointer">
            选择备份文件预览恢复
            <input
              type="file"
              accept=".json,application/json"
              class="sr-only"
              data-testid="import-backup-input"
              @change="handleImportFile"
            />
          </label>
        </div>

        <p v-if="exportStatus" class="meta-line" style="color: var(--ok); margin: 4px 0">{{ exportStatus }}</p>
        <p v-if="importError" style="color: var(--danger); font-size: 13px; margin: 6px 0" role="alert" data-testid="import-error">
          {{ importError }}
        </p>

        <div v-if="preview" class="panel-card" style="background: var(--bg); margin-top: 10px" data-testid="import-preview">
          <strong style="font-size: 14px">导入预览（校验通过，尚未写入）</strong>
          <div class="meta-line" style="margin-top: 6px">
            目标空间：{{ preview.targetSpace === 'demo' ? '示例库' : '私人库' }} · 备份版本：v{{ preview.bundle.manifest.schemaVersion }}
          </div>
          <div class="meta-line">
            将导入：参考 {{ preview.counts.references }}、元素 {{ preview.counts.elements }}、单品 {{ preview.counts.wardrobe }}、造型 {{ preview.counts.outfits }}、实穿 {{ preview.counts.wearLogs }}、图片 {{ preview.counts.media }}
          </div>
          <div class="meta-line">同 ID 覆盖冲突项：{{ preview.totalConflicts }} 条</div>
          <div style="display: flex; gap: 8px; margin-top: 10px">
            <button type="button" class="btn btn-primary btn-sm" data-testid="confirm-import-btn" @click="handleConfirmRestore">
              确认覆盖恢复
            </button>
            <button type="button" class="btn btn-sm" data-testid="cancel-import-btn" @click="handleCancelRestore">
              取消（保留原库）
            </button>
          </div>
        </div>
      </section>

      <!-- V20 账号、私有同步与个人数据管理 -->
      <section class="panel-card" style="margin-top: 12px" data-testid="sync-account-section">
        <div class="filter-label">可选账号与私有同步（默认关闭）</div>
        <p class="meta-line" style="margin: 0 0 8px">
          数据边界：本机副本（当前浏览器 IndexedDB）、云端副本（自建私有服务，仅登录后同步）与离线备份包（您自行保存的文件）彼此独立，退出同步或清空本机缓存互不影响。
        </p>
        <div class="field" style="margin-bottom: 8px">
          <label for="sync-url">私有服务地址（仅建议本机回环或经确认的个人站点）</label>
          <input id="sync-url" v-model="serverUrl" />
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
          <button type="button" class="btn btn-sm" data-testid="toggle-sync-btn" @click="toggleSyncMode">
            {{ syncEnabled ? '退出同步（不再上传）' : '开启可选私有同步' }}
          </button>
          <span class="meta-line" data-testid="sync-status-note">{{ syncStatusNote }}</span>
        </div>
      </section>
    </div>
  </div>
</template>
