<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue';
import type { Contract, Dashboard, Farm, HistoryResult } from '../shared/types.ts';
import MetricCard from './MetricCard.vue';
import HistoryChart from './HistoryChart.vue';
import HabitatChart from './HabitatChart.vue';
import ContractPopulation from './ContractPopulation.vue';
import ContractGoals from './ContractGoals.vue';
import ContractSummary from './ContractSummary.vue';
import MilestoneEta from './MilestoneEta.vue';
import ContractPace from './ContractPace.vue';
import ContractPlanner from './ContractPlanner.vue';
import LibraryPage from './LibraryPage.vue';
import ArchivePanel from './ArchivePanel.vue';
import ProductionDetails from './ProductionDetails.vue';
import {
  lastContractCheck,
  orderedContracts,
  selectedContractRun,
  milestoneEstimate,
  contractPace,
} from './contract-progress.ts';
import AttentionPanel from './AttentionPanel.vue';
import { attentionItems, type AttentionItem } from './attention.ts';
import { habitatStatus, populationRanges } from './chart-data.ts';
import { short, full, age, duration } from './format.ts';
import { changeAcross, statGroups, contractArt } from './dashboard-view.ts';

const page = ref('overview');
const pages = {
  overview: 'Overview',
  home: 'Home farm',
  contracts: 'Contracts',
  collection:'Collection', space:'Space', career:'Career',
  stats: 'Stats',
  history: 'History',
  settings: 'Settings',
};
const attentionOpen = ref(false);
const farmGroups = [
  { title: 'Production', keys: ['laying', 'shipping', 'ihr', 'ihrAway'] },
  { title: 'Earnings', keys: ['eggValue', 'cash', 'earningsBonus'] },
  { title: 'Farm totals', keys: ['eggsLaid', 'eggsShipped', 'silos'] },
];
const state = ref<Dashboard | null>(null),
  error = ref(''),
  connected = ref(true),
  busy = ref(false),
  loading = ref(true),
  eid = ref('');
const now = ref(Date.now()),
  interval = ref(60),
  replace = ref(false),
  deleteConfirmed = ref(false);
const snap = computed(() => state.value?.snapshot),
  status = computed(() => state.value?.status),
  home = computed(() => snap.value?.home),
  contracts = computed(() => orderedContracts(snap.value?.contracts ?? []));
const occupancy = computed(() =>
  habitatStatus(home.value?.metrics.population?.value, home.value?.metrics.capacity?.value),
);
const drafts = ref<Record<string,{items:string[],delay:number}>>({});
const productionOpen = ref(false);
const attention = computed(() => attentionItems(state.value, connected.value, now.value));
const selectedContract = ref(''),
  sortKey = ref('contribution'),
  sortDirection = ref(-1);
