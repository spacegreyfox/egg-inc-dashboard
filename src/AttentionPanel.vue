<script setup lang="ts">
import type { AttentionItem } from './attention.ts';
import { age } from './format.ts';
const props = defineProps<{ items: AttentionItem[]; now: number }>();
defineEmits<{ navigate: [item: AttentionItem] }>();
const severity = { critical: 'Review soon', warning: 'Review', info: 'Information' };
</script>
<template>
  <ul class="attention-list" id="attention-list" aria-label="Needs attention">
    <li v-for="item in items" :key="item.id">
      <button type="button" @click="$emit('navigate', item)">
        <img
          :src="
            '/icons/' +
            { critical: 'alert-triangle', warning: 'clock', info: 'info-circle' }[item.severity] +
            '.svg'
          "
          alt=""
        />
        <span class="attention-content"
          ><strong>{{ item.title }}</strong
          ><span>{{ item.detail }}</span>
          <small :title="item.at ? new Date(item.at).toLocaleString() : 'Source timestamp unavailable'"
            >{{ severity[item.severity] }} · reading {{ age(item.at, now) }}</small
          ></span
        >
        <span class="text-link">{{ item.action.label }}<img src="/icons/arrow-right.svg" alt="" /></span>
      </button>
    </li>
  </ul>
</template>
