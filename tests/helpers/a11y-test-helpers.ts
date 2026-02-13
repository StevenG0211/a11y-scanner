import { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import {
    scanPageRaw,
    RawAxeResults,
} from '../../utils/a11y-helpers';

export async function runWcagAAScan(page: Page): Promise<RawAxeResults> {
    return scanPageRaw(page, { tags: ['wcag22a', 'wcag22aa'] });
}

export function expectNoCriticalViolations(
    results: RawAxeResults,
    message?: string
): void {
    const critical = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(
        critical,
        message ?? `Found ${critical.length} critical/serious violations`
    ).toHaveLength(0);
}

export async function runStandardA11yChecks(page: Page): Promise<void> {
    const checks = [
        { tags: ['wcag22a', 'wcag22aa'], label: 'WCAG AA' },
        { tags: ['cat.aria'], label: 'ARIA' },
        { tags: ['cat.color'], label: 'Color contrast' },
        { tags: ['cat.keyboard'], label: 'Keyboard' },
        { tags: ['cat.text-alternatives'], label: 'Text alternatives' },
    ];
    for (const { tags, label } of checks) {
        const results = await scanPageRaw(page, { tags });
        expectNoCriticalViolations(results, `${label} check failed`);
    }
}
