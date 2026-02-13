/**
 * URL Scanner - Data-driven accessibility test
 * 
 * This test reads URLs from scan-config.json and runs comprehensive
 * WCAG audits on each URL. Results are saved as individual JSON files
 * that can be consolidated using: npm run report:generate
 * 
 * Usage:
 *   npx playwright test tests/a11y/url-scan.spec.ts
 *   # or
 *   ./scan-urls.sh
 */

import { test, expect } from '../fixtures/wcag-fixtures';
import { expect as playwrightExpect } from '@playwright/test';
import { runComprehensiveAudit } from '../../utils/comprehensive-audit-helper';
import { captureFailureOnError } from '../../utils/a11y-failure-capture';
import { logger } from '../../utils/logger';
import {
    loadScanConfig,
    resolveUrl,
    slugify,
    getActiveUrls,
    getConfiguredLevelTags,
    ScanConfigFile,
    UrlEntry,
} from '../../utils/scan-config-loader';

// Load configuration at module level
let config: ScanConfigFile;
let activeUrls: UrlEntry[];

try {
    const configPath = process.env.SCAN_CONFIG_PATH || undefined;
    config = loadScanConfig(configPath);
    activeUrls = getActiveUrls(config);
    logger.info(`Loaded ${activeUrls.length} URLs to scan from config`, 'url-scan');
} catch (error) {
    console.error('Failed to load scan configuration:', error);
    // Provide empty array to prevent test file from failing to parse
    config = {
        scanConfig: { wcagLevels: ['A', 'AA'], tags: ['wcag22a', 'wcag22aa'], timeout: 30000 },
        baseUrl: '',
        auth: { required: false, storagePath: './auth.json' },
        urls: [],
    };
    activeUrls = [];
}

test.describe('URL Scanner - Configurable A11y Audit', () => {
    // Set timeout from config
    test.setTimeout(config.scanConfig.timeout + 60000); // Add buffer for audit processing

    // Generate tests for each URL in the config
    for (const entry of activeUrls) {
        test(`A11y Audit: ${entry.name}`, async ({ page }, testInfo) => {
            const fullUrl = resolveUrl(entry, config.baseUrl);
            logger.info(`Scanning: ${entry.name} (${fullUrl})`, 'url-scan');

            // Navigate to the URL
            await page.goto(fullUrl, { timeout: config.scanConfig.timeout });
            
            // Wait for page to be ready
            await page.waitForLoadState('networkidle', { timeout: config.scanConfig.timeout }).catch(() => {
                logger.debug('Network idle timeout, continuing with domcontentloaded', 'url-scan');
                return page.waitForLoadState('domcontentloaded', { timeout: config.scanConfig.timeout });
            });

            // Optional wait for specific selector
            if (entry.waitFor) {
                await page.waitForSelector(entry.waitFor, { timeout: 10000 }).catch((err) => {
                    logger.warn(`Wait selector "${entry.waitFor}" not found: ${err}`, 'url-scan');
                });
            }

            // Run comprehensive audit with soft assertions
            // Soft assertions allow all category checks to complete even if some fail
            const auditResult = await runComprehensiveAudit(page, {
                pageTitle: entry.name,
                reportFilename: slugify(entry.name),
                maxScreenshotsPerViolation: config.scanConfig.maxScreenshotsPerViolation,
                softExpect: playwrightExpect.soft,
                tags: config.scanConfig.tags, // Use configured WCAG tags
                configuredLevelTags: getConfiguredLevelTags(config),
            });

            // Log summary
            const failureCount = auditResult.categorized.failures.length;
            const bestPracticeCount = auditResult.categorized.bestPractices.length;
            const aaaCount = auditResult.categorized.aaaRecommendations.length;

            logger.info(
                `${entry.name}: ${failureCount} failures, ${bestPracticeCount} best practices, ${aaaCount} AAA recommendations`,
                'url-scan'
            );

            // Log category-specific summary
            const categoriesWithIssues = auditResult.categoryResults.filter(c => c.violations.length > 0);
            if (categoriesWithIssues.length > 0) {
                logger.info(`Categories with issues:`, 'url-scan');
                for (const cat of categoriesWithIssues) {
                    logger.info(`  - ${cat.name}: ${cat.violations.length} issues (max severity: ${cat.maxSeverity})`, 'url-scan');
                }
            }

            // Attach URL and category summary
            testInfo.attach('URL Scanned', { body: fullUrl, contentType: 'text/plain' });
            testInfo.attach('Category Summary', {
                body: JSON.stringify(auditResult.categoryResults.map(c => ({
                    name: c.name,
                    issues: c.violations.length,
                    maxSeverity: c.maxSeverity,
                })), null, 2),
                contentType: 'application/json',
            });
        });
    }

    // Add afterEach hook for failure capture
    test.afterEach(async ({ page }, testInfo) => {
        await captureFailureOnError(page, testInfo);
    });
});

// Export config for potential use by other modules
export { config, activeUrls };
