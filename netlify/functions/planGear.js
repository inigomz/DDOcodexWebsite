// netlify/functions/planGear.js
// Full gear planning pipeline — no OpenAI, pure planner output.

'use strict';

const path = require('path');
const { repoRoot, getItems, resolveManualGear } = require('../lib/gearCatalog');

const {
  buildProfileFromGoal
} = require('../../tools/buildProfile');

const {
  searchItems
} = require('../../tools/gearsearch');

const {
  loadCraftingAugments
} = require('../../tools/craftingAugmentSearch');

const {
  buildCraftingAugmentPlan
} = require('../../tools/craftingAugmentPlan');

const {
  buildStackAwareGearset
} = require('../../tools/gearSetBuilder');

const {
  loadAllAugments
} = require('../../tools/augmentSearch');

const {
  evaluateGearset
} = require('../../tools/swapOptimizer');

const {
  buildSummary
} = require('../../tools/buildSummary');

// ---------------------------------------------------------------------------
// Slot query helpers (mirrors testgearsetbuilder.js logic)
// ---------------------------------------------------------------------------

const TWO_HANDED_SUBTYPES = [
  'falchion', 'great_axe', 'great_club', 'great_sword',
  'maul', 'quarterstaff', 'long_bow', 'short_bow'
];

function shouldSkipOffhand(buildProfile) {
  const subtypes = buildProfile.preferredWeaponSubtypes || [];
  if (subtypes.includes('handwraps')) return true;
  return subtypes.some(s => TWO_HANDED_SUBTYPES.includes(s));
}

function buildGearGroups(items, buildProfile) {
  const base = {
    maxLevel: buildProfile.maxLevel || 34,
    priorityTerms: buildProfile.priorityTerms || [],
    secondaryTerms: buildProfile.secondaryTerms || [],
    avoidTerms: buildProfile.avoidTerms || [],
    buildProfile
  };

  const shouldInclude = [
    ...(buildProfile.priorityTerms || []),
    ...(buildProfile.secondaryTerms || [])
  ];

  const slotDefs = [
    { label: 'Head',    slot: 'head',    limit: 12 },
    { label: 'Eyes',    slot: 'eyes',    limit: 12 },
    { label: 'Neck',    slot: 'neck',    limit: 12 },
    { label: 'Trinket', slot: 'trinket', limit: 12 },
    { label: 'Back',    slot: 'back',    limit: 12 },
    { label: 'Wrists',  slot: 'wrists',  limit: 12 },
    { label: 'Hands',   slot: 'hands',   limit: 12 },
    { label: 'Waist',   slot: 'waist',   limit: 12 },
    { label: 'Feet',    slot: 'feet',    limit: 12 },
    { label: 'Finger',  slot: 'finger',  limit: 14 },
    { label: 'Body / Armor', slot: 'armor', limit: 12 }
  ];

  const preferredWeaponSubtypes = buildProfile.preferredWeaponSubtypes || [];

  if (preferredWeaponSubtypes.length > 0) {
    slotDefs.push({
      label: 'Weapon / Preferred Weapon',
      slot: 'weapon',
      itemSubtypes: preferredWeaponSubtypes,
      limit: 12
    });
  } else {
    slotDefs.push({ label: 'Weapon', slot: 'weapon', limit: 12 });
  }

  if (!shouldSkipOffhand(buildProfile)) {
    slotDefs.push({ label: 'Offhand', slot: 'offhand', limit: 12 });
  }

  return slotDefs.map(def => {
    const query = {
      ...base,
      slot: def.slot,
      shouldInclude,
      limit: def.limit,
      ...(def.itemSubtypes ? { itemSubtypes: def.itemSubtypes } : {})
    };

    const fullCandidates = searchItems(items, query);

    return {
      label: def.label,
      slot: def.slot,
      requestedLimit: def.limit,
      fullCandidates
    };
  });
}

// ---------------------------------------------------------------------------
// CORS headers
// ---------------------------------------------------------------------------

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    body: JSON.stringify(body)
  };
}

// ---------------------------------------------------------------------------
// Lazy-loaded data (cached across warm invocations)
// ---------------------------------------------------------------------------

let _augments = null;
let _craftingAugments = null;

function getAugments() {
  if (!_augments) {
    const augmentDir = path.join(repoRoot(), 'augmentlist');
    _augments = loadAllAugments(augmentDir);
  }
  return _augments;
}

function getCraftingAugments() {
  if (!_craftingAugments) {
    const craftingFile = path.join(
      repoRoot(),
      'augmentlist',
      'viktranium_experiment_crafting.json'
    );
    _craftingAugments = loadCraftingAugments(craftingFile);
  }
  return _craftingAugments;
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

// POST { goal } generates equipment. Add selections as a position-to-item-key
// object to evaluate those picks. Both paths return { summary }; invalid picks
// return 400 with an error the builder can display.
exports.handler = async function handler(event) {
  // Handle CORS preflight
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed. Use POST.' });
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON body.' });
  }

  const goal = String(body?.goal || '').trim();
  if (!goal) {
    return jsonResponse(400, { error: 'Missing required field: goal' });
  }

  try {
    const buildProfile = buildProfileFromGoal(goal);
    const manual = Object.hasOwn(body, 'selections');
    let equippedItems;

    if (manual) {
      const resolved = resolveManualGear(body.selections, buildProfile.maxLevel);
      if (resolved.error) return jsonResponse(400, { error: resolved.error });
      equippedItems = resolved.equippedItems;

      // Use the equipped main hand for weapon-specific effects and validation.
      // The build goal still provides the priorities for both planning methods.
      const weaponSubtype = equippedItems.find(item => item.slot === 'weapon')?.itemSubtype;
      buildProfile.preferredWeaponSubtypes = weaponSubtype ? [weaponSubtype] : [];
    }

    const craftingAugmentPlan = buildCraftingAugmentPlan({
      craftingAugments: getCraftingAugments(),
      buildProfile,
      systems: ['Lamordia'],
      limitPerSlot: 5,
      minimumScore: 40
    });

    if (!manual) {
      const gearset = buildStackAwareGearset({
        gearGroups: buildGearGroups(getItems(), buildProfile),
        buildProfile,
        craftingAugmentPlan
      });
      equippedItems = gearset.selectedItems;
    }

    // Both methods converge here with fixed equipment. The evaluator can be
    // revised independently of catalog browsing and automatic item selection.
    const finalEvaluation = evaluateGearset({
      candidateEquippedItems: equippedItems,
      normalAugments: getAugments(),
      craftingAugmentPlan,
      buildProfile
    });

    const summary = buildSummary({
      goal,
      buildProfile,
      equippedItems,
      finalEvaluation
    });
    if (manual) {
      summary.validationErrors = finalEvaluation.validationResult.errors.map(({ message }) => message);
    }

    return jsonResponse(200, { summary });

  } catch (err) {
    console.error('planGear error:', err);
    return jsonResponse(500, {
      error: 'Gear planning failed.',
      detail: err.message
    });
  }
};
