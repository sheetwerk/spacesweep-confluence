const Resolver = require('@forge/resolver').default;
const confluence = require('./services/confluenceClient');
const sweep = require('./services/sweepService');

const resolver = new Resolver();

resolver.define('getBootstrap', async ({ context }) => {
  const [spaces, auditLogs] = await Promise.all([
    confluence.listSpaces(),
    sweep.getAuditLogs(40),
  ]);
  const spaceKey = context?.extension?.space?.key || spaces[0]?.key || '';
  const pageData = spaceKey ? await sweep.fetchFilteredSpacePages(spaceKey, {}) : { pages: [], totalInSpace: 0, matchedCount: 0 };
  return {
    spaces,
    defaultSpaceKey: spaceKey,
    pageData,
    auditLogs,
  };
});

resolver.define('listSpacePages', async ({ payload }) => {
  return sweep.fetchFilteredSpacePages(payload.spaceKey, payload.criteria || {});
});

resolver.define('previewBulkAction', async ({ payload }) => {
  return sweep.previewBulkAction(payload.spaceKey, payload.pageIds, payload.action);
});

resolver.define('executeBulkAction', async ({ payload }) => {
  const res = await sweep.executeBulkAction(payload.spaceKey, payload.pageIds, payload.action);
  const pageData = await sweep.fetchFilteredSpacePages(payload.spaceKey, payload.criteria || {});
  return { ...res, pageData };
});

exports.uiHandler = resolver.getDefinitions();
