import { Page } from '@playwright/test';
import axe, { Result, Locale } from 'axe-core';

// Get the axe-core source for injection into the page
const axeSource = axe.source;

/**
 * Rule configuration for axe.configure()
 * This is a simplified type that works with axe-core's configure API
 */
export interface AxeRuleConfig {
    id: string;
    enabled?: boolean;
    selector?: string;
    tags?: string[];
    matches?: string;
    excludeHidden?: boolean;
    [key: string]: unknown;
}

/**
 * WCAG conformance level tags for axe-core scanning
 * Using WCAG 2.2 as the standard (includes all 2.0/2.1 criteria)
 */
export const WCAG_TAGS = {
    // WCAG 2.2 Levels (includes all 2.0/2.1 criteria)
    WCAG22_A: 'wcag22a',
    WCAG22_AA: 'wcag22aa',
    WCAG22_AAA: 'wcag22aaa',

    // Section 508
    SECTION508: 'section508',
} as const;

/**
 * Category-specific tags for targeted accessibility testing
 */
export const CATEGORY_TAGS = {
    ARIA: 'cat.aria',
    COLOR: 'cat.color',
    FORMS: 'cat.forms',
    KEYBOARD: 'cat.keyboard',
    LANGUAGE: 'cat.language',
    NAME_ROLE_VALUE: 'cat.name-role-value',
    PARSING: 'cat.parsing',
    SEMANTICS: 'cat.semantics',
    SENSORY_VISUAL: 'cat.sensory-and-visual-cues',
    STRUCTURE: 'cat.structure',
    TABLES: 'cat.tables',
    TEXT_ALTERNATIVES: 'cat.text-alternatives',
    TIME_MEDIA: 'cat.time-and-media',
} as const;

/**
 * Preset tag collections for common testing scenarios
 */
export const TAG_PRESETS = {
    /** WCAG 2.2 Level A - Minimum conformance */
    MINIMUM: [WCAG_TAGS.WCAG22_A],

    /** WCAG 2.2 Level AA - Standard conformance */
    STANDARD: [WCAG_TAGS.WCAG22_A, WCAG_TAGS.WCAG22_AA],

    /** WCAG 2.2 all levels including AAA */
    COMPREHENSIVE: [
        WCAG_TAGS.WCAG22_A, WCAG_TAGS.WCAG22_AA, WCAG_TAGS.WCAG22_AAA,
        WCAG_TAGS.SECTION508,
    ],

    /** All tags including categories */
    FULL_AUDIT: [
        ...Object.values(WCAG_TAGS),
        ...Object.values(CATEGORY_TAGS),
    ],
};

/**
 * Options for configuring axe-core before running scans
 */
export interface AxeConfiguration {
    /** Custom rules to add or modify */
    rules?: AxeRuleConfig[];
    /** Locale for localized messages */
    locale?: Locale;
    /** Branding configuration */
    branding?: {
        brand?: string;
        application?: string;
    };
    /** Reporter configuration */
    reporter?: string;
    /** Whether to disable all other rules when custom rules are provided */
    disableOtherRules?: boolean;
}

/**
 * Extended options for accessibility scanning
 */
export interface A11yScanOptions {
    /** Tags to include in the scan */
    tags?: string[];
    /** Run only specific rules (overrides tags when provided) */
    runOnly?: {
        type: 'tag' | 'rule';
        values: string[];
    };
    /** CSS selectors to exclude from scanning */
    exclude?: string[];
    /** Specific elements to scan (CSS selectors) */
    include?: string[];
    /** Rule-specific configuration */
    rules?: Record<string, { enabled: boolean }>;
    /** Result types to include in output */
    resultTypes?: ('violations' | 'passes' | 'incomplete' | 'inapplicable')[];
    /** Axe configuration to apply before scanning */
    axeConfig?: AxeConfiguration;
}

