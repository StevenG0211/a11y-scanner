# Category Checks

The scanner runs 10 explicit category checks after each page scan. Each category filters violations from the full axe-core results and reports them as a separate step.

## Categories

| Category | Tag | Description |
|----------|-----|-------------|
| **ARIA Implementation** | `cat.aria` | ARIA attributes, roles, and semantics |
| **Color Contrast** | `cat.color` | Color contrast ratios (WCAG 1.4.3, 1.4.6, 1.4.11) |
| **Keyboard Navigation** | `cat.keyboard` | Keyboard operability and focus |
| **Text Alternatives** | `cat.text-alternatives` | Alt text, labels, and accessible names |
| **Semantics & Headings** | `cat.semantics` | Heading structure, landmarks, semantic HTML |
| **Forms** | `cat.forms` | Form labels, error handling, autocomplete |
| **Tables** | `cat.tables` | Table headers, captions, scope |
| **Language** | `cat.language` | `lang` attribute and language detection |
| **Name, Role, Value** | `cat.name-role-value` | Accessible names and ARIA roles |
| **Structure** | `cat.structure` | Document structure and landmarks |

## How They Work

1. **Single scan** – axe-core runs once with `TAG_PRESETS.FULL_AUDIT` (all WCAG + all categories)
2. **Filter** – Each category step filters violations that include its tag
3. **Report** – Issue count and severity are logged
4. **Soft assertion** – Critical/serious violations trigger a soft failure; execution continues

## Severity Levels

| Level | Behavior |
|-------|----------|
| **Critical** | Soft assertion fails; test fails at end |
| **Serious** | Soft assertion fails; test fails at end |
| **Moderate** | Logged; no assertion failure |
| **Minor** | Logged; no assertion failure |

## Example Output

```
Checking ARIA Implementation - 2 issues (1 serious, 1 minor)
Checking Color Contrast - 0 issues
Checking Keyboard Navigation - 1 issue (1 critical)  ← soft fail
Checking Text Alternatives - 0 issues
Checking Semantics & Headings - 1 issue (1 minor)
...
```

## Adding Categories

Categories are defined in `utils/comprehensive-audit-helper.ts` in the `CATEGORY_CHECKS` array. To add one:

1. Add the axe-core category tag (e.g. `cat.parsing`)
2. Add a `CategoryCheck` entry with `name`, `tag`, and `description`
