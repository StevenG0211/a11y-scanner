import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';
import { AccesskeyUsage } from '../utils/a11y-helpers';
import { REPORTS_DIR } from '../config';
import { loadScanConfig } from '../utils/scan-config-loader';

// Types for audit JSON structure
interface ViolationNode {
    html: string;
    target: string[];
    failureSummary?: string;
    screenshotPath?: string | null;
}

interface Violation {
    id: string;
    impact: 'minor' | 'moderate' | 'serious' | 'critical' | null;
    description: string;
    help: string;
    helpUrl: string;
    tags: string[];
    nodes: ViolationNode[];
}

// Use shared AccesskeyUsage type from a11y-helpers (summary and reference are optional in JSON reports)
type AccesskeyCheck = AccesskeyUsage;

interface AdditionalChecks {
    accesskeys?: AccesskeyCheck;
}

type BestPracticeAggregate = {
    id: string;
    label: string;
    pages: Set<string>;
    totalElements: number;
    reference: string;
    description?: string;
    help?: string;
};

const BEST_PRACTICE_RULE_METADATA: Record<string, { label: string; reference: string }> = {
    'heading-order': { label: 'Heading order', reference: 'https://dequeuniversity.com/rules/axe/4.7/heading-order?application=RuleDescription' },
    'empty-heading': { label: 'Empty heading', reference: 'https://dequeuniversity.com/rules/axe/4.7/empty-heading?application=RuleDescription' },
    'page-has-heading-one': { label: 'Page has heading one', reference: 'https://dequeuniversity.com/rules/axe/4.7/page-has-heading-one?application=RuleDescription' },
    'landmark-one-main': { label: 'Landmark one main', reference: 'https://dequeuniversity.com/rules/axe/4.7/landmark-one-main?application=RuleDescription' },
    'landmark-no-duplicate-banner': { label: 'Landmark duplicate banner', reference: 'https://dequeuniversity.com/rules/axe/4.7/landmark-no-duplicate-banner?application=RuleDescription' },
    'landmark-no-duplicate-contentinfo': { label: 'Landmark duplicate contentinfo', reference: 'https://dequeuniversity.com/rules/axe/4.7/landmark-no-duplicate-contentinfo?application=RuleDescription' },
    'landmark-no-duplicate-main': { label: 'Landmark duplicate main', reference: 'https://dequeuniversity.com/rules/axe/4.7/landmark-no-duplicate-main?application=RuleDescription' },
    region: { label: 'Region landmarks', reference: 'https://dequeuniversity.com/rules/axe/4.7/region?application=RuleDescription' },
    'skip-link': { label: 'Skip link', reference: 'https://dequeuniversity.com/rules/axe/4.7/skip-link?application=RuleDescription' },
    bypass: { label: 'Bypass blocks', reference: 'https://dequeuniversity.com/rules/axe/4.7/bypass?application=RuleDescription' },
    tabindex: { label: 'Tabindex', reference: 'https://dequeuniversity.com/rules/axe/4.7/tabindex?application=RuleDescription' },
    'aria-dialog-name': { label: 'ARIA dialog name', reference: 'https://dequeuniversity.com/rules/axe/4.7/aria-dialog-name?application=RuleDescription' },
    'aria-allowed-role': { label: 'ARIA allowed role', reference: 'https://dequeuniversity.com/rules/axe/4.7/aria-allowed-role?application=RuleDescription' },
    'aria-text': { label: 'ARIA text', reference: 'https://dequeuniversity.com/rules/axe/4.7/aria-text?application=RuleDescription' },
    'aria-treeitem-name': { label: 'ARIA treeitem name', reference: 'https://dequeuniversity.com/rules/axe/4.7/aria-treeitem-name?application=RuleDescription' },
    'image-redundant-alt': { label: 'Image redundant alt', reference: 'https://dequeuniversity.com/rules/axe/4.7/image-redundant-alt?application=RuleDescription' },
    'label-title-only': { label: 'Label title only', reference: 'https://dequeuniversity.com/rules/axe/4.7/label-title-only?application=RuleDescription' },
    'meta-viewport-large': { label: 'Meta viewport large', reference: 'https://dequeuniversity.com/rules/axe/4.7/meta-viewport-large?application=RuleDescription' },
    'presentation-role-conflict': { label: 'Presentation role conflict', reference: 'https://dequeuniversity.com/rules/axe/4.7/presentation-role-conflict?application=RuleDescription' },
    'scope-attr-valid': { label: 'Scope attribute valid', reference: 'https://dequeuniversity.com/rules/axe/4.7/scope-attr-valid?application=RuleDescription' },
};

interface AuditReport {
    url: string;
    timestamp: string;
    summary: {
        violations?: number;
        failures?: number;
        totalViolations?: number;
        bestPractices?: number;
        aaaRecommendations?: number;
        passes: number;
        incomplete: number;
        inapplicable: number;
    };
    additionalChecks?: AdditionalChecks;
    violationsByImpact: {
        critical: number;
        serious: number;
        moderate: number;
        minor: number;
    };
    violations: Violation[];
    bestPractices?: Violation[];
    aaaRecommendations?: Violation[];
    passes: Array<{ id: string; description: string; tags: string[] }>;
}

function getAuditFailureCount(report: AuditReport): number {
    return (
        report.summary.failures ??
        report.summary.violations ??
        report.summary.totalViolations ??
        (report.violations?.length ?? 0)
    );
}

function getAuditBestPracticeCount(report: AuditReport): number {
    return report.summary.bestPractices ?? report.bestPractices?.length ?? 0;
}

function getAuditAAACount(report: AuditReport): number {
    return report.summary.aaaRecommendations ?? report.aaaRecommendations?.length ?? 0;
}

function getAccesskeyInfo(report: AuditReport): AccesskeyCheck | undefined {
    return report.additionalChecks?.accesskeys;
}

function aggregateAccesskeyUsage(reports: AuditReport[]) {
    let pagesWithAccesskeys = 0;
    let pagesWithDuplicates = 0;
    let totalAccesskeys = 0;

    for (const report of reports) {
        const info = getAccesskeyInfo(report);
        if (info) {
            if (info.hasAccesskeys) {
                pagesWithAccesskeys += 1;
                totalAccesskeys += info.total;
            }
            if (info.duplicates?.length > 0) {
                pagesWithDuplicates += 1;
            }
        }
    }

    return { pagesWithAccesskeys, pagesWithDuplicates, totalAccesskeys };
}

function aggregateBestPractices(reports: AuditReport[]): Map<string, BestPracticeAggregate> {
    const map = new Map<string, BestPracticeAggregate>();

    for (const report of reports) {
        for (const bp of report.bestPractices ?? []) {
            const existing = map.get(bp.id);
            const meta = BEST_PRACTICE_RULE_METADATA[bp.id];
            if (existing) {
                existing.pages.add(report.url);
                existing.totalElements += bp.nodes?.length ?? 0;
            } else {
                map.set(bp.id, {
                    id: bp.id,
                    label: meta?.label || bp.id,
                    reference: meta?.reference || bp.helpUrl || '#',
                    pages: new Set([report.url]),
                    totalElements: bp.nodes?.length ?? 0,
                    description: bp.description,
                    help: bp.help,
                });
            }
        }
    }

    return map;
}

/**
 * Renders accesskey information as HTML
 * Uses shared AccesskeyUsage type from a11y-helpers
 */
function renderAccesskeyHtml(accesskeys?: AccesskeyCheck): string {
    if (!accesskeys) {
        return '<p style="color: var(--text-muted);">Accesskey data: not collected.</p>';
    }

    if (!accesskeys.hasAccesskeys) {
        return '<p style="color: var(--text-secondary);">Accesskeys not present (recommend adding discoverable keyboard shortcuts where helpful).</p>';
    }

    const duplicates = accesskeys.duplicates ?? [];
    const dupText =
        duplicates.length === 0
            ? 'Duplicates detected: none.'
            : `Duplicates detected: ${duplicates.map((d) => `"${d.value}" x${d.count}`).join(', ')}`;

    const reference = accesskeys.reference || 'https://dequeuniversity.com/rules/axe/4.7/accesskeys?application=RuleDescription';

    return `
        <div style="margin-top: 0.5rem;">
            <div style="color: var(--text-secondary);">Accesskeys present: ${accesskeys.total}</div>
            <div style="color: var(--text-secondary);">${dupText}</div>
            <div style="color: var(--accent-cyan); margin-top: 0.25rem;">
                <a href="${reference}" target="_blank" rel="noopener" style="color: var(--accent-cyan); text-decoration: none;">Deque - accesskeys →</a>
            </div>
        </div>
    `;
}

