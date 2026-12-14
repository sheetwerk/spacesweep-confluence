# SpaceSweep — Bulk Content & Space Hygiene for Confluence

**Native `Runs on Atlassian` Forge app for bulk Confluence label management, stale page detection, safe bulk archiving, parent moves, and mandatory dry-run previews.**

Built as a modern, zero-egress Forge replacement for legacy Atlassian Connect bulk-action tools ahead of the **January 31, 2027 Connect End-of-Support** deadline.

## Core Capabilities

- **Smart Space Filtering**: Filter pages by title, existing label, staleness (untouched > 30/90/180/365 days), and a built-in **Protect Label shield** (e.g., never touch pages tagged `evergreen`).
- **6 Bulk Operations with Idempotent Dry-Run Preview**:
  - Bulk Add Labels / Bulk Remove Labels / Bulk Replace (Rename) Label
  - Safe Bulk Archive (reversible via Confluence native archive API)
  - Bulk Move under Target Parent Page (with automatic self-move guard)
  - Bulk Move to Trash (gated by explicit destructive confirmation)
- **Zero-Friction & Zero External Servers**: Runs natively on Atlassian Forge (`asApp()` authorized at installation, zero OAuth popups) and stores only lightweight audit logs inside Atlassian `@forge/kvs` (`Runs on Atlassian` eligible).
