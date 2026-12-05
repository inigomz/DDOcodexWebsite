'use strict';

const { positionById, searchCatalog } = require('../lib/gearCatalog');

function jsonResponse(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  };
}

function positiveInteger(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(number) && number > 0 ? number : NaN;
}

// GET uses a physical position and returns one page of compact matching items.
exports.handler = async function handler(event) {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed. Use GET.' }, { Allow: 'GET' });
  }

  const params = event.queryStringParameters || {};
  const position = positionById.get(params.position);
  if (!position) return jsonResponse(400, { error: 'Choose a valid equipment position.' });

  const page = positiveInteger(params.page, 1);
  const maxLevel = positiveInteger(params.maxLevel, null);
  if (Number.isNaN(page) || Number.isNaN(maxLevel)) {
    return jsonResponse(400, { error: 'Page and maximum level must be positive whole numbers.' });
  }

  const filters = Object.fromEntries(['q', 'effect', 'set', 'subtype'].map(key => [key, (params[key] || '').trim()]));
  if (Object.values(filters).some(value => value.length > 120)) {
    return jsonResponse(400, { error: 'Search filters must be 120 characters or fewer.' });
  }

  try {
    return jsonResponse(200, searchCatalog({ slot: position.slot, page, maxLevel, ...filters }));
  } catch (error) {
    console.error('Gear catalog search failed:', error);
    return jsonResponse(500, { error: 'Gear catalog is temporarily unavailable.' });
  }
};
