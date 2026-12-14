const api = require('@forge/api');
const { route } = api;

async function reqConfluence(pathRoute, options = {}) {
  const res = await api.asUser().requestConfluence(pathRoute, {
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...options,
  });

  if (res.status === 204) return null;
  const text = await res.text();
  let parsed = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!res.ok) {
    const msg = parsed?.message || parsed?.errors?.[0]?.title || text || `HTTP ${res.status}`;
    const err = new Error(`Confluence API ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return parsed;
}

async function listSpaces() {
  const data = await reqConfluence(route`/wiki/api/v2/spaces?limit=100&status=current`);
  return (data?.results || []).map((s) => ({
    id: String(s.id),
    key: s.key,
    name: s.name,
    type: s.type,
  }));
}

async function listSpacePages(spaceKey, limit = 100) {
  const safeKey = String(spaceKey || '').replace(/[^a-zA-Z0-9_~-]/g, '');
  if (!safeKey) return [];
  const cql = `space = "${safeKey}" AND type = page ORDER BY lastModified DESC`;
  const data = await reqConfluence(
    route`/wiki/rest/api/content/search?cql=${cql}&limit=${limit}&expand=metadata.labels,version,ancestors`
  );
  return (data?.results || []).map((p) => {
    const ancestors = Array.isArray(p.ancestors) ? p.ancestors : [];
    const parent = ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;
    const labels = (p.metadata?.labels?.results || []).map((l) => l.name);
    return {
      id: String(p.id),
      title: p.title || '(Untitled)',
      status: p.status || 'current',
      spaceKey: safeKey,
      parentId: parent ? String(parent.id) : null,
      parentTitle: parent ? parent.title : null,
      updatedAt: p.version?.when || null,
      updatedBy: p.version?.by?.displayName || 'Unknown',
      versionNumber: p.version?.number || 1,
      labels,
    };
  });
}

async function addPageLabels(pageId, labels) {
  const payload = labels.map((name) => ({ prefix: 'global', name }));
  return reqConfluence(route`/wiki/rest/api/content/${String(pageId)}/label`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

async function removePageLabel(pageId, label) {
  return reqConfluence(route`/wiki/rest/api/content/${String(pageId)}/label/${String(label)}`, {
    method: 'DELETE',
  });
}

async function archivePagesBatch(pageIds) {
  const payload = {
    pages: pageIds.map((id) => ({ id: String(id) })),
  };
  return reqConfluence(route`/wiki/rest/api/content/archive`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

async function movePage(pageId, targetParentId) {
  return reqConfluence(
    route`/wiki/rest/api/content/${String(pageId)}/move/append/${String(targetParentId)}`,
    { method: 'PUT' }
  );
}

async function deletePage(pageId) {
  return reqConfluence(route`/wiki/api/v2/pages/${String(pageId)}`, {
    method: 'DELETE',
  });
}

module.exports = {
  listSpaces,
  listSpacePages,
  addPageLabels,
  removePageLabel,
  archivePagesBatch,
  movePage,
  deletePage,
};
