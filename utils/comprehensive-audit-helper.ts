import { Page, expect as playwrightExpect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { REPORTS_DIR } from '../config';
import {
    TAG_PRESETS,
    CATEGORY_TAGS,
    scanPageRaw,
    categorizeViolations,
    convertResultsToA11yViolations,
    checkAccesskeyUniqueness,
    AccesskeyUsage,
    RawAxeResults,
    CategorizedViolations,
    A11yViolation,
} from './a11y-helpers';
import { captureViolationScreenshots, ensureScreenshotDir } from './screenshot-helper';
import { logger } from './logger';
import { formatViolationSummary } from './a11y-helpers';
import {
    generateMarkdownReport,
    generateJsonReport,
    MarkdownReportOptions,
    JsonReportOptions,
    AuditReport,
} from './report-generator';

/**
 * Category check configuration
 */
interface CategoryCheck {
    name: string;
    tag: string;
    description: string;
}

/**
 * Predefined category checks to run
 */
const CATEGORY_CHECKS: CategoryCheck[] = [
    { name: 'ARIA Implementation', tag: CATEGORY_TAGS.ARIA, description: 'Checks for proper ARIA attributes and roles' },
    { name: 'Color Contrast', tag: CATEGORY_TAGS.COLOR, description: 'Checks for sufficient color contrast ratios' },
    { name: 'Keyboard Navigation', tag: CATEGORY_TAGS.KEYBOARD, description: 'Checks for keyboard accessibility' },
    { name: 'Text Alternatives', tag: CATEGORY_TAGS.TEXT_ALTERNATIVES, description: 'Checks for alt text and text alternatives' },
    { name: 'Semantics & Headings', tag: CATEGORY_TAGS.SEMANTICS, description: 'Checks for proper semantic structure' },
    { name: 'Forms', tag: CATEGORY_TAGS.FORMS, description: 'Checks for accessible form elements' },
    { name: 'Tables', tag: CATEGORY_TAGS.TABLES, description: 'Checks for accessible table markup' },
    { name: 'Language', tag: CATEGORY_TAGS.LANGUAGE, description: 'Checks for proper language attributes' },
    { name: 'Name, Role, Value', tag: CATEGORY_TAGS.NAME_ROLE_VALUE, description: 'Checks for proper accessible names and roles' },
    { name: 'Structure', tag: CATEGORY_TAGS.STRUCTURE, description: 'Checks for proper document structure' },
];

/**
 * Result of a category check
 */
export interface CategoryCheckResult {
    name: string;
    tag: string;
    violations: A11yViolation[];
    criticalCount: number;
    seriousCount: number;
    moderateCount: number;
    minorCount: number;
    maxSeverity: 'critical' | 'serious' | 'moderate' | 'minor' | 'none';
}

/**
 * Gets the maximum severity from a list of violations
 */
function getMaxSeverity(violations: A11yViolation[]): 'critical' | 'serious' | 'moderate' | 'minor' | 'none' {
    if (violations.some(v => v.impact === 'critical')) return 'critical';
    if (violations.some(v => v.impact === 'serious')) return 'serious';
    if (violations.some(v => v.impact === 'moderate')) return 'moderate';
    if (violations.some(v => v.impact === 'minor')) return 'minor';
    return 'none';
}

/**
 * Filters violations by category tag
 */
function filterViolationsByCategory(violations: A11yViolation[], categoryTag: string): A11yViolation[] {
    return violations.filter(v => v.tags.includes(categoryTag));
}

/**
 * WCAG level to axe-core tag expansion (legacy tags so violations still match).
 * Same logic as consolidated report for consistency.
 */
const WCAG_LEVEL_TAG_EXPANSION: Record<string, string[]> = {
    wcag22a: ['wcag2a', 'wcag21a', 'wcag22a'],
    wcag22aa: ['wcag2aa', 'wcag21aa', 'wcag22aa'],
    wcag22aaa: ['wcag2aaa', 'wcag21aaa', 'wcag22aaa'],
};

/**
 * Returns true if the violation has at least one tag matching a configured level.
 * Used so only violations at configured WCAG levels can fail the test.
 */
function violationMatchesConfiguredLevels(v: A11yViolation, configuredLevelTags: string[]): boolean {
    for (const level of configuredLevelTags) {
        const tagsToCheck = WCAG_LEVEL_TAG_EXPANSION[level] ?? [level];
        if (tagsToCheck.some(tag => v.tags.includes(tag))) {
            return true;
        }
    }
    return false;
}

/**
 * Runs categorized checks on scan results
 * Uses soft assertions to continue even if checks fail.
 * When configuredLevelTags is provided, only violations matching those levels can fail the test.
 */
export async function runCategorizedChecks(
    results: RawAxeResults,
    softExpect?: typeof playwrightExpect.soft,
    configuredLevelTags?: string[]
): Promise<CategoryCheckResult[]> {
    const violations = convertResultsToA11yViolations(results.violations);
    const categoryResults: CategoryCheckResult[] = [];

    for (const category of CATEGORY_CHECKS) {
        const categoryViolations = filterViolationsByCategory(violations, category.tag);

        // For assertion: only count violations that match configured levels (if provided)
        const assertionViolations = configuredLevelTags?.length
            ? categoryViolations.filter(v => violationMatchesConfiguredLevels(v, configuredLevelTags))
            : categoryViolations;

        const assertionCritical = assertionViolations.filter(v => v.impact === 'critical').length;
        const assertionSerious = assertionViolations.filter(v => v.impact === 'serious').length;
        const categoryCritical = categoryViolations.filter(v => v.impact === 'critical').length;
        const categorySerious = categoryViolations.filter(v => v.impact === 'serious').length;
        const moderateCount = categoryViolations.filter(v => v.impact === 'moderate').length;
        const minorCount = categoryViolations.filter(v => v.impact === 'minor').length;
        const totalCount = categoryViolations.length;
        const maxSeverity = getMaxSeverity(categoryViolations);

        // Build status message (uses full categoryViolations for logging)
        let statusMsg: string;
        if (totalCount === 0) {
            statusMsg = `${category.name}: No issues found`;
            logger.info(statusMsg, 'category-check');
        } else {
            const severityBreakdown: string[] = [];
            if (categoryCritical > 0) severityBreakdown.push(`${categoryCritical} critical`);
            if (categorySerious > 0) severityBreakdown.push(`${categorySerious} serious`);
            if (moderateCount > 0) severityBreakdown.push(`${moderateCount} moderate`);
            if (minorCount > 0) severityBreakdown.push(`${minorCount} minor`);
            statusMsg = `${category.name}: ${totalCount} issue(s) found (${severityBreakdown.join(', ')})`;
            logger.warn(statusMsg, 'category-check');
        }

        // Use soft assertion if provided - only fail on critical/serious at configured levels
        if (softExpect && (assertionCritical > 0 || assertionSerious > 0)) {
            softExpect(
                assertionCritical + assertionSerious,
                `${category.name} should not have critical or serious violations`
            ).toBe(0);
        }

        const checkResult: CategoryCheckResult = {
            name: category.name,
            tag: category.tag,
            violations: categoryViolations,
            criticalCount: categoryCritical,
            seriousCount: categorySerious,
            moderateCount,
            minorCount,
            maxSeverity,
        };

        categoryResults.push(checkResult);
    }

    return categoryResults;
}

/**
 * Options for running a comprehensive audit
 */
export interface ComprehensiveAuditOptions {
    /** Page title for reports */
    pageTitle: string;
    /** Base filename for reports (without extension) */
    reportFilename: string;
    /** Optional focus area label */
    focusArea?: string;
    /** Optional selector to wait for before scanning */
    waitSelector?: string;
    /** Custom markdown sections to include in the report */
    customSections?: MarkdownReportOptions['customSections'];
    /** Additional metadata for the report (e.g., lighthouseScore) */
    metadata?: Record<string, string>;
    /** Maximum screenshots per violation type */
    maxScreenshotsPerViolation?: number;
    /** Reports directory path */
    reportsDir?: string;
    /** Soft expect function for soft assertions (continues on failure) */
    softExpect?: typeof playwrightExpect.soft;
    /** Axe-core tags to run (defaults to FULL_AUDIT if not specified) */
    tags?: string[];
    /** WCAG level tags (e.g. wcag22a, wcag22aa). When set, only violations matching these levels can fail the test. */
    configuredLevelTags?: string[];
}

/**
 * Result of a comprehensive audit
 */
export interface ComprehensiveAuditResult {
    /** Generated JSON report */
    jsonReport: AuditReport;
    /** Generated markdown report */
    markdownReport: string;
    /** Raw scan results */
    results: RawAxeResults;
    /** Categorized violations */
    categorized: CategorizedViolations;
    /** Accesskey usage information */
    accesskeys: AccesskeyUsage;
    /** Results of category-specific checks */
    categoryResults: CategoryCheckResult[];
}

/**
 * Runs a comprehensive WCAG audit with report generation
 * This function orchestrates the entire audit flow:
 * - Optional wait step
 * - Running the scan
 * - Checking accesskeys
 * - Categorizing violations
 * - Capturing screenshots
 * - Generating reports
 * - Writing files
 */
export async function runComprehensiveAudit(
    page: Page,
    options: ComprehensiveAuditOptions
): Promise<ComprehensiveAuditResult> {
    const reportsDir = options.reportsDir || REPORTS_DIR;

    // Ensure reports directory exists
    if (!fs.existsSync(reportsDir)) {
        fs.mkdirSync(reportsDir, { recursive: true });
    }

    // Optional wait step
    if (options.waitSelector) {
        await page.waitForSelector(options.waitSelector!, { timeout: 10000 }).catch((err) => {
            logger.debug(`Wait selector "${options.waitSelector}" not found: ${err}`, 'comprehensive-audit');
        });
    }

    // Use provided tags or fall back to full audit
    const scanTags = options.tags && options.tags.length > 0 
        ? [...options.tags, ...Object.values(CATEGORY_TAGS)] // Include category tags for detailed breakdown
        : TAG_PRESETS.FULL_AUDIT;

    logger.info(`Running scan with tags: ${scanTags.join(', ')}`, 'comprehensive-audit');

    // Run comprehensive scan with configured tags
    const results = await scanPageRaw(page, {
        tags: scanTags,
    });

    // Run categorized checks with explicit steps for each category
    const categoryResults = await runCategorizedChecks(results, options.softExpect, options.configuredLevelTags);

    // Collect accesskey usage (non-fatal) for reporting
    const accesskeys = await checkAccesskeyUniqueness(page);
    logger.info(`Accesskey usage: ${accesskeys.summary}`, 'comprehensive-audit');

    // Categorize violations into failures, best practices, and AAA recommendations
    const violations = convertResultsToA11yViolations(results.violations);
    const categorized = categorizeViolations(violations);
    logger.info(
        `Categorized: ${categorized.failures.length} failures, ${categorized.bestPractices.length} best practices, ${categorized.aaaRecommendations.length} AAA recommendations`,
        'comprehensive-audit'
    );

    // Capture screenshots of violation elements
    ensureScreenshotDir();
    logger.info('Capturing screenshots of violation elements...', 'comprehensive-audit');
    const screenshotMap = await captureViolationScreenshots(
        page,
        violations,
        page.url(),
        options.maxScreenshotsPerViolation || 3
    );

    // Generate JSON report
    const jsonReportOptions: JsonReportOptions = {
        url: page.url(),
        reportFilename: options.reportFilename,
        focusArea: options.focusArea,
    };

    const jsonReport = generateJsonReport(
        {
            violations: results.violations,
            passes: results.passes,
            incomplete: results.incomplete,
            inapplicable: results.inapplicable,
        },
        categorized,
        accesskeys,
        screenshotMap,
        jsonReportOptions
    );

    // Generate Markdown report
    const markdownOptions: MarkdownReportOptions = {
        title: options.pageTitle,
        customSections: options.customSections,
        metadata: options.metadata,
    };

    const markdownReport = generateMarkdownReport(jsonReport, markdownOptions);

    // Write reports
    const jsonPath = path.join(reportsDir, `${options.reportFilename}-a11y-audit.json`);
    fs.writeFileSync(jsonPath, JSON.stringify(jsonReport, null, 2));

    const mdPath = path.join(reportsDir, `${options.reportFilename}-a11y-audit.md`);
    fs.writeFileSync(mdPath, markdownReport);

    logger.info(`${options.pageTitle} reports generated in /reports directory`, 'comprehensive-audit');
    logger.info(formatViolationSummary(categorized.failures), 'comprehensive-audit');

    if (categorized.aaaRecommendations.length > 0) {
        logger.info(
            `${categorized.aaaRecommendations.length} WCAG AAA recommendation(s) found (nice to have)`,
            'comprehensive-audit'
        );
    }

    if (categorized.bestPractices.length > 0) {
        logger.info(
            `${categorized.bestPractices.length} best practice recommendation(s) found (not counted as failures)`,
            'comprehensive-audit'
        );
    }

    return {
        jsonReport,
        markdownReport,
        results,
        categorized,
        accesskeys,
        categoryResults,
    };
}
