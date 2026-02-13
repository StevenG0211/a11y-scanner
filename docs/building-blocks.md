# Building Blocks

Component overview and how they connect.

## Core Modules

### utils/scan-config-loader.ts

Loads and validates `scan-config.json`.

- `loadScanConfig(configPath?)` – Loads config, merges defaults, validates
- `resolveUrl(entry, baseUrl)` – Resolves full URL from path or url
- `slugify(name)` – Converts name to filename-safe slug
- `getActiveUrls(config)` – Returns non-skipped URLs

### utils/comprehensive-audit-helper.ts

Orchestrates the full audit flow for a single page.

- `runComprehensiveAudit(page, options)` – Main entry point
  - Runs axe scan
  - Calls `runCategorizedChecks()` for explicit category steps
  - Checks accesskeys
  - Captures violation screenshots
  - Generates JSON and MD reports
  - Writes to `reports/`
- `runCategorizedChecks(results, softExpect?)` – Filters violations by category, runs soft assertions

### utils/a11y-helpers.ts

Axe-core integration and WCAG utilities.

- `scanPageRaw(page, options)` – Runs axe in page context
- `TAG_PRESETS` – WCAG tag presets (STANDARD, FULL_AUDIT, etc.)
- `CATEGORY_TAGS` – Category tag constants
- `categorizeViolations()` – Splits into failures, best practices, AAA
- `checkAccesskeyUniqueness()` – Non-fatal accesskey check

### utils/screenshot-helper.ts

Captures screenshots of violation elements.

- `captureViolationScreenshots(page, violations, pageUrl, max?)` – Batch capture
- `ensureScreenshotDir()` – Creates `reports/test-screenshots/`

### scripts/generate-consolidated-report.ts

Aggregates per-page JSON reports.

- Discovers all `*-a11y-audit.json` in `reports/`
- Aggregates violations by severity and rule
- Generates `consolidated-a11y-report.html` and `.md`
- Creates ZIP archive

## Test Layer

### tests/a11y/url-scan.spec.ts

Data-driven test file.

- Loads config at module init
- Generates one test per URL
- Navigates, waits, calls `runComprehensiveAudit()` with `softExpect`
- Attaches category summary to test

### tests/fixtures/wcag-fixtures.ts

Playwright fixtures.

- `navigateAndLabel` – Navigate and wait for content
- `accesskeyCheck` – Optional accesskey check after each test
- Rule checks (aria-dialog-name, etc.) run after each test

## CLI Layer

### scan-urls.sh

Shell script entry point.

- Parses `--config` and `--auth`
- Sets `SCAN_CONFIG_PATH` and `USE_AUTH`
- Cleans old audit JSON files
- Runs `npx playwright test tests/a11y/url-scan.spec.ts`
- Runs `npm run report:generate`
- Prints report locations

## Data Flow

```
scan-config.json
       │
       ▼
url-scan.spec.ts ──► runComprehensiveAudit()
       │                      │
       │                      ├─► scanPageRaw() [axe-core]
       │                      ├─► runCategorizedChecks()
       │                      ├─► checkAccesskeyUniqueness()
       │                      ├─► captureViolationScreenshots()
       │                      └─► generateJsonReport() ──► *-a11y-audit.json
       │
       ▼
generate-consolidated-report.ts ──► consolidated-a11y-report.html, .md, .zip
```
