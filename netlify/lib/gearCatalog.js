'use strict';

const fs = require('node:fs');
const path = require('node:path');
const positions = require('../../tools/equipmentPositions.json');
const { loadAllItems, getItemKey, getItemLevel, getItemSlots } = require('../../tools/gearsearch');
const { compactSelectedGearItem } = require('../../tools/buildSummary');
const { blocksOffhand, validateOffhandRules } = require('../../tools/gearsetValidator');

const positionById = new Map(positions.map(position => [position.id, position]));
const pageSize = 12;
let items;
let bySlot;

function repoRoot() {
  // Netlify includes catalog files at the root of the deployed function bundle.
  let dir = __dirname;
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, 'itemlist_enriched'))) return dir;
    dir = path.dirname(dir);
  }
  return path.join(__dirname, '..', '..');
}

function getItems() {
  items ??= loadAllItems(path.join(repoRoot(), 'itemlist_enriched'));
  return items;
}

function getItemsBySlot() {
  if (bySlot) return bySlot;
  const index = new Map(positions.map(({ slot }) => [slot, new Map()]));
  for (const item of getItems()) {
    for (const slot of getItemSlots(item)) {
      // Some items have the same key in separate slot files. Keep both records.
      index.get(slot)?.set(getItemKey(item), item);
    }
  }
  bySlot = index;
  return bySlot;
}

function searchCatalog({ slot, q, maxLevel, effect, set, subtype, page }) {
  const rows = [...getItemsBySlot().get(slot).values()];
  const subtypeOf = item => item.itemSubtype || (slot === 'armor' ? item.category : '') || '';
  const subtypes = [...new Set(rows.map(subtypeOf).filter(Boolean))].sort();
  const namedSets = item => (item.setMembership || []).map(entry => entry.setName).filter(Boolean);
  const normalize = value => value.toLowerCase().replaceAll('’', "'");
  const matches = (value, query) => normalize(value).includes(normalize(query));

  const filtered = rows.filter(item => (
    matches(item.name, q) &&
    (maxLevel === null || getItemLevel(item) <= maxLevel) &&
    (!subtype || subtypeOf(item) === subtype) &&
    (!effect || compactSelectedGearItem(item).effects.some(value => matches(value, effect))) &&
    (!set || namedSets(item).some(value => matches(value, set)))
  ));
  filtered.sort((a, b) => a.name.localeCompare(b.name) || getItemKey(a).localeCompare(getItemKey(b)));
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize).map(item => ({
      itemKey: getItemKey(item),
      name: item.name,
      minLevel: getItemLevel(item) || null,
      subtype: subtypeOf(item),
      effects: compactSelectedGearItem(item).effects,
      sets: namedSets(item),
      blocksOffhand: slot === 'weapon' && blocksOffhand(item)
    })),
    subtypes,
    page,
    pageSize,
    total: filtered.length
  };
}

function resolveManualGear(selections, maxLevel) {
  if (!selections || typeof selections !== 'object' || Array.isArray(selections)) {
    return { error: 'Provide equipped positions and catalog item keys.' };
  }
  const entries = Object.entries(selections);
  if (!entries.length) return { error: 'Equip at least one item.' };
  if (entries.some(([position, key]) => !positionById.has(position) || typeof key !== 'string' || !key)) {
    return { error: 'Every selection must have a valid position and catalog item key.' };
  }
  if (!Number.isSafeInteger(maxLevel) || maxLevel < 1) {
    return { error: 'Enter a valid character level in the build goal.' };
  }

  const index = getItemsBySlot();
  const seen = new Set();
  const equippedItems = [];
  for (const { id, slot, label } of positions) {
    if (!Object.hasOwn(selections, id)) continue;
    const key = selections[id];
    const item = index.get(slot).get(key);
    if (!item) return { error: 'The selected item is unavailable for ' + label + '.' };
    if (seen.has(key)) return { error: 'Equip only one copy of ' + item.name + '.' };
    if (getItemLevel(item) > maxLevel) {
      return { error: item.name + ' requires level ' + getItemLevel(item) + '.' };
    }
    seen.add(key);
    // Keep the catalog slot for validation and the physical position for display and saving.
    equippedItems.push({ ...item, slot, position: id });
  }

  const { errors } = validateOffhandRules(equippedItems);
  return errors.length ? { error: errors[0].message } : { equippedItems };
}

module.exports = { repoRoot, getItems, positionById, searchCatalog, resolveManualGear };
