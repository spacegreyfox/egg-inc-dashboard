import { getItemFromSpec } from './equipment.ts';
import { proto, type Raw } from './api.ts';
import { artifactMetadata, getDescriptions } from '../vendor/artifacts.ts';
import reference from '../vendor/archive-data.json';
import type { Tier, Variant } from '../shared/library.ts';
import type { Item } from '../vendor/types.ts';

function itemKey(spec: Raw) {
  if (spec?.name == null) return;
  try {
    const item = getItemFromSpec(spec, proto);
    return [item.category, item.family, item.tier].join('-');
  } catch {
    return;
  }
}
const recipes = new Map<string, { id: string; count: number }[]>();
for (const [name, level, ingredients] of reference.recipes as [number, number, number[][]][]) {
  const key = itemKey({ name, level });
  const list = ingredients.map(([name, level, count]) => ({ id: itemKey({ name, level })!, count }));
  if (key && list.every((i) => !!i.id && i.count > 0)) recipes.set(key, list);
}
export const catalog: Tier[] = [];
for (const [category, groups] of Object.entries(artifactMetadata))
  for (const [family, group] of Object.entries(groups)) {
    for (const data of group.tiers) {
      const id = [category, family, data.tier].join('-');
      const variants: Variant[] = Object.entries('rarities' in data ? data.rarities : { 0: data }).map(
        ([rarity, entry]) => {
          const details = entry as Raw;
          const item = { category: +category, family: +family, tier: data.tier, rarity: +rarity } as Item;
          return {
            rarity: +rarity,
            slots: 'slot_count' in details ? Number(details.slot_count) : 0,
            effects:
              'effects' in details && details.effects ? getDescriptions(item).map((e) => e.join(' ')) : [],
            loose: 0,
            socketed: 0,
            equipped: false,
            stones: [],
          };
        },
      );
      catalog.push({
        id,
        name: data.name,
        group: ['Artifacts', 'Stones', 'Ingredients'][+category],
        tier: data.tier,
        image: '/items/' + data.image + '.png',
        family: group.family_name,
        variants,
        materials: recipes.get(id),
      });
    }
  }

export function collectItems(db: Raw, previous: Tier[], at: number) {
  const items = structuredClone(catalog);
  const map = new Map(items.map((t) => [t.id, t]));
  const old = new Map(previous.map((t) => [t.id, t]));
  const active = new Set(
    (db.activeArtifactSets ?? (db.activeArtifacts ? [db.activeArtifacts] : []))
      .flatMap((s: Raw) => s.slots ?? [])
      .filter((s: Raw) => s.occupied)
      .map((s: Raw) => String(s.itemId)),
  );
  const inventory = db.inventoryItems;
  let complete =
    Array.isArray(inventory) &&
    inventory.every(
      (i: Raw) => i.artifact?.spec?.name != null && Number.isSafeInteger(i.quantity) && i.quantity >= 0,
    );
  for (const status of db.artifactStatus ?? []) {
    const row = map.get(itemKey(status.spec) ?? '');
    if (!row) continue;
    row.recipe = status.recipeDiscovered;
    row.craftable = status.craftable;
    row.discovered = status.discovered;
  }
  const seen = new Set<string>();
  for (const inv of inventory ?? []) {
    if (inv.itemId != null && seen.has(String(inv.itemId))) continue;
    seen.add(String(inv.itemId));
    const spec = inv.artifact?.spec;
    const row = map.get(itemKey(spec) ?? '');
    const variant = row?.variants.find((v) => v.rarity === (spec?.rarity ?? 0));
    if (!variant || !Number.isSafeInteger(inv.quantity) || inv.quantity < 0) {
      complete = false;
      continue;
    }
    variant.loose += inv.quantity;
    variant.equipped ||= active.has(String(inv.itemId));
    for (const stone of inv.artifact.stones ?? []) {
      const t = map.get(itemKey(stone) ?? '');
      if (t) {
        t.variants[0].socketed++;
        variant.stones.push(t.name);
      } else complete = false;
    }
  }
  for (const t of items) {
    const prev = old.get(t.id);
    for (const v of t.variants) {
      const last = prev?.variants.find((x) => x.rarity === v.rarity);
      if (!complete && last) Object.assign(v, last);
      if (last?.first || v.loose + v.socketed > 0) {
        v.first = last?.first ?? at;
        v.baseline = last?.baseline ?? !previous.length;
      }
    }
    if (prev?.first || t.discovered || t.variants.some((v) => v.first)) {
      t.discovered = true;
      t.first = prev?.first ?? at;
      t.baseline = prev?.baseline ?? !previous.length;
    }
    if (prev?.recipe) t.recipe = true;
    else t.recipe ??= prev?.recipe;
  }
  return { items, complete };
}
