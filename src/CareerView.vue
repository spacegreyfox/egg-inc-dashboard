<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue';
import { rates, type Library, type Run, type RunChart } from '../shared/library.ts';
import { full, short } from './format.ts';
import Breakdown from './Breakdown.vue';
import HistoryChart from './HistoryChart.vue';
const props = defineProps<{ data: Library['career'] }>();
const query = ref(''),
  metric = ref('Contribution'),
  selection = ref<string[]>([]),
  panel = ref<HTMLElement>(),
  error = ref('');
const runs = computed(() => props.data.runs),
  stats = computed(() => rates(runs.value));
const chosen = computed(() => selection.value.flatMap((id) => runs.value.filter((r) => r.id === id)));
const charts = ref<Record<string, RunChart>>({});
watch(chosen, async (items, _, cleanup) => {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  error.value = '';
  try {
    const results = await Promise.all(
      items
        .filter((r) => r.tracked)
        .map(async (r) => {
          const res = await fetch('/api/runs/' + r.id, { signal: controller.signal });
          if (!res.ok) throw Error();
          return [r.id, await res.json()];
        }),
    );
    if (!controller.signal.aborted) charts.value = Object.fromEntries(results);
  } catch {
    if (!controller.signal.aborted) error.value = 'Could not load local charts.';
  }
});
const percent = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + '%' : '—');
const date = (r: Run) => (r.accepted ? new Date(r.accepted).toLocaleDateString() : 'Undated');
const result = (r: Run) =>
  r.cancelled ? 'Cancelled' : r.won == null ? 'Unknown' : r.won ? 'Completed' : 'Incomplete';
