# Configuration Reference

Full schema for `scan-config.json` and how to use it.

## Interactive Setup

The easiest way to configure the scanner is with the interactive wizard:

```bash
npm run config:setup
```

This guides you through all configuration options with sensible defaults. When run against an existing config, you can choose to:

- **Start fresh** - Replace all settings
- **Update settings** - Modify options while keeping existing URLs
- **Add more URLs** - Keep everything, just add new pages to scan

A backup (`scan-config.backup.json`) is automatically created before overwriting.

## File Location

- **Default**: `./scan-config.json` in the project root
- **Custom**: Use `./scan-urls.sh --config path/to/config.json` or set `SCAN_CONFIG_PATH` env var

## Schema

### Root Object

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `scanConfig` | object | Yes | WCAG and scan options |
| `baseUrl` | string | Yes* | Base URL for relative paths (*required if urls use `path`) |
| `auth` | object | No | Authentication settings |
| `urls` | array | Yes | List of URLs to scan |

### scanConfig

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `wcagLevels` | `('A' \| 'AA' \| 'AAA')[]` | `['A', 'AA']` | WCAG conformance levels to test (select multiple) |
| `tags` | string[] | Auto-generated | Axe-core tags to run (auto-generated from `wcagLevels` if not provided) |
| `timeout` | number | `30000` | Navigation timeout in milliseconds |
| `maxScreenshotsPerViolation` | number | `3` | Max screenshots per violation type |

#### WCAG Levels

You can select any combination of WCAG levels:

| Level | Tag | Description |
|-------|-----|-------------|
| `A` | `wcag22a` | Basic accessibility (minimum conformance) |
| `AA` | `wcag22aa` | Standard accessibility (recommended) |
| `AAA` | `wcag22aaa` | Highest accessibility (enhanced) |

**Example configurations:**

```json
// Test A and AA (recommended default)
"wcagLevels": ["A", "AA"]

// Test only level A (basic)
"wcagLevels": ["A"]

// Test all levels including AAA
"wcagLevels": ["A", "AA", "AAA"]
```

> **Note:** The old `wcagLevel` (singular) field is still supported for backward compatibility but deprecated. Use `wcagLevels` (array) for new configurations.

### auth

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `required` | boolean | `false` | Whether auth is required (auto-enables auth when running scans) |
| `storagePath` | string | `'./auth.json'` | Path to Playwright storage state file |

When `required` is `true`, the scan script automatically enables authentication without needing the `--auth` flag. The script reads this value from your config and uses the specified `storagePath` for the session file.

### urls[] (UrlEntry)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | Display name (used in reports and filenames) |
| `path` | string | No* | Relative path (combined with baseUrl) |
| `url` | string | No* | Full URL (overrides baseUrl + path) |
| `waitFor` | string | No | CSS selector to wait for before scanning |
| `skip` | boolean | No | Set `true` to skip this URL |

*Each entry must have either `path` or `url`.

## Example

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
    {
      "name": "Homepage",
      "path": "/",
      "waitFor": "header"
    },
    {
      "name": "Products",
      "path": "/products",
      "waitFor": ".product-grid"
    },
    {
      "name": "External Blog",
      "url": "https://blog.example.com",
      "waitFor": "main"
    },
    {
      "name": "Skipped Page",
      "path": "/beta",
      "skip": true
    }
  ]
}
```

## URL Resolution

- **path only**: `baseUrl` + `path` (e.g. `https://example.com` + `/products` → `https://example.com/products`)
- **url only**: Use `url` as-is (for external or full URLs)
- **Both**: `url` takes precedence over `path`

## Environment Overrides

| Variable | Description |
|----------|-------------|
| `SCAN_CONFIG_PATH` | Path to config file (used by `scan-urls.sh --config`) |
| `USE_AUTH` | Set to `true` to enable auth (used by `scan-urls.sh --auth`) |
| `AUTH_PATH` | Path to auth storage file (default: `./auth.json`) |