export interface A11yViolation {
    id: string;
    impact: 'minor' | 'moderate' | 'serious' | 'critical' | null;
    description: string;
    help: string;
    helpUrl: string;
    tags: string[];
    nodes: Array<{
        html: string;
        target: string[];
        failureSummary?: string;
    }>;
}

export interface A11yScanResult {
    violations: A11yViolation[];
    passes: number;
    incomplete: number;
    inapplicable: number;
    timestamp: string;
    url: string;
}

/**
 * Raw axe-core results (full structure from axe.run())
 */
export interface RawAxeResults {
    violations: Result[];
    passes: Result[];
    incomplete: Result[];
    inapplicable: Result[];
    timestamp: string;
    url: string;
    testEngine: {
        name: string;
        version: string;
    };
    testRunner: {
        name: string;
    };
    testEnvironment: {
        userAgent: string;
        windowWidth: number;
        windowHeight: number;
    };
}

/**
 * Injects axe-core into the page if not already present
 */
async function injectAxe(page: Page): Promise<void> {
    const hasAxe = await page.evaluate(() => {
        return typeof (window as any).axe !== 'undefined';
    });

    if (!hasAxe) {
        await page.evaluate(axeSource);
    }
}

/**
 * Configures axe-core in the page context
 * Call this before scanPage() or scanPageRaw() to apply custom configuration
 */
export async function configureAxe(page: Page, config: AxeConfiguration): Promise<void> {
    await injectAxe(page);

    // Build the configuration object for axe.configure()
    const axeSpec: Record<string, unknown> = {};

    if (config.rules) {
        axeSpec.rules = config.rules;
    }

    if (config.locale) {
        axeSpec.locale = config.locale;
    }

    if (config.branding) {
        axeSpec.branding = config.branding;
    }

    if (config.reporter) {
        axeSpec.reporter = config.reporter;
    }

    if (config.disableOtherRules !== undefined) {
        axeSpec.disableOtherRules = config.disableOtherRules;
    }

    await page.evaluate((spec) => {
        (window as any).axe.configure(spec);
    }, axeSpec);
}

/**
 * Resets axe-core configuration to defaults
 */
export async function resetAxeConfig(page: Page): Promise<void> {
    await injectAxe(page);
    await page.evaluate(() => {
        (window as any).axe.reset();
    });
}

/**
 * Performs an accessibility scan and returns raw axe-core results
 * Use this when you need full access to all axe-core result data
 */
export async function scanPageRaw(
    page: Page,
    options: A11yScanOptions = {}
): Promise<RawAxeResults> {
    const {
        tags = TAG_PRESETS.STANDARD,
        exclude = [],
        include = [],
        rules = {},
        resultTypes,
        axeConfig,
    } = options;

    await injectAxe(page);

    // Apply configuration if provided
    if (axeConfig) {
        await configureAxe(page, axeConfig);
    }

    // Build the context object
    const context: { include?: string[][]; exclude?: string[][] } = {};
    if (include.length > 0) {
        context.include = include.map((selector) => [selector]);
    }
    if (exclude.length > 0) {
        context.exclude = exclude.map((selector) => [selector]);
    }

    // Build the options object
    const runOptions: {
        runOnly?: { type: 'tag' | 'rule'; values: string[] };
        rules?: Record<string, { enabled: boolean }>;
        resultTypes?: string[];
    } = {};

    if (options.runOnly) {
        runOptions.runOnly = options.runOnly;
    } else if (tags.length > 0) {
        runOptions.runOnly = { type: 'tag', values: tags };
    }

    if (Object.keys(rules).length > 0) {
        runOptions.rules = rules;
    }

    if (resultTypes && resultTypes.length > 0) {
        runOptions.resultTypes = resultTypes;
    }

    // Run axe-core in the page context
    const results = await page.evaluate(
        ({ ctx, opts }) => {
            const contextArg = Object.keys(ctx).length > 0 ? ctx : document;
            return (window as any).axe.run(contextArg, opts);
        },
        { ctx: context, opts: runOptions }
    );

    return results as RawAxeResults;
}

