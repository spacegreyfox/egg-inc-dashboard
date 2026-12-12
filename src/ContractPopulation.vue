<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { Contract, Farm, HistoryPoint, HistoryResult } from '../shared/types.ts';
import HistoryChart from './HistoryChart.vue';
import { populationLines, populationTracks } from './contract-population.ts';
import { full, short, age } from './format.ts';
import { habitatStatus, populationRanges } from './chart-data.ts';
import { productionTracks, productionLines, productionShares } from './contract-production.ts';
import type { EstimateContext } from './contract-progress.ts';

const props = defineProps<{ contract: Contract; farm?: Farm; context: EstimateContext }>();
const emit = defineEmits<{ history: [entity: string, metric: 'population' | 'rate'] }>();
const metric = ref<'population' | 'rate'>('population');
const hours = ref('1'),
  partnerId = ref(''),
  loading = ref(false),
  error = ref('');
const histories = ref<Record<string, HistoryPoint[]>>({});
const end = ref(Date.now());
const start = computed(() => end.value - Number(hours.value) * 3600000);
const partners = computed(() =>
  props.contract.members.filter((m) => !m.me).sort((a, b) => a.name.localeCompare(b.name)),
);
watch(
  () => props.contract.segment,
  () => {
    histories.value = {};
    partnerId.value = '';
    metric.value = 'population';
    hours.value = '1';
  },
);
watch(
  partners,
  (members) => {
    if (!members.some((m) => m.id === partnerId.value)) partnerId.value = members[0]?.id ?? '';
  },
  { immediate: true },
);
const tracks = computed(() =>
  metric.value === 'population'
    ? populationTracks(props.contract, props.farm, partnerId.value)
    : productionTracks(props.contract, partnerId.value),
);
const currentHistories = computed(() =>
  Object.fromEntries(
    Object.entries(histories.value)
      .filter(([key]) => key.startsWith(metric.value + ':'))
      .map(([key, value]) => [key.slice(metric.value.length + 1), value]),
  ),
);
const shares = computed(() => productionShares(props.contract, props.context));
const lines = computed(() =>
  (metric.value === 'population' ? populationLines : productionLines)(
    tracks.value,
    currentHistories.value,
    start.value,
    end.value,
  ),
);
const occupancy = computed(() =>
  Object.fromEntries(
    tracks.value.map((track) => [track.entity, habitatStatus(track.metric?.value, track.capacity?.value)]),
  ),
);
const hasPoints = computed(() => lines.value.some((line) => line.points.some((p) => p.value != null)));
const needsMore = computed(() =>
  lines.value.some((line) => line.points.filter((p) => p.value != null).length < 2),
);
const checkTime = computed(() =>
  lines.value.some((line) => line.points.some((p) => p.timeBasis === 'checked')),
);
let request = 0,
  controller: AbortController | undefined;
async function load() {
  const current = ++request,
    key = metric.value;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  loading.value = true;
  error.value = '';
  end.value = Date.now();
  const selected = [
    ...new Set(
      tracks.value.flatMap((track) => [track.entity, ...(track.backup ? [track.backup.entity] : [])]),
    ),
  ];
  const results = await Promise.allSettled(
    selected.map(async (entity) => {
      const query = new URLSearchParams({ entity, key, from: String(start.value), to: String(end.value) });
      const response = await fetch('/api/history?' + query, { signal });
      if (!response.ok) throw new Error('Comparison history could not be loaded.');
      const data: HistoryResult = await response.json();
      return { entity, points: data.points };
    }),
  );
  if (current !== request) return;
  const updated = { ...histories.value };
  for (const result of results) {
    if (result.status === 'fulfilled') updated[key + ':' + result.value.entity] = result.value.points;
    else if (!signal.aborted)
      error.value = 'Some history is unavailable. The latest reported values remain visible.';
  }
  histories.value = updated;
  loading.value = false;
}
watch([() => props.contract, () => props.farm, partnerId, hours, metric], () => void load(), {
  immediate: true,
});
onBeforeUnmount(() => {
  request++;
  controller?.abort();
});
function timestamp(track: (typeof tracks.value)[number]) {
  const at = track.metric?.at ?? track.checkedAt;
  return at
    ? `${track.metric?.at ? 'Farm timestamp' : 'Co-op checked'} · ${new Date(at).toLocaleString()}`
    : 'Timestamp unavailable';
}
</script>

