<script setup lang="ts">
import type { ContractPace } from './contract-progress.ts';
defineProps<{ pace: ContractPace; compact?: boolean }>();
const icons = {
  'on-track': 'circle-check',
  complete: 'circle-check',
  'little-margin': 'clock',
  behind: 'alert-triangle',
  expired: 'alert-triangle',
  awaiting: 'clock',
  unknown: 'help',
};
</script>
<template>
  <span class="pace-badge" :class="pace.state">
    <img :src="'/icons/' + icons[pace.state] + '.svg'" alt="" />
    {{ compact && pace.state === 'on-track' ? 'On track' : pace.label }}
  </span>
</template>