/**
 * Converts axe-core Result[] to A11yViolation[]
 * This is useful when you need to convert raw axe results for use with helper functions
 * that expect A11yViolation[] (e.g., AllureHelper.attachViolationsData)
 */
export function convertResultsToA11yViolations(results: Result[]): A11yViolation[] {
    return results.map((v) => ({
        id: v.id,
        impact: (v.impact as 'minor' | 'moderate' | 'serious' | 'critical') ?? null,
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        tags: v.tags,
        nodes: v.nodes.map((n) => ({
            html: n.html,
            target: n.target as string[],
            failureSummary: n.failureSummary,
        })),
    }));
}

/**
 * Performs an accessibility scan on a page using axe-core
 * Returns a simplified result structure
 */
export async function scanPage(
    page: Page,
    options: A11yScanOptions = {}
): Promise<A11yScanResult> {
    const results = await scanPageRaw(page, options);

    return {
        violations: convertResultsToA11yViolations(results.violations),
        passes: results.passes?.length ?? 0,
        incomplete: results.incomplete?.length ?? 0,
        inapplicable: results.inapplicable?.length ?? 0,
        timestamp: results.timestamp || new Date().toISOString(),
        url: results.url || page.url(),
    };
}

/**
 * Formats violations into a human-readable summary
 */
export function formatViolationSummary(violations: A11yViolation[]): string {
    if (violations.length === 0) {
        return 'No accessibility violations found.';
    }

    const byImpact = {
        critical: violations.filter((v) => v.impact === 'critical'),
        serious: violations.filter((v) => v.impact === 'serious'),
        moderate: violations.filter((v) => v.impact === 'moderate'),
        minor: violations.filter((v) => v.impact === 'minor'),
    };

    const lines = [
        `Found ${violations.length} accessibility violation(s):`,
        '',
    ];

    if (byImpact.critical.length > 0) {
        lines.push(`  🔴 Critical: ${byImpact.critical.length}`);
    }
    if (byImpact.serious.length > 0) {
        lines.push(`  🟠 Serious: ${byImpact.serious.length}`);
    }
    if (byImpact.moderate.length > 0) {
        lines.push(`  🟡 Moderate: ${byImpact.moderate.length}`);
    }
    if (byImpact.minor.length > 0) {
        lines.push(`  🟢 Minor: ${byImpact.minor.length}`);
    }

    return lines.join('\n');
}

/**
 * Groups violations by their WCAG criteria
 */
export function groupViolationsByWCAG(
    violations: A11yViolation[]
): Record<string, A11yViolation[]> {
    const grouped: Record<string, A11yViolation[]> = {};

    for (const violation of violations) {
        const wcagTags = violation.tags.filter(
            (tag) => tag.startsWith('wcag') || tag.startsWith('section508')
        );

        for (const tag of wcagTags) {
            if (!grouped[tag]) {
                grouped[tag] = [];
            }
            grouped[tag].push(violation);
        }
    }

    return grouped;
}

/**
 * Checks if violations meet a specific severity threshold
 */
export function hasViolationsAboveThreshold(
    violations: A11yViolation[],
    threshold: 'minor' | 'moderate' | 'serious' | 'critical'
): boolean {
    const impactOrder = ['minor', 'moderate', 'serious', 'critical'];
    const thresholdIndex = impactOrder.indexOf(threshold);

    return violations.some((v) => {
        if (!v.impact) return false;
        return impactOrder.indexOf(v.impact) >= thresholdIndex;
    });
}

// ============================================================================
// Best Practices vs Failures Categorization
// ============================================================================

/**
 * WCAG AAA tags - violations with these tags (but NOT A/AA tags) are AAA-only
 */
export const AAA_TAGS = ['wcag22aaa'] as const;

/**
 * WCAG A and AA tags - used to identify if a violation is A/AA level
 */
export const A_AA_TAGS = ['wcag22a', 'wcag22aa'] as const;

/**
 * Rule IDs that are considered best practices rather than WCAG A/AA failures.
 * These will not fail audits but will be reported as recommendations.
 */
