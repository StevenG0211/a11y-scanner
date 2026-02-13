import { AccesskeyUsage } from './a11y-helpers';

/** Violation type used in audit reports */
export interface AuditViolation {
    id: string;
    impact: 'minor' | 'moderate' | 'serious' | 'critical' | null;
    description: string;
    help: string;
    helpUrl: string;
    tags: string[];
    nodes: Array<{
        html: string;
        target: string[] | string;
        failureSummary?: string;
        screenshotPath?: string | null;
    }>;
}

/**
 * Options for generating markdown reports
 */
export interface MarkdownReportOptions {
    /** Page title for the report header */
    title: string;
    /** Custom markdown sections to insert at specific positions */
    customSections?: Array<{
        /** Where to insert the section */
        position: 'beforeViolations' | 'afterViolations' | 'beforeRecommendations' | 'afterRecommendations' | 'beforeAccesskeys' | 'afterAccesskeys' | 'afterSeverity';
        /** Markdown lines to insert */
        content: string[];
    }>;
    /** Additional metadata to display (e.g., lighthouseScore) */
    metadata?: Record<string, string>;
}

/**
 * Report structure interface matching the JSON audit reports
 */
export interface AuditReport {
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
    additionalChecks?: {
        accesskeys?: AccesskeyUsage;
    };
    violationsByImpact: {
        critical: number;
        serious: number;
        moderate: number;
        minor: number;
    };
    violations: AuditViolation[];
    bestPractices?: AuditViolation[];
    aaaRecommendations?: AuditViolation[];
    passes?: Array<{
        id: string;
        description: string;
        tags: string[];
    }>;
}

/**
 * Renders an accordion section for affected nodes in markdown
 */
export function renderNodesAccordion(nodes: any[] = [], lines: string[], maxToShow: number = 5): void {
    if (!nodes || nodes.length === 0) {
        lines.push('_No affected elements reported._', '');
        return;
    }

    lines.push('<details>');
    lines.push(`<summary>Affected Elements (${nodes.length})</summary>`);
    lines.push('');

    for (const node of nodes.slice(0, maxToShow)) {
        lines.push('```html');
        lines.push(node.html);
        lines.push('```');
        if (node.failureSummary) {
            lines.push(`> ${node.failureSummary.replace(/\n/g, ' ')}`);
        }
        lines.push('');
    }

    if (nodes.length > maxToShow) {
        lines.push(`*... and ${nodes.length - maxToShow} more elements*`);
        lines.push('');
    }

    lines.push('</details>', '');
}

/**
 * Renders the accesskey usage section in markdown format
 */
export function renderAccesskeySection(accesskeys?: AccesskeyUsage): string[] {
    const lines: string[] = ['### Accesskey Usage', ''];

    if (!accesskeys) {
        lines.push('- Accesskey data: not collected.');
        return lines;
    }

    if (!accesskeys.hasAccesskeys) {
        lines.push('- Accesskeys not present (recommend adding discoverable keyboard shortcuts where helpful).');
    } else {
        lines.push(`- Accesskeys present: ${accesskeys.total}`);
        if (accesskeys.duplicates.length === 0) {
            lines.push('- Duplicates detected: none.');
        } else {
            const dupList = accesskeys.duplicates
                .map((d) => `"${d.value}" x${d.count}`)
                .join(', ');
            lines.push(`- Duplicates detected: ${dupList}`);
        }
    }

    lines.push(`- Reference: [Deque - accesskeys](${accesskeys.reference})`);
    return lines;
}

/**
 * Inserts custom sections into the markdown lines at the specified positions
 */
function insertCustomSections(
    lines: string[],
    customSections: Array<{ position: string; content: string[] }>,
    position: string
): void {
    const sections = customSections.filter((s) => s.position === position);
    for (const section of sections) {
        lines.push(...section.content);
        lines.push('');
    }
}

/**
 * Generates a markdown report from an audit report object
 * Maintains exact compatibility with existing report format
 */