const contract = computed(() => contracts.value.find((c) => c.segment === selectedContract.value));
watch(
  contracts,
  (value) => {
    for(const key of Object.keys(drafts.value)) if(!value.some(c=>c.segment===key)) delete drafts.value[key];
    for(const c of value) drafts.value[c.segment]??={items:[],delay:0};
    selectedContract.value = selectedContractRun(value, selectedContract.value);
  },
  { immediate: true },
);
const estimateContext = computed(() => ({
  now: now.value,
  interval: status.value?.interval ?? 60,
  paused: status.value?.paused ?? false,
  connected: connected.value,
  collectionError: !!status.value?.error,
  lastSuccess: status.value?.lastSuccess ?? null,
}));
const nextEstimate = computed(() =>
  contract.value ? milestoneEstimate(contract.value, estimateContext.value) : null,
);
const pace = computed(() => (contract.value ? contractPace(contract.value, estimateContext.value) : null));
const finalEstimate = computed(() =>
  contract.value ? milestoneEstimate(contract.value, estimateContext.value, 'final') : null,
);
watch(selectedContract, () => {
  sortKey.value = 'contribution';
  sortDirection.value = -1;
  productionOpen.value = false;
});
function selectContract(run: string) {
  selectedContract.value = run;
  page.value = 'contracts';
}
async function openAttention(item: AttentionItem) {
  if (item.action.run && !contracts.value.some((c) => c.segment === item.action.run)) return;
  if (item.action.run) selectContract(item.action.run);
  else page.value = item.action.page;
  await nextTick();
  if (item.action.section === 'production') {
    productionOpen.value = true;
    await nextTick();
  }
  const target = document.getElementById(
    item.action.section === 'production'
      ? 'production-details'
      : item.action.page === 'contracts'
        ? 'contract-details'
        : 'page-title',
  );
  (target?.querySelector('summary') ?? target)?.focus();
  target?.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function showComparisonHistory(entityId: string, key: 'population' | 'rate') {
  entity.value = entityId;
  metricKey.value = key;
  page.value = 'history';
}
const members = computed(() =>
  [...(contract.value?.members ?? [])].sort(
    (a, b) =>
      sortDirection.value *
      ((Number(a.metrics[sortKey.value]?.value) || 0) - (Number(b.metrics[sortKey.value]?.value) || 0)),
  ),
);
const history = ref<HistoryResult>({ series: [], points: [] }),
  entity = ref('home'),
  metricKey = ref('population'),
  range = ref('24'),
  from = ref(''),
  to = ref(''),
  historyError = ref(''),
  historyBusy = ref(false);
const overviewRange = ref('1');
const overviewPoints = computed(() => history.value.points.filter((p) => p.segment === home.value?.segment));
const series = computed(() => history.value.series.filter((s) => s.entity === entity.value));
const entities = computed(() => [...new Set(history.value.series.map((s) => s.entity))]);
const chosen = computed(() => series.value.find((s) => s.key === metricKey.value));
const delta = computed(() => changeAcross(history.value.points));
const growth = computed(() => changeAcross(overviewPoints.value));
const growthPeriod = computed(() => {
  const span = (overviewPoints.value.at(-1)?.time ?? 0) - (overviewPoints.value[0]?.time ?? 0);
  if (span < Number(overviewRange.value) * 3600000 * 0.9) return 'over ' + duration(span / 1000);
  return overviewRange.value === '1'
    ? 'this hour'
    : 'in the ' + populationRanges.find(([v]) => v === overviewRange.value)?.[1].toLowerCase();
});
const title = computed(() => pages[page.value as keyof typeof pages]);
const recentPoints = computed(() => history.value.points.slice(-12).reverse());
const estimatedPopulation = computed(() => {
  const f = home.value?.forecast;
  if (!f || now.value > f.until || status.value?.paused || !connected.value) return null;
  return Math.min(f.capacity, f.population + Math.max(0, (now.value - f.at) / 1000) * f.rate);
});
async function api(path: string, options: RequestInit = {}) {
  const r = await fetch('/api/' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error ?? 'Request failed.');
  return result;
}
async function act(path: string, options: RequestInit = {}) {
  busy.value = true;
  error.value = '';
  try {
    state.value = await api(path, options);
    connected.value = true;
    interval.value = state.value!.status.interval;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'The local server is unavailable.';
  } finally {
    busy.value = false;
  }
}
async function saveAccount() {
  await act('account', {
    method: 'POST',
    body: JSON.stringify({ eid: eid.value, interval: interval.value, replace: replace.value }),
  });
  if (!error.value) {
    eid.value = '';
    replace.value = false;
    page.value = 'overview';
  }
}
async function saveInterval() {
  await act('account', { method: 'POST', body: JSON.stringify({ interval: Number(interval.value) }) });
}
async function togglePause() {
  await act('account', { method: 'POST', body: JSON.stringify({ paused: !status.value?.paused }) });
}
async function deleteData() {
  if (!deleteConfirmed.value) return;
  await act('account', { method: 'DELETE' });
  deleteConfirmed.value = false;
  page.value = 'overview';
  history.value = { series: [], points: [] };
}
function sort(key: string) {
  if (sortKey.value === key) sortDirection.value *= -1;
  else {
    sortKey.value = key;
    sortDirection.value = -1;
  }
}
function bounds() {
  if (range.value === 'custom')
    return { start: new Date(from.value).getTime(), end: new Date(to.value).getTime() };
  return { start: now.value - Number(range.value) * 3600_000, end: now.value };
}
const exportUrl = computed(() => {
  const b = bounds();
  return (
    '/api/history.csv?' +
    new URLSearchParams({
      entity: entity.value,
      key: metricKey.value,
      from: String(b.start),
      to: String(b.end),
    })
  );
});
let historyRequest = 0,
  historyKey = '';
watch(page, async () => {
  attentionOpen.value = false;
  await nextTick();
  document.getElementById('page-title')?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
watch(attention, (items) => {
  if (!items.length) attentionOpen.value = false;
});
async function loadHistory() {
  const n = ++historyRequest;
  const overview = page.value === 'overview';
  const key = JSON.stringify(
    overview
      ? ['home', 'population', overviewRange.value, home.value?.segment]
      : [entity.value, metricKey.value, range.value, from.value, to.value],
  );
  if (key !== historyKey) {
    historyKey = key;
    history.value = { ...history.value, points: [] };
  }
  const b = overview
    ? { start: now.value - Number(overviewRange.value) * 3600000, end: now.value }
    : bounds();
  if (!Number.isFinite(b.start) || !Number.isFinite(b.end) || b.start > b.end) {
    historyBusy.value = false;
    historyError.value = 'Choose a valid start and end date.';
    return;
  }
  historyBusy.value = true;
  historyError.value = '';
  try {
    const data = await api(
      'history?' +
        new URLSearchParams({
          entity: overview ? 'home' : entity.value,
          key: overview ? 'population' : metricKey.value,
          from: String(b.start),
          to: String(b.end),
        }),
    );
    if (n === historyRequest) history.value = data;
  } catch (e) {
    if (n === historyRequest) historyError.value = e instanceof Error ? e.message : 'History is unavailable.';
  } finally {
    if (n === historyRequest) historyBusy.value = false;
  }
}
function entityName(id: string) {
  return id === 'home'
    ? 'Home farm'
    : id === 'account'
      ? 'Account totals'
      : id.startsWith('member:')
        ? 'Member · ' +
          (snap.value?.contracts.flatMap((c) => c.members).find((m) => id.endsWith(':' + m.id))?.name ??
            id.split(':').at(-1))
        : id.startsWith('contract:')
          ? 'Contract · ' + (contracts.value.find((c) => id === `contract:${c.id}`)?.name ?? id.slice(9))
          : (snap.value?.farms.find((f) => f.id === id)?.name ?? id);
}
function remaining(c: Contract) {
  return c.endsAt ? duration((c.endsAt - now.value) / 1000) : 'Not reported';
}
function date(at: number | null | undefined) {
  return at ? new Date(at).toLocaleString() : 'Not reported';
}
function farmMetrics(f: Farm | undefined) {
  return f
    ? [
        'population',
        'capacity',
        'eggValue',
        'laying',
        'shipping',
        'ihr',
        'ihrAway',
        'cash',
        'earningsBonus',
        'eggsLaid',
        'eggsShipped',
        'silos',
      ].map((k) => f.metrics[k])
    : [];
}
const refreshHint = computed(() =>
  status.value?.paused
    ? 'Collection paused'
    : !connected.value
      ? 'Disconnected'
      : status.value?.collecting
        ? 'Checking game'
        : status.value?.nextPoll && now.value < status.value.nextPoll
          ? 'Next check in ' + duration((status.value.nextPoll - now.value) / 1000)
          : 'Refresh now',
);
watch([entity, metricKey, range], () => {
  if (page.value === 'history') void loadHistory();
});
watch(overviewRange, () => {
  if (page.value === 'overview') void loadHistory();
});
watch(series, () => {
  if (page.value === 'history' && series.value.length && !chosen.value)
    metricKey.value = series.value[0]!.key;
});
watch(page, () => {
  void nextTick(()=>document.querySelector('nav [aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest'}));
  if (['overview', 'history'].includes(page.value)) void loadHistory();
});
let events: EventSource | undefined, tick: ReturnType<typeof setInterval> | undefined;
onMounted(async () => {
  const localDate = (ms: number) => {
    const d = new Date(ms);
    return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  from.value = localDate(Date.now() - 86400_000);
  to.value = localDate(Date.now());
  try {
    state.value = await api('dashboard');
    interval.value = state.value!.status.interval;
    await loadHistory();
  } catch {
    connected.value = false;
    error.value = 'The local server is unavailable. Keep the dashboard launcher running.';
  } finally {
    loading.value = false;
  }
  events = new EventSource('/api/events');
  events.addEventListener('update', (event) => {
    const previous = snap.value?.at;
    state.value = JSON.parse((event as MessageEvent).data);
    connected.value = true;
    if (previous !== snap.value?.at && ['overview', 'history'].includes(page.value)) void loadHistory();
  });
  events.onerror = () => (connected.value = false);
  events.onopen = () => (connected.value = true);
  tick = setInterval(() => (now.value = Date.now()), 1000);
});
onBeforeUnmount(() => {
  events?.close();
  clearInterval(tick);
});
</script>

<template>
  <div class="shell">
    <header class="masthead">
      <div class="nav-shell">
        <button class="brand" @click="page = 'overview'" aria-label="Farm Observatory overview">
          <img src="/icons/circle-dot.svg" alt="" /><b>Farm</b> Observatory
        </button>
        <nav v-if="status?.configured" aria-label="Main navigation">
          <button
            v-for="key in ['overview', 'home', 'contracts', 'collection','space','career','stats', 'history'] as const"
            :key="key"
            :aria-current="page === key ? 'page' : undefined"
            @click="page = key"
          >
            {{ pages[key] }}
          </button>
        </nav>
        <button
          v-if="status?.configured"
          class="settings-link"
          aria-label="Settings"
          :aria-current="page === 'settings' ? 'page' : undefined"
          @click="page = 'settings'"
        >
          <img src="/icons/settings.svg" alt="" />
        </button>
      </div>
    </header>
    <main class="content">
      <div class="page-heading">
        <h1 id="page-title" tabindex="-1">{{ status?.configured ? title : 'Farm Observatory' }}</h1>
        <span v-if="status?.demo" class="demo-badge" title="Synthetic demo data stored separately"
          >Sample data</span
        >
        <div v-if="status?.configured" class="heading-actions">
          <button
            class="refresh"
            aria-label="Refresh now"
            :title="refreshHint"
            :disabled="
              busy ||
              !connected ||
              status.collecting ||
              status.paused ||
              (!!status.nextPoll && now < status.nextPoll)
            "
            @click="act('refresh', { method: 'POST' })"
          >
            <img src="/icons/refresh.svg" alt="" />
          </button>
          <span class="check-info" tabindex="0"
            >{{
              status.collecting
                ? 'Checking…'
                : status.lastSuccess
                  ? 'Checked ' + age(status.lastSuccess, now)
                  : 'No checks yet'
            }}
            <span class="metric-detail"
              >Last successful check · {{ date(status.lastSuccess) }}<br />Game backup ·
              {{ date(snap?.backupAt) }}<br />{{ refreshHint }}</span
            ></span
          >
        </div>
      </div>
      <div v-if="status?.paused" role="status" class="banner">
        Collection paused · showing saved readings<button
          class="text-link"
          :disabled="busy || !connected"
          @click="togglePause"
        >
          Resume
        </button>
      </div>
      <div v-if="error" class="banner error-banner" role="alert">
        {{ error }}<button @click="error = ''" aria-label="Dismiss error">×</button>
      </div>
      <div v-if="!connected" class="banner error-banner" role="status">
        Connection to the local server was lost. Saved data remains visible; reconnecting automatically.
      </div>
      <div v-if="status?.error" class="banner error-banner" role="status">{{ status.error }}</div>
      <template v-if="loading"><div class="empty-state">Opening your observatory…</div></template>
      <section v-else-if="!status?.configured" class="setup-grid">
        <div class="setup-card">
          <img src="/icons/circle-dot.svg" width="52" alt="" />
          <h2>Your whole farm.<br />One clear view.</h2>
          <p>
            Connect your Egg, Inc. player ID to follow your farm, contracts, and lifetime stats. History stays
            right here on your Mac.
          </p>
          <form @submit.prevent="saveAccount">
            <label for="first-eid">Player EID</label
            ><input
              id="first-eid"
              v-model="eid"
              placeholder="EI followed by 16 digits"
              autocomplete="off"
              spellcheck="false"
              pattern="EI[0-9]{16}"
              required
            />
            <div class="field-help">Copy your EID from Egg, Inc.’s Privacy &amp; Data screen.</div>
            <button class="button primary" :disabled="busy || !/^EI\d{16}$/.test(eid.trim())">
              Connect my farm <span>↗</span>
            </button>
          </form>
        </div>
        <div class="setup-explainer">
          <div class="eyebrow">WHAT YOU’LL SEE</div>
          <article>
            <span>01</span>
            <div>
              <h3>The farm you actually have</h3>
              <p>Population, capacity, production, and rates calculated from your purchased upgrades.</p>
            </div>
          </article>
          <article>
            <span>02</span>
            <div>
              <h3>Every contract in view</h3>
              <p>Reported progress, teammate contributions, and clearly labeled completion estimates.</p>
            </div>
          </article>
          <article>
            <span>03</span>
            <div>
              <h3>A history that grows with you</h3>
              <p>Local charts and CSV exports, collected while this server runs.</p>
            </div>
          </article>
          <div class="sync-explainer">
            <span class="status-dot"></span>
            <p>
              Updates check every minute. Stats change when the game uploads a new save; this dashboard cannot
              force a game sync.
            </p>
          </div>
        </div>
      </section>
      <template v-else>
        <template v-if="!snap && page !== 'settings'"
          ><div class="empty-state">
            <h2>{{ status.collecting ? 'Reading your farm…' : 'Your first observation is on its way' }}</h2>
            <p>The server is collecting your latest backup and active contracts.</p>
          </div></template
        >
        <template v-else-if="page === 'overview'">
          <section class="contracts-overview" aria-labelledby="active-heading">
            <div class="section-title">
              <h2 id="active-heading">Active contracts</h2>
              <button
                v-if="attention.length"
                class="attention-toggle"
                :aria-expanded="attentionOpen"
                aria-controls="attention-list"
                @click="attentionOpen = !attentionOpen"
              >
                {{ attention.length === 1 ? '1 item needs' : attention.length + ' need' }} attention
                <img src="/icons/chevron-right.svg" alt="" />
              </button>
            </div>
            <AttentionPanel v-show="attentionOpen" :items="attention" :now="now" @navigate="openAttention" />
            <p v-if="!contracts.length" class="inline-empty">No active contracts in your latest backup.</p>
            <template v-else>
              <div class="row-labels" aria-hidden="true">
                <span>Contract</span><span>Delivered</span><span>Next milestone ETA</span
                ><span>Final pace</span>
              </div>
              <ContractSummary
                v-for="c in contracts"
                :key="c.segment"
                :contract="c"
                :context="estimateContext"
                @select="selectContract"
              />
            </template>
          </section>
          <section class="home-trend" aria-labelledby="trend-heading">
            <div class="section-title">
              <h2 id="trend-heading">Home farm population</h2>
              <select aria-label="Population time range" v-model="overviewRange">
                <option v-for="[value, label] in populationRanges" :key="value" :value="value">
                  {{ label }}
                </option>
              </select>
            </div>
            <div class="trend-figures">
              <strong tabindex="0"
                >{{
                  home?.metrics.population?.value == null
                    ? 'Population unavailable'
                    : short(home.metrics.population.value) + ' chickens'
                }}<span class="metric-detail"
                  >{{ full(home?.metrics.population?.value) }} chickens · reported
                  {{ date(home?.metrics.population?.at) }}</span
                ></strong
              >
              <span v-if="growth != null" class="growth" tabindex="0"
                >{{ Number(growth) >= 0 ? '+' : '' }}{{ short(growth) }} {{ growthPeriod
                }}<span class="metric-detail"
                  >{{ full(growth) }} chickens · change across {{ overviewPoints.length }} readings from
                  {{ date(overviewPoints[0]?.time) }} to {{ date(overviewPoints.at(-1)?.time) }}</span
                ></span
              >
              <span v-if="occupancy">{{
                occupancy.isFull ? 'Habs full' : occupancy.label.replace('.0%', '%') + ' of habs filled'
              }}</span>
              <span v-else>Hab capacity unavailable</span>
            </div>
            <p v-if="historyError" class="banner error-banner">{{ historyError }}</p>
            <HistoryChart
              v-if="overviewPoints.some((p) => p.value != null)"
              overview
              :points="overviewPoints"
              metric-key="population"
              label="Population"
              unit="chickens"
            />
            <div v-else class="chart-empty">
              {{ historyBusy ? 'Loading population…' : 'No population readings in this range.'
              }}<span>Try a longer range or sync the game.</span>
            </div>
            <div class="trend-footer">
              <span :title="date(snap?.backupAt)">Backup {{ age(snap?.backupAt, now) }}</span>
              <button
                class="text-link history-jump"
                @click="
                  entity = 'home';
                  metricKey = 'population';
                  range = overviewRange;
                  page = 'history';
                "
              >
                Explore history
              </button>
              <button class="text-link" @click="page = 'home'">
                View farm <img src="/icons/arrow-right.svg" alt="" />
              </button>
            </div>
          </section>
        </template>
        <template v-else-if="page === 'home'">
          <div class="section-title">
            <h2>{{ home?.egg ?? 'Home farm unavailable' }}</h2>
            <span class="quiet" :title="date(home?.at)">Farm reading · {{ age(home?.at, now) }}</span>
          </div>
          <section v-if="home" class="hab-section">
            <div>
              <HabitatChart :population="home.metrics.population" :capacity="home.metrics.capacity" />
            </div>
            <div v-if="estimatedPopulation != null" class="forecast">
              <span>Estimated offline population</span
              ><strong>{{ short(estimatedPopulation) }} chickens</strong
              ><small>Assumes you stayed offline since the farm reading.</small>
            </div>
          </section>
          <template v-if="home"
            ><section class="metric-group" v-for="group in farmGroups" :key="group.title">
              <h2>{{ group.title }}</h2>
              <div class="metrics-grid">
                <MetricCard v-for="key in group.keys" :key="key" :metric="home.metrics[key]" :now="now" />
              </div></section
          ></template>
          <div class="overview-grid">
            <section class="panel">
              <div class="panel-heading">
                <h2>Equipped artifacts</h2>
                <span class="quiet">Home farm</span>
              </div>
              <div v-if="!home?.artifacts.length" class="inline-empty">No equipped artifacts reported.</div>
              <div v-for="(a, i) in home?.artifacts" :key="i" class="artifact-row">
                <img v-if="a.image" :src="a.image" alt="" />
                <div>
                  <strong>{{ a.name }}</strong>
                  <p class="quiet">{{ a.stones.join(' · ') || 'No stones' }}</p>
                </div>
              </div>
            </section>
            <section class="panel">
              <div class="panel-heading">
                <h2>Active boosts</h2>
                <span class="quiet">Saved state</span>
              </div>
              <div v-if="!home?.boosts.length" class="inline-empty">No active boosts reported.</div>
              <div v-for="(b, i) in home?.boosts" :key="i" class="boost-row">
                <span>{{ b.name.replaceAll('_', ' ') }}</span
                ><strong>{{ b.until ? duration((b.until - now) / 1000) : 'Time unknown' }}</strong>
              </div>
              <p class="panel-note">
                Timers count from the saved farm timestamp. Expired boosts may remain listed until the next
                game sync.
              </p>
            </section>
          </div>
          <div v-for="note in home?.notes" :key="note" class="banner">{{ note }}</div>
        </template>
        <template v-else-if="page === 'contracts'">
          <div v-if="!contracts.length" class="empty-state">
            <h2>No active contracts</h2>
            <p>Join a contract and sync the game. It will appear on the next check.</p>
          </div>
          <template v-else>
            <div v-if="contract" class="run-picker">
              <img :src="contractArt(contract.id)" alt="" />
              <select aria-label="Select a contract" v-model="selectedContract">
                <option v-for="c in contracts" :key="c.segment" :value="c.segment">{{ c.name }}</option>
              </select>
              <span class="quiet"
                ><span class="picker-detail"
                  >{{ contract.grade }} · {{ contract.coop || 'Solo / awaiting co-op' }} · </span
                >{{ contract.coop ? 'Co-op' : 'Backup' }} checked
                {{ age(lastContractCheck(contract, estimateContext), now) }}</span
              >
            </div>
            <section
              v-if="contract"
              id="contract-details"
              tabindex="-1"
              :key="contract.segment"
              class="contract-details"
              role="region"
              :aria-label="contract.name + ' contract details'"
            >
              <section class="panel contract-head">
                <div class="panel-heading">
                  <div>
                    <h2>Milestones</h2>
                    <span class="quiet">Deadline · {{ date(contract.endsAt) }}</span>
                  </div>
                  <div class="deadline">
                    <strong>{{ remaining(contract) }}</strong
                    ><span>time remaining</span>
                  </div>
                </div>
                <ContractGoals
                  :goals="contract.goals"
                  :rewards="contract.goalRewards"
                  :delivered="contract.metrics.delivered"
                  :final-goal="contract.metrics.goal"
                  :estimate="nextEstimate ?? undefined"
                  :now="now"
                />
                <div class="final-goal-estimate">
                  <h3>Final goal estimate</h3>
                  <ContractPace v-if="pace" :pace="pace" :now="now" /><MilestoneEta
                    v-if="finalEstimate"
                    :estimate="finalEstimate"
                    :now="now"
                  />
                  <p class="quiet">
                    Assumes the last reported rate holds; growth, boosts, and silos can change this.
                  </p>
                </div>
              </section>
              <div v-if="contract.error" class="banner error-banner">
                {{ contract.error }} Showing the last successful co-op response.
              </div>
              <div class="metrics-grid contract-metrics">
                <MetricCard :metric="contract.metrics.delivered" :now="now" /><MetricCard
                  :metric="contract.metrics.rate"
                  :now="now"
                /><MetricCard :metric="contract.metrics.goal" :now="now" />
              </div>
              <ContractPopulation
                :contract="contract"
                :context="estimateContext"
                :farm="snap?.farms.find((f) => f.id === `farm:${contract?.id}`)"
                @history="showComparisonHistory"
              />
              <ContractPlanner v-if="drafts[contract.segment]" :contract="contract" :draft="drafts[contract.segment]" :context="estimateContext" :farm="snap?.farms.find(f=>f.id==='farm:'+contract?.id)" />
              <section class="panel table-panel">
                <div class="panel-heading">
                  <div>
                    <h2>
                      Co-op members <span class="count">{{ members.length }}</span>
                    </h2>
                    <p class="quiet">
                      Response checked {{ age(contract.checkedAt, now) }} · farm timestamps shown when
                      supplied.
                    </p>
                  </div>
                </div>
                <div v-if="!members.length" class="inline-empty">
                  Member details appear when a co-op response is available.
                </div>
                <div v-else class="table-scroll" role="region" aria-label="Co-op members" tabindex="0">
                  <table>
                    <thead>
                      <tr>
                        <th>Farmer</th>
                        <th
                          v-for="[key, label] in [
                            ['contribution', 'Delivered'],
                            ['rate', 'Rate / sec'],
                            ['population', 'Population'],
                            ['capacity', 'Hab capacity'],
                            ['tokens', 'Tokens'],
                          ]"
                          :key="key"
                          :aria-sort="
                            sortKey === key ? (sortDirection < 0 ? 'descending' : 'ascending') : 'none'
                          "
                        >
                          <button @click="sort(key!)">
                            {{ label }} {{ sortKey === key ? (sortDirection < 0 ? '↓' : '↑') : '↕' }}
                          </button>
                        </th>
                        <th>Farm timestamp</th>
                        <th>Artifacts</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="m in members" :key="m.id" :class="{ me: m.me }">
                        <td>
                          <strong>{{ m.name }}</strong
                          ><span v-if="m.me" class="you-badge">YOU</span
                          ><span
                            v-if="
                              habitatStatus(m.metrics.population?.value, m.metrics.capacity?.value)?.isFull
                            "
                            class="hab-full-badge table-full-badge"
                            >✓ Habs full</span
                          >
                        </td>
                        <td
                          v-for="key in ['contribution', 'rate', 'population', 'capacity', 'tokens']"
                          :key="key"
                          :title="full(m.metrics[key]?.value)"
                        >
                          {{ short(m.metrics[key]?.value)
                          }}<span v-if="key === 'capacity'" class="member-occupancy"
                            >{{
                              habitatStatus(m.metrics.population?.value, m.metrics.capacity?.value)?.label ??
                              'Occupancy unavailable'
                            }}<template
                              v-if="habitatStatus(m.metrics.population?.value, m.metrics.capacity?.value)"
                            >
                              occupied</template
                            ></span
                          >
                        </td>
                        <td :title="date(m.metrics.population?.at)">
                          {{ age(m.metrics.population?.at, now) }}
                        </td>
                        <td>
                          <div class="equipment-icons">
                            <span v-if="!m.artifacts.length" class="quiet">—</span
                            ><img
                              v-for="(a, i) in m.artifacts"
                              :key="i"
                              :src="a.image || '/icons/golden-egg.png'"
                              :alt="a.name"
                              :title="a.name + (a.stones.length ? ' · ' + a.stones.join(', ') : '')"
                            />
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
              <ProductionDetails :contract="contract" :now="now" v-model:open="productionOpen" />
              <section v-if="snap?.farms.find((f) => f.id === `farm:${contract?.id}`)" class="panel">
                <div class="panel-heading">
                  <h2>Your contract farm</h2>
                  <span class="quiet">Saved backup</span>
                </div>
                <div class="metrics-grid">
                  <MetricCard
                    v-for="(m, i) in farmMetrics(snap.farms.find((f) => f.id === `farm:${contract?.id}`))"
                    :key="i"
                    :metric="m"
                    :now="now"
                  />
                </div>
              </section>
            </section>
          </template>
        </template>
        <LibraryPage v-else-if="page==='collection'||page==='space'||page==='career'" :section="page" :revision="state?.revision" :now="now" :stale="!connected||!!status?.paused||!!status?.error||!snap?.backupAt||now-snap.backupAt>Math.max(300000,(status?.interval??60)*2000)" />
        <template v-else-if="page === 'stats'">
          <button class="button" @click="page='career'">View career analytics →</button>
          <p class="quiet" :title="date(snap?.backupAt)">
            Lifetime totals · backup {{ age(snap?.backupAt, now) }}
          </p>
          <ArchivePanel v-if="snap?.archive?.season" :archive="snap.archive"/>
          <section v-for="group in statGroups(snap?.stats ?? {})" :key="group.title" class="metric-group">
            <h2>{{ group.title }}</h2>
            <div class="metrics-grid">
              <MetricCard
                v-for="key in group.keys"
                :key="key"
                :metric="snap?.stats[key]"
                :now="now"
                :accent="key === 'soulEggs'"
              />
            </div>
          </section>
          <p class="panel-note">
            Saved egg totals use the order in the backup. Lifetime totals may include different farm types.
          </p>
        </template>
        <template v-else-if="page === 'history'">
          <section class="panel">
            <div class="history-controls">
              <label
                >Farm or account<select v-model="entity">
                  <option v-if="!entities.includes(entity)" :value="entity">{{ entityName(entity) }}</option>
                  <option v-for="e in entities" :key="e" :value="e">{{ entityName(e) }}</option>
                </select></label
              ><label
                >Metric<select v-model="metricKey">
                  <option v-if="!series.length" value="population">Population</option>
                  <option v-for="s in series" :key="s.key" :value="s.key">{{ s.label }}</option>
                </select></label
              ><label
                >Time range<select v-model="range">
                  <option v-for="[value, label] in populationRanges" :key="value" :value="value">
                    {{ label }}
                  </option>
                  <option value="custom">Custom range</option>
                </select></label
              ><a class="button" :href="exportUrl" download>↓ Export CSV</a>
            </div>
            <form v-if="range === 'custom'" class="custom-range" @submit.prevent="loadHistory">
              <label>From<input type="datetime-local" v-model="from" required /></label
              ><label>To<input type="datetime-local" v-model="to" required /></label
              ><button class="button">Apply range</button>
            </form>
            <div v-if="historyError" class="banner error-banner" role="alert">{{ historyError }}</div>
            <div class="panel-heading history-heading">
              <div>
                <div class="eyebrow">{{ entityName(entity) }}</div>
                <h2>{{ chosen?.label ?? 'Population' }}</h2>
              </div>
              <div v-if="delta != null" class="delta">
                <strong>{{ Number(delta) >= 0 ? '+' : '' }}{{ short(delta) }}</strong
                ><span>change across {{ history.points.length }} observations</span>
              </div>
              <span v-else class="quiet">{{
                historyBusy ? 'Loading…' : history.points.length + ' observations · gaps preserved'
              }}</span>
            </div>
            <HistoryChart
              v-if="history.points.length"
              :points="history.points"
              :metric-key="metricKey"
              :label="chosen?.label ?? metricKey"
              :unit="chosen?.unit ?? ''"
            />
            <div v-else class="chart-empty">
              No observations in this range.<span
                >Choose a different range, or leave the local server running to collect history.</span
              >
            </div>
            <p class="panel-note">
              Charts use uploaded timestamps when available; otherwise member readings use co-op check time.
              Lines connect recorded observations, with dashed lines across collection gaps. New farm runs,
              counter resets, and missing values stay separate. Forecasts do not change reported totals.
            </p>
          </section>
          <details class="panel table-panel">
            <summary>Recent observations</summary>
            <div class="table-scroll" tabindex="0" role="region" aria-label="Recent observations">
              <table>
                <thead>
                  <tr>
                    <th>Observation timestamp</th>
                    <th>Collected</th>
                    <th>Value</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(p, i) in recentPoints" :key="i">
                    <td>
                      {{ date(p.time)
                      }}<span v-if="p.timeBasis === 'checked'" class="time-basis">Co-op check time</span>
                    </td>
                    <td>{{ date(p.collectedAt) }}</td>
                    <td>{{ full(p.value) }} {{ chosen?.unit }}</td>
                    <td>
                      <span class="source" :class="p.source">{{ p.source }}</span>
                    </td>
                  </tr>
                  <tr v-if="!recentPoints.length">
                    <td colspan="4" class="quiet">No saved observations yet.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </template>
        <template v-else-if="page === 'settings'">
          <div class="settings-grid">
            <section class="panel">
              <h2>Collection</h2>
              <p class="quiet">
                The collector runs independently of this browser tab. Keep the launcher open; your Mac must be
                awake and online.
              </p>
              <label class="setting-label"
                >Refresh interval<select v-model="interval" @change="saveInterval">
                  <option :value="60">Every minute</option>
                  <option :value="120">Every 2 minutes</option>
                  <option :value="300">Every 5 minutes</option>
                </select></label
              ><button class="button" @click="togglePause" :disabled="busy">
                {{ status?.paused ? '▶ Resume collection' : 'Ⅱ Pause collection' }}
              </button>
              <dl class="settings-details">
                <dt>Player</dt>
                <dd>{{ snap?.name }}</dd>
                <dt>Account</dt>
                <dd>{{ status?.maskedEid }}</dd>
                <dt>Last successful check</dt>
                <dd>{{ date(status?.lastSuccess) }}</dd>
                <dt>Storage</dt>
                <dd>SQLite on this Mac · kept indefinitely</dd>
              </dl>
            </section>
            <section class="panel">
              <h2>Replace your player EID</h2>
              <p class="quiet">
                Switching accounts removes this account’s locally saved stats and history. Export any history
                you want to keep first.
              </p>
              <form @submit.prevent="saveAccount">
                <label for="replace-eid">New EID</label
                ><input
                  id="replace-eid"
                  v-model="eid"
                  placeholder="EI followed by 16 digits"
                  autocomplete="off"
                  spellcheck="false"
                  pattern="EI[0-9]{16}"
                  required
                /><label class="checkbox"
                  ><input type="checkbox" v-model="replace" />Replace the account and delete its local
                  history</label
                ><button class="button" :disabled="busy || !replace || !/^EI\d{16}$/.test(eid.trim())">
                  Replace account
                </button>
              </form>
            </section>
          </div>
          <details class="panel">
            <summary>How live data works</summary>
            <p class="quiet">
              Refreshing checks Egg, Inc.’s servers. It does not force your game to upload. Open the game and
              allow it to sync when values look old. “Last checked” is when this dashboard fetched data; “Game
              backup” is when the game recorded it.
            </p>
            <div class="legend-grid">
              <div>
                <span class="source reported">reported</span>
                <p>Values read from a backup or co-op response.</p>
              </div>
              <div>
                <span class="source calculated">calculated</span>
                <p>Values derived from actual equipment and upgrades.</p>
              </div>
              <div>
                <span class="source estimated">estimated</span>
                <p>Conditional scenarios that can change with gameplay.</p>
              </div>
            </div>
          </details>
          <section class="panel danger-zone">
            <h2>Delete local data</h2>
            <p class="quiet">
              Remove the saved EID, latest responses, and all dashboard history. This does not change anything
              in Egg, Inc.
            </p>
            <label class="checkbox"
              ><input type="checkbox" v-model="deleteConfirmed" />I want to delete all saved dashboard
              data</label
            ><button class="button danger" :disabled="!deleteConfirmed || busy" @click="deleteData">
              Delete local data
            </button>
          </section>
        </template>
        <div v-for="note in snap?.notes" :key="note" class="banner">{{ note }}</div>
      </template>
    </main>
  </div>
</template>