export const BEST_PRACTICE_RULES = [
    'heading-order',           // Heading levels should increase by one
    'empty-heading',           // Headings should not be empty
    'page-has-heading-one',    // Page should have a level-one heading
    'landmark-one-main',       // Document should have one main landmark
    'landmark-no-duplicate-banner',
    'landmark-no-duplicate-contentinfo',
    'landmark-no-duplicate-main',
    'region',                  // All content should be contained in landmarks
    'skip-link',              // Skip links for keyboard users
    'bypass',                 // Bypass blocks
    'tabindex',               // tabindex should not be greater than 0
    'aria-dialog-name',       // Dialogs should have accessible names
    'aria-allowed-role',      // Roles must be allowed on the element
    'aria-text',              // role=\"text\" should not have focusable descendants
    'aria-treeitem-name',     // Treeitems should have an accessible name
    'image-redundant-alt',    // Image alt text should not repeat adjacent text
    'label-title-only',       // Form elements should have visible labels (not title-only)
    'meta-viewport-large',    // Viewport must allow zoom for accessibility
    'presentation-role-conflict', // presentation role must not conflict with other semantics
    'scope-attr-valid',       // scope attributes must be valid
] as const;

/**
 * Categorized violations result
 */
export interface CategorizedViolations {
    /** Actual WCAG A/AA failures that should fail the audit */
    failures: A11yViolation[];
    /** Best practice recommendations that should not fail the audit */
    bestPractices: A11yViolation[];
    /** WCAG AAA recommendations (nice to have, not mandatory) */
    aaaRecommendations: A11yViolation[];
}

/**
 * Separates violations into actual failures, best practices, and AAA recommendations.
 * - Failures: WCAG A/AA violations that should fail the audit
 * - Best practices: Heading structure, landmark issues (don't fail WCAG A/AA)
 * - AAA recommendations: WCAG AAA-only violations (nice to have, not mandatory)
 */
export function categorizeViolations(violations: A11yViolation[]): CategorizedViolations {
    const failures: A11yViolation[] = [];
    const bestPractices: A11yViolation[] = [];
    const aaaRecommendations: A11yViolation[] = [];

    const aaaTags = new Set<string>(AAA_TAGS);
    const aAATags = new Set<string>(A_AA_TAGS);

    for (const violation of violations) {
        // Check if this is an AAA-only violation (has AAA tag but NOT A/AA tags)
        const hasAAATag = violation.tags.some(t => aaaTags.has(t));
        const hasAorAATag = violation.tags.some(t => aAATags.has(t));
        const isAAAOnly = hasAAATag && !hasAorAATag;

        if (isAAAOnly) {
            aaaRecommendations.push(violation);
            continue;
        }

        // Check if this rule is in the best practices list
        const isBestPractice = BEST_PRACTICE_RULES.some(rule => 
            violation.id === rule || violation.id.includes('heading')
        );

        // Also check if it's tagged as 'best-practice' by axe-core
        const hasBestPracticeTag = violation.tags.includes('best-practice');

        if (isBestPractice || hasBestPracticeTag) {
            bestPractices.push(violation);
        } else {
            failures.push(violation);
        }
    }

    return { failures, bestPractices, aaaRecommendations };
}

// ============================================================================
// Rule-specific non-fatal checks
// ============================================================================

export interface RuleCheckResult {
    id: string;
    violations: A11yViolation[];
    summary: string;
    reference: string;
}

export type RuleCheckSeverityMode = 'warnOnly' | 'failOnCritical';

/**
 * Generic rule checker for axe rules.
 * Default mode is non-fatal (warnOnly) to avoid breaking tests unintentionally.
 */
