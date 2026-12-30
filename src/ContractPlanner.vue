<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Contract, Farm } from '../shared/types.ts';
import type { EstimateContext } from './contract-progress.ts';
import { inputs, simulate, recommend, catalog, availability, type Boost, type Model } from './planner.ts';
import { short, full, duration, completionTime } from './format.ts';

const props = defineProps<{
  contract: Contract;
  farm?: Farm;
  context: EstimateContext;
  draft: { items: string[]; delay: number };
}>();
const expanded = ref(false);

const data = computed(() => inputs(props.contract, props.farm, props.context));
const model = computed<Model | undefined>(() => {
  const d = data.value;
  return d.base ? { ...d.base, player: d.stale ? undefined : d.player } : undefined;
});
const forecasts = computed(() => {
  const m = model.value;
  if (!m) return [];
  const list = [{ name: m.player ? 'Conservative' : 'Reported rate only', ...simulate(m) }];
  if (m.partners.some((p) => p.slope)) list.push({ name: 'Expected', ...simulate(m, true) });
  return list;
});
const fixed = computed(() =>
  model.value?.partners
    .filter((p) => !p.slope)
    .map((p) => p.name)
    .join(', '),
);
const advice = computed(() => {
  const m = model.value;
  return expanded.value && m?.player && !data.value.stale
    ? recommend(m, Math.max(0, (props.context.now - m.at) / 1000))
    : null;
});
const items = computed(() =>
  props.draft.items.map((id) => catalog.find((b) => b[0] === id)).filter((b): b is Boost => !!b),
);
const custom = computed(() => {
  const m = model.value;
  if (!m?.player || !items.value.length) return;
  const delay =
    Math.max(0, (props.context.now - m.at) / 1000) + Math.max(0, Number(props.draft.delay) || 0) * 60;
  const a = availability(m, items.value, delay);
  return {
    ...a,
    delay,
    result: simulate(m, false, items.value, delay),
    expected: simulate(m, true, items.value, delay),
  };
});
function names(b: Boost[]) {
  return b.map((x) => x[1]).join(' + ');
}
function when(s: number) {
  return completionTime(model.value!.at + s * 1000, props.context.now);
}
function outcome(r: ReturnType<typeof simulate>) {
  return r.finish == null
    ? short(-r.margin) + ' eggs short'
    : duration(model.value!.seconds - r.finish) + ' early';
}
</script>
<template>
  <div class="insights">
    <details class="panel production-details">
      <summary>Advanced forecasts <span class="quiet">Delivery at deadline</span></summary>
      <p v-if="data.error" class="quiet">{{ data.error }}</p>
      <template v-if="model">
        <div class="scenario-grid">
          <article v-for="r of forecasts" :key="r.name">
            <span>{{ r.name }}</span>
            <strong :class="r.finish == null ? 'caution' : 'good'">{{ outcome(r) }}</strong>
            <div>{{ r.finish == null ? 'Goal missed at deadline' : when(r.finish) }}</div>
            <small tabindex="0" :title="full(r.total) + ' eggs'"
              >{{ short(r.total) }} projected · {{ r.margin >= 0 ? '+' : ''
              }}{{ short(r.margin) }} eggs</small
            >
          </article>
        </div>
        <p class="quiet">
          Estimated from {{ when(0) }}.
          {{
            data.stale
              ? 'Refresh the game backup for growth estimates.'
              : data.issue ||
                'Assumes offline hatchery growth. Your production stops at silo expiry unless you check in.'
          }}
        </p>
        <p v-if="model.player" class="quiet">
          Silos through {{ when(model.player.silo) }} · Conservative holds teammates steady. Expected uses
          recent consistent growth where available.
        </p>
        <p v-if="fixed" class="quiet">
          Fixed rate · {{ fixed }}. Growth needs recent, uninterrupted farm readings and verified limits.
        </p>
      </template>
    </details>
    <details
      class="panel production-details"
      @toggle="expanded = ($event.currentTarget as HTMLDetailsElement).open"
    >
      <summary>Boost planner <span class="quiet">Compare strategies</span></summary>
      <p v-if="data.stale" class="quiet">
        Farm backup is stale. Sync the game to refresh boost timing and inventory.
      </p>
      <p v-if="data.error || data.issue" class="quiet">{{ data.error || data.issue }}</p>
      <template v-if="model?.player && advice">
        <p class="quiet">
          {{ model.player.tokens ?? 'Unknown' }} tokens · {{ model.player.slots ?? 'Unknown' }} slots ·
          {{ model.player.active.length }} active ·
          {{
            model.player.full
              ? 'Habitats full'
              : model.player.shipping
                ? 'Shipping limited'
                : 'Offline growth'
          }}
        </p>
        <h3 v-if="advice.standard.finish != null" class="good">No additional boosts needed at this pace</h3>
        <h3 v-else-if="advice.expected.finish != null" class="caution">
          Wait for now · finishing depends on teammate growth
        </h3>
        <h3 v-else>
          {{ advice.winners.length ? 'Consider boosting' : 'No tested combination reaches the goal' }}
        </h3>
        <p v-if="advice.latest != null" class="quiet">
          Estimated backup start by {{ when(advice.latest) }} · tested to the minute
        </p>
        <p v-if="!advice.winners.length && advice.standard.finish == null" class="quiet">
          No verified backup with the available items, timing and capacity.
        </p>
        <div class="scenario-grid">
          <article v-for="w of advice.winners" :key="w.labels[0]">
            <span class="good">{{ w.labels.join(' · ') }}</span>
            <strong>{{ names(w.items) }}</strong>
            <div>{{ full(w.cost) }} GE · {{ w.tokens }} tokens</div>
            <small>Start {{ when(w.start) }} · {{ outcome(w.result) }} conservative</small>
            <small v-if="forecasts.length > 1"
              >{{ outcome(simulate(model, true, w.items, w.start)) }} expected</small
            >
            <button
              class="button"
              @click="
                draft.items = w.items.map((i) => i[0]);
                draft.delay = Math.max(0, (w.start - (context.now - model.at) / 1000) / 60);
              "
            >
              Try combination
            </button>
          </article>
        </div>
        <p class="quiet">
          Single-item Golden Egg prices. Compares owned boosts started together at the earliest available
          time, including token waits. Estimates assume no further check-ins.
        </p>
        <h3>Custom simulation</h3>
        <div class="boost-form">
          <label
            >Add a boost
            <select
              aria-label="Add a boost"
              :disabled="draft.items.length >= 5"
              @change="
                draft.items.push(($event.target as HTMLSelectElement).value);
                ($event.target as HTMLSelectElement).value = '';
              "
            >
              <option value="" disabled selected>Choose a boost</option>
              <option v-for="b of catalog" :key="b[0]" :value="b[0]">
                {{ b[1] }} · ×{{ b[2] }} · {{ b[3] }}m · {{ model.player.inventory[b[0]] ?? 0 }} owned
              </option>
            </select></label
          >
          <label
            >Start in minutes<input type="number" min="0" step="any" v-model.number="draft.delay"
          /></label>
        </div>
        <div class="chosen">
          <button
            v-for="(b, i) of items"
            :key="i"
            class="button"
            :aria-label="'Remove ' + b[1]"
            @click="draft.items.splice(i, 1)"
          >
            {{ b[1] }} ×
          </button>
        </div>
        <template v-if="custom">
          <p>{{ custom.tokens }} tokens · {{ full(custom.cost) }} GE · {{ when(custom.delay) }}</p>
          <p v-if="custom.missing" class="caution">Hypothetical · inventory insufficient or unknown</p>
          <p v-if="!custom.ready || custom.start > custom.delay" class="caution">
            Tokens or slots unavailable at this time.
            {{
              custom.ready ? 'Earliest start ' + when(custom.start) : 'No verified start within this window.'
            }}
          </p>
          <p v-if="custom.delay >= Math.min(model.seconds, model.player.silo)" class="caution">
            Outside production window.
          </p>
          <p v-else>
            Conservative · {{ outcome(custom.result) }} ·
            {{ short(custom.result.total - advice.standard.total) }} extra eggs
          </p>
          <p v-if="forecasts.length > 1">
            Expected · {{ outcome(custom.expected) }} ·
            {{ short(custom.expected.total - advice.expected.total) }} extra eggs
          </p>
        </template>
        <p class="quiet">
          Simulation only. Items and tokens stay untouched. Powerful Tachyon is excluded because published
          durations disagree.
        </p>
      </template>
    </details>
  </div>
</template>
<style>
.insights,
.boost-form label,
.scenario-grid article {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.insights details[open] > :not(summary) {
  margin-top: 16px;
}
.insights .good {
  color: var(--green);
}
.insights .caution {
  color: var(--amber);
}
.scenario-grid,
.boost-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
  gap: 12px;
}
.scenario-grid article {
  border: 1px solid var(--border);
  background: #101b23;
  border-radius: 12px;
  padding: 16px;
  align-content: start;
  overflow-wrap: anywhere;
}
.scenario-grid strong {
  font-size: 1.18rem;
}
.scenario-grid small,
.boost-form label {
  color: var(--muted);
  font-size: 0.86rem;
}
.boost-form select,
.boost-form input {
  width: 100%;
  min-width: 0;
  padding: 10px;
}
.chosen {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.insights .quiet {
  line-height: 1.55;
  overflow-wrap: anywhere;
}
</style>