export function generateMarkdownReport(report: AuditReport, options: MarkdownReportOptions): string {
    const lines: string[] = [
        `# ${options.title} - Accessibility Audit Report`,
        '',
        `**URL:** ${report.url}`,
        `**Audit Date:** ${new Date(report.timestamp).toLocaleString()}`,
        `**Tool:** axe-core via Playwright`,
    ];

    // Add metadata if provided (e.g., Lighthouse Score)
    if (options.metadata) {
        for (const [key, value] of Object.entries(options.metadata)) {
            lines.push(`**${key}:** ${value}`);
        }
    }

    lines.push('', '---', '', '## Executive Summary', '', '| Metric | Count |', '|--------|-------|');

    const failures = report.summary.failures ?? report.violations?.length ?? 0;
    const aaaRecommendations = report.summary.aaaRecommendations ?? report.aaaRecommendations?.length ?? 0;
    const bestPractices = report.summary.bestPractices ?? report.bestPractices?.length ?? 0;

    lines.push(`| WCAG A/AA Failures | ${failures} |`);
    lines.push(`| AAA Recommendations (Nice to Have) | ${aaaRecommendations} |`);
    lines.push(`| Best Practice Recommendations | ${bestPractices} |`);
    lines.push(`| Passed Rules | ${report.summary.passes} |`);
    lines.push(`| Incomplete (need review) | ${report.summary.incomplete} |`);
    lines.push(`| Inapplicable Rules | ${report.summary.inapplicable} |`);
    lines.push('', '---', '', '## Additional Checks', '');

    // Insert custom sections before accesskeys if needed
    insertCustomSections(lines, options.customSections || [], 'beforeAccesskeys');

    // Render accesskey section
    lines.push(...renderAccesskeySection(report.additionalChecks?.accesskeys));

    // Insert custom sections after accesskeys if needed
    insertCustomSections(lines, options.customSections || [], 'afterAccesskeys');

    lines.push('', '### Failures by Severity (WCAG A/AA)', '', '| Severity | Count |', '|----------|-------|');
    lines.push(`| Critical | ${report.violationsByImpact.critical} |`);
    lines.push(`| Serious | ${report.violationsByImpact.serious} |`);
    lines.push(`| Moderate | ${report.violationsByImpact.moderate} |`);
    lines.push(`| Minor | ${report.violationsByImpact.minor} |`);
    lines.push('');

    // Insert custom sections after severity if needed
    insertCustomSections(lines, options.customSections || [], 'afterSeverity');

    lines.push('---', '', '## WCAG Compliance Status', '');

    // Analyze WCAG 2.2 compliance (includes all 2.0/2.1 criteria)
    const wcagTags = ['wcag22a', 'wcag22aa', 'wcag22aaa'];

    for (const tag of wcagTags) {
        const violationsForTag = report.violations.filter((v: any) => v.tags.includes(tag));
        const status = violationsForTag.length === 0 ? 'PASS' : `${violationsForTag.length} issues`;
        lines.push(`- **${tag.toUpperCase()}:** ${status}`);
    }

    lines.push('', '---', '', '## Detailed Violations (WCAG A/AA Failures)', '');

    // Insert custom sections before violations if needed
    insertCustomSections(lines, options.customSections || [], 'beforeViolations');

    if (report.violations.length === 0) {
        lines.push('No WCAG A/AA violations were found.');
    } else {
        // Group by impact
        const byImpact = {
            critical: report.violations.filter((v: any) => v.impact === 'critical'),
            serious: report.violations.filter((v: any) => v.impact === 'serious'),
            moderate: report.violations.filter((v: any) => v.impact === 'moderate'),
            minor: report.violations.filter((v: any) => v.impact === 'minor'),
        };

        for (const [impact, violations] of Object.entries(byImpact)) {
            if (violations.length > 0) {
                lines.push(`### ${impact.charAt(0).toUpperCase() + impact.slice(1)} Violations`, '');

                for (const v of violations) {
                    lines.push(`#### ${v.id}`);
                    lines.push('');
                    lines.push(`**Description:** ${v.description}`);
                    lines.push('');
                    lines.push(`**Help:** ${v.help}`);
                    lines.push('');
                    lines.push(`**WCAG Tags:** ${v.tags.filter((t: string) => t.startsWith('wcag') || t.startsWith('section508')).join(', ')}`);
                    lines.push('');
                    lines.push(`**More Info:** [${v.helpUrl}](${v.helpUrl})`);
                    lines.push('');
                    lines.push('**Affected Elements:**');
                    lines.push('');

                    for (const node of v.nodes.slice(0, 5)) {
                        // Limit to first 5 nodes
                        lines.push('```html');
                        lines.push(node.html);
                        lines.push('```');
                        if (node.failureSummary) {
                            lines.push(`> ${node.failureSummary.replace(/\n/g, ' ')}`);
                        }
                        lines.push('');
                    }

                    if (v.nodes.length > 5) {
                        lines.push(`*... and ${v.nodes.length - 5} more affected elements*`);
                        lines.push('');
                    }
                }
            }
        }
    }

    // Insert custom sections after violations if needed
    insertCustomSections(lines, options.customSections || [], 'afterViolations');

    // Best Practices Section
    lines.push('---', '', '## Best Practice Recommendations (Nice to Have)', '');
    lines.push('> **Note:** These items do not fail WCAG A/AA conformance but are recommended for improved accessibility and user experience.', '');

    if (!report.bestPractices || report.bestPractices.length === 0) {
        lines.push('No best practice recommendations found.');
    } else {
        for (const v of report.bestPractices) {
            lines.push(`### ${v.id}`);
            lines.push('');
            lines.push(`**Description:** ${v.description}`);
            lines.push('');
            lines.push(`**Recommendation:** ${v.help}`);
            lines.push('');
            lines.push(`**Impact:** ${v.impact || 'minor'} | **Elements affected:** ${v.nodes.length}`);
            lines.push('');
            lines.push(`**More Info:** [${v.helpUrl}](${v.helpUrl})`);
            lines.push('');
            renderNodesAccordion(v.nodes, lines);
        }
    }

    // AAA Recommendations Section
    lines.push('---', '', '## WCAG AAA Recommendations (Nice to Have)', '');
    lines.push('> **Note:** These items are WCAG AAA level enhancements that go beyond A/AA conformance. They are recommended for the best possible accessibility experience.', '');

    if (!report.aaaRecommendations || report.aaaRecommendations.length === 0) {
        lines.push('No WCAG AAA recommendations found.');
    } else {
        for (const v of report.aaaRecommendations) {
            lines.push(`### ${v.id}`);
            lines.push('');
            lines.push(`**Description:** ${v.description}`);
            lines.push('');
            lines.push(`**Recommendation:** ${v.help}`);
            lines.push('');
            lines.push(`**Impact:** ${v.impact || 'minor'} | **Elements affected:** ${v.nodes.length}`);
            lines.push('');
            lines.push(`**WCAG Tags:** ${v.tags.filter((t: string) => t.startsWith('wcag')).join(', ')}`);
            lines.push('');
            lines.push(`**More Info:** [${v.helpUrl}](${v.helpUrl})`);
            lines.push('');

            // Show first 3 affected elements
            for (const node of v.nodes.slice(0, 3)) {
                lines.push('```html');
                lines.push(node.html);
                lines.push('```');
            }

            if (v.nodes.length > 3) {
                lines.push(`*... and ${v.nodes.length - 3} more elements*`);
            }
            lines.push('');
        }
    }

    // Insert custom sections before recommendations if needed
    insertCustomSections(lines, options.customSections || [], 'beforeRecommendations');

    lines.push('---', '', '## Recommendations', '');
    lines.push('1. Address all **critical** and **serious** violations first');
    lines.push('2. Review **incomplete** items that require manual testing');
    lines.push('3. Consider addressing **moderate** and **minor** issues for enhanced accessibility');
    lines.push('4. Review best practice recommendations for improved user experience');
    lines.push('5. Consider AAA recommendations for the best possible accessibility experience');
    lines.push('6. Run regular automated scans to catch regressions');
    lines.push('');

    // Insert custom sections after recommendations if needed
    insertCustomSections(lines, options.customSections || [], 'afterRecommendations');

    lines.push('---', '', '*Report generated by Accessibility Audit Suite*');

    return lines.join('\n');
}

