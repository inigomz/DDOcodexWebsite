'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { handler: catalog } = require('../netlify/functions/gearCatalog');
const { handler: planGear } = require('../netlify/functions/planGear');

async function search(position, filters = {}) {
  const response = await catalog({ httpMethod: 'GET', queryStringParameters: { position, ...filters } });
  assert.equal(response.statusCode, 200, response.body);
  return JSON.parse(response.body);
}

function evaluate(selections, goal = 'Level 34 fighter focused on Strength and PRR') {
  return planGear({ httpMethod: 'POST', body: JSON.stringify({ goal, selections }) });
}

const acrobat = "item:acrobat's_ring";
const sigil = 'item:sigil_of_stormreach';

test('ring positions share a searchable catalog and results are paginated', async () => {
  const first = await search('finger-1');
  const second = await search('finger-2', { page: '2' });
  assert.equal(first.items.length, first.pageSize);
  assert.ok(first.total > first.pageSize);
  assert.equal(second.total, first.total);
  assert.ok(second.items.every(item => !first.items.some(previous => previous.itemKey === item.itemKey)));

  const filtered = await search('finger-2', { q: 'Sigil of Stormreach', effect: 'diplomacy', maxLevel: '7' });
  assert.ok(filtered.items.some(item => item.itemKey === sigil));
  assert.equal((await search('finger-2', { q: 'Sigil of Stormreach', maxLevel: '6' })).total, 0);
});

test('catalog filters use named sets and equipment subtypes', async () => {
  const matches = await search('weapon', {
    q: 'Ignition, the Fear and Flame',
    set: 'Forbidden Knowledge',
    subtype: 'bastard_sword'
  });
  assert.equal(matches.total, 1);
  assert.equal(matches.items[0].name, 'Ignition, the Fear and Flame');
  assert.ok(matches.subtypes.includes('bastard_sword'));
});

test('manual evaluation accepts a partial gearset and preserves both ring positions', async () => {
  const response = await evaluate({ 'finger-2': sigil, 'finger-1': acrobat });
  assert.equal(response.statusCode, 200, response.body);
  const { summary } = JSON.parse(response.body);
  assert.deepEqual(summary.selectedGear.map(({ position, slot, itemKey }) => [position, slot, itemKey]), [
    ['finger-1', 'finger', acrobat],
    ['finger-2', 'finger', sigil]
  ]);
  assert.match(summary.textSummary, /Finger 1: Acrobat's Ring/);
  assert.match(summary.textSummary, /Finger 2: Sigil of Stormreach/);
  assert.equal(typeof summary.scoreBreakdown.score, 'number');
});

test('manual item lookup preserves the requested slot when a catalog key appears in two slots', async () => {
  const key = 'item:five_rings';
  for (const [position, slot] of [['finger-1', 'finger'], ['trinket', 'trinket']]) {
    const response = await evaluate({ [position]: key });
    assert.equal(response.statusCode, 200, response.body);
    const [item] = JSON.parse(response.body).summary.selectedGear;
    assert.equal(item.position, position);
    assert.equal(item.slot, slot);
  }
});

test('manual evaluation rejects empty, duplicate, level-ineligible, and incompatible selections', async () => {
  const cases = [
    [{}, /equip at least one/i],
    [{ 'finger-1': acrobat, 'finger-2': acrobat }, /only one copy/i],
    [{ head: acrobat }, /unavailable for Head/i],
    [{ 'finger-1': acrobat }, /requires level 3/i, 'Level 2 fighter']
  ];
  for (const [selections, message, goal] of cases) {
    const response = await evaluate(selections, goal);
    assert.equal(response.statusCode, 400);
    assert.match(JSON.parse(response.body).error, message);
  }
});

test('the catalog and evaluator use the same rule for blocking offhand equipment', async () => {
  const [weapon] = (await search('weapon', { subtype: 'great_axe' })).items;
  const [offhand] = (await search('offhand', { subtype: 'buckler' })).items;
  assert.equal(weapon.blocksOffhand, true);
  const blocked = await evaluate({ weapon: weapon.itemKey, offhand: offhand.itemKey });
  assert.equal(blocked.statusCode, 400);
  assert.match(JSON.parse(blocked.body).error, /blocks the offhand slot/i);
  const resolved = await evaluate({ weapon: weapon.itemKey });
  assert.equal(resolved.statusCode, 200, resolved.body);
});
