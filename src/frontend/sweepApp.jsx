import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const ACTION_OPTIONS = [
  { label: 'Add Labels (Bulk Tagging)', value: 'ADD_LABELS' },
  { label: 'Remove Labels', value: 'REMOVE_LABELS' },
  { label: 'Replace Label (Rename Across Pages)', value: 'REPLACE_LABEL' },
  { label: 'Archive Pages (Safe & Reversible)', value: 'ARCHIVE_PAGES' },
  { label: 'Move Pages Under Parent', value: 'MOVE_PAGES' },
  { label: 'Move Pages to Trash (Destructive)', value: 'DELETE_PAGES' },
];

const STALE_OPTIONS = [
  { label: 'Any age', value: '0' },
  { label: 'Untouched > 30 days', value: '30' },
  { label: 'Untouched > 90 days', value: '90' },
  { label: 'Untouched > 180 days', value: '180' },
  { label: 'Untouched > 365 days', value: '365' },
];

function SweepApp() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [spaces, setSpaces] = useState([]);
  const [spaceKey, setSpaceKey] = useState('');
  const [pages, setPages] = useState([]);
  const [totalInSpace, setTotalInSpace] = useState(0);
  const [selectedIds, setSelectedIds] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  // Filter state
  const [titleQuery, setTitleQuery] = useState('');
  const [labelFilter, setLabelFilter] = useState('');
  const [excludeLabel, setExcludeLabel] = useState('evergreen');
  const [staleDays, setStaleDays] = useState('0');

  // Action state
  const [actionType, setActionType] = useState('ADD_LABELS');
  const [labelsInput, setLabelsInput] = useState('');
  const [oldLabel, setOldLabel] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [targetParentId, setTargetParentId] = useState('');
  const [confirmDestructive, setConfirmDestructive] = useState(false);

  const [plan, setPlan] = useState(null);
  const [banner, setBanner] = useState(null);

  const currentCriteria = () => ({
    titleQuery,
    labelFilter,
    excludeLabel,
    staleDays: Number(staleDays || 0),
    statusFilter: 'current',
  });

  const currentActionPayload = () => ({
    type: actionType,
    labels: labelsInput,
    oldLabel,
    newLabel,
    targetParentId,
    confirmDestructive,
  });

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const data = await invoke('getBootstrap');
        setSpaces(data.spaces || []);
        setSpaceKey(data.defaultSpaceKey || '');
        setPages(data.pageData?.pages || []);
        setTotalInSpace(data.pageData?.totalInSpace || 0);
        setAuditLogs(data.auditLogs || []);
      } catch (err) {
        setBanner({ appearance: 'error', title: 'Failed to load SpaceSweep', body: err.message });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const refreshPages = async (nextSpaceKey = spaceKey) => {
    if (!nextSpaceKey) return;
    setBusy(true);
    setPlan(null);
    setBanner(null);
    try {
      const res = await invoke('listSpacePages', {
        spaceKey: nextSpaceKey,
        criteria: currentCriteria(),
      });
      setPages(res.pages || []);
      setTotalInSpace(res.totalInSpace || 0);
      setSelectedIds([]);
    } catch (err) {
      setBanner({ appearance: 'error', title: 'Failed to load pages', body: err.message });
    } finally {
      setBusy(false);
    }
  };

  const togglePage = (id) => {
    setPlan(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePreview = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const p = await invoke('previewBulkAction', {
        spaceKey,
        pageIds: selectedIds,
        action: currentActionPayload(),
      });
      setPlan(p);
    } catch (err) {
      setPlan(null);
      setBanner({ appearance: 'error', title: 'Dry-run preview failed', body: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleExecute = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await invoke('executeBulkAction', {
        spaceKey,
        pageIds: selectedIds,
        action: currentActionPayload(),
        criteria: currentCriteria(),
      });
      setPlan(null);
      setSelectedIds([]);
      setConfirmDestructive(false);
      if (res.pageData) {
        setPages(res.pageData.pages || []);
        setTotalInSpace(res.pageData.totalInSpace || 0);
      }
      if (res.auditLogs) setAuditLogs(res.auditLogs);
      setBanner({
        appearance: res.failed === 0 ? 'confirmation' : 'warning',
        title: `Bulk action completed: ${res.succeeded} succeeded, ${res.failed} failed`,
        body:
          res.errors?.length > 0
            ? res.errors.join(' | ')
            : `Updated space ${spaceKey} and recorded run in the immutable audit log.`,
      });
    } catch (err) {
      setBanner({ appearance: 'error', title: 'Execution failed', body: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.400">
        <Inline space="space.200" alignBlock="center">
          <Spinner size="medium" />
          <Text>Loading Confluence spaces and page inventory...</Text>
        </Inline>
      </Box>
    );
  }

  const spaceOptions = spaces.map((s) => ({ label: `${s.key} — ${s.name}`, value: s.key }));
  const parentOptions = pages.map((p) => ({ label: `${p.title} (#${p.id})`, value: p.id }));

  const auditHead = {
    cells: [
      { key: 'time', content: 'Timestamp' },
      { key: 'status', content: 'Status' },
      { key: 'space', content: 'Space' },
      { key: 'action', content: 'Action' },
      { key: 'risk', content: 'Risk' },
      { key: 'details', content: 'Details' },
    ],
  };

  const auditRows = auditLogs.map((l) => ({
    key: l.id,
    cells: [
      { key: 'time', content: (l.timestamp || '').replace('T', ' ').slice(0, 19) },
      {
        key: 'status',
        content: (
          <Lozenge appearance={l.status === 'success' ? 'success' : l.status === 'partial' ? 'moved' : 'removed'}>
            {(l.status || 'info').toUpperCase()}
          </Lozenge>
        ),
      },
      { key: 'space', content: l.spaceKey || '-' },
      { key: 'action', content: l.actionType || '-' },
      {
        key: 'risk',
        content: (
          <Lozenge appearance={l.riskLevel === 'HIGH' ? 'removed' : l.riskLevel === 'MEDIUM' ? 'moved' : 'default'}>
            {l.riskLevel || 'LOW'}
          </Lozenge>
        ),
      },
      { key: 'details', content: l.details || '-' },
    ],
  }));

  return (
    <Box padding="space.300">
      <Stack space="space.300">
        <Stack space="space.100">
          <Inline space="space.150" alignBlock="center">
            <Heading as="h1">SpaceSweep — Bulk Content &amp; Space Hygiene</Heading>
            <Lozenge appearance="success">Runs on Atlassian</Lozenge>
            <Lozenge appearance="inprogress">Native Forge</Lozenge>
          </Inline>
          <Text>
            Bulk label management, stale page cleanup, reversible archiving, and parent moves for Confluence Cloud—with mandatory dry-run previews and zero external data egress.
          </Text>
        </Stack>

        <Inline space="space.200">
          <Lozenge appearance="default">{`${spaces.length} Spaces`}</Lozenge>
          <Lozenge appearance="inprogress">{`${totalInSpace} Pages in ${spaceKey || 'Space'}`}</Lozenge>
          <Lozenge appearance="success">{`${selectedIds.length} Selected`}</Lozenge>
          <Lozenge appearance="default">{`${auditLogs.length} Audit Runs`}</Lozenge>
        </Inline>

        {banner && (
          <SectionMessage title={banner.title} appearance={banner.appearance}>
            <Text>{banner.body}</Text>
          </SectionMessage>
        )}

        <Tabs id="spacesweep-tabs">
          <TabList>
            <Tab>Bulk Operations</Tab>
            <Tab>Audit Log</Tab>
          </TabList>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Stack space="space.300">
                {/* 1. Space & Filter Controls */}
                <Box padding="space.250" backgroundColor="elevation.surface.sunken">
                  <Stack space="space.200">
                    <Heading as="h3">1. Filter Pages in Space</Heading>
                    <Stack space="space.050">
                      <Label labelFor="swp-space">Confluence Space</Label>
                      <Select
                        inputId="swp-space"
                        options={spaceOptions}
                        value={spaceOptions.find((o) => o.value === spaceKey) || null}
                        onChange={(opt) => {
                          const nextKey = opt ? opt.value : '';
                          setSpaceKey(nextKey);
                          refreshPages(nextKey);
                        }}
                      />
                    </Stack>

                    <Inline space="space.200">
                      <Stack space="space.050">
                        <Label labelFor="swp-title">Title Contains</Label>
                        <Textfield
                          id="swp-title"
                          placeholder="e.g., PRD or Runbook"
                          value={titleQuery}
                          onChange={(e) => setTitleQuery(e.target.value)}
                        />
                      </Stack>
                      <Stack space="space.050">
                        <Label labelFor="swp-label">Has Label</Label>
                        <Textfield
                          id="swp-label"
                          placeholder="e.g., legacy"
                          value={labelFilter}
                          onChange={(e) => setLabelFilter(e.target.value)}
                        />
                      </Stack>
                      <Stack space="space.050">
                        <Label labelFor="swp-exclude">Protect Label (Exclude)</Label>
                        <Textfield
                          id="swp-exclude"
                          placeholder="evergreen"
                          value={excludeLabel}
                          onChange={(e) => setExcludeLabel(e.target.value)}
                        />
                      </Stack>
                      <Stack space="space.050">
                        <Label labelFor="swp-stale">Stale Age Filter</Label>
                        <Select
                          inputId="swp-stale"
                          options={STALE_OPTIONS}
                          value={STALE_OPTIONS.find((o) => o.value === staleDays)}
                          onChange={(opt) => setStaleDays(opt ? opt.value : '0')}
                        />
                      </Stack>
                    </Inline>

                    <Inline space="space.150">
                      <Button appearance="primary" isLoading={busy} onClick={() => refreshPages(spaceKey)}>
                        Apply Filters
                      </Button>
                      <Button
                        appearance="default"
                        onClick={() => setSelectedIds(pages.map((p) => p.id))}
                        isDisabled={pages.length === 0}
                      >
                        {`Select All (${pages.length})`}
                      </Button>
                      <Button
                        appearance="subtle"
                        onClick={() => {
                          setSelectedIds([]);
                          setPlan(null);
                        }}
                        isDisabled={selectedIds.length === 0}
                      >
                        Clear Selection
                      </Button>
                    </Inline>
                  </Stack>
                </Box>

                {/* 2. Page Selection List */}
                <Stack space="space.150">
                  <Heading as="h3">{`2. Matched Pages (${pages.length})`}</Heading>
                  {pages.length === 0 ? (
                    <SectionMessage title="No pages match the active filters" appearance="information">
                      <Text>Relax the title, label, or stale-days filter above and click Apply Filters.</Text>
                    </SectionMessage>
                  ) : (
                    pages.slice(0, 40).map((p) => (
                      <Box key={p.id} padding="space.150" backgroundColor="elevation.surface.raised">
                        <Inline space="space.200" alignBlock="center">
                          <Checkbox
                            label={p.title}
                            isChecked={selectedIds.includes(p.id)}
                            onChange={() => togglePage(p.id)}
                          />
                          <Lozenge appearance={p.daysSinceUpdate >= 90 ? 'moved' : 'default'}>
                            {`${p.daysSinceUpdate}d ago`}
                          </Lozenge>
                          {(p.labels || []).slice(0, 4).map((lbl) => (
                            <Lozenge key={`${p.id}-${lbl}`} appearance="inprogress">
                              {lbl}
                            </Lozenge>
                          ))}
                        </Inline>
                      </Box>
                    ))
                  )}
                </Stack>

                {/* 3. Bulk Action Studio */}
                <Box padding="space.250" backgroundColor="elevation.surface.sunken">
                  <Stack space="space.200">
                    <Heading as="h3">{`3. Configure Bulk Action (${selectedIds.length} selected)`}</Heading>

                    <Stack space="space.050">
                      <Label labelFor="swp-action">Action Type</Label>
                      <Select
                        inputId="swp-action"
                        options={ACTION_OPTIONS}
                        value={ACTION_OPTIONS.find((a) => a.value === actionType)}
                        onChange={(opt) => {
                          setActionType(opt.value);
                          setPlan(null);
                        }}
                      />
                    </Stack>

                    {(actionType === 'ADD_LABELS' || actionType === 'REMOVE_LABELS') && (
                      <Stack space="space.050">
                        <Label labelFor="swp-labels-input">Labels (comma-separated)</Label>
                        <Textfield
                          id="swp-labels-input"
                          placeholder="e.g., q4-reviewed, governance"
                          value={labelsInput}
                          onChange={(e) => setLabelsInput(e.target.value)}
                        />
                      </Stack>
                    )}

                    {actionType === 'REPLACE_LABEL' && (
                      <Inline space="space.200">
                        <Stack space="space.050">
                          <Label labelFor="swp-old-lbl">Old Label</Label>
                          <Textfield
                            id="swp-old-lbl"
                            placeholder="e.g., draft-2025"
                            value={oldLabel}
                            onChange={(e) => setOldLabel(e.target.value)}
                          />
                        </Stack>
                        <Stack space="space.050">
                          <Label labelFor="swp-new-lbl">New Label</Label>
                          <Textfield
                            id="swp-new-lbl"
                            placeholder="e.g., verified-2026"
                            value={newLabel}
                            onChange={(e) => setNewLabel(e.target.value)}
                          />
                        </Stack>
                      </Inline>
                    )}

                    {actionType === 'MOVE_PAGES' && (
                      <Stack space="space.050">
                        <Label labelFor="swp-parent">Target Parent Page</Label>
                        <Select
                          inputId="swp-parent"
                          options={parentOptions}
                          value={parentOptions.find((o) => o.value === targetParentId) || null}
                          onChange={(opt) => setTargetParentId(opt ? opt.value : '')}
                        />
                      </Stack>
                    )}

                    {actionType === 'DELETE_PAGES' && (
                      <Checkbox
                        label="I confirm moving the selected pages to Space Trash"
                        isChecked={confirmDestructive}
                        onChange={(e) => setConfirmDestructive(e.target.checked)}
                      />
                    )}

                    <Inline space="space.150">
                      <Button
                        appearance="default"
                        isLoading={busy}
                        isDisabled={selectedIds.length === 0}
                        onClick={handlePreview}
                      >
                        Preview Dry-Run Plan
                      </Button>
                      <Button
                        appearance={actionType === 'DELETE_PAGES' ? 'danger' : 'primary'}
                        isLoading={busy}
                        isDisabled={!plan || plan.affectedCount === 0}
                        onClick={handleExecute}
                      >
                        {plan ? `Execute on ${plan.affectedCount} Page(s)` : 'Preview Required First'}
                      </Button>
                    </Inline>

                    {plan && (
                      <SectionMessage
                        title={`Dry-Run Plan (${plan.riskLevel} RISK): ${plan.affectedCount} page(s) to update, ${plan.skippedCount} skipped`}
                        appearance={plan.riskLevel === 'HIGH' ? 'error' : plan.riskLevel === 'MEDIUM' ? 'warning' : 'information'}
                      >
                        <Stack space="space.050">
                          {plan.operations.slice(0, 12).map((op) => (
                            <Text key={op.pageId}>{`• ${op.title} (#${op.pageId}): ${op.summary}`}</Text>
                          ))}
                          {plan.skipped.slice(0, 6).map((sk) => (
                            <Text key={`sk-${sk.pageId}`}>{`• [SKIP] ${sk.title}: ${sk.reason}`}</Text>
                          ))}
                        </Stack>
                      </SectionMessage>
                    )}
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Stack space="space.200">
                <Heading as="h3">Immutable Bulk Operations Audit Trail</Heading>
                {auditRows.length === 0 ? (
                  <Text>No bulk operations executed yet.</Text>
                ) : (
                  <DynamicTable head={auditHead} rows={auditRows} rowsPerPage={15} />
                )}
              </Stack>
            </Box>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<SweepApp />);