<template>
  <section class="panel contract-population" :aria-busy="loading">
    <div class="panel-heading">
      <div>
        <h2>{{ metric === 'population' ? 'Population' : 'Egg delivery rate' }}</h2>
      </div>
      <div class="population-controls">
        <label
          >Chart metric<select v-model="metric">
            <option value="population">Population</option>
            <option value="rate">Egg delivery rate</option>
          </select></label
        >
        <label v-if="partners.length > 1"
          >Compare with<select v-model="partnerId">
            <option v-for="member in partners" :key="member.id" :value="member.id">{{ member.name }}</option>
          </select></label
        >
        <label
          >Time range<select v-model="hours">
            <option v-for="[value, label] in populationRanges" :key="value" :value="value">
              {{ label }}
            </option>
          </select></label
        >
      </div>
    </div>
    <p v-if="error" class="population-warning" role="status">{{ error }}</p>
    <HistoryChart
      v-if="hasPoints"
      :key="metric"
      :series="lines"
      :label="metric === 'population' ? 'Contract population' : 'Co-op egg delivery rate'"
      :unit="metric === 'population' ? 'chickens' : 'eggs/hour'"
      :metric-key="metric"
    />
    <div v-else class="chart-empty">
      {{
        loading
          ? 'Loading comparison history…'
          : 'No ' + (metric === 'population' ? 'population' : 'delivery rate') + ' readings in this range.'
      }}<span
        >Choose a longer range for older uploads. New readings appear after the game syncs and the collector
        checks this contract.</span
      >
    </div>
    <div v-if="metric === 'population' && tracks.length" class="population-readings">
      <div v-for="track in tracks" :key="track.entity">
        <div class="population-farmer">
          <span
            class="population-marker"
            :class="track.pointStyle"
            :style="{ background: track.color }"
          ></span
          >{{ track.label
          }}<span v-if="occupancy[track.entity]?.isFull" class="hab-full-badge">✓ Habs full</span>
        </div>
        <strong
          tabindex="0"
          :title="`${full(track.metric?.value)} chickens · reported`"
          :aria-label="`${track.label}: ${full(track.metric?.value)} chickens, reported`"
          >{{ short(track.metric?.value) }} <small>chickens</small></strong
        >
        <div
          class="population-capacity"
          tabindex="0"
          :title="`${full(track.capacity?.value)} chickens · ${track.capacity?.source ?? 'unavailable'}`"
          :aria-label="`Habitat capacity: ${full(track.capacity?.value)} chickens`"
        >
          <span>Hab capacity</span><strong>{{ short(track.capacity?.value) }} <small>chickens</small></strong>
        </div>
        <div class="hab-occupancy" :class="{ full: occupancy[track.entity]?.isFull }">
          <div
            class="progress-track"
            role="progressbar"
            :aria-label="`${track.label} habitat occupancy`"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="occupancy[track.entity]?.percent"
            :aria-valuetext="
              occupancy[track.entity]?.isFull
                ? 'Habs full'
                : (occupancy[track.entity]?.label ?? 'Occupancy unavailable')
            "
          >
            <span
              :style="{
                width: (occupancy[track.entity]?.percent ?? 0) + '%',
                background: occupancy[track.entity]?.isFull ? 'var(--green)' : track.color,
              }"
            ></span>
          </div>
          <div class="split">
            <span>{{
              occupancy[track.entity] ? occupancy[track.entity]!.label + ' occupied' : 'Occupancy unavailable'
            }}</span
            ><span>{{
              occupancy[track.entity]
                ? short(occupancy[track.entity]!.available) + ' spaces left'
                : 'Space remaining unavailable'
            }}</span>
          </div>
        </div>
        <span class="quiet">{{ timestamp(track) }}</span>
        <button class="text-link" @click="emit('history', track.entity, metric)">
          View saved readings →
        </button>
      </div>
    </div>
    <div v-if="metric === 'rate'" class="production-shares">
      <div class="panel-heading">
        <h3>Last reported team production</h3>
        <span
          :title="
            contract.checkedAt ? new Date(contract.checkedAt).toLocaleString() : 'Timestamp unavailable'
          "
          >Co-op checked {{ age(contract.checkedAt, context.now) }}</span
        >
      </div>
      <p v-if="shares.staleReason" class="population-warning">
        {{ shares.staleReason }} · showing the last reported shares.
      </p>
      <p v-if="shares.reason" class="quiet">{{ shares.reason }}</p>
      <p v-if="shares.total != null" class="share-total" :title="full(shares.total) + ' eggs/hour'">
        {{ short(shares.total) }} <small>eggs/hour reported for the team</small>
      </p>
      <ul class="production-share-list">
        <li v-for="member in shares.rows" :key="member.id" :class="{ me: member.me }">
          <div class="split">
            <span>{{ member.name }} <span v-if="member.me" class="you-badge">YOU</span></span
            ><strong :title="full(member.hourlyRate) + ' eggs/hour, reported'"
              >{{ short(member.hourlyRate) }} <small>eggs/hour</small></strong
            >
          </div>
          <div class="share-bar">
            <span v-if="member.share != null" :style="{ width: member.share + '%' }"></span>
          </div>
          <span
            class="share-label"
            :title="
              member.share == null ? 'Unavailable' : full(member.share) + '% of reported team delivery rate'
            "
            >{{
              member.share == null ? 'Share unavailable' : member.share.toFixed(1) + '% of reported team rate'
            }}</span
          ><span v-if="tracks.some((track) => track.entity.endsWith(':' + member.id))" class="share-history"
            ><button class="text-link" @click="emit('history', `member:${contract.id}:${member.id}`, 'rate')">
              View saved rates →
            </button></span
          >
        </li>
      </ul>
    </div>
    <details class="chart-notes">
      <summary>About this chart</summary>
      <p class="panel-note">
        Blue circles show your farm; red triangles show your partner. Only this contract run is shown.
        <template v-if="metric === 'population'"
          >Your earlier saved-backup readings are included when available. “Habs full” means reported
          population has reached the known capacity. Population is reported, without projected
          growth.</template
        ><template v-else
          >Delivery rates are the reported eggs/second converted to eggs/hour, not laying capacity or forecast
          growth. Shares use all members in the last co-op response; member farm timestamps may differ. They
          do not estimate delivered eggs.</template
        >
        <template v-if="checkTime"
          >Some farm timestamps are unavailable, so those readings use the co-op check time.</template
        >
        <template v-if="needsMore"
          >Lines appear after a second reading; earlier history cannot be reconstructed.</template
        >
        <template v-if="!partners.length">Partner data appears after joining a co-op.</template> Dashed lines
        mark collection gaps.
      </p>
    </details>
  </section>
</template>
