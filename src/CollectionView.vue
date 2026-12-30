<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Library, Tier, Variant } from '../shared/library.ts';
import { full } from './format.ts';
const props = defineProps<{ data: Library['collection'] }>();
const virtue = ref(false),
  group = ref('Artifacts'),
  filter = ref('All states'),
  query = ref(''),
  selected = ref(''),
  rarity = ref('All rarities');
const names = ['Common', 'Rare', 'Epic', 'Legendary'];
const all = computed(() => (virtue.value ? props.data.virtue : props.data.items));
const complete = computed(() => (virtue.value ? props.data.virtueComplete : props.data.complete));
const owned = (v: Variant) => v.loose + v.socketed > 0;
const has = (t: Tier) => t.variants.some(owned);
const groupItems = computed(() => all.value.filter((t) => t.group === group.value));
const variants = (t: Tier) =>
  t.variants.filter((v) => rarity.value === 'All rarities' || names[v.rarity] === rarity.value);
const matching = computed(() => groupItems.value.filter((t) => variants(t).length));
const totals = computed(() => {
  const list = matching.value,
    vs = list.flatMap(variants);
  return [
    {
      name: 'Tiers',
      max: list.length,
      known: list.filter((t) => t.first).length,
      held: list.filter(has).length,
    },
    {
      name: rarity.value === 'All rarities' ? 'Variants' : rarity.value,
      max: vs.length,
      known: vs.filter((v) => v.first).length,
      held: vs.filter(owned).length,
    },
  ];
});
const pct = (n: number, max: number) => (max ? Math.floor((n * 100) / max) + '%' : '—');
const recent = computed(() =>
  all.value.filter(
    (t) =>
      t.variants.some((v) => v.first && v.first > props.data.visited && !v.baseline) ||
      (t.first && t.first > props.data.visited && !t.baseline),
  ),
);
const visible = computed(() =>
  matching.value.filter((t) => {
    const vs = variants(t),
      q = query.value.trim().toLowerCase();
    if (!(t.name + ' ' + t.family).toLowerCase().includes(q)) return false;
    switch (filter.value) {
      case 'Missing':
        return vs.some((v) => !owned(v));
      case 'Owned':
        return vs.some(owned);
      case 'Previously owned':
        return vs.some((v) => v.first && !owned(v));
      case 'Equipped':
        return vs.some((v) => v.equipped);
      case 'Craftable':
        return t.craftable;
      case 'Undiscovered':
        return t.discovered === false;
      default:
        return true;
    }
  }),
);
const families = computed(() => Array.from(new Set(visible.value.map((t) => t.family))));
const detail = computed(() => all.value.find((t) => t.id === selected.value));
const byId = (id: string) => all.value.find((t) => t.id === id);
function inspect(t: Tier) {
  selected.value = t.id;
  document.querySelector<HTMLDialogElement>('#item-details')?.showModal();
}
const stamp = (first?: number, base?: boolean) =>
  base ? 'Present at import' : first ? 'First observed ' + new Date(first).toLocaleDateString() : '';
