/**
 * Pure, deterministic filtering, dry-run planning, and safety validation
 * for SpaceSweep — Bulk Content & Space Hygiene for Confluence.
 */

const VALID_ACTIONS = new Set([
  'ADD_LABELS',
  'REMOVE_LABELS',
  'REPLACE_LABEL',
  'ARCHIVE_PAGES',
  'MOVE_PAGES',
  'DELETE_PAGES',
]);

function normalizeLabel(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');
}

function parseLabelList(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map(normalizeLabel).filter(Boolean)));
  }
  return Array.from(
    new Set(
      String(raw || '')
        .split(/[,\n]+/)
        .map(normalizeLabel)
        .filter(Boolean)
    )
  );
}

function ageInDays(isoDate, nowMs = Date.now()) {
  if (!isoDate) return 0;
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return 0;
  return Math.max(0, Math.floor((nowMs - ts) / 86400000));
}

function filterPages(pages, criteria = {}, nowMs = Date.now()) {
  const titleQuery = String(criteria.titleQuery || '').trim().toLowerCase();
  const labelFilter = normalizeLabel(criteria.labelFilter || '');
  const excludeLabel = normalizeLabel(criteria.excludeLabel || '');
  const statusFilter = String(criteria.statusFilter || 'current').toLowerCase();
  const staleDays = Number(criteria.staleDays || 0);

  return (pages || [])
    .map((p) => {
      const labels = (p.labels || []).map(normalizeLabel).filter(Boolean);
      const daysSinceUpdate = ageInDays(p.updatedAt, nowMs);
      return {
        ...p,
        labels,
        daysSinceUpdate,
      };
    })
    .filter((p) => {
      if (statusFilter !== 'all' && String(p.status || 'current').toLowerCase() !== statusFilter) {
        return false;
      }
      if (titleQuery && !String(p.title || '').toLowerCase().includes(titleQuery)) {
        return false;
      }
      if (labelFilter && !p.labels.includes(labelFilter)) {
        return false;
      }
      if (excludeLabel && p.labels.includes(excludeLabel)) {
        return false;
      }
      if (staleDays > 0 && p.daysSinceUpdate < staleDays) {
        return false;
      }
      return true;
    });
}

function buildActionPlan(selectedPages, actionInput = {}) {
  const type = String(actionInput.type || '').toUpperCase();
  if (!VALID_ACTIONS.has(type)) {
    throw new Error(`Unsupported bulk action: ${type || '(empty)'}`);
  }
  if (!Array.isArray(selectedPages) || selectedPages.length === 0) {
    throw new Error('Select at least 1 Confluence page to build a bulk action plan.');
  }

  const operations = [];
  const skipped = [];

  if (type === 'ADD_LABELS') {
    const labels = parseLabelList(actionInput.labels);
    if (labels.length === 0) throw new Error('Provide at least one valid label to add.');
    for (const p of selectedPages) {
      const existing = new Set((p.labels || []).map(normalizeLabel));
      const toAdd = labels.filter((l) => !existing.has(l));
      if (toAdd.length === 0) {
        skipped.push({ pageId: p.id, title: p.title, reason: 'Already has all target labels' });
      } else {
        operations.push({
          pageId: p.id,
          title: p.title,
          op: 'ADD_LABELS',
          labels: toAdd,
          summary: `Add label(s): ${toAdd.join(', ')}`,
        });
      }
    }
  } else if (type === 'REMOVE_LABELS') {
    const labels = parseLabelList(actionInput.labels);
    if (labels.length === 0) throw new Error('Provide at least one valid label to remove.');
    for (const p of selectedPages) {
      const existing = new Set((p.labels || []).map(normalizeLabel));
      const toRemove = labels.filter((l) => existing.has(l));
      if (toRemove.length === 0) {
        skipped.push({ pageId: p.id, title: p.title, reason: 'Does not contain target label(s)' });
      } else {
        operations.push({
          pageId: p.id,
          title: p.title,
          op: 'REMOVE_LABELS',
          labels: toRemove,
          summary: `Remove label(s): ${toRemove.join(', ')}`,
        });
      }
    }
  } else if (type === 'REPLACE_LABEL') {
    const oldLabel = normalizeLabel(actionInput.oldLabel);
    const newLabel = normalizeLabel(actionInput.newLabel);
    if (!oldLabel || !newLabel) throw new Error('Provide both an old label and a new replacement label.');
    if (oldLabel === newLabel) throw new Error('Old label and replacement label must be different.');
    for (const p of selectedPages) {
      const existing = new Set((p.labels || []).map(normalizeLabel));
      if (!existing.has(oldLabel)) {
        skipped.push({ pageId: p.id, title: p.title, reason: `Missing label "${oldLabel}"` });
      } else {
        operations.push({
          pageId: p.id,
          title: p.title,
          op: 'REPLACE_LABEL',
          oldLabel,
          newLabel,
          addNew: !existing.has(newLabel),
          summary: `Replace "${oldLabel}" -> "${newLabel}"`,
        });
      }
    }
  } else if (type === 'ARCHIVE_PAGES') {
    for (const p of selectedPages) {
      if (String(p.status || 'current').toLowerCase() === 'archived') {
        skipped.push({ pageId: p.id, title: p.title, reason: 'Already archived' });
      } else {
        operations.push({
          pageId: p.id,
          title: p.title,
          op: 'ARCHIVE_PAGES',
          summary: 'Archive page (reversible)',
        });
      }
    }
  } else if (type === 'MOVE_PAGES') {
    const targetParentId = String(actionInput.targetParentId || '').trim();
    if (!targetParentId) throw new Error('Select a target parent page for bulk move.');
    for (const p of selectedPages) {
      if (String(p.id) === targetParentId) {
        skipped.push({ pageId: p.id, title: p.title, reason: 'Cannot move a page under itself' });
      } else if (String(p.parentId || '') === targetParentId) {
        skipped.push({ pageId: p.id, title: p.title, reason: 'Already a child of target parent' });
      } else {
        operations.push({
          pageId: p.id,
          title: p.title,
          op: 'MOVE_PAGES',
          targetParentId,
          summary: `Move under parent page #${targetParentId}`,
        });
      }
    }
  } else if (type === 'DELETE_PAGES') {
    if (!actionInput.confirmDestructive) {
      throw new Error('Explicit destructive confirmation is required for bulk trash/delete.');
    }
    for (const p of selectedPages) {
      operations.push({
        pageId: p.id,
        title: p.title,
        op: 'DELETE_PAGES',
        summary: 'Move page to Space Trash',
      });
    }
  }

  const riskLevel =
    type === 'DELETE_PAGES'
      ? 'HIGH'
      : type === 'ARCHIVE_PAGES' || type === 'MOVE_PAGES'
      ? 'MEDIUM'
      : 'LOW';

  return {
    actionType: type,
    riskLevel,
    selectedCount: selectedPages.length,
    affectedCount: operations.length,
    skippedCount: skipped.length,
    operations,
    skipped,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  normalizeLabel,
  parseLabelList,
  ageInDays,
  filterPages,
  buildActionPlan,
};