function renderBestPracticesHtml(bestPractices?: Violation[]): string {
    if (!bestPractices || bestPractices.length === 0) {
        return '<p style="color: var(--text-secondary);">Best practice issues: none detected.</p>';
    }

    const counts: Record<string, { total: number; sample: Violation }> = {};
    for (const bp of bestPractices) {
        if (!counts[bp.id]) {
            counts[bp.id] = { total: 0, sample: bp };
        }
        counts[bp.id].total += bp.nodes?.length ?? 0;
    }

    const entries = Object.entries(counts).sort((a, b) => b[1].total - a[1].total);

    const items = entries.slice(0, 5).map(([id, info]) => {
        const meta = BEST_PRACTICE_RULE_METADATA[id];
        const ref = meta?.reference || info.sample.helpUrl || '#';
        const label = meta?.label || id;
        return `<li><a href="${ref}" target="_blank" rel="noopener">${label}</a> — ${info.total} element(s)</li>`;
    });

    const more = entries.length > 5 ? `<li style="color: var(--text-muted);">...and ${entries.length - 5} more best-practice rule(s)</li>` : '';

    return `
        <div>
            <div style="color: var(--text-secondary); margin-bottom: 0.25rem;">Best practice issues: ${bestPractices.length}</div>
            <ul style="padding-left: 1.1rem; color: var(--text-primary); list-style: disc;">
                ${items.join('')}
                ${more}
            </ul>
        </div>
    `;
}

interface TestResult {
    title: string;
    status: 'expected' | 'unexpected' | 'skipped';
    duration: number;
    file: string;
}

interface TestResultsJson {
    stats: {
        startTime: string;
        duration: number;
        expected: number;
        skipped: number;
        unexpected: number;
        flaky: number;
    };
    suites: any[];
}

// Constants
const OUTPUT_FILE_MD = path.join(REPORTS_DIR, 'consolidated-a11y-report.md');
const OUTPUT_FILE_HTML = path.join(REPORTS_DIR, 'consolidated-a11y-report.html');

/**
 * Find all *-a11y-audit.json files in the reports directory
 */
function findAuditFiles(): string[] {
    if (!fs.existsSync(REPORTS_DIR)) {
        console.error('Reports directory not found:', REPORTS_DIR);
        return [];
    }

    const files = fs.readdirSync(REPORTS_DIR);
    return files
        .filter((f) => f.endsWith('-a11y-audit.json'))
        .map((f) => path.join(REPORTS_DIR, f));
}

/**
 * Parse an audit JSON file
 */
function parseAuditFile(filePath: string): AuditReport | null {
    try {
        const content = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(content) as AuditReport;
    } catch (error) {
        console.error(`Failed to parse ${filePath}:`, error);
        return null;
    }
}

/**
 * Parse the test-results.json file
 */
function parseTestResults(): TestResultsJson | null {
    const testResultsPath = path.join(REPORTS_DIR, 'test-results.json');
    if (!fs.existsSync(testResultsPath)) {
        console.warn('test-results.json not found');
        return null;
    }

    try {
        const content = fs.readFileSync(testResultsPath, 'utf-8');
        return JSON.parse(content) as TestResultsJson;
    } catch (error) {
        console.error('Failed to parse test-results.json:', error);
        return null;
    }
}

/**
 * Extract individual test results from nested suites
 */
function extractTestResults(suites: any[]): TestResult[] {
    const results: TestResult[] = [];

    function traverse(suites: any[]) {
        for (const suite of suites) {
            if (suite.specs) {
                for (const spec of suite.specs) {
                    for (const test of spec.tests || []) {
                        results.push({
                            title: spec.title,
                            status: test.status,
                            duration: test.results?.[0]?.duration || 0,
                            file: spec.file,
                        });
                    }
                }
            }
            if (suite.suites) {
                traverse(suite.suites);
            }
        }
    }

    traverse(suites);
    return results;
}

/**
 * WCAG level to axe-core tag mapping.
 * Axe-core uses various tag formats: wcag2a, wcag21a, wcag22a (Level A),
 * wcag2aa, wcag21aa, wcag22aa (Level AA), etc. Color contrast and other
 * rules may use wcag2aa/wcag21aa instead of wcag22aa.
 */
const WCAG_LEVEL_TAGS: Record<string, string[]> = {
    'wcag22a': ['wcag2a', 'wcag21a', 'wcag22a'],
    'wcag22aa': ['wcag2aa', 'wcag21aa', 'wcag22aa'],
    'wcag22aaa': ['wcag2aaa', 'wcag21aaa', 'wcag22aaa'],
};

function violationHasWcagLevel(violation: Violation, level: string): boolean {
    const tagsToCheck = WCAG_LEVEL_TAGS[level] || [level];
    return tagsToCheck.some((tag) => violation.tags.includes(tag));
}

/** Map user config levels (A, AA, AAA) to internal level keys */
const USER_LEVEL_TO_INTERNAL: Record<string, string> = {
    'A': 'wcag22a',
    'AA': 'wcag22aa',
    'AAA': 'wcag22aaa',
};

function isAaaOnlyViolation(v: Violation): boolean {
    return violationHasWcagLevel(v, 'wcag22aaa') &&
        !violationHasWcagLevel(v, 'wcag22a') &&
        !violationHasWcagLevel(v, 'wcag22aa');
}

function violationMatchesConfiguredLevels(v: Violation, configuredLevels: string[]): boolean {
    return configuredLevels.some((level) => violationHasWcagLevel(v, level));
}

/**
 * Aggregate violations across all audit reports
 */
function aggregateViolations(reports: AuditReport[]): {
    total: { critical: number; serious: number; moderate: number; minor: number };
    uniqueViolations: Map<string, Violation & { pages: string[] }>;
} {
    const total = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    const uniqueViolations = new Map<string, Violation & { pages: string[] }>();

    for (const report of reports) {
        total.critical += report.violationsByImpact.critical;
        total.serious += report.violationsByImpact.serious;
        total.moderate += report.violationsByImpact.moderate;
        total.minor += report.violationsByImpact.minor;

        for (const violation of report.violations) {
            const existing = uniqueViolations.get(violation.id);
            if (existing) {
                existing.pages.push(report.url);
                existing.nodes = [...existing.nodes, ...violation.nodes];
            } else {
                uniqueViolations.set(violation.id, {
                    ...violation,
                    pages: [report.url],
                });
            }
        }
    }

    return { total, uniqueViolations };
}

/**
 * Aggregate AAA-only violations from report.violations and report.aaaRecommendations
 */
function aggregateAaaRecommendations(reports: AuditReport[]): Map<string, Violation & { pages: string[] }> {
    const uniqueAaa = new Map<string, Violation & { pages: string[] }>();

    for (const report of reports) {
        const sources: Violation[] = [
            ...report.violations.filter((v) => isAaaOnlyViolation(v)),
            ...(report.aaaRecommendations ?? []),
        ];

        for (const violation of sources) {
            const existing = uniqueAaa.get(violation.id);
            if (existing) {
                existing.pages.push(report.url);
                existing.nodes = [...existing.nodes, ...violation.nodes];
            } else {
                uniqueAaa.set(violation.id, {
                    ...violation,
                    pages: [report.url],
                });
            }
        }
    }

    return uniqueAaa;
}

/**
 * Get configured WCAG levels from scan config (default: A, AA)
 */
function getConfiguredLevels(): string[] {
    try {
        const configPath = process.env.SCAN_CONFIG_PATH || undefined;
        const config = loadScanConfig(configPath);
        const levels = config.scanConfig.wcagLevels ?? ['A', 'AA'];
        return levels.map((l) => USER_LEVEL_TO_INTERNAL[l] ?? l);
    } catch {
        return ['wcag22a', 'wcag22aa'];
    }
}

/**
 * Generate the consolidated Markdown report
 */
