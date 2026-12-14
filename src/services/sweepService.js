const { kvs } = require('@forge/kvs');
const confluence = require('./confluenceClient');
const { filterPages, buildActionPlan } = require('../lib/sweepLogic');

const AUDIT_KEY = 'spacesweep:audit:v1';
const MAX_AUDIT = 100;

async function getAuditLogs(limit = 50) {
  const logs = await kvs.get(AUDIT_KEY);
  return (Array.isArray(logs) ? logs : []).slice(0, limit);
}

async function appendAuditLog(entry) {
  const existing = await getAuditLogs(MAX_AUDIT);
  const record = {
    id: `swp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  await kvs.set(AUDIT_KEY, [record, ...existing].slice(0, MAX_AUDIT));
  return record;
}

async function fetchFilteredSpacePages(spaceKey, criteria = {}) {
  const raw = await confluence.listSpacePages(spaceKey, 100);
  const filtered = filterPages(raw, criteria);
  return {
    totalInSpace: raw.length,
    matchedCount: filtered.length,
    pages: filtered,
  };
}

async function previewBulkAction(spaceKey, pageIds, actionInput) {
  const raw = await confluence.listSpacePages(spaceKey, 100);
  const idSet = new Set((pageIds || []).map(String));
  const selected = raw.filter((p) => idSet.has(String(p.id)));
  return buildActionPlan(selected, actionInput);
}

async function executeBulkAction(spaceKey, pageIds, actionInput) {
  const plan = await previewBulkAction(spaceKey, pageIds, actionInput);
  if (plan.affectedCount === 0) {
    return {
      plan,
      succeeded: 0,
      failed: 0,
      errors: [],
    };
  }

  let succeeded = 0;
  const errors = [];

  if (plan.actionType === 'ARCHIVE_PAGES') {
    // Use Confluence native bulk archive endpoint in chunks of 25
    const ids = plan.operations.map((op) => op.pageId);
    for (let i = 0; i < ids.length; i += 25) {
      const chunk = ids.slice(i, i + 25);
      try {
        await confluence.archivePagesBatch(chunk);
        succeeded += chunk.length;
      } catch (err) {
        errors.push(`Archive batch (${chunk.join(', ')}): ${err.message}`);
      }
    }
  } else {
    for (const op of plan.operations) {
      try {
        if (op.op === 'ADD_LABELS') {
          await confluence.addPageLabels(op.pageId, op.labels);
        } else if (op.op === 'REMOVE_LABELS') {
          for (const lbl of op.labels) {
            await confluence.removePageLabel(op.pageId, lbl);
          }
        } else if (op.op === 'REPLACE_LABEL') {
          if (op.addNew) {
            await confluence.addPageLabels(op.pageId, [op.newLabel]);
          }
          await confluence.removePageLabel(op.pageId, op.oldLabel);
        } else if (op.op === 'MOVE_PAGES') {
          await confluence.movePage(op.pageId, op.targetParentId);
        } else if (op.op === 'DELETE_PAGES') {
          await confluence.deletePage(op.pageId);
        }
        succeeded++;
      } catch (err) {
        errors.push(`${op.title} (#${op.pageId}): ${err.message}`);
      }
    }
  }

  const status = errors.length === 0 ? 'success' : succeeded > 0 ? 'partial' : 'error';
  await appendAuditLog({
    spaceKey,
    actionType: plan.actionType,
    riskLevel: plan.riskLevel,
    affectedCount: plan.affectedCount,
    succeeded,
    failed: errors.length,
    status,
    details:
      errors.length === 0
        ? `Applied ${plan.actionType} to ${succeeded} page(s) (${plan.skippedCount} skipped)`
        : `Succeeded: ${succeeded}, Failed: ${errors.length} (${errors[0]})`,
  });

  const auditLogs = await getAuditLogs(40);
  return {
    plan,
    succeeded,
    failed: errors.length,
    errors,
    auditLogs,
  };
}

module.exports = {
  getAuditLogs,
  fetchFilteredSpacePages,
  previewBulkAction,
  executeBulkAction,
};
