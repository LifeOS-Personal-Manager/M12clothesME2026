<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { appState, applyHashToState, bootstrapApp, syncStateToHash } from '@/app/store';
import type { NavTab } from '@/types/domain';
import CatalogView from '@/app/components/CatalogView.vue';
import ReferenceDrawer from '@/app/components/ReferenceDrawer.vue';
import TodayView from '@/app/components/TodayView.vue';
import PlanView from '@/app/components/PlanView.vue';
import WardrobeView from '@/app/components/WardrobeView.vue';
import SettingsModal from '@/app/components/SettingsModal.vue';

const showSettings = ref(false);

const navTabs: Array<{ id: NavTab; label: string }> = [
  { id: 'catalog', label: '风格图鉴' },
  { id: 'today', label: '今日穿搭' },
  { id: 'plan', label: '穿搭计划' },
  { id: 'wardrobe', label: '我的衣橱' },
];

function selectTab(tab: NavTab) {
  appState.activeTab = tab;
  appState.selectedReferenceId = null;
  appState.selectedItemId = null;
  syncStateToHash();
}

function onSearchInput() {
  if (appState.activeTab !== 'catalog') {
    appState.activeTab = 'catalog';
  }
  syncStateToHash();
}

function onPopState() {
  applyHashToState();
}

onMounted(async () => {
  window.addEventListener('popstate', onPopState);
  window.addEventListener('hashchange', onPopState);
  await bootstrapApp();
});

onUnmounted(() => {
  window.removeEventListener('popstate', onPopState);
  window.removeEventListener('hashchange', onPopState);
});
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="topbar-inner">
        <a href="#tab=catalog" class="brand-block" @click.prevent="selectTab('catalog')">
          <h1 class="brand-title">衣有四时</h1>
          <span class="brand-sub">把喜欢的样子，穿进日常</span>
        </a>

        <nav class="desktop-nav" aria-label="主导航">
          <button
            v-for="tab in navTabs"
            :key="tab.id"
            type="button"
            class="desktop-nav-btn"
            :class="{ active: appState.activeTab === tab.id }"
            :data-testid="`desktop-tab-${tab.id}`"
            @click="selectTab(tab.id)"
          >
            {{ tab.label }}
          </button>
        </nav>

        <div class="topbar-search">
          <label for="global-search" class="sr-only">搜索图鉴、场合或单品</label>
          <input
            id="global-search"
            v-model="appState.filter.query"
            type="search"
            data-testid="global-search-input"
            placeholder="搜「藏青 短外套」「见客户」…"
            @input="onSearchInput"
          />
          <button
            v-if="appState.filter.query"
            type="button"
            class="topbar-search-clear"
            aria-label="清空搜索"
            @click="appState.filter.query = ''; syncStateToHash()"
          >
            ×
          </button>
        </div>

        <div class="topbar-actions">
          <button
            type="button"
            class="space-pill"
            :class="{ demo: appState.spaceId === 'demo' }"
            data-testid="open-settings-btn"
            @click="showSettings = true"
          >
            <span class="space-dot" />
            <span>{{ appState.spaceId === 'demo' ? '示例库' : '私人库' }}</span>
            <span style="color: var(--ink-subtle)">· 备份</span>
          </button>
        </div>
      </div>
    </header>

    <main class="main-content">
      <div v-if="!appState.ready" class="empty-box">正在打开本地衣橱…</div>
      <template v-else>
        <CatalogView v-if="appState.activeTab === 'catalog'" />
        <TodayView v-else-if="appState.activeTab === 'today'" />
        <PlanView v-else-if="appState.activeTab === 'plan'" />
        <WardrobeView v-else />
      </template>
    </main>

    <!-- 手机底部固定四栏（让出系统安全区，触控区 ≥ 44px） -->
    <nav class="mobile-tabbar" aria-label="底部导航">
      <button
        v-for="tab in navTabs"
        :key="tab.id"
        type="button"
        class="mobile-tab-btn"
        :class="{ active: appState.activeTab === tab.id }"
        :data-testid="`mobile-tab-${tab.id}`"
        @click="selectTab(tab.id)"
      >
        <span class="mobile-tab-indicator" />
        <span>{{ tab.label }}</span>
      </button>
    </nav>

    <ReferenceDrawer />
    <SettingsModal v-if="showSettings" @close="showSettings = false" />

    <div
      v-if="appState.lastToast"
      class="toast"
      :class="appState.lastToast.kind"
      role="status"
      aria-live="polite"
      data-testid="app-toast"
    >
      {{ appState.lastToast.message }}
    </div>
  </div>
</template>
