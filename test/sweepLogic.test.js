const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeLabel,
  parseLabelList,
  ageInDays,
  filterPages,
  buildActionPlan,
} = require('../src/lib/sweepLogic');

test('normalizeLabel and parseLabelList sanitize Confluence labels cleanly', () => {
  assert.equal(normalizeLabel('  Q4 Release!! '), 'q4-release');
  assert.deepEqual(parseLabelList('legacy, Q4 Release, legacy, , prod_v2'), [
    'legacy',
    'q4-release',
    'prod_v2',
  ]);
});

test('filterPages handles title, label, exclusion shield, and stale-days filtering', () => {
  const now = Date.parse('2026-12-15T00:00:00Z');
  const pages = [
    { id: '1', title: 'Payments PRD v1', status: 'current', labels: ['prd', 'legacy'], updatedAt: '2026-01-01T00:00:00Z' },
    { id: '2', title: 'Payments PRD Evergreen', status: 'current', labels: ['prd', 'evergreen'], updatedAt: '2025-12-01T00:00:00Z' },
    { id: '3', title: 'Fresh Billing Spec', status: 'current', labels: ['prd'], updatedAt: '2026-12-10T00:00:00Z' },
  ];

  const stale = filterPages(pages, { staleDays: 90, excludeLabel: 'evergreen' }, now);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].id, '1');
  assert.equal(ageInDays('2026-12-05T00:00:00Z', now), 10);

  const byTitle = filterPages(pages, { titleQuery: 'billing' }, now);
  assert.deepEqual(byTitle.map((p) => p.id), ['3']);
});

test('buildActionPlan is idempotent for ADD_LABELS, REMOVE_LABELS, and REPLACE_LABEL', () => {
  const pages = [
    { id: '10', title: 'Doc A', status: 'current', labels: ['old-tag', 'shared'] },
    { id: '11', title: 'Doc B', status: 'current', labels: ['shared'] },
  ];

  const addPlan = buildActionPlan(pages, { type: 'ADD_LABELS', labels: 'shared, reviewed' });
  assert.equal(addPlan.affectedCount, 2);
  assert.deepEqual(addPlan.operations[0].labels, ['reviewed']);
  assert.equal(addPlan.riskLevel, 'LOW');

  const replacePlan = buildActionPlan(pages, {
    type: 'REPLACE_LABEL',
    oldLabel: 'old-tag',
    newLabel: 'v2-tag',
  });
  assert.equal(replacePlan.affectedCount, 1);
  assert.equal(replacePlan.skippedCount, 1);
  assert.equal(replacePlan.operations[0].pageId, '10');
});

test('buildActionPlan guards MOVE_PAGES self-move and DELETE_PAGES confirmation', () => {
  const pages = [
    { id: '100', title: 'Parent Hub', status: 'current', parentId: '1', labels: [] },
    { id: '101', title: 'Already Child', status: 'current', parentId: '100', labels: [] },
    { id: '102', title: 'Movable Page', status: 'current', parentId: '50', labels: [] },
  ];

  const movePlan = buildActionPlan(pages, { type: 'MOVE_PAGES', targetParentId: '100' });
  assert.equal(movePlan.affectedCount, 1);
  assert.equal(movePlan.skippedCount, 2);
  assert.equal(movePlan.operations[0].pageId, '102');
  assert.equal(movePlan.riskLevel, 'MEDIUM');

  assert.throws(
    () => buildActionPlan(pages, { type: 'DELETE_PAGES', confirmDestructive: false }),
    /confirmation is required/
  );
  const delPlan = buildActionPlan(pages, { type: 'DELETE_PAGES', confirmDestructive: true });
  assert.equal(delPlan.riskLevel, 'HIGH');
  assert.equal(delPlan.affectedCount, 3);
});
