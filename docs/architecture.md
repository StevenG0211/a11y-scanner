# Architecture

This document describes how the accessibility scanner is built and how data flows through the system.

## Overview

The scanner uses a config-driven, single-scan approach:

1. **Configuration** – URLs and scan options are defined in `scan-config.json`
2. **Test runner** – Playwright runs one test per URL
3. **Single scan** – axe-core runs one comprehensive scan per page
4. **Categorized steps** – Results are filtered and reported by category (ARIA, Color, etc.)
5. **Report generation** – Individual JSON files are aggregated into a consolidated report

## Data Flow

```
┌──────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│  scan-config.json │     │  scan-urls.sh     │     │  url-scan.spec    │
│  + auth.json      │────▶│  or npm scripts   │────▶│  (Playwright)     │
└──────────────────┘     └──────────────────┘     └─────────┬────────┘
                                                             │
                                                             ▼
┌──────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│  reports/         │◀────│  generate-        │◀────│  comprehensive-  │
│  consolidated-    │     │  consolidated-    │     │  audit-helper     │
│  a11y-report.*   │     │  report.ts        │     │  (runComprehensive│
└──────────────────┘     └──────────────────┘     │   Audit)          │
                                                   └─────────┬────────┘
                                                             │
                                                             ▼
                                                   ┌──────────────────┐
                                                   │  axe-core        │
                                                   │  (injected)      │
                                                   │  + categorized   │
                                                   │    checks        │
                                                   └──────────────────┘
```

## Components

| Component | Role |
|-----------|------|
| `scan-config.json` | Defines URLs, base URL, auth, and scan options |
| `scan-urls.sh` | CLI entry point; parses flags, runs tests, triggers report generation |
| `url-scan.spec.ts` | Data-driven test; loads config, iterates URLs, calls `runComprehensiveAudit()` |
| `runComprehensiveAudit()` | Orchestrates: scan → categorize → screenshot → JSON/MD |
| `runCategorizedChecks()` | Filters violations by category; runs soft assertions for critical/serious |
| `generate-consolidated-report.ts` | Aggregates all `*-a11y-audit.json` files into HTML/MD |

## Execution Order

For each URL in the config:

1. **Navigate** – `page.goto()` to the URL
2. **Wait** – `networkidle` or `domcontentloaded`; optional `waitFor` selector
3. **Scan** – axe-core `FULL_AUDIT` (all WCAG + category tags)
4. **Categorized checks** – Filter violations by category; run soft assertions
5. **Accesskey check** – Collect accesskey usage
6. **Screenshots** – Capture violation elements
7. **Write** – `{name}-a11y-audit.json` and `{name}-a11y-audit.md`

After all URLs:

8. **Consolidate** – `generate-consolidated-report.ts` reads all JSON files
9. **Output** – `consolidated-a11y-report.html`, `.md`, and ZIP

## Soft Assertions

Category checks use Playwright's `expect.soft()`. If a category has critical or serious violations, the soft assertion fails, but execution continues. All categories are evaluated, and the test is marked failed at the end if any soft assertions failed.