watch(group, () => {
  rarity.value = 'All rarities';
  filter.value = 'All states';
  query.value = '';
});
</script>
<template>
  <div class="lib-heading">
    <h2>Encyclopedia</h2>
    <label v-if="data.virtue.length"><input type="checkbox" v-model="virtue" /> Virtue inventory</label>
  </div>
  <p v-if="!complete" class="quiet">
    Inventory incomplete · showing the last verified quantities where available.
  </p>
  <div class="lib-tools">
    <button
      v-for="g in ['Artifacts', 'Stones', 'Ingredients']"
      :key="g"
      :aria-pressed="g === group"
      @click="group = g"
    >
      {{ g }}
    </button>
  </div>
  <div class="lib-columns">
    <section class="lib-card" v-for="key in ['known', 'held'] as const" :key="key">
      <h3>{{ key === 'known' ? 'Lifetime discoveries' : 'Currently owned' }}</h3>
      <div v-for="r in totals.slice(0, group === 'Artifacts' ? 2 : 1)" :key="r.name">
        <div class="lib-heading">
          <span>{{ group === 'Artifacts' ? r.name : group }}</span
          ><b>{{
            key === 'held' && !complete ? 'Unverified' : r[key] + ' / ' + r.max + ' · ' + pct(r[key], r.max)
          }}</b>
        </div>
        <progress :value="r[key]" :max="r.max || 1"></progress>
      </div>
    </section>
  </div>
  <p class="quiet">
    Lifetime counts are verified minimums. Tier discovery alone cannot establish rarity. Quantities include
    socketed stones.
  </p>
  <div v-if="recent.length" class="lib-tools">
    <b>New since your last visit</b
    ><button v-for="t in recent" :key="t.id" @click="inspect(t)">{{ t.name }}</button>
  </div>
  <div class="lib-tools">
    <input
      type="search"
      aria-label="Search collection"
      v-model="query"
      placeholder="Search by item or family"
    />
    <select v-model="filter" aria-label="Ownership filter">
      <option
        v-for="s in [
          'All states',
          'Owned',
          'Missing',
          'Previously owned',
          'Equipped',
          'Craftable',
          'Undiscovered',
        ]"
        :key="s"
      >
        {{ s }}
      </option>
    </select>
    <select v-if="group === 'Artifacts'" v-model="rarity" aria-label="Rarity">
      <option>All rarities</option>
      <option v-for="n in names" :key="n">{{ n }}</option>
    </select>
    <span class="quiet">{{ visible.length }} tiers</span>
  </div>
  <p v-if="!families.length">No items match these filters.</p>
  <section v-for="family in families" :key="family" class="family">
    <h3>{{ family }}</h3>
    <div class="tiers">
      <button
        v-for="t in visible.filter((t) => t.family === family)"
        :key="t.id"
        :class="{ dim: !t.first }"
        @click="inspect(t)"
      >
        <img :src="t.image" alt="" loading="lazy" /><small>Tier {{ t.tier }}</small
        ><b>{{ t.name }}</b>
        <span>{{
          variants(t).some(owned)
            ? 'Owned × ' + full(variants(t).reduce((n, v) => n + v.loose + v.socketed, 0))
            : variants(t).some((v) => v.first)
              ? 'Previously owned'
              : t.discovered === false
                ? 'Undiscovered'
                : t.first
                  ? 'Tier discovered'
                  : 'Unknown'
        }}</span>
        <small v-if="group === 'Artifacts'">{{
          variants(t)
            .filter(owned)
            .map((v) => names[v.rarity])
            .join(' · ') || ' '
        }}</small>
      </button>
    </div>
  </section>
  <dialog id="item-details" @close="selected = ''" aria-label="Item details">
    <template v-if="detail">
      <div class="lib-heading">
        <h2>{{ detail.name }}</h2>
        <button @click="($event.currentTarget as HTMLElement).closest('dialog')?.close()">Close</button>
      </div>
      <img :src="detail.image" alt="" width="88" />
      <p>{{ detail.family }} · Tier {{ detail.tier }} {{ stamp(detail.first, detail.baseline) }}</p>
      <article v-for="v in detail.variants" :key="v.rarity" class="lib-card">
        <h3 :class="'rarity-' + v.rarity">
          {{ detail.group === 'Artifacts' ? names[v.rarity] : detail.group }} ·
          {{
            owned(v)
              ? 'Owned'
              : v.first
                ? 'Previously owned'
                : detail.discovered === false
                  ? 'Undiscovered'
                  : 'Unknown'
          }}
        </h3>
        <p>{{ v.effects.join(' · ') }}</p>
        <p>
          {{ full(v.loose) }} {{ detail.group === 'Stones' ? 'loose' : 'in inventory' }}
          {{ v.socketed ? ' · ' + v.socketed + ' socketed' : '' }} {{ v.equipped ? ' · Equipped' : '' }}
        </p>
        <p v-if="v.slots">{{ v.slots }} slots per item · {{ v.stones.join(', ') || 'No stones recorded' }}</p>
        <small>{{ stamp(v.first, v.baseline) }}</small>
      </article>
      <h3>Crafting</h3>
      <p>
        {{
          detail.recipe == null
            ? 'Recipe status unavailable'
            : detail.recipe
              ? 'Recipe unlocked'
              : 'Recipe locked'
        }}
        ·
        {{
          detail.craftable == null
            ? 'Craftability unknown'
            : detail.craftable
              ? 'Craftable'
              : 'Not currently craftable'
        }}
      </p>
      <p v-if="!detail.materials" class="quiet">No verified recipe for this tier.</p>
      <p v-for="m in detail.materials" :key="m.id">
        <button @click="selected = m.id">{{ byId(m.id)?.name }}</button> × {{ m.count }} ·
        {{
          complete ? Math.max(0, m.count - (byId(m.id)?.variants[0]?.loose ?? 0)) + ' short' : 'Stock unknown'
        }}
      </p>
      <small v-if="detail.materials"
        >Uses loose common items only. Check equipped items before crafting.</small
      >
    </template>
  </dialog>
</template>
