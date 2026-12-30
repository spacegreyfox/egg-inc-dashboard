<script setup lang="ts">
import { ref, computed } from 'vue';
import type { Library, Flight } from '../shared/library.ts';
import { duration, short, full } from './format.ts';
import Breakdown from './Breakdown.vue';
const props = defineProps<{ data: Library['space']; now: number; stale: boolean }>();
const ship = ref(''),
  query = ref(''),
  group = ref('Month'),
  sort = ref<keyof Flight>('start'),
  asc = ref(false),
  virtue = ref(false);
const flights = computed(() => props.data.flights.filter((f) => f.virtue === virtue.value));
const launched = computed(() =>
  flights.value.filter(
    (f) =>
      !f.uncertain &&
      !f.aborted &&
      ['Exploring', 'Returned', 'Analyzing', 'Complete', 'Archived'].some((s) => f.status.endsWith(s)),
  ),
);
const fleet = computed(() =>
  Object.entries(props.data.limits).map(([name, levels]) => {
    const list = launched.value.filter((f) => f.ship === name);
    const level = Math.max(-1, ...list.map((f) => f.level ?? -1));
    const points =
      list.reduce(
        (n, f) =>
          n + (f.mode === 'Extended' ? 18 : f.mode === 'Standard' ? 14 : f.mode === 'Unknown' ? 0 : 10),
        0,
      ) / 10;
    const next = levels.find((v) => v > points);
    return {
      name,
      level,
      n: list.length,
      progress: next && levels.indexOf(next) >= level ? Math.round(10 * (next - points)) / 10 : null,
    };
  }),
);
const selected = computed(() => launched.value.filter((f) => !ship.value || f.ship === ship.value));
const chart = computed(() => {
  const counts = new Map<string, number>();
  for (const f of selected.value) {
    const d = f.start ? new Date(f.start) : null;
    const key =
      group.value === 'Ship'
        ? f.ship
        : group.value === 'Duration'
          ? f.mode
          : group.value === 'Target'
            ? (f.target ?? 'Unspecified')
            : d
              ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
              : 'Undated';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => (group.value === 'Month' ? a[0].localeCompare(b[0]) : b[1] - a[1]));
});
const capacity = computed(() => selected.value.reduce((s, f) => s + (f.capacity ?? 0), 0));
const date = (t?: number) => (t ? new Date(t).toLocaleString() : '—');
const columns = {
  ship: 'Ship',
  start: 'Launch',
  duration: 'Duration',
  level: 'Level',
  target: 'Target',
  capacity: 'Capacity',
  fuel: 'Fuel',
  status: 'Status',
} as const;
const list = computed(() =>
  flights.value
    .filter(
      (f) =>
        (!ship.value || ship.value === f.ship) &&
        [f.ship, f.mode, f.target, f.status, date(f.start), f.fuel]
          .join(' ')
          .toLowerCase()
          .includes(query.value.toLowerCase()),
    )
    .sort((a, b) => {
      const x = a[sort.value],
        y = b[sort.value];
      return x == null
        ? y == null
          ? 0
          : 1
        : y == null
          ? -1
          : (asc.value ? 1 : -1) * String(x).localeCompare(String(y), undefined, { numeric: true });
    }),
);
</script>
<template>
  <div class="lib-heading">
    <h2>Mission Control</h2>
    <label v-if="data.flights.some((f) => f.virtue)"
      ><input v-model="virtue" type="checkbox" /> Virtue flights</label
    >
  </div>
  <div class="lib-columns">
    <article v-for="f in flights.filter((f) => f.active)" :key="f.id" class="lib-card">
      <small>{{ f.mode }} · {{ f.status }}</small>
      <h3>{{ f.ship }}</h3>
      <strong>{{
        f.status !== 'Exploring'
          ? f.status
          : !f.end
            ? 'Return time unavailable'
            : f.end <= now
              ? 'Awaiting return confirmation'
              : stale
                ? 'Last saved estimate'
                : duration((f.end - now) / 1000) + ' remaining'
      }}</strong>
      <p>Estimated return · {{ date(f.end) }}</p>
      <small v-if="f.fuel">{{ f.fuel }}</small
      ><small>Target · {{ f.target || 'Unspecified' }} · Capacity {{ full(f.capacity) }}</small>
    </article>
  </div>
  <p v-if="!flights.some((f) => f.active)" class="quiet">No active missions reported.</p>
  <p v-if="data.fuel && !virtue">{{ data.fuel }}</p>
  <div class="lib-heading">
    <h2>Fleet progression</h2>
    <button @click="ship = ''">All ships</button>
  </div>
  <div class="lib-columns fleet">
    <button
      v-for="s in fleet"
      :key="s.name"
      :aria-pressed="ship === s.name"
      @click="ship = ship === s.name ? '' : s.name"
    >
      <b>{{ s.name }}</b><span>{{ s.n }} recorded · {{ s.level < 0 ? 'Level unknown' : '★ ' + s.level }}</span
      ><small v-if="s.n && s.progress != null">Est. {{ s.progress }} points to next star</small>
    </button>
  </div>
  <p class="quiet">
    Highest recorded level. Estimated star progress uses recorded launch points and may omit earlier flights.
  </p>
  <section class="lib-card">
    <div class="lib-heading">
      <h3>{{ ship || 'All ships' }} · {{ selected.length }} launches</h3>
      <select v-model="group" aria-label="Group launches">
        <option v-for="g in ['Month', 'Ship', 'Duration', 'Target']" :key="g">{{ g }}</option>
      </select>
    </div>
    <p :title="full(capacity)">
      Recorded capacity · {{ selected.some((f) => f.capacity != null) ? short(capacity) : '—' }}
    </p>
    <Breakdown :rows="chart" unit="flights" />
  </section>
  <div class="lib-heading">
    <h2>Mission archive</h2>
    <input type="search" v-model="query" aria-label="Search flights" placeholder="Search flights" />
  </div>
  <p class="quiet">
    Launch dates are derived. Targets and capacity do not confirm loot. Aborted and unverified records are
    excluded from totals.
  </p>
  <div class="table-scroll library-table" tabindex="0">
    <table>
      <thead>
        <tr>
          <th v-for="(label, key) in columns" :key="key">
            <button
              @click="
                asc = sort === key ? !asc : true;
                sort = key;
              "
            >
              {{ label }} {{ sort === key ? (asc ? '↑' : '↓') : '' }}
            </button>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="f in list" :key="f.id">
          <td>{{ f.ship }}</td>
          <td>{{ date(f.start) }}</td>
          <td>{{ f.mode }} · {{ duration(f.duration) }}</td>
          <td>{{ f.level ?? '—' }}</td>
          <td>{{ f.target ?? '—' }}</td>
          <td>{{ full(f.capacity) }}</td>
          <td>{{ f.fuel || '—' }}</td>
          <td>{{ f.status }}{{ f.uncertain ? ' · Unverified' : '' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