/**
 * Options for generating JSON reports
 */
export interface JsonReportOptions {
    /** Page URL */
    url: string;
    /** Base filename for the report (without extension) */
    reportFilename: string;
    /** Optional focus area label */
    focusArea?: string;
}

/**
 * Generates a standardized JSON report from scan results
 */
export function generateJsonReport(
    results: {
        violations: any[];
        passes: any[];
        incomplete: any[];
        inapplicable: any[];
    },
    categorized: {
        failures: any[];
        bestPractices: any[];
        aaaRecommendations: any[];
    },
    accesskeys: AccesskeyUsage,
    screenshotMap: Map<string, Array<{ index: number; screenshotPath?: string | null }>>,
    options: JsonReportOptions
): AuditReport {
    const { failures, bestPractices, aaaRecommendations } = categorized;

    // Helper to map violations with screenshots
    const mapViolationWithScreenshots = (v: any) => {
        const screenshots = screenshotMap.get(v.id) || [];
        return {
            id: v.id,
            impact: v.impact,
            description: v.description,
            help: v.help,
            helpUrl: v.helpUrl,
            tags: v.tags,
            nodes: v.nodes.map((n: any, idx: number) => ({
                html: n.html,
                target: n.target,
                failureSummary: n.failureSummary,
                screenshotPath: screenshots.find((s) => s.index === idx)?.screenshotPath || null,
            })),
        };
    };

    return {
        url: options.url,
        timestamp: new Date().toISOString(),
        summary: {
            totalViolations: results.violations.length,
            failures: failures.length,
            bestPractices: bestPractices.length,
            aaaRecommendations: aaaRecommendations.length,
            passes: results.passes.length,
            incomplete: results.incomplete.length,
            inapplicable: results.inapplicable.length,
        },
        additionalChecks: {
            accesskeys,
        },
        violationsByImpact: {
            critical: failures.filter((v) => v.impact === 'critical').length,
            serious: failures.filter((v) => v.impact === 'serious').length,
            moderate: failures.filter((v) => v.impact === 'moderate').length,
            minor: failures.filter((v) => v.impact === 'minor').length,
        },
        violations: failures.map(mapViolationWithScreenshots),
        bestPractices: bestPractices.map(mapViolationWithScreenshots),
        aaaRecommendations: aaaRecommendations.map(mapViolationWithScreenshots),
        passes: results.passes.map((p: any) => ({
            id: p.id,
            description: p.description,
            tags: p.tags,
        })),
    };
}