export async function checkRule(
    page: Page,
    ruleId: string,
    reference: string,
    {
        log = true,
        severityMode = 'warnOnly',
        label,
    }: { log?: boolean; severityMode?: RuleCheckSeverityMode; label?: string } = {}
): Promise<RuleCheckResult> {
    if (page.isClosed()) {
        return {
            id: ruleId,
            violations: [],
            summary: `${label ?? ruleId} check skipped: page already closed.`,
            reference,
        };
    }

    const results = await scanPageRaw(page, {
        runOnly: { type: 'rule', values: [ruleId] },
    });

    const violations: A11yViolation[] = results.violations.map((v) => ({
        id: v.id,
        impact: (v.impact as 'minor' | 'moderate' | 'serious' | 'critical') ?? null,
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        tags: v.tags,
        nodes: v.nodes.map((n) => ({
            html: n.html,
            target: n.target as string[],
            failureSummary: n.failureSummary,
        })),
    }));

    const summary =
        violations.length === 0
            ? `No ${label ?? ruleId} issues detected (best practice pass).`
            : `${label ?? ruleId} issues detected: ${violations.length} violation(s).`;

    if (log) {
        const status = violations.length === 0 ? 'PASS' : 'WARN';
        console.log(`ℹ️  ${label ?? ruleId} check (${status}): ${summary}`);
        console.log(`   Reference: ${reference}`);

        if (violations.length > 0) {
            violations.slice(0, 3).forEach((v) => {
                console.log(`   📋 ${v.id}: ${v.help}`);
                console.log(`      Impact: ${v.impact || 'minor'}`);
                const sample = v.nodes[0];
                if (sample) {
                    const snippet = sample.html.length > 80 ? `${sample.html.slice(0, 80)}...` : sample.html;
                    console.log(`      Example element: ${snippet}`);
                }
            });
            if (violations.length > 3) {
                console.log(`   ...and ${violations.length - 3} more issue(s) for ${label ?? ruleId}.`);
            }
        }
    }

    if (severityMode === 'failOnCritical') {
        const blocking = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        if (blocking.length > 0) {
            throw new Error(
                `${label ?? ruleId} check failed due to ${blocking.length} critical/serious violation(s).`
            );
        }
    }

    return { id: ruleId, violations, summary, reference };
}

/**
 * CAUTION: severityMode
 * - Default: 'warnOnly' (recommended). This mirrors current behavior and avoids breaking tests.
 * - 'failOnCritical': throws if critical/serious violations are found. Use sparingly to prevent
 *   unintended test failures; toggle only when you explicitly want to enforce a rule.
 */

/**
 * Runs the aria-dialog-name rule as a best-practice check (non-fatal).
 * Logs a warning when issues are found but does not fail tests.
 */
export async function checkAriaDialogName(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'aria-dialog-name',
        'https://dequeuniversity.com/rules/axe/4.7/aria-dialog-name',
        { log, label: 'aria-dialog-name' }
    );
}

/**
 * Runs the aria-allowed-role rule as a best-practice check (non-fatal).
 * Logs a warning when issues are found but does not fail tests.
 */
export async function checkAriaAllowedRole(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'aria-allowed-role',
        'https://dequeuniversity.com/rules/axe/4.7/aria-allowed-role?application=RuleDescription',
        { log, label: 'aria-allowed-role' }
    );
}

/**
 * Runs the aria-text rule as a best-practice check (non-fatal).
 * Logs a warning when issues are found but does not fail tests.
 */
export async function checkAriaText(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'aria-text',
        'https://dequeuniversity.com/rules/axe/4.7/aria-text?application=RuleDescription',
        { log, label: 'aria-text' }
    );
}

/**
 * Runs the aria-treeitem-name rule as a best-practice check (non-fatal).
 * Logs a warning when issues are found but does not fail tests.
 */
export async function checkAriaTreeitemName(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'aria-treeitem-name',
        'https://dequeuniversity.com/rules/axe/4.7/aria-treeitem-name?application=RuleDescription',
        { log, label: 'aria-treeitem-name' }
    );
}

/**
 * Runs the image-redundant-alt rule as a best-practice check (non-fatal).
 * Logs a warning when issues are found but does not fail tests.
 */
