<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Contract, Value, Member } from '../shared/types.ts';
import { productionLimit, sortedProduction } from './production.ts';
import { age, full, short } from './format.ts';
const props = defineProps<{ contract: Contract; now: number; open?: boolean }>();
const emit = defineEmits<{ 'update:open': [value: boolean] }>();
function toggled(event: Event) {
  emit('update:open', (event.currentTarget as HTMLDetailsElement).open);
}
const key = ref('laying'),
  direction = ref(-1);
const members = computed(() => sortedProduction(props.contract.members, key.value, direction.value));
function sort(next: string) {
  if (key.value === next) direction.value *= -1;
  else {
    key.value = next;
    direction.value = -1;
  }
}
const hourly = (value: Value | undefined) => (value == null ? null : Number(value) * 3600);
function activity(m: Member) {
  const [a, b] = m.trend?.slice(-2) ?? [];
  if (!a || !b || b.gap || b.time <= a.time) return 'Awaiting consecutive readings';
  const delta = (x: number | null, y: number | null) =>
    x == null || y == null || y < x ? '—' : '+' + short(y - x);
  return delta(a.delivered, b.delivered) + ' eggs · ' + delta(a.population, b.population) + ' chickens';
}
</script>
<template>
  <details id="production-details" class="panel production-details" :open="open" @toggle="toggled">
    <summary>Production details <span class="quiet">Laying versus shipping</span></summary>
    <p class="quiet">
      Current reported farm capacity, without future growth. Delivery rate remains authoritative. Response
      checked {{ age(contract.checkedAt, now) }}.
    </p>
    <p v-if="!members.length" class="quiet">Production details appear when a co-op response is available.</p>
    <div
      v-else
      class="table-scroll"
      tabindex="0"
      role="region"
      aria-label="Production rates table; scroll horizontally for more columns"
    >
      <table>
        <thead>
          <tr>
            <th>Farmer</th>
            <th
              v-for="[metric, label] in [
                ['laying', 'Laying / hour'],
                ['shipping', 'Shipping / hour'],
              ]"
              :key="metric"
              :aria-sort="key === metric ? (direction < 0 ? 'descending' : 'ascending') : 'none'"
            >
              <button @click="sort(metric!)">
                {{ label }} {{ key === metric ? (direction < 0 ? '↓' : '↑') : '↕' }}
              </button>
            </th>
            <th>Limiting factor</th>
            <th>Farm timestamp</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in members" :key="m.id" :class="{ me: m.me }">
            <td>
              <strong>{{ m.name }}</strong
              ><span v-if="m.me" class="you-badge">YOU</span>
            </td>
            <td
              v-for="metric in ['laying', 'shipping']"
              :key="metric"
              :title="
                full(hourly(m.metrics[metric]?.value)) +
                ' eggs/hour · ' +
                (m.metrics[metric]?.source ?? 'unavailable')
              "
            >
              {{ short(hourly(m.metrics[metric]?.value))
              }}<small class="production-source">{{ m.metrics[metric]?.source ?? 'unavailable' }}</small>
            </td>
            <td>{{ productionLimit(m) }}</td>
            <td
              :title="
                m.metrics.laying?.at
                  ? new Date(m.metrics.laying.at).toLocaleString()
                  : m.estimatedAt
                    ? 'Estimated from reported offset'
                    : 'Not reported'
              "
            >
              {{ m.estimatedAt ? 'Est. ' + age(m.estimatedAt, now) : age(m.metrics.laying?.at, now) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <template v-if="members.length">
      <h3 style="margin-top: 20px">Teamwork & activity</h3>
      <p class="quiet">
        Soul Mirror ·
        {{
          contract.mirror
            ? contract.mirror.multiplier <= 1
              ? 'No earnings gain'
              : short(contract.mirror.multiplier) + '× estimated earnings with ' + contract.mirror.name
            : 'Waiting for soul power readings'
        }}. Changes compare the last two distinct readings. A gap does not indicate inactivity.
      </p>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Team bonuses and activity">
        <table>
          <thead>
            <tr>
              <th>Farmer</th>
              <th>Deflector</th>
              <th>Team laying</th>
              <th>Team earnings</th>
              <th>Tokens spent</th>
              <th>Recent change</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in members" :key="m.id">
              <td>{{ m.name }}</td>
              <td>{{ m.artifacts.find((a) => /deflector/i.test(a.name))?.name ?? '—' }}</td>
              <td v-for="key in ['teamLaying', 'teamEarnings']" :key="key">
                {{ m.metrics[key]?.value == null ? '—' : short(m.metrics[key].value) + '%' }}
              </td>
              <td>{{ short(m.metrics.spent?.value) }}</td>
              <td>{{ activity(m) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </details>
</template>
