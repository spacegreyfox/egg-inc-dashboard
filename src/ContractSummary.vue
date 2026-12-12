<script setup lang="ts">
import { computed } from 'vue';
import type { Contract } from '../shared/types.ts';
import {
  milestoneEstimate,
  contractPace,
  lastContractCheck,
  type EstimateContext,
} from './contract-progress.ts';
import { age, full, percentage, completionTime, estimateCountdown } from './format.ts';
import { contractArt, deliveredLabel } from './dashboard-view.ts';
import PaceLabel from './PaceLabel.vue';
const props = defineProps<{ contract: Contract; context: EstimateContext }>();
defineEmits<{ select: [run: string] }>();
const estimate = computed(() => milestoneEstimate(props.contract, props.context));
const pace = computed(() => contractPace(props.contract, props.context));
const progress = computed(() =>
  percentage(props.contract.metrics.delivered?.value, props.contract.metrics.goal?.value),
);
const detail = computed(() => {
  const c = props.contract,
    e = estimate.value;
  return [
    c.grade,
    c.coop || 'Solo / awaiting co-op',
    full(c.metrics.delivered?.value) + ' / ' + full(c.metrics.goal?.value) + ' eggs reported',
    e.estimatedAt ? 'ETA ' + completionTime(e.estimatedAt, props.context.now) : null,
    e.staleReason || e.message,
    c.endsAt ? 'Deadline ' + completionTime(c.endsAt, props.context.now) : 'Deadline unavailable',
    'Last check ' + age(lastContractCheck(c, props.context), props.context.now),
  ]
    .filter(Boolean)
    .join(' · ');
});
</script>
<template>
  <button
    type="button"
    class="contract-row"
    :aria-label="
      'View ' + contract.name + '. Delivered ' + deliveredLabel(progress) + '. ' + pace.label + '. ' + detail
    "
    @click="$emit('select', contract.segment)"
  >
    <span class="row-name"><img :src="contractArt(contract.id)" alt="" />{{ contract.name }}</span>
    <span class="row-delivery"
      >{{ deliveredLabel(progress)
      }}<span v-if="progress != null" class="progress-track"
        ><span :style="{ width: progress + '%' }"></span></span
    ></span>
    <span class="row-eta" :class="{ subdued: !estimate.live }">
      <template v-if="estimate.live"
        ><span class="mobile-label">Next goal in </span
        >{{ estimateCountdown(estimate.estimatedAt!, context.now)
        }}<small v-if="estimate.afterDeadline">After deadline</small></template
      >
      <template v-else-if="estimate.state === 'estimate'"
        >Last ETA · {{ completionTime(estimate.estimatedAt!, context.now)
        }}<small>{{ estimate.staleReason }}</small></template
      >
      <template v-else>{{ estimate.state === 'complete' ? 'Complete' : estimate.message }}</template>
    </span>
    <PaceLabel :pace="pace" compact />
    <img class="row-arrow" src="/icons/chevron-right.svg" alt="" />
    <span class="row-hint" aria-hidden="true">{{ detail }}</span>
  </button>
</template>