export async function checkImageRedundantAlt(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'image-redundant-alt',
        'https://dequeuniversity.com/rules/axe/4.7/image-redundant-alt?application=RuleDescription',
        { log, label: 'image-redundant-alt' }
    );
}

/**
 * Runs the label-title-only rule as a best-practice check (non-fatal).
 */
export async function checkLabelTitleOnly(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'label-title-only',
        'https://dequeuniversity.com/rules/axe/4.7/label-title-only?application=RuleDescription',
        { log, label: 'label-title-only' }
    );
}

/**
 * Runs the meta-viewport-large rule as a best-practice check (non-fatal).
 */
export async function checkMetaViewportLarge(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'meta-viewport-large',
        'https://dequeuniversity.com/rules/axe/4.7/meta-viewport-large?application=RuleDescription',
        { log, label: 'meta-viewport-large' }
    );
}

/**
 * Runs the presentation-role-conflict rule as a best-practice check (non-fatal).
 */
export async function checkPresentationRoleConflict(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'presentation-role-conflict',
        'https://dequeuniversity.com/rules/axe/4.7/presentation-role-conflict?application=RuleDescription',
        { log, label: 'presentation-role-conflict' }
    );
}

/**
 * Runs the scope-attr-valid rule as a best-practice check (non-fatal).
 */
export async function checkScopeAttrValid(
    page: Page,
    { log = true }: { log?: boolean } = {}
): Promise<RuleCheckResult> {
    return checkRule(
        page,
        'scope-attr-valid',
        'https://dequeuniversity.com/rules/axe/4.7/scope-attr-valid?application=RuleDescription',
        { log, label: 'scope-attr-valid' }
    );
}

/**
 * Formats best practice warnings into a human-readable summary
 */
export function formatBestPracticesSummary(violations: A11yViolation[]): string {
    if (violations.length === 0) {
        return 'No best practice recommendations found.';
    }

    const lines = [
        `Found ${violations.length} best practice recommendation(s):`,
        '(These do not fail WCAG A/AA conformance but are recommended for improved accessibility)',
        '',
    ];

    for (const v of violations) {
        lines.push(`  📋 ${v.id}: ${v.help}`);
        lines.push(`     Impact: ${v.impact || 'minor'} | Elements: ${v.nodes.length}`);
    }

    return lines.join('\n');
}

/**
 * Formats WCAG AAA recommendations into a human-readable summary
 */
export function formatAAARecommendationsSummary(violations: A11yViolation[]): string {
    if (violations.length === 0) {
        return 'No WCAG AAA recommendations found.';
    }

    const lines = [
        `Found ${violations.length} WCAG AAA recommendation(s):`,
        '(These are nice-to-have enhancements beyond A/AA conformance)',
        '',
    ];

    for (const v of violations) {
        lines.push(`  🔷 ${v.id}: ${v.help}`);
        lines.push(`     Impact: ${v.impact || 'minor'} | Elements: ${v.nodes.length}`);
    }

    return lines.join('\n');
}

// ============================================================================
// Custom Formatters / Reporters
// ============================================================================

/**
 * Formats axe results as CSV
 */
export function formatResultsAsCSV(results: RawAxeResults | A11yScanResult): string {
    const violations = 'violations' in results ? results.violations : [];
    const lines: string[] = [
        'Rule ID,Impact,Description,Help,Help URL,WCAG Tags,Element,Target,Failure Summary',
    ];

    for (const violation of violations) {
        const wcagTags = violation.tags
            .filter((t: string) => t.startsWith('wcag') || t.startsWith('section508'))
            .join('; ');

        for (const node of violation.nodes) {
            const row = [
                escapeCSV(violation.id),
                escapeCSV(violation.impact || ''),
                escapeCSV(violation.description),
                escapeCSV(violation.help),
                escapeCSV(violation.helpUrl),
                escapeCSV(wcagTags),
                escapeCSV(node.html),
                escapeCSV(Array.isArray(node.target) ? node.target.join(' > ') : String(node.target)),
                escapeCSV(node.failureSummary || ''),
            ];
            lines.push(row.join(','));
        }
    }

    return lines.join('\n');
}