function generateMarkdownReport(
    reports: AuditReport[],
    testResults: TestResultsJson | null,
    configuredLevels: string[]
): string {
    const lines: string[] = [];
    const timestamp = new Date().toLocaleString();
    const { total, uniqueViolations } = aggregateViolations(reports);

    // Split violations: main (configured levels) vs AAA-only
    const mainViolations = new Map<string, Violation & { pages: string[] }>();
    for (const [id, v] of uniqueViolations) {
        if (violationMatchesConfiguredLevels(v, configuredLevels)) {
            mainViolations.set(id, v);
        }
    }
    const uniqueAaa = aggregateAaaRecommendations(reports);

    // Recalculate totals from main violations only
    const mainTotal = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    for (const v of mainViolations.values()) {
        const impact = v.impact || 'minor';
        mainTotal[impact as keyof typeof mainTotal]++;
    }
    const accesskeyAgg = aggregateAccesskeyUsage(reports);
    const bestPracticeAgg = aggregateBestPractices(reports);
    const bestPracticePages = new Set<string>();
    let bestPracticeElements = 0;
    for (const bp of bestPracticeAgg.values()) {
        bp.pages.forEach((p) => bestPracticePages.add(p));
        bestPracticeElements += bp.totalElements;
    }

    // Header
    lines.push('# Consolidated A11Y Audit Report');
    lines.push('');
    lines.push(`**Generated:** ${timestamp}`);
    lines.push(`**Tool:** axe-core via Playwright`);
    lines.push(`**Pages Audited:** ${reports.length}`);
    lines.push('');
    lines.push('---');
    lines.push('');

    // Test Execution Summary
    lines.push('## Test Execution Summary');
    lines.push('');

    if (testResults) {
        const testList = extractTestResults(testResults.suites);
        const passed = testResults.stats.expected;
        const failed = testResults.stats.unexpected;
        const skipped = testResults.stats.skipped;
        const totalTests = passed + failed + skipped;
        const duration = (testResults.stats.duration / 1000).toFixed(2);

        lines.push('| Metric | Value |');
        lines.push('|--------|-------|');
        lines.push(`| Total Tests | ${totalTests} |`);
        lines.push(`| Passed | ${passed} |`);
        lines.push(`| Failed | ${failed} |`);
        lines.push(`| Skipped | ${skipped} |`);
        lines.push(`| Duration | ${duration}s |`);
        lines.push('');

        // Failed tests details
        const failedTests = testList.filter((t) => t.status === 'unexpected');
        if (failedTests.length > 0) {
            lines.push('### Failed Tests');
            lines.push('');
            for (const test of failedTests) {
                lines.push(`- **${test.title}** (${test.file})`);
            }
            lines.push('');
        }
    } else {
        lines.push('*Test results not available*');
        lines.push('');
    }

    lines.push('---');
    lines.push('');

    // Overall Accessibility Summary
    lines.push('## Overall Accessibility Summary');
    lines.push('');

    const totalViolations = mainTotal.critical + mainTotal.serious + mainTotal.moderate + mainTotal.minor;
    const totalPasses = reports.reduce((sum, r) => sum + r.summary.passes, 0);
    const totalIncomplete = reports.reduce((sum, r) => sum + r.summary.incomplete, 0);

    const totalBestPractices = reports.reduce((sum, r) => sum + getAuditBestPracticeCount(r), 0);
    const totalAAARecommendations = uniqueAaa.size;
    lines.push('| Metric | Count |');
    lines.push('|--------|-------|');
    lines.push(`| Total Violations (configured levels) | ${totalViolations} |`);
    lines.push(`| AAA Recommendations (Nice to Have) | ${totalAAARecommendations} |`);
    lines.push(`| Best Practice Recommendations | ${totalBestPractices} |`);
    lines.push(`| Total Passed Rules | ${totalPasses} |`);
    lines.push(`| Items Needing Review | ${totalIncomplete} |`);
    lines.push(`| Unique Violation Types | ${mainViolations.size} |`);
    lines.push('');

    // Additional Checks
    lines.push('### Additional Checks');
    lines.push('');
    lines.push(`- Accesskey usage: ${accesskeyAgg.pagesWithAccesskeys}/${reports.length} pages use accesskeys (total accesskeys found: ${accesskeyAgg.totalAccesskeys}).`);
    lines.push(`- Accesskey duplicates: ${accesskeyAgg.pagesWithDuplicates} page(s) contain duplicate accesskeys (recommend remediation).`);
    lines.push('- Reference: [Deque - accesskeys](https://dequeuniversity.com/rules/axe/4.7/accesskeys?application=RuleDescription)');
    lines.push(`- Best practices: ${bestPracticeAgg.size} rule(s) affected across ${bestPracticePages.size} page(s); ${bestPracticeElements} affected element(s).`);
    if (bestPracticeAgg.size > 0) {
        const topBP = Array.from(bestPracticeAgg.values())
            .sort((a, b) => b.totalElements - a.totalElements)
            .slice(0, 5);
        lines.push('  - Top best-practice rules:');
        for (const bp of topBP) {
            lines.push(`    - ${bp.label}: ${bp.totalElements} element(s) across ${bp.pages.size} page(s) ([ref](${bp.reference}))`);
        }
    }
    lines.push('');

    lines.push('### Violations by Severity (Aggregated)');
    lines.push('');
    lines.push('| Severity | Count | Status |');
    lines.push('|----------|-------|--------|');
    lines.push(`| Critical | ${mainTotal.critical} | ${mainTotal.critical === 0 ? '✅' : '🔴'} |`);
    lines.push(`| Serious | ${mainTotal.serious} | ${mainTotal.serious === 0 ? '✅' : '🟠'} |`);
    lines.push(`| Moderate | ${mainTotal.moderate} | ${mainTotal.moderate === 0 ? '✅' : '🟡'} |`);
    lines.push(`| Minor | ${mainTotal.minor} | ${mainTotal.minor === 0 ? '✅' : '🟢'} |`);
    lines.push('');

    lines.push('---');
    lines.push('');

    // Unique Violations Summary
    lines.push('## Unique Violations Summary');
    lines.push('');

    if (mainViolations.size === 0) {
        lines.push('No accessibility violations were found across all audited pages (for configured levels).');
    } else {
        // Group by impact
        const byImpact = {
            critical: [] as Array<Violation & { pages: string[] }>,
            serious: [] as Array<Violation & { pages: string[] }>,
            moderate: [] as Array<Violation & { pages: string[] }>,
            minor: [] as Array<Violation & { pages: string[] }>,
        };

        for (const violation of mainViolations.values()) {
            const impact = violation.impact || 'minor';
            byImpact[impact].push(violation);
        }

        for (const [impact, violations] of Object.entries(byImpact)) {
            if (violations.length > 0) {
                const icon = impact === 'critical' ? '🔴' : impact === 'serious' ? '🟠' : impact === 'moderate' ? '🟡' : '🟢';
                lines.push(`### ${icon} ${impact.charAt(0).toUpperCase() + impact.slice(1)} Violations`);
                lines.push('');

                for (const v of violations) {
                    lines.push(`#### ${v.id}`);
                    lines.push('');
                    lines.push(`**Description:** ${v.description}`);
                    lines.push('');
                    lines.push(`**Help:** ${v.help}`);
                    lines.push('');
                    lines.push(`**WCAG Tags:** ${v.tags.filter((t) => t.startsWith('wcag') || t.startsWith('section508')).join(', ') || 'N/A'}`);
                    lines.push('');
                    lines.push(`**Affected Pages:** ${[...new Set(v.pages)].length}`);
                    lines.push('');
                    lines.push(`**Total Affected Elements:** ${v.nodes.length}`);
                    lines.push('');
                    lines.push(`**More Info:** [${v.helpUrl}](${v.helpUrl})`);
                    lines.push('');

                    // Show sample affected elements (limit to 3)
                    lines.push('**Sample Affected Elements:**');
                    lines.push('');
                    for (const node of v.nodes.slice(0, 3)) {
                        lines.push('```html');
                        lines.push(node.html);
                        lines.push('```');
                        if (node.failureSummary) {
                            lines.push(`> ${node.failureSummary.replace(/\n/g, ' ')}`);
                        }
                        lines.push('');
                    }

                    if (v.nodes.length > 3) {
                        lines.push(`*... and ${v.nodes.length - 3} more affected elements*`);
                        lines.push('');
                    }
                }
            }
        }
    }

    lines.push('---');
    lines.push('');

    // Per-Page Breakdown
    lines.push('## Per-Page Breakdown');
    lines.push('');

    for (const report of reports) {
        const pageName = new URL(report.url).pathname || '/';
        lines.push(`### ${pageName}`);
        lines.push('');
        lines.push(`**URL:** ${report.url}`);
        lines.push('');
        lines.push(`**Audit Date:** ${new Date(report.timestamp).toLocaleString()}`);
        lines.push('');
        lines.push('| Metric | Value |');
        lines.push('|--------|-------|');
        const pageFailures = getAuditFailureCount(report);
        const pageBestPractices = getAuditBestPracticeCount(report);
        const pageAAARecommendations = getAuditAAACount(report);
        lines.push(`| WCAG A/AA Failures | ${pageFailures} |`);
        lines.push(`| AAA Recommendations (Nice to Have) | ${pageAAARecommendations} |`);
        lines.push(`| Best Practice Recommendations | ${pageBestPractices} |`);
        lines.push(`| Passed Rules | ${report.summary.passes} |`);
        lines.push(`| Incomplete | ${report.summary.incomplete} |`);
        lines.push('');
        lines.push('| Severity | Count |');
        lines.push('|----------|-------|');
        lines.push(`| Critical | ${report.violationsByImpact.critical} |`);
        lines.push(`| Serious | ${report.violationsByImpact.serious} |`);
        lines.push(`| Moderate | ${report.violationsByImpact.moderate} |`);
        lines.push(`| Minor | ${report.violationsByImpact.minor} |`);
        lines.push('');

        const accesskeys = getAccesskeyInfo(report);
        lines.push('**Additional Checks**');
        if (!accesskeys) {
            lines.push('- Accesskey data: not collected.');
        } else if (!accesskeys.hasAccesskeys) {
            lines.push('- Accesskeys not present (recommend adding discoverable keyboard shortcuts where helpful).');
        } else {
            lines.push(`- Accesskeys present: ${accesskeys.total}`);
            if (accesskeys.duplicates.length === 0) {
                lines.push('- Duplicates detected: none.');
            } else {
                const dupList = accesskeys.duplicates.map((d) => `"${d.value}" x${d.count}`).join(', ');
                lines.push(`- Duplicates detected: ${dupList}`);
            }
        }
        lines.push('- Reference: [Deque - accesskeys](https://dequeuniversity.com/rules/axe/4.7/accesskeys?application=RuleDescription)');
        lines.push('');
    }

    lines.push('---');
    lines.push('');

    // Recommendations
    lines.push('## Recommendations');
    lines.push('');
    lines.push('1. **Address Critical & Serious violations first** - These have the highest impact on users with disabilities');
    lines.push('2. **Review incomplete items** - Some checks require manual verification');
    lines.push('3. **Fix recurring issues** - Violations appearing on multiple pages may indicate systemic issues');
    lines.push('4. **Run regular automated scans** - Integrate into CI/CD pipeline to catch regressions');
    lines.push('5. **Conduct manual testing** - Automated tools catch ~30-40% of accessibility issues');
    lines.push('');

    // WCAG Compliance Quick Reference (only configured levels)
    lines.push('---');
    lines.push('');
    lines.push('## WCAG Compliance Quick Reference');
    lines.push('');
    lines.push('| Level | Status |');
    lines.push('|-------|--------|');

    for (const level of configuredLevels) {
        let violationsForLevel = 0;
        for (const violation of mainViolations.values()) {
            if (violationHasWcagLevel(violation, level)) {
                violationsForLevel++;
            }
        }
        const status = violationsForLevel === 0 ? '✅ PASS' : `⚠️ ${violationsForLevel} issue(s)`;
        lines.push(`| ${level.toUpperCase()} | ${status} |`);
    }
    lines.push('');

    // AAA Recommendations (informational when AAA not in config)
    if (uniqueAaa.size > 0) {
        const hasAaaInConfig = configuredLevels.includes('wcag22aaa');
        lines.push('## AAA Recommendations (Informational)');
        lines.push('');
        if (!hasAaaInConfig) {
            lines.push('*These are WCAG AAA-level issues. They are not part of your configured compliance levels but may be useful for future improvements.*');
            lines.push('');
        }
        lines.push(`| Rule | Impact | Pages |`);
        lines.push('|------|--------|-------|');
        for (const v of uniqueAaa.values()) {
            const impact = v.impact || 'minor';
            const pageCount = [...new Set(v.pages)].length;
            lines.push(`| ${v.id} | ${impact} | ${pageCount} |`);
        }
        lines.push('');
    }

    // Footer
    lines.push('---');
    lines.push('');
    lines.push('*Report generated by Accessibility Audit Suite*');

    return lines.join('\n');
}

