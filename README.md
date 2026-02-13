# Accessibility Audit Suite

Configurable accessibility scanner using Playwright and axe-core. Scan any set of URLs with WCAG 2.2 compliance checks via a simple JSON config.

---

## Table of Contents

- [Overview](#overview)
- [Quick Start](#quick-start)
- [Usage](#usage)
- [Configuration](#configuration)
- [Authentication](#authentication)
- [Reports](#reports)
- [CLI Commands](#cli-commands)
- [Documentation](#documentation)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Troubleshooting](#troubleshooting)

---

## Overview

This project provides:

- **Configurable URL scanning** – Define URLs to scan in `scan-config.json`
- **WCAG 2.2** compliance testing at A, AA, and AAA levels
- **Granular category checks** – ARIA, Color Contrast, Keyboard, Forms, and more
- **Soft assertions** – All checks run to completion even when some fail
- **Automated screenshot capture** of accessibility violations
- **Multi-format reports** – JSON, Markdown, HTML
- **Consolidated cross-page reporting** with aggregated metrics

---

## Quick Start

```bash
# Clone and install
git clone <repository-url>
cd a11y-scanner
npm install
npm run install:browsers

# Configure your scan (interactive setup)
npm run config:setup

# Run the scan
./scan-urls.sh
```

---

## Usage

### Basic scan

```bash
./scan-urls.sh
```

Scans all URLs defined in `scan-config.json`, generates per-page reports, and consolidates them into a single HTML report.

### Custom config file

```bash
./scan-urls.sh --config my-urls.json
```

### With authentication

For sites requiring login:

```bash
# First, create auth state (one-time setup)
npx playwright codegen --save-storage=auth.json https://yoursite.com/login

# Then run scan (auth is auto-enabled if configured)
./scan-urls.sh
```

Authentication is **automatically enabled** when `auth.required` is set to `true` in your config file. You can also force it with the `--auth` flag:

```bash
./scan-urls.sh --auth  # Force auth regardless of config
```

### Via npm scripts

```bash
npm run scan:full        # Full scan + report generation
npm run report:generate  # Regenerate consolidated report from existing JSON
npm run report:serve     # Serve reports at http://localhost:3000
```

---

## Configuration

The scanner reads URLs and scan options from `scan-config.json`. You can configure it in two ways:

### Interactive Setup (Recommended)

```bash
npm run config:setup
```

This launches an interactive wizard that guides you through:
- Setting the base URL
- Selecting WCAG compliance levels (A, AA, AAA - multi-select)
- Configuring timeout and screenshot options
- Adding URLs to scan

If a config already exists, you can choose to:
- **Start fresh** - Replace all settings
- **Update settings** - Keep existing URLs, change other options
- **Add more URLs** - Keep everything, just add new pages

### Manual Configuration

Edit `scan-config.json` directly, or use a custom config with `./scan-urls.sh --config path/to/config.json`.

### Example `scan-config.json`

```json
{
  "scanConfig": {
    "wcagLevels": ["A", "AA"],
    "tags": ["wcag22a", "wcag22aa"],
    "timeout": 30000,
    "maxScreenshotsPerViolation": 3
  },
  "baseUrl": "https://www.example.com",
  "auth": {
    "required": false,
    "storagePath": "./auth.json"
  },
  "urls": [
    { "name": "Homepage", "path": "/", "waitFor": "header" },
    { "name": "Products", "path": "/products", "waitFor": ".product-grid" },
    { "name": "External", "url": "https://other-site.com/page", "waitFor": "main" }
  ]
}
```

### Property Reference

#### Root

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `scanConfig` | object | Yes | WCAG and scan options |
| `baseUrl` | string | Yes* | Base URL for relative paths. Required if any URL uses `path` instead of `url` |
| `auth` | object | No | Authentication settings (see below) |
| `urls` | array | Yes | List of URLs to scan |

#### `scanConfig`

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `wcagLevels` | `("A" \| "AA" \| "AAA")[]` | `["A", "AA"]` | WCAG conformance levels to test (multi-select) |
| `tags` | string[] | Auto-generated | Axe-core tags (auto-generated from `wcagLevels` if not provided) |
| `timeout` | number | `30000` | Navigation timeout in milliseconds |
| `maxScreenshotsPerViolation` | number | `3` | Max screenshots captured per violation type |

**WCAG Level to Tags Mapping:**
- `A` → `wcag22a`
- `AA` → `wcag22aa`
- `AAA` → `wcag22aaa`

#### `auth`

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `required` | boolean | `false` | Whether authenticated sessions are required |
| `storagePath` | string | `"./auth.json"` | Path to Playwright storage state file (created via `npx playwright codegen --save-storage=auth.json`) |

Use `./scan-urls.sh --auth` when authentication is required.

#### `urls[]` (each entry)

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `name` | string | Yes | Display name used in reports and filenames |
| `path` | string | No* | Relative path (combined with `baseUrl`). Use for pages on your base domain |
| `url` | string | No* | Full URL. Use for external sites or when you need an absolute URL |
| `waitFor` | string | No | CSS selector to wait for before scanning. Helps avoid scanning before content loads |
| `skip` | boolean | No | Set to `true` to exclude this URL from the scan |

*Each entry must have either `path` or `url`. If both are present, `url` takes precedence.

### URL resolution

- **`path` only**: `baseUrl` + `path` → e.g. `https://example.com` + `/products` → `https://example.com/products`
- **`url` only**: Use `url` as-is (for external or full URLs)
- **Both**: `url` overrides `path`

See [docs/configuration.md](docs/configuration.md) for the full schema and environment overrides.

---

## Authentication

For sites that require login (e.g., admin dashboards, member areas), you need to create an authentication file that stores your session cookies.

### Step 1: Generate the auth.json file

Run this command, replacing the URL with your site's login page:

```bash
npx playwright codegen --save-storage=auth.json https://yoursite.com/login
```

### Step 2: Log in manually

1. A **browser window** will open along with a Playwright Inspector panel
2. Navigate to your login page if not already there
3. **Enter your credentials** and log in as you normally would
4. **Wait** until the login completes and you see the authenticated state (e.g., dashboard, user menu, etc.)
5. **Close the browser window** (click the X or Cmd/Ctrl+W)

### Step 3: Verify the file was created

After closing the browser, check that `auth.json` was created in your project root:

```bash
ls -la auth.json
```

The file contains your session cookies and localStorage data (approximately 100-200 lines of JSON).

### Step 4: Enable authentication in your config

Either run the interactive setup:

```bash
npm run config:setup
# Select "Update settings" → Answer "Yes" to authentication
```

Or manually edit `scan-config.json`:

```json
{
  "auth": {
    "required": true,
    "storagePath": "./auth.json"
  }
}
```

### Step 5: Run the scan

```bash
./scan-urls.sh
```

When `auth.required` is `true` in your config, authentication is **automatically enabled**. You'll see:

```
Authentication: Enabled
  (via config: auth.required=true)
```

No need to pass `--auth` manually—the script reads your config settings.

### Important Notes

- **Auto-detection**: The script automatically enables auth when `auth.required: true` is set in your config. The `--auth` flag can still be used to force authentication regardless of config.
- **Session expiration**: The `auth.json` file contains session cookies that will expire. Regenerate it when your scans start failing due to authentication issues.
- **Security**: The `auth.json` file contains sensitive session data. It's already in `.gitignore` by default—never commit it to version control.
- **Multiple environments**: Create separate auth files for different environments (e.g., `auth-staging.json`, `auth-prod.json`) and update the `storagePath` in your config accordingly.

---

## Reports

After running a scan:

| Location | Description |
|----------|-------------|
| `reports/*-a11y-audit.json` | Per-page audit data |
| `reports/consolidated-a11y-report.html` | Interactive dashboard |
| `reports/consolidated-a11y-report.md` | Markdown summary |
| `reports/a11y-audit-report-*.zip` | ZIP archive of all reports |

**View the HTML report:**

```bash
open reports/consolidated-a11y-report.html
# or
npm run report:serve
```

---

## CLI Commands

| Command | Description |
|---------|-------------|
| `npm run config:setup` | Interactive configuration wizard |
| `./scan-urls.sh` | Run full scan (auto-enables auth if configured) |
| `./scan-urls.sh --config <path>` | Use custom config file |
| `./scan-urls.sh --auth` | Force authentication (overrides config) |
| `./scan-urls.sh --help` | Show help |
| `npm run scan:full` | Same as `./scan-urls.sh` |
| `npm run report:generate` | Regenerate consolidated report |
| `npm run report:serve` | Serve reports at localhost:3000 |
| `npm run install:browsers` | Install Chromium |

---

## Documentation

Detailed documentation is in the `/docs` folder:

| Document | Description |
|----------|-------------|
| [docs/architecture.md](docs/architecture.md) | System flow and data pipeline |
| [docs/configuration.md](docs/configuration.md) | Full `scan-config.json` schema |
| [docs/category-checks.md](docs/category-checks.md) | Accessibility categories and checks |
| [docs/building-blocks.md](docs/building-blocks.md) | Component overview and how they connect |

---

## Technology Stack

| Technology | Purpose |
|------------|---------|
| **Playwright** | Browser automation and test runner |
| **axe-core** | Accessibility testing engine |
| **TypeScript** | Type-safe development |
| **archiver** | ZIP archive generation |
| **serve** | Local report server |

---

## Project Structure

```
├── scan-config.json              # URL list and scan options
├── scan-urls.sh                  # CLI entry point
├── config.ts                     # Centralized paths
├── tests/
│   ├── fixtures/
│   │   └── wcag-fixtures.ts      # Playwright fixtures
│   ├── helpers/
│   │   ├── a11y-test-helpers.ts
│   │   └── heading-structure-helper.ts
│   └── a11y/
│       └── url-scan.spec.ts      # Data-driven URL scanner
├── utils/
│   ├── a11y-helpers.ts           # WCAG tags, scan utilities
│   ├── scan-config-loader.ts     # Config loading and validation
│   ├── comprehensive-audit-helper.ts  # Audit orchestration
│   └── screenshot-helper.ts     # Violation screenshots
├── scripts/
│   ├── setup-config.ts              # Interactive config wizard
│   └── generate-consolidated-report.ts
├── docs/                         # Documentation
├── reports/                      # Generated reports
└── playwright.config.ts
```

---

## Troubleshooting

### Common Issues

#### Tests timeout on pages with video

```typescript
// Increase timeout for specific tests
test.setTimeout(60000);

// Use domcontentloaded instead of networkidle
await page.waitForLoadState('domcontentloaded');
```

#### Element not found for screenshot

The screenshot helper gracefully falls back to viewport screenshot if element capture fails.

#### CI failures due to missing browsers

```bash
npx playwright install chromium --with-deps
```

#### Reports not generating

Ensure the scan completes (even with failures) before running report generation. Use `./scan-urls.sh` which runs both, or manually:

```bash
npm run scan:full
# or
npm run report:generate  # If JSON files already exist
```

---

## License

MIT

---

*Accessibility Audit Suite*