/**
 * Formats axe results as JUnit XML for CI integration
 */
export function formatResultsAsJUnit(
    results: RawAxeResults | A11yScanResult,
    suiteName: string = 'Accessibility Tests'
): string {
    const violations = 'violations' in results ? results.violations : [];
    const timestamp = 'timestamp' in results ? results.timestamp : new Date().toISOString();
    const url = 'url' in results ? results.url : 'unknown';

    const totalTests = violations.reduce((sum, v) => sum + v.nodes.length, 0);
    const failures = totalTests;

    const testCases: string[] = [];

    for (const violation of violations) {
        for (let i = 0; i < violation.nodes.length; i++) {
            const node = violation.nodes[i];
            const testName = `${violation.id}[${i}]`;
            const target = Array.isArray(node.target) ? node.target.join(' > ') : String(node.target);

            testCases.push(`    <testcase name="${escapeXML(testName)}" classname="${escapeXML(violation.id)}">
      <failure message="${escapeXML(violation.help)}" type="${escapeXML(violation.impact || 'unknown')}">
Rule: ${escapeXML(violation.id)}
Impact: ${escapeXML(violation.impact || 'unknown')}
Description: ${escapeXML(violation.description)}
Help URL: ${escapeXML(violation.helpUrl)}
Target: ${escapeXML(target)}
HTML: ${escapeXML(node.html)}
Failure Summary: ${escapeXML(node.failureSummary || '')}
      </failure>
    </testcase>`);
        }
    }

    return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="${escapeXML(suiteName)}" tests="${totalTests}" failures="${failures}" timestamp="${timestamp}">
  <testsuite name="${escapeXML(url)}" tests="${totalTests}" failures="${failures}">
${testCases.join('\n')}
  </testsuite>
</testsuites>`;
}

/**
 * Formats axe results as JSON (pretty-printed)
 */
export function formatResultsAsJSON(results: RawAxeResults | A11yScanResult): string {
    return JSON.stringify(results, null, 2);
}

/**
 * Formats axe results as a summary object for dashboards
 */
export function formatResultsAsSummary(results: RawAxeResults | A11yScanResult): {
    url: string;
    timestamp: string;
    totalViolations: number;
    byImpact: Record<string, number>;
    byRule: Record<string, number>;
    byWCAG: Record<string, number>;
} {
    const violations = 'violations' in results ? results.violations : [];

    const byImpact: Record<string, number> = {
        critical: 0,
        serious: 0,
        moderate: 0,
        minor: 0,
    };

    const byRule: Record<string, number> = {};
    const byWCAG: Record<string, number> = {};

    for (const violation of violations) {
        // Count by impact
        if (violation.impact) {
            byImpact[violation.impact] = (byImpact[violation.impact] || 0) + violation.nodes.length;
        }

        // Count by rule
        byRule[violation.id] = (byRule[violation.id] || 0) + violation.nodes.length;

        // Count by WCAG tag
        const wcagTags = violation.tags.filter(
            (t: string) => t.startsWith('wcag') || t.startsWith('section508')
        );
        for (const tag of wcagTags) {
            byWCAG[tag] = (byWCAG[tag] || 0) + violation.nodes.length;
        }
    }

    return {
        url: 'url' in results ? results.url : 'unknown',
        timestamp: 'timestamp' in results ? results.timestamp : new Date().toISOString(),
        totalViolations: violations.reduce((sum, v) => sum + v.nodes.length, 0),
        byImpact,
        byRule,
        byWCAG,
    };
}

// ============================================================================
// Helper Functions
// ============================================================================

function escapeCSV(value: string): string {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
        return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
}

function escapeXML(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

// ============================================================================
// Accesskey Uniqueness Check
// ============================================================================

export interface AccesskeyDuplicate {
    value: string;
    count: number;
    elements: Array<{
        selector: string;
        htmlSnippet: string;
    }>;
}

export interface AccesskeyUsage {
    hasAccesskeys: boolean;
    total: number;
    duplicates: AccesskeyDuplicate[];
    summary: string;
    reference: string;
}

/**
 * Finds duplicate accesskey values on the current page.
 * Returns details for any accesskey value used by more than one element.
 */
export async function findDuplicateAccesskeys(
    page: Page,
    ignoreSelectors: string[] = []
): Promise<AccesskeyDuplicate[]> {
    const duplicates = await page.evaluate((selectorsToIgnore) => {
        const normalize = (value: string | null) => (value || '').trim().toLowerCase();
        const shouldIgnore = (el: Element) =>
            selectorsToIgnore.some((selector) => {
                try {
                    return el.matches(selector);
                } catch {
                    return false;
                }
            });

        const entries = Array.from(document.querySelectorAll('[accesskey]'))
            .filter((el) => !shouldIgnore(el))
            .map((el) => {
                const value = normalize(el.getAttribute('accesskey'));
                const selectorParts = [
                    el.tagName.toLowerCase(),
                    el.id ? `#${el.id}` : '',
                    el.classList.length ? `.${Array.from(el.classList).join('.')}` : '',
                ].filter(Boolean);
                const selector = selectorParts.join('');
                const htmlSnippet = el.outerHTML.slice(0, 200);
                return { value, selector: selector || '<unlabeled>', htmlSnippet };
            })
            .filter((entry) => entry.value.length > 0);

        const grouped: Record<string, Array<{ selector: string; htmlSnippet: string }>> = {};
        for (const entry of entries) {
            if (!grouped[entry.value]) {
                grouped[entry.value] = [];
            }
            grouped[entry.value].push({ selector: entry.selector, htmlSnippet: entry.htmlSnippet });
        }

        return Object.entries(grouped)
            .filter(([, items]) => items.length > 1)
            .map(([value, elements]) => ({
                value,
                count: elements.length,
                elements,
            }));
    }, ignoreSelectors);

    return duplicates as AccesskeyDuplicate[];
}