/**
 * Escape HTML special characters
 */
function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Generate the consolidated HTML report with styling
 */
function generateHtmlReport(
    reports: AuditReport[],
    testResults: TestResultsJson | null,
    configuredLevels: string[]
): string {
    const timestamp = new Date().toLocaleString();
    const { total, uniqueViolations } = aggregateViolations(reports);

    // Split violations: main (configured levels) vs AAA-only
    const mainViolations = new Map<string, Violation & { pages: string[] }>();
    for (const [id, v] of uniqueViolations) {
        if (violationMatchesConfiguredLevels(v, configuredLevels)) {
            mainViolations.set(id, v);
        }
    }
    const uniqueAaa = aggregateAaaRecommendations(reports);

    // Recalculate totals from main violations only
    const mainTotal = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    for (const v of mainViolations.values()) {
        const impact = v.impact || 'minor';
        mainTotal[impact as keyof typeof mainTotal]++;
    }

    const totalViolations = mainTotal.critical + mainTotal.serious + mainTotal.moderate + mainTotal.minor;
    const totalPasses = reports.reduce((sum, r) => sum + r.summary.passes, 0);
    const totalIncomplete = reports.reduce((sum, r) => sum + r.summary.incomplete, 0);
    const totalAAARecommendations = uniqueAaa.size;
    const totalBestPractices = reports.reduce((sum, r) => sum + getAuditBestPracticeCount(r), 0);
    const accesskeyAgg = aggregateAccesskeyUsage(reports);
    const bestPracticeAgg = aggregateBestPractices(reports);
    const bestPracticeList = Array.from(bestPracticeAgg.values()).sort((a, b) => b.totalElements - a.totalElements);
    const bestPracticePages = new Set<string>();
    let bestPracticeElements = 0;
    for (const bp of bestPracticeList) {
        bp.pages.forEach((p) => bestPracticePages.add(p));
        bestPracticeElements += bp.totalElements;
    }

    // Test results data
    let testData = { totalTests: 0, passed: 0, failed: 0, skipped: 0, duration: '0' };
    let failedTests: TestResult[] = [];
    
    if (testResults) {
        const testList = extractTestResults(testResults.suites);
        testData = {
            totalTests: testResults.stats.expected + testResults.stats.unexpected + testResults.stats.skipped,
            passed: testResults.stats.expected,
            failed: testResults.stats.unexpected,
            skipped: testResults.stats.skipped,
            duration: (testResults.stats.duration / 1000).toFixed(2),
        };
        failedTests = testList.filter((t) => t.status === 'unexpected');
    }

    // Group violations by impact (main violations only)
    const byImpact = {
        critical: [] as Array<Violation & { pages: string[] }>,
        serious: [] as Array<Violation & { pages: string[] }>,
        moderate: [] as Array<Violation & { pages: string[] }>,
        minor: [] as Array<Violation & { pages: string[] }>,
    };

    for (const violation of mainViolations.values()) {
        const impact = violation.impact || 'minor';
        byImpact[impact].push(violation);
    }

    // WCAG compliance (only configured levels)
    const wcagCompliance = configuredLevels.map((level) => {
        let count = 0;
        for (const violation of mainViolations.values()) {
            if (violationHasWcagLevel(violation, level)) count++;
        }
        return { level: level.toUpperCase(), count, passed: count === 0 };
    });

    const hasAaaInConfig = configuredLevels.includes('wcag22aaa');
    const configuredLevelsLabel = configuredLevels.map((l) => l.toUpperCase().replace('WCAG22', 'WCAG 2.2 ')).join(', ');
    const accesskeyReference = '<a href="https://dequeuniversity.com/rules/axe/4.7/accesskeys?application=RuleDescription" target="_blank" rel="noopener">Deque - accesskeys</a>';
    const accesskeyUsageDetail =
        accesskeyAgg.totalAccesskeys > 0
            ? `${accesskeyAgg.totalAccesskeys} element(s) with accesskeys found. ${accesskeyReference}`
            : `No accesskeys detected. ${accesskeyReference}`;
    const accesskeyDuplicateDetail =
        accesskeyAgg.pagesWithDuplicates > 0
            ? `${accesskeyAgg.pagesWithDuplicates} page(s) contain duplicate accesskeys. Ensure values are unique per page. ${accesskeyReference}`
            : `No duplicate accesskeys detected. ${accesskeyReference}`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>A11Y Audit Report</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Outfit:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <style>
        :root {
            --bg-primary: #f7f9fc;
            --bg-secondary: #ffffff;
            --bg-tertiary: #eef1f7;
            --bg-card: #ffffff;
            --text-primary: #111827;
            --text-secondary: #374151;
            --text-muted: #4b5563;
            --accent-purple: #6b21a8;
            --accent-purple-dim: #8b5cf6;
            --accent-cyan: #0f4aa5;
            --accent-blue: #1d4ed8;
            --critical: #b91c1c;
            --critical-bg: rgba(185, 28, 28, 0.08);
            --serious: #c2410c;
            --serious-bg: rgba(194, 65, 12, 0.08);
            --moderate: #b45309;
            --moderate-bg: rgba(180, 83, 9, 0.08);
            --minor: #0f766e;
            --minor-bg: rgba(15, 118, 110, 0.08);
            --success: #15803d;
            --success-bg: rgba(21, 128, 61, 0.08);
            --border: #d1d5db;
            --border-light: #cbd5e1;
            --gradient-purple: linear-gradient(135deg, #eef2ff 0%, #e0f2fe 100%);
            --gradient-header: linear-gradient(135deg, rgba(13, 110, 253, 0.15) 0%, rgba(15, 74, 165, 0.08) 100%);
        }

        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: 'Outfit', -apple-system, BlinkMacSystemFont, sans-serif;
            background: var(--bg-primary);
            color: var(--text-primary);
            line-height: 1.6;
            min-height: 100vh;
        }

        a {
            color: var(--accent-blue);
            text-decoration: underline;
        }

        a:visited {
            color: #0b3b8c;
        }

        a:hover {
            color: var(--accent-cyan);
        }

        a:focus-visible {
            outline: 3px solid var(--accent-blue);
            outline-offset: 2px;
        }

        .container {
            max-width: 1400px;
            margin: 0 auto;
            padding: 2rem;
        }

        /* Header */
        header {
            background: var(--gradient-header);
            border-bottom: 1px solid var(--border);
            padding: 3rem 0;
            margin-bottom: 2rem;
        }

        header .container {
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 1.5rem;
        }

        .header-title {
            display: flex;
            align-items: center;
            gap: 1rem;
        }

        .header-title svg {
            width: 48px;
            height: 48px;
            color: var(--accent-purple);
        }

        h1 {
            font-size: 2rem;
            font-weight: 600;
            background: linear-gradient(135deg, var(--text-primary) 0%, var(--accent-purple) 100%);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
        }

        .header-meta {
            display: flex;
            gap: 2rem;
            color: var(--text-secondary);
            font-size: 0.875rem;
        }

        .header-meta span {
            display: flex;
            align-items: center;
            gap: 0.5rem;
        }

        /* Dashboard Grid */
        .dashboard-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
            gap: 1.5rem;
            margin-bottom: 2rem;
        }

        .stat-card {
            background: var(--bg-card);
            border: 1px solid var(--border);
            border-radius: 16px;
            padding: 1.5rem;
            transition: all 0.3s ease;
        }

        .stat-card:hover {
            border-color: var(--border-light);
            transform: translateY(-2px);
        }

        .stat-card-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 1rem;
        }

        .stat-card-title {
            font-size: 0.875rem;
            color: var(--text-secondary);
            text-transform: uppercase;
            letter-spacing: 0.05em;
        }

        .stat-card-icon {
            width: 40px;
            height: 40px;
            border-radius: 10px;
            display: flex;
            align-items: center;
            justify-content: center;
        }

        .stat-card-value {
            font-size: 2.5rem;
            font-weight: 700;
            margin-bottom: 0.5rem;
        }

        .stat-card-detail {
            font-size: 0.875rem;
            color: var(--text-muted);
        }

        /* Severity Colors */
        .severity-critical { color: var(--critical); }
        .severity-serious { color: var(--serious); }
        .severity-moderate { color: var(--moderate); }
        .severity-minor { color: var(--minor); }
        .severity-success { color: var(--success); }

        .bg-critical { background: var(--critical-bg); }
        .bg-serious { background: var(--serious-bg); }
        .bg-moderate { background: var(--moderate-bg); }
        .bg-minor { background: var(--minor-bg); }
        .bg-success { background: var(--success-bg); }

        /* Section */
        .section {
            background: var(--bg-card);
            border: 1px solid var(--border);
            border-radius: 16px;
            margin-bottom: 2rem;
            overflow: hidden;
        }

        .section-header {
            padding: 1.25rem 1.5rem;
            border-bottom: 1px solid var(--border);
            display: flex;
            align-items: center;
            gap: 0.75rem;
        }

        .section-header h2 {
            font-size: 1.125rem;
            font-weight: 600;
        }

        .section-content {
            padding: 1.5rem;
        }

        /* Tables */
        table {
            width: 100%;
            border-collapse: collapse;
        }

        th, td {
            padding: 0.875rem 1rem;
            text-align: left;
            border-bottom: 1px solid var(--border);
        }

        th {
            font-size: 0.75rem;
            font-weight: 500;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: var(--text-secondary);
            background: var(--bg-tertiary);
        }

        td {
            font-size: 0.875rem;
        }

        tr:last-child td {
            border-bottom: none;
        }

        tr:hover td {
            background: rgba(0, 0, 0, 0.03);
        }

        /* Badges */
        .badge {
            display: inline-flex;
            align-items: center;
            gap: 0.375rem;
            padding: 0.25rem 0.75rem;
            border-radius: 9999px;
            font-size: 0.75rem;
            font-weight: 500;
        }

        .badge-pass {
            background: var(--success-bg);
            color: var(--success);
        }

        .badge-fail {
            background: var(--critical-bg);
            color: var(--critical);
        }

        /* Violation Cards */
        .violation-card {
            background: var(--bg-secondary);
            border: 1px solid var(--border);
            border-radius: 12px;
            margin-bottom: 1rem;
            overflow: hidden;
        }

        .violation-header {
            padding: 1rem 1.25rem;
            display: flex;
            align-items: center;
            gap: 1rem;
            border-bottom: 1px solid var(--border);
            cursor: pointer;
            transition: background 0.2s ease;
        }

        .violation-header:hover {
            background: rgba(0, 0, 0, 0.03);
        }

        .violation-severity-dot {
            width: 12px;
            height: 12px;
            border-radius: 50%;
            flex-shrink: 0;
        }

        .violation-title {
            flex: 1;
            font-weight: 500;
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.9rem;
        }

        .violation-meta {
            display: flex;
            gap: 1rem;
            font-size: 0.8rem;
            color: var(--text-muted);
        }

        .violation-body {
            padding: 1.25rem;
        }

        .violation-description {
            margin-bottom: 1rem;
            color: var(--text-secondary);
        }

        /* Accordion Styles */
        .element-accordion {
            margin-top: 1rem;
        }

        .accordion-item {
            border: 1px solid var(--border);
            border-radius: 8px;
            margin-bottom: 0.5rem;
            overflow: hidden;
            background: var(--bg-primary);
        }

        .accordion-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 0.75rem 1rem;
            cursor: pointer;
            transition: background 0.2s ease;
            user-select: none;
        }

        .accordion-header:hover {
            background: rgba(0, 0, 0, 0.03);
        }

        .accordion-header-content {
            display: flex;
            align-items: center;
            gap: 0.75rem;
            flex: 1;
            min-width: 0;
        }

        .accordion-index {
            background: var(--bg-tertiary);
            color: var(--text-muted);
            width: 24px;
            height: 24px;
            border-radius: 6px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 0.75rem;
            flex-shrink: 0;
        }

        .accordion-selector {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.75rem;
            color: var(--accent-cyan);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .accordion-toggle {
            color: var(--text-muted);
            transition: transform 0.3s ease;
            flex-shrink: 0;
        }

        .accordion-item.open .accordion-toggle {
            transform: rotate(180deg);
        }

        .accordion-content {
            max-height: 0;
            overflow: hidden;
            transition: max-height 0.3s ease-out;
        }

        .accordion-item.open .accordion-content {
            max-height: 800px;
        }

        .accordion-inner {
            padding: 1rem;
            border-top: 1px solid var(--border);
        }

        .screenshot-container {
            margin-top: 0.75rem;
            border-radius: 8px;
            overflow: hidden;
            border: 1px solid var(--border);
        }

        .screenshot-container img {
            width: 100%;
            height: auto;
            display: block;
        }

        .screenshot-label {
            font-size: 0.75rem;
            color: var(--text-muted);
            margin-bottom: 0.5rem;
            display: flex;
            align-items: center;
            gap: 0.5rem;
        }

        .no-screenshot {
            background: var(--bg-tertiary);
            padding: 1rem;
            border-radius: 8px;
            color: var(--text-muted);
            font-size: 0.85rem;
            text-align: center;
        }

        .violation-details {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 1rem;
            margin-bottom: 1rem;
        }

        .detail-item {
            font-size: 0.875rem;
        }

        .detail-label {
            color: var(--text-muted);
            margin-bottom: 0.25rem;
        }

        .detail-value {
            color: var(--text-primary);
        }

        .detail-value a {
            color: var(--accent-cyan);
            text-decoration: none;
        }

        .detail-value a:hover {
            text-decoration: underline;
        }

        /* Code Blocks */
        .code-block {
            background: var(--bg-tertiary);
            border: 1px solid var(--border);
            border-radius: 8px;
            padding: 1rem;
            margin: 0.75rem 0;
            overflow-x: auto;
        }

        .code-block code {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.8rem;
            color: var(--text-primary);
            white-space: pre-wrap;
            word-break: break-all;
        }

        .code-summary {
            font-size: 0.8rem;
            color: var(--text-secondary);
            margin-top: 0.5rem;
            padding-left: 1rem;
            border-left: 2px solid var(--border);
        }

        /* Progress Bars */
        .progress-container {
            margin-top: 1rem;
        }

        .progress-bar {
            height: 8px;
            background: var(--bg-tertiary);
            border-radius: 4px;
            overflow: hidden;
            display: flex;
        }

        .progress-segment {
            height: 100%;
            transition: width 0.3s ease;
        }

        .progress-legend {
            display: flex;
            gap: 1.5rem;
            margin-top: 0.75rem;
            flex-wrap: wrap;
        }

        .legend-item {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            font-size: 0.8rem;
            color: var(--text-secondary);
        }

        .legend-dot {
            width: 10px;
            height: 10px;
            border-radius: 3px;
        }

        /* Page Cards */
        .page-card {
            background: var(--bg-secondary);
            border: 1px solid var(--border);
            border-radius: 12px;
            padding: 1.25rem;
            margin-bottom: 1rem;
        }

        .page-url {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.85rem;
            color: var(--accent-cyan);
            margin-bottom: 0.5rem;
            word-break: break-all;
        }

        .page-stats {
            display: flex;
            gap: 1.5rem;
            flex-wrap: wrap;
        }

        .page-stat {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            font-size: 0.875rem;
        }

        .page-stat-value {
            font-weight: 600;
        }

        /* Footer */
        footer {
            text-align: center;
            padding: 2rem;
            color: var(--text-muted);
            font-size: 0.875rem;
            border-top: 1px solid var(--border);
            margin-top: 2rem;
        }

        /* Responsive */
        @media (max-width: 768px) {
            .container {
                padding: 1rem;
            }

            h1 {
                font-size: 1.5rem;
            }

            .header-meta {
                flex-direction: column;
                gap: 0.5rem;
            }

            .stat-card-value {
                font-size: 2rem;
            }
        }

        /* Animations */
        @keyframes fadeIn {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .section, .stat-card, .violation-card, .page-card {
            animation: fadeIn 0.4s ease forwards;
        }

        .section:nth-child(1) { animation-delay: 0.1s; }
        .section:nth-child(2) { animation-delay: 0.15s; }
        .section:nth-child(3) { animation-delay: 0.2s; }
        .section:nth-child(4) { animation-delay: 0.25s; }
    </style>
</head>
<body>
    <header>
        <div class="container">
            <div class="header-title">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <path d="M12 16v-4"></path>
                    <path d="M12 8h.01"></path>
                </svg>
                <h1>A11Y Audit Report</h1>
            </div>
            <div class="header-meta">
                <span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                        <line x1="16" y1="2" x2="16" y2="6"></line>
                        <line x1="8" y1="2" x2="8" y2="6"></line>
                        <line x1="3" y1="10" x2="21" y2="10"></line>
                    </svg>
                    ${timestamp}
                </span>
                <span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                    </svg>
                    ${reports.length} pages audited
                </span>
                <span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M12 20h9"></path>
                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                    </svg>
                    axe-core via Playwright
                </span>
            </div>
        </div>
    </header>

    <main class="container">
        <!-- Summary Cards -->
        <div class="dashboard-grid">
            <div class="stat-card">
                <div class="stat-card-header">
                    <span class="stat-card-title">Total Violations</span>
                    <div class="stat-card-icon bg-serious">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--serious)" stroke-width="2">
                            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                            <line x1="12" y1="9" x2="12" y2="13"></line>
                            <line x1="12" y1="17" x2="12.01" y2="17"></line>
                        </svg>
                    </div>
                </div>
                <div class="stat-card-value severity-serious">${totalViolations}</div>
                <div class="stat-card-detail">${mainViolations.size} unique violation types</div>
            </div>

            <div class="stat-card">
                <div class="stat-card-header">
                    <span class="stat-card-title">Passed Rules</span>
                    <div class="stat-card-icon bg-success">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2">
                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                            <polyline points="22 4 12 14.01 9 11.01"></polyline>
                        </svg>
                    </div>
                </div>
                <div class="stat-card-value severity-success">${totalPasses}</div>
                <div class="stat-card-detail">${totalIncomplete} items need review</div>
            </div>

            <div class="stat-card">
                <div class="stat-card-header">
                    <span class="stat-card-title">AAA Recommendations</span>
                    <div class="stat-card-icon" style="background: rgba(34, 211, 238, 0.1);">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                        </svg>
                    </div>
                </div>
                <div class="stat-card-value" style="color: var(--accent-cyan);">${totalAAARecommendations}</div>
                <div class="stat-card-detail">${totalBestPractices} best practices</div>
            </div>

            <div class="stat-card">
                <div class="stat-card-header">
                    <span class="stat-card-title">Tests Executed</span>
                    <div class="stat-card-icon" style="background: rgba(139, 92, 246, 0.1);">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2">
                            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                        </svg>
                    </div>
                </div>
                <div class="stat-card-value" style="color: var(--accent-purple);">${testData.totalTests}</div>
                <div class="stat-card-detail">${testData.passed} passed, ${testData.failed} failed in ${testData.duration}s</div>
            </div>

            <div class="stat-card">
                <div class="stat-card-header">
                    <span class="stat-card-title">Critical Issues</span>
                    <div class="stat-card-icon ${mainTotal.critical > 0 ? 'bg-critical' : 'bg-success'}">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${mainTotal.critical > 0 ? 'var(--critical)' : 'var(--success)'}" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="15" y1="9" x2="9" y2="15"></line>
                            <line x1="9" y1="9" x2="15" y2="15"></line>
                        </svg>
                    </div>
                </div>
                <div class="stat-card-value ${mainTotal.critical > 0 ? 'severity-critical' : 'severity-success'}">${mainTotal.critical}</div>
                <div class="stat-card-detail">${mainTotal.critical === 0 ? 'No critical issues!' : 'Requires immediate attention'}</div>
            </div>
        </div>

        <!-- Severity Breakdown -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2">
                    <line x1="18" y1="20" x2="18" y2="10"></line>
                    <line x1="12" y1="20" x2="12" y2="4"></line>
                    <line x1="6" y1="20" x2="6" y2="14"></line>
                </svg>
                <h2>Violations by Severity</h2>
            </div>
            <div class="section-content">
                <table>
                    <thead>
                        <tr>
                            <th>Severity</th>
                            <th>Count</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td><span class="severity-critical">● Critical</span></td>
                            <td>${mainTotal.critical}</td>
                            <td>${mainTotal.critical === 0 ? '<span class="badge badge-pass">✓ PASS</span>' : '<span class="badge badge-fail">✗ FAIL</span>'}</td>
                        </tr>
                        <tr>
                            <td><span class="severity-serious">● Serious</span></td>
                            <td>${mainTotal.serious}</td>
                            <td>${mainTotal.serious === 0 ? '<span class="badge badge-pass">✓ PASS</span>' : '<span class="badge badge-fail">✗ FAIL</span>'}</td>
                        </tr>
                        <tr>
                            <td><span class="severity-moderate">● Moderate</span></td>
                            <td>${mainTotal.moderate}</td>
                            <td>${mainTotal.moderate === 0 ? '<span class="badge badge-pass">✓ PASS</span>' : '<span class="badge badge-fail">⚠ WARN</span>'}</td>
                        </tr>
                        <tr>
                            <td><span class="severity-minor">● Minor</span></td>
                            <td>${mainTotal.minor}</td>
                            <td>${mainTotal.minor === 0 ? '<span class="badge badge-pass">✓ PASS</span>' : '<span class="badge badge-pass">ℹ INFO</span>'}</td>
                        </tr>
                    </tbody>
                </table>
                ${totalViolations > 0 ? `
                <div class="progress-container">
                    <div class="progress-bar">
                        ${mainTotal.critical > 0 ? `<div class="progress-segment" style="width: ${totalViolations > 0 ? (mainTotal.critical / totalViolations) * 100 : 0}%; background: var(--critical);"></div>` : ''}
                        ${mainTotal.serious > 0 ? `<div class="progress-segment" style="width: ${totalViolations > 0 ? (mainTotal.serious / totalViolations) * 100 : 0}%; background: var(--serious);"></div>` : ''}
                        ${mainTotal.moderate > 0 ? `<div class="progress-segment" style="width: ${totalViolations > 0 ? (mainTotal.moderate / totalViolations) * 100 : 0}%; background: var(--moderate);"></div>` : ''}
                        ${mainTotal.minor > 0 ? `<div class="progress-segment" style="width: ${totalViolations > 0 ? (mainTotal.minor / totalViolations) * 100 : 0}%; background: var(--minor);"></div>` : ''}
                    </div>
                    <div class="progress-legend">
                        <div class="legend-item"><div class="legend-dot" style="background: var(--critical);"></div> Critical (${mainTotal.critical})</div>
                        <div class="legend-item"><div class="legend-dot" style="background: var(--serious);"></div> Serious (${mainTotal.serious})</div>
                        <div class="legend-item"><div class="legend-dot" style="background: var(--moderate);"></div> Moderate (${mainTotal.moderate})</div>
                        <div class="legend-item"><div class="legend-dot" style="background: var(--minor);"></div> Minor (${mainTotal.minor})</div>
                    </div>
                </div>
                ` : ''}
            </div>
        </div>

        <!-- WCAG Compliance -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2">
                    <path d="M9 11l3 3L22 4"></path>
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
                </svg>
                <h2>WCAG Compliance</h2>
            </div>
            <div class="section-content">
                <table>
                    <thead>
                        <tr>
                            <th>Level</th>
                            <th>Status</th>
                            <th>Issues</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${wcagCompliance.map((w) => `
                        <tr>
                            <td><strong>${w.level}</strong></td>
                            <td>${w.passed ? '<span class="badge badge-pass">✓ PASS</span>' : '<span class="badge badge-fail">✗ FAIL</span>'}</td>
                            <td>${w.count === 0 ? '-' : w.count + ' issue(s)'}</td>
                        </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>

        <!-- Additional Checks -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2">
                    <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-3.5L6 21l1.5-7.5L2 9h7z"></path>
                </svg>
                <h2>Additional Checks</h2>
            </div>
            <div class="section-content">
                <table>
                    <thead>
                        <tr>
                            <th>Check</th>
                            <th>Status</th>
                            <th>Details</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr style="font-weight: 600; background: var(--bg-tertiary);">
                            <td>Best Practice Coverage</td>
                            <td>${bestPracticeAgg.size} rule(s)</td>
                            <td>${bestPracticeElements} element(s) across ${bestPracticePages.size} page(s)</td>
                        </tr>
                        <tr>
                            <td>Accesskey Usage</td>
                            <td>${accesskeyAgg.pagesWithAccesskeys}/${reports.length} pages</td>
                            <td>${accesskeyUsageDetail}</td>
                        </tr>
                        <tr>
                            <td>Accesskey Duplicates</td>
                            <td>${accesskeyAgg.pagesWithDuplicates} page(s)</td>
                            <td>${accesskeyDuplicateDetail}</td>
                        </tr>
                        ${bestPracticeList.length > 0 ? bestPracticeList.slice(0, 6).map((bp) => `
                        <tr>
                            <td>${bp.label}</td>
                            <td>${bp.pages.size} page(s)</td>
                            <td>${bp.totalElements} element(s) impacted. <a href="${bp.reference}" target="_blank" rel="noopener">Reference →</a></td>
                        </tr>
                        `).join('') : `
                        <tr>
                            <td>Best Practices</td>
                            <td>0</td>
                            <td>No best-practice issues detected.</td>
                        </tr>
                        `}
                    </tbody>
                </table>
            </div>
        </div>

        ${failedTests.length > 0 ? `
        <!-- Failed Tests -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--critical)" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="15" y1="9" x2="9" y2="15"></line>
                    <line x1="9" y1="9" x2="15" y2="15"></line>
                </svg>
                <h2>Failed Tests</h2>
            </div>
            <div class="section-content">
                <table>
                    <thead>
                        <tr>
                            <th>Test Name</th>
                            <th>File</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${failedTests.map((t) => `
                        <tr>
                            <td><span class="severity-critical">✗</span> ${escapeHtml(t.title)}</td>
                            <td style="font-family: 'JetBrains Mono', monospace; font-size: 0.8rem;">${escapeHtml(t.file)}</td>
                        </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
        ` : ''}

        <!-- Violations Detail -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--serious)" stroke-width="2">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
                <h2>Violation Details</h2>
            </div>
            <div class="section-content">
                ${mainViolations.size === 0 ? '<p style="color: var(--success);">No accessibility violations found across all audited pages (for configured levels).</p>' : ''}
                
                ${(['critical', 'serious', 'moderate', 'minor'] as const).map((impact) => {
                    const violations = byImpact[impact];
                    if (violations.length === 0) return '';
                    
                    const color = impact === 'critical' ? 'var(--critical)' : 
                                  impact === 'serious' ? 'var(--serious)' : 
                                  impact === 'moderate' ? 'var(--moderate)' : 'var(--minor)';
                    
                    return violations.map((v) => `
                    <div class="violation-card">
                        <div class="violation-header">
                            <div class="violation-severity-dot" style="background: ${color};"></div>
                            <span class="violation-title">${escapeHtml(v.id)}</span>
                            <div class="violation-meta">
                                <span>${impact.toUpperCase()}</span>
                                <span>${v.nodes.length} elements</span>
                                <span>${[...new Set(v.pages)].length} pages</span>
                            </div>
                        </div>
                        <div class="violation-body">
                            <p class="violation-description">${escapeHtml(v.description)}</p>
                            <div class="violation-details">
                                <div class="detail-item">
                                    <div class="detail-label">Help</div>
                                    <div class="detail-value">${escapeHtml(v.help)}</div>
                                </div>
                                <div class="detail-item">
                                    <div class="detail-label">WCAG Tags</div>
                                    <div class="detail-value">${v.tags.filter((t) => t.startsWith('wcag') || t.startsWith('section508')).join(', ') || 'N/A'}</div>
                                </div>
                                <div class="detail-item">
                                    <div class="detail-label">More Info</div>
                                    <div class="detail-value"><a href="${v.helpUrl}" target="_blank" rel="noopener">Documentation →</a></div>
                                </div>
                            </div>
                            <div class="detail-label" style="margin-bottom: 0.5rem;">Affected Elements (click to expand):</div>
                            <div class="element-accordion">
                                ${v.nodes.slice(0, 5).map((node, idx) => `
                                <div class="accordion-item" data-accordion>
                                    <div class="accordion-header" onclick="this.parentElement.classList.toggle('open')">
                                        <div class="accordion-header-content">
                                            <span class="accordion-index">${idx + 1}</span>
                                            <span class="accordion-selector">${escapeHtml(Array.isArray(node.target) ? node.target[0] || '' : String(node.target || ''))}</span>
                                        </div>
                                        <svg class="accordion-toggle" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                            <polyline points="6 9 12 15 18 9"></polyline>
                                        </svg>
                                    </div>
                                    <div class="accordion-content">
                                        <div class="accordion-inner">
                                            <div class="code-block">
                                                <code>${escapeHtml(node.html)}</code>
                                            </div>
                                            ${node.failureSummary ? `<div class="code-summary">${escapeHtml(node.failureSummary.replace(/\n/g, ' '))}</div>` : ''}
                                            ${node.screenshotPath ? `
                                            <div class="screenshot-label">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                                                    <circle cx="8.5" cy="8.5" r="1.5"></circle>
                                                    <polyline points="21 15 16 10 5 21"></polyline>
                                                </svg>
                                                Element Screenshot
                                            </div>
                                            <div class="screenshot-container">
                                                <img src="${node.screenshotPath}" alt="Screenshot of element with accessibility issue" loading="lazy" />
                                            </div>
                                            ` : ''}
                                        </div>
                                    </div>
                                </div>
                                `).join('')}
                            </div>
                            ${v.nodes.length > 5 ? `<p style="color: var(--text-muted); font-size: 0.85rem; margin-top: 0.5rem;">... and ${v.nodes.length - 5} more affected elements</p>` : ''}
                        </div>
                    </div>
                    `).join('');
                }).join('')}
            </div>
        </div>

        ${uniqueAaa.size > 0 ? `
        <!-- AAA Recommendations (Informational) -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                </svg>
                <h2>AAA Recommendations</h2>
            </div>
            <div class="section-content">
                ${!hasAaaInConfig ? `<p style="color: var(--text-secondary); margin-bottom: 1rem; font-size: 0.9rem;">Informational - not part of your configured compliance levels (${configuredLevelsLabel}). These WCAG AAA enhancements may be useful for future improvements.</p>` : ''}
                ${Array.from(uniqueAaa.values()).map((v) => {
                    const impact = v.impact || 'minor';
                    const color = impact === 'critical' ? 'var(--critical)' : impact === 'serious' ? 'var(--serious)' : impact === 'moderate' ? 'var(--moderate)' : 'var(--minor)';
                    return `
                    <div class="violation-card" style="border-left-color: var(--accent-cyan);">
                        <div class="violation-header">
                            <div class="violation-severity-dot" style="background: ${color};"></div>
                            <span class="violation-title">${escapeHtml(v.id)}</span>
                            <div class="violation-meta">
                                <span>${impact.toUpperCase()}</span>
                                <span>${v.nodes.length} elements</span>
                                <span>${[...new Set(v.pages)].length} pages</span>
                            </div>
                        </div>
                        <div class="violation-body">
                            <p class="violation-description">${escapeHtml(v.description)}</p>
                            <div class="violation-details">
                                <div class="detail-item">
                                    <div class="detail-label">Help</div>
                                    <div class="detail-value">${escapeHtml(v.help)}</div>
                                </div>
                                <div class="detail-item">
                                    <div class="detail-label">WCAG Tags</div>
                                    <div class="detail-value">${v.tags.filter((t) => t.startsWith('wcag') || t.startsWith('section508')).join(', ') || 'N/A'}</div>
                                </div>
                                <div class="detail-item">
                                    <div class="detail-label">More Info</div>
                                    <div class="detail-value"><a href="${v.helpUrl}" target="_blank" rel="noopener">Documentation →</a></div>
                                </div>
                            </div>
                            <div class="detail-label" style="margin-bottom: 0.5rem;">Affected Elements (click to expand):</div>
                            <div class="element-accordion">
                                ${v.nodes.slice(0, 5).map((node, idx) => `
                                <div class="accordion-item" data-accordion>
                                    <div class="accordion-header" onclick="this.parentElement.classList.toggle('open')">
                                        <div class="accordion-header-content">
                                            <span class="accordion-index">${idx + 1}</span>
                                            <span class="accordion-selector">${escapeHtml(Array.isArray(node.target) ? node.target[0] || '' : String(node.target || ''))}</span>
                                        </div>
                                        <svg class="accordion-toggle" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                            <polyline points="6 9 12 15 18 9"></polyline>
                                        </svg>
                                    </div>
                                    <div class="accordion-content">
                                        <div class="accordion-inner">
                                            <div class="code-block">
                                                <code>${escapeHtml(node.html)}</code>
                                            </div>
                                            ${node.failureSummary ? `<div class="code-summary">${escapeHtml(node.failureSummary.replace(/\n/g, ' '))}</div>` : ''}
                                            ${node.screenshotPath ? `
                                            <div class="screenshot-label">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                                                    <circle cx="8.5" cy="8.5" r="1.5"></circle>
                                                    <polyline points="21 15 16 10 5 21"></polyline>
                                                </svg>
                                                Element Screenshot
                                            </div>
                                            <div class="screenshot-container">
                                                <img src="${node.screenshotPath}" alt="Screenshot of element with accessibility issue" loading="lazy" />
                                            </div>
                                            ` : ''}
                                        </div>
                                    </div>
                                </div>
                                `).join('')}
                            </div>
                            ${v.nodes.length > 5 ? `<p style="color: var(--text-muted); font-size: 0.85rem; margin-top: 0.5rem;">... and ${v.nodes.length - 5} more affected elements</p>` : ''}
                        </div>
                    </div>
                    `;
                }).join('')}
            </div>
        </div>
        ` : ''}

        <!-- Per-Page Breakdown -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2">
                    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                </svg>
                <h2>Per-Page Breakdown</h2>
            </div>
            <div class="section-content">
                ${reports.map((report) => {
                    const pagePath = new URL(report.url).pathname || '/';
                    const pageAAACount = getAuditAAACount(report);
                    const accesskeys = getAccesskeyInfo(report);
                    return `
                    <div class="page-card">
                        <div class="page-url">${escapeHtml(report.url)}</div>
                        <div class="page-stats">
                            <div class="page-stat">
                                <span class="page-stat-value severity-serious">${getAuditFailureCount(report)}</span>
                                violations
                            </div>
                            <div class="page-stat">
                                <span class="page-stat-value severity-success">${report.summary.passes}</span>
                                passed
                            </div>
                            <div class="page-stat">
                                <span class="page-stat-value" style="color: var(--accent-cyan);">${pageAAACount}</span>
                                AAA
                            </div>
                            <div class="page-stat">
                                <span class="page-stat-value" style="color: var(--text-muted);">${report.summary.incomplete}</span>
                                incomplete
                            </div>
                            <div class="page-stat">
                                <span class="severity-critical">${report.violationsByImpact.critical}c</span>
                                <span class="severity-serious">${report.violationsByImpact.serious}s</span>
                                <span class="severity-moderate">${report.violationsByImpact.moderate}m</span>
                                <span class="severity-minor">${report.violationsByImpact.minor}i</span>
                            </div>
                        </div>
                        <div style="margin-top: 0.75rem; border-top: 1px solid var(--border); padding-top: 0.75rem;">
                            <div style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 0.25rem;">Additional Checks</div>
                            ${renderAccesskeyHtml(accesskeys)}
                            <div style="margin-top: 0.5rem;">${renderBestPracticesHtml(report.bestPractices)}</div>
                        </div>
                    </div>
                    `;
                }).join('')}
            </div>
        </div>

        <!-- Recommendations -->
        <div class="section">
            <div class="section-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                </svg>
                <h2>Recommendations</h2>
            </div>
            <div class="section-content">
                <ol style="padding-left: 1.5rem; color: var(--text-secondary);">
                    <li style="margin-bottom: 0.75rem;"><strong>Address Critical & Serious violations first</strong> - These have the highest impact on users with disabilities</li>
                    <li style="margin-bottom: 0.75rem;"><strong>Review incomplete items</strong> - Some checks require manual verification</li>
                    <li style="margin-bottom: 0.75rem;"><strong>Fix recurring issues</strong> - Violations appearing on multiple pages may indicate systemic issues</li>
                    <li style="margin-bottom: 0.75rem;"><strong>Consider AAA recommendations</strong> - WCAG AAA enhancements provide the best accessibility experience (nice to have)</li>
                    <li style="margin-bottom: 0.75rem;"><strong>Run regular automated scans</strong> - Integrate into CI/CD pipeline to catch regressions</li>
                    <li><strong>Conduct manual testing</strong> - Automated tools catch ~30-40% of accessibility issues</li>
                </ol>
            </div>
        </div>
    </main>

    <footer>
        <p>Report generated by <strong>A11Y Scanner</strong></p>
    </footer>
</body>
</html>`;
}

/**
 * Main execution
 */
async function main() {
    console.log('🔍 Searching for audit files...');

    const configuredLevels = getConfiguredLevels();
    console.log(`📋 Configured WCAG levels: ${configuredLevels.map((l) => l.toUpperCase()).join(', ')}`);

    const auditFiles = findAuditFiles();

    if (auditFiles.length === 0) {
        console.warn('⚠️  No audit files found. Ensure tests have been run first.');
        process.exit(0);
    }

    console.log(`📄 Found ${auditFiles.length} audit file(s):`);
    auditFiles.forEach((f) => console.log(`   - ${path.basename(f)}`));

    // Parse all audit files
    const reports: AuditReport[] = [];
    for (const file of auditFiles) {
        const report = parseAuditFile(file);
        if (report) {
            reports.push(report);
        }
    }

    // Parse test results
    console.log('📊 Parsing test results...');
    const testResults = parseTestResults();

    // Generate consolidated reports
    console.log('📝 Generating consolidated reports...');
    const markdown = generateMarkdownReport(reports, testResults, configuredLevels);
    const html = generateHtmlReport(reports, testResults, configuredLevels);

    // Write outputs
    fs.writeFileSync(OUTPUT_FILE_MD, markdown);
    fs.writeFileSync(OUTPUT_FILE_HTML, html);
    console.log(`✅ Markdown report generated: ${OUTPUT_FILE_MD}`);
    console.log(`✅ HTML report generated: ${OUTPUT_FILE_HTML}`);

    // Print summary (filtered by configured levels)
    const { uniqueViolations } = aggregateViolations(reports);
    const mainViolations = new Map<string, Violation & { pages: string[] }>();
    for (const [id, v] of uniqueViolations) {
        if (violationMatchesConfiguredLevels(v, configuredLevels)) {
            mainViolations.set(id, v);
        }
    }
    const mainTotal = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    for (const v of mainViolations.values()) {
        const impact = v.impact || 'minor';
        mainTotal[impact as keyof typeof mainTotal]++;
    }
    const totalViolations = mainTotal.critical + mainTotal.serious + mainTotal.moderate + mainTotal.minor;
    console.log('');
    console.log('📈 Summary (configured levels):');
    console.log(`   Pages audited: ${reports.length}`);
    console.log(`   Total violations: ${totalViolations}`);
    console.log(`   - Critical: ${mainTotal.critical}`);
    console.log(`   - Serious: ${mainTotal.serious}`);
    console.log(`   - Moderate: ${mainTotal.moderate}`);
    console.log(`   - Minor: ${mainTotal.minor}`);

    // Generate zip archive
    console.log('');
    console.log('📦 Creating zip archive...');
    await createZipArchive();
}

/**
 * Create a zip archive of the reports folder
 */
async function createZipArchive(): Promise<void> {
    return new Promise((resolve, reject) => {
        const timestamp = new Date().toISOString().split('T')[0];
        const zipFilename = `a11y-audit-report-${timestamp}.zip`;
        const zipPath = path.join(REPORTS_DIR, zipFilename);

        // Remove old zip files first
        const existingFiles = fs.readdirSync(REPORTS_DIR);
        for (const file of existingFiles) {
            if (file.startsWith('a11y-audit-report-') && file.endsWith('.zip')) {
                fs.unlinkSync(path.join(REPORTS_DIR, file));
            }
        }

        const output = fs.createWriteStream(zipPath);
        const archive = archiver('zip', {
            zlib: { level: 9 } // Maximum compression
        });

        output.on('close', () => {
            const sizeMB = (archive.pointer() / 1024 / 1024).toFixed(2);
            console.log(`✅ Zip archive created: ${zipFilename} (${sizeMB} MB)`);
            resolve();
        });

        archive.on('error', (err) => {
            console.error('Failed to create zip archive:', err);
            reject(err);
        });

        archive.pipe(output);

        // Add all files in reports directory except the zip file itself
        const filesToZip = fs.readdirSync(REPORTS_DIR);
        for (const file of filesToZip) {
            const filePath = path.join(REPORTS_DIR, file);
            const stat = fs.statSync(filePath);

            if (file.endsWith('.zip')) continue; // Skip zip files

            if (stat.isDirectory()) {
                // Add directories (like test-screenshots)
                archive.directory(filePath, file);
            } else {
                // Add files
                archive.file(filePath, { name: file });
            }
        }

        archive.finalize();
    });
}

main();