const goals = (r: Run) => (r.goals ?? '—') + ' / ' + (r.total ?? '?');
const visible = computed(() =>
  runs.value.filter((r) =>
    [r.name, r.grade, result(r), r.replay ? 'replay' : '', date(r)]
      .join(' ')
      .toLowerCase()
      .includes(query.value.toLowerCase()),
  ),
);
const grade = ['—', 'C', 'B', 'A', 'AA', 'AAA'];
const rows = computed<[string, number][]>(() => {
  const list = runs.value.filter((r) => !r.cancelled);
  if (metric.value === 'Monthly completion') {
    const groups = new Map<string, Run[]>();
    for (const r of list)
      if (r.accepted && r.won != null) {
        const d = new Date(r.accepted),
          key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
    return [...groups].map(([key, rs]) => [
      key,
      Math.round((rs.filter((r) => r.won).length * 1000) / rs.length) / 10,
    ]);
  }
  return list.flatMap((r) => {
    const n =
      metric.value === 'Contribution'
        ? r.eggs
        : metric.value === 'Boosts'
          ? r.boosts
          : metric.value === 'Grade'
            ? grade.indexOf(r.grade) || null
            : r.peak;
    return n == null
      ? []
      : [
          [r.name + ' · ' + date(r) + (metric.value === 'Grade' ? ' · ' + r.grade : ''), Number(n)] as [
            string,
            number,
          ],
        ];
  });
});
const awards = computed(() => {
  const list = runs.value.filter((r) => !r.cancelled && r.accepted);
  const awards: { label: string; value: string; ids: string[] }[] = [];
  function best(label: string, key: 'eggs' | 'peak', pool = list) {
    const r = pool.filter((r) => r[key] != null).sort((a, b) => Number(b[key]) - Number(a[key]))[0];
    if (r) awards.push({ label, value: short(r[key]), ids: [r.id] });
  }
  best('Largest contribution', 'eggs');
  best('Peak population', 'peak');
  best(
    'Best without boosts',
    'eggs',
    list.filter((r) => r.boosts === 0),
  );
  const first = list.findLast((r) => r.grade === 'AAA');
  if (first) awards.push({ label: 'First recorded AAA', value: date(first), ids: [first.id] });
  let gain = 0,
    ids: string[] = [];
  const previous = new Map<string, Run>();
  for (const r of [...list].reverse()) {
    const a = previous.get(r.contract);
    if (a && r.replay && r.eggs != null && a.eggs != null && r.eggs - a.eggs > gain) {
      gain = r.eggs - a.eggs;
      ids = [a.id, r.id];
    }
    previous.set(r.contract, r);
  }
  if (gain) awards.push({ label: 'Largest replay gain', value: '+' + short(gain), ids });
  return awards;
});
async function show(ids: string[]) {
  selection.value = ids;
  await nextTick();
  panel.value?.focus();
}
function toggle(id: string) {
  selection.value = selection.value.includes(id)
    ? selection.value.filter((x) => x !== id)
    : [...selection.value.slice(-1), id];
}
</script>
<template>
  <div class="lib-columns">
    <article
      v-for="[label, n, d] in [
        ['Unique contracts completed', stats.completed, stats.contracts],
        ['Successful attempts', stats.wins, stats.attempts],
      ] as const"
      :key="label"
      class="lib-card"
    >
      <h3>{{ label }}</h3>
      <strong>{{ percent(n, d) }}</strong> <span>{{ n }} / {{ d }} confirmed</span
      ><progress :value="n" :max="d || 1" />
    </article>
  </div>
  <p class="quiet">
    {{ runs.length }} archived attempts · {{ stats.replays }} replays · {{ stats.cancelled }} cancelled ·
    {{ stats.unknown }} unknown. Rates exclude cancellations and unverified outcomes. Each contract counts
    once at its best confirmed result.
  </p>
  <template v-if="runs.length">
    <h2>Personal records</h2>
    <div class="lib-columns">
      <button class="award" v-for="a in awards" :key="a.label" @click="show(a.ids)">
        <span>{{ a.label }}</span
        ><strong>{{ a.value }}</strong
        ><small>{{ runs.find((r) => r.id === a.ids.at(-1))?.name }} ↗</small>
      </button>
    </div>
    <section class="lib-card">
      <div class="lib-heading">
        <h3>Performance</h3>
        <select v-model="metric" aria-label="Performance metric">
          <option
            v-for="k in ['Contribution', 'Peak population', 'Boosts', 'Grade', 'Monthly completion']"
            :key="k"
          >
            {{ k }}
          </option>
        </select>
      </div>
      <p class="quiet">
        Newest first · grouped by acceptance date. Contribution is the last uploaded amount. Monthly rates use
        confirmed attempts.
      </p>
      <Breakdown
        :rows="rows"
        :unit="
          metric === 'Monthly completion'
            ? '%'
            : metric === 'Grade'
              ? '/ 5'
              : metric === 'Contribution'
                ? 'eggs'
                : metric === 'Boosts'
                  ? 'boosts'
                  : 'chickens'
        "
      />
    </section>
    <section v-if="chosen.length" tabindex="-1" ref="panel">
      <div class="lib-heading">
        <h2>{{ chosen.length === 2 ? 'Run comparison' : 'Run details' }}</h2>
        <button @click="selection = []">Clear selection</button>
      </div>
      <p v-if="error">{{ error }}</p>
      <div class="lib-columns">
        <article v-for="r in chosen" :key="r.id" class="lib-card">
          <h3>{{ r.name }} · {{ r.grade }}</h3>
          <p>{{ date(r) }} · {{ result(r) }} · {{ goals(r) }} goals</p>
          <p>{{ full(r.eggs) }} eggs · {{ full(r.peak) }} peak population · {{ r.boosts ?? '—' }} boosts</p>
          <p v-if="r.score != null || r.team != null">
            {{ full(r.score) }} CXP · {{ full(r.team) }} teamwork
            {{ r.change != null ? ' · ' + full(r.change) + ' replay change' : '' }}
          </p>
          <p v-else class="quiet">No confirmed evaluation</p>
          <template v-for="k in ['population', 'delivered'] as const" :key="k">
            <template v-if="charts[r.id]?.[k].length"
              ><h4>{{ k === 'population' ? 'Farm population' : 'Team deliveries' }}</h4>
              <HistoryChart
                :points="charts[r.id][k]"
                :metric-key="k"
                :label="r.name"
                :unit="k === 'population' ? 'chickens' : 'eggs'"
            /></template>
          </template>
          <small v-if="!r.tracked">No matching local charts</small>
        </article>
      </div>
    </section>
    <div class="lib-heading">
      <h2>Contract history</h2>
      <input
        v-model="query"
        type="search"
        placeholder="Search contracts or results"
        aria-label="Search contracts"
      />
    </div>
    <p class="quiet">
      Select up to two attempts to compare. A question mark means the original goal count is unavailable.
    </p>
    <div class="table-scroll library-table" tabindex="0">
      <table>
        <thead>
          <tr>
            <th>Compare</th>
            <th>Accepted</th>
            <th>Grade</th>
            <th>Outcome</th>
            <th>Goals</th>
            <th>Contribution</th>
            <th>Peak</th>
            <th>Boosts</th>
            <th>CXP</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in visible" :key="r.id">
            <td>
              <button :aria-pressed="selection.includes(r.id)" @click="toggle(r.id)">
                {{ selection.includes(r.id) ? '✓ ' : '' }}{{ r.name }}
              </button>
            </td>
            <td>{{ date(r) }}</td>
            <td>{{ r.grade }}</td>
            <td>{{ result(r) }} {{ r.replay ? '· Replay' : '' }}</td>
            <td>{{ goals(r) }}</td>
            <td :title="full(r.eggs)">{{ short(r.eggs) }}</td>
            <td :title="full(r.peak)">{{ short(r.peak) }}</td>
            <td>{{ r.boosts ?? '—' }}</td>
            <td>{{ short(r.score) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>
</template>
