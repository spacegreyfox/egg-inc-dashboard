<script setup lang="ts">
import { computed } from 'vue';
import { short, full } from './format.ts';
const props = defineProps<{ rows: [string, number][]; unit: string }>();
const max = computed(() => Math.max(1, ...props.rows.map((r) => r[1])));
</script>
<template>
  <div class="breakdown" tabindex="0" role="region" aria-label="Chart values">
    <p v-if="!rows.length" class="quiet">No verified data for this view.</p>
    <div v-for="([key, v], i) in rows" :key="i" tabindex="0" :title="full(v) + ' ' + unit">
      <span>{{ key }}</span
      ><progress :value="v" :max="max"></progress><b>{{ short(v) }} {{ unit }}</b>
    </div>
  </div>
</template>