/**
 * Returns accesskey usage and duplicate details (non-fatal).
 * Reference: https://dequeuniversity.com/rules/axe/4.7/accesskeys?application=RuleDescription
 */
export async function checkAccesskeyUniqueness(
    page: Page,
    ignoreSelectors: string[] = []
): Promise<AccesskeyUsage> {
    const reference = 'https://dequeuniversity.com/rules/axe/4.7/accesskeys?application=RuleDescription';

    if (page.isClosed()) {
        return {
            hasAccesskeys: false,
            total: 0,
            duplicates: [],
            summary: 'Accesskey check skipped: page already closed.',
            reference,
        };
    }

    try {
        const duplicates = await findDuplicateAccesskeys(page, ignoreSelectors);
        const total = await page.evaluate((selectorsToIgnore) => {
            const shouldIgnore = (el: Element) =>
                selectorsToIgnore.some((selector) => {
                    try {
                        return el.matches(selector);
                    } catch {
                        return false;
                    }
                });
            return Array.from(document.querySelectorAll('[accesskey]')).filter((el) => !shouldIgnore(el)).length;
        }, ignoreSelectors);

        const hasAccesskeys = total > 0;
        let summary: string;

        if (!hasAccesskeys) {
            summary = 'Accesskeys not present (recommend providing keyboard shortcuts only when discoverable and non-conflicting).';
        } else if (duplicates.length === 0) {
            summary = `Accesskeys present (${total}) with no duplicates detected.`;
        } else {
            const dupList = duplicates.map((d) => `"${d.value}" x${d.count}`).join(', ');
            summary = `Accesskeys present (${total}); duplicates detected: ${dupList}.`;
        }

        return {
            hasAccesskeys,
            total,
            duplicates,
            summary,
            reference,
        };
    } catch (error) {
        return {
            hasAccesskeys: false,
            total: 0,
            duplicates: [],
            summary: `Accesskey check skipped due to error: ${String(error)}`,
            reference,
        };
    }
}
