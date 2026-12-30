<script setup lang="ts">
import { ref, watch } from 'vue';
import type { Library, Section } from '../shared/library.ts';
import CollectionView from './CollectionView.vue';
import SpaceView from './SpaceView.vue';
import CareerView from './CareerView.vue';
import './library.css';
const props = defineProps<{ section: Section; revision?: string; now: number; stale: boolean }>();
const data = ref<Partial<Library>>({}),
  error = ref('');
let visit: number | undefined;
watch(
  () => [props.section, props.revision],
  async (_, old, cleanup) => {
    const controller = new AbortController();
    cleanup(() => controller.abort());
    if (old?.[0] !== props.section || !props.revision) {
      data.value = {};
      visit = undefined;
    }
    error.value = '';
    try {
      const response = await fetch('/api/library/' + props.section, { signal: controller.signal });
      if (!response.ok) throw Error();
      const payload = await response.json();
      if (controller.signal.aborted) return;
      if (props.section === 'collection') {
        visit ??= payload.visited;
        payload.visited = visit;
        void fetch('/api/visited', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: props.revision }),
        }).catch(() => {});
      }
      data.value = { [props.section]: payload };
    } catch {
      if (!controller.signal.aborted) error.value = 'Archive unavailable. Reopen this tab to retry.';
    }
  },
  { immediate: true },
);
</script>
<template>
  <div class="library">
    <p v-if="error" role="alert">{{ error }}</p>
    <CollectionView v-if="data.collection" :data="data.collection" />
    <SpaceView v-else-if="data.space" :data="data.space" :now="now" :stale="stale" />
    <CareerView v-else-if="data.career" :data="data.career" />
    <p v-else-if="!error" class="quiet">Reading saved records…</p>
  </div>
</template>
