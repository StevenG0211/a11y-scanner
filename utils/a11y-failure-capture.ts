import { Page, TestInfo } from '@playwright/test';
import { A11yScanResult } from './a11y-helpers';
import { captureViolationScreenshots } from './screenshot-helper';

/**
 * Capture a11y-specific failure context for test reports
 *
 * Captures:
 * - Violation details (rule ID, impact, affected elements)
 * - Screenshot paths from violation screenshots
 * - WCAG compliance status
 * - Page URL and timestamp
 *
 * Example usage:
 * test.afterEach(async ({ page }, testInfo) => {
 *   await captureFailureOnError(page, testInfo);
 * });
 */
export async function captureFailureOnError(
    page: Page,
    testInfo: TestInfo
): Promise<void> {
    if (testInfo.status !== testInfo.expectedStatus) {
        const error = new Error(`Test failed with status: ${testInfo.status}`);
        await captureA11yFailure(page, testInfo, error);
    }
}

export async function captureA11yFailure(
    page: Page,
    testInfo: TestInfo,
    error: Error,
    scanResult?: A11yScanResult
): Promise<void> {
    const timeTimestamp = new Date().toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).replace(/:/g, '_');

    const dateTimestamp = new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).replace(/\//g, '_');

    const testTitle = testInfo.title.toString().replace(/[\s–]/g, '_');

    try {
        // Capture full page screenshot and attach to test
        const screenshotName = `a11y_error_screenshot_${timeTimestamp}_${dateTimestamp}_${testTitle}.png`;
        const screenshot = await page.screenshot({ fullPage: true });
        await testInfo.attach(screenshotName, { body: screenshot, contentType: 'image/png' });

        // Capture page source
        const sourceCodeName = `a11y_error_src_code_${timeTimestamp}_${dateTimestamp}_${testTitle}.html`;
        const pageSource = await page.content();
        await testInfo.attach(sourceCodeName, { body: pageSource, contentType: 'text/html' });

        // Save error message
        const errorName = `a11y_error_msg_${timeTimestamp}_${dateTimestamp}_${testTitle}.txt`;
        const detailedError = testInfo.error || error;
        let errorLog = '';

        const err = detailedError ?? error;
        const cleanMessage = (err?.message ?? 'Unknown error').replace(/\x1B\[\d+m/g, '');
        const cleanStack = err?.stack ? err.stack.replace(/\x1B\[\d+m/g, '') : '';

        errorLog = `Error: ${cleanMessage}\n\nStack Trace:\n${cleanStack}`;

        if (detailedError?.cause) {
            const cleanCause = detailedError.cause.toString().replace(/\x1B\[\d+m/g, '');
            errorLog += `\n\nRoot cause:\n${cleanCause}`;
        }

        await testInfo.attach(errorName, { body: errorLog, contentType: 'text/plain' });

        // Save current URL
        const currentUrlFilename = `a11y_error_current_url_${timeTimestamp}_${dateTimestamp}_${testTitle}.txt`;
        const currentUrlContent = page.url();
        await testInfo.attach(currentUrlFilename, { body: currentUrlContent, contentType: 'text/plain' });

        // If scan result is provided, capture violation details
        if (scanResult && scanResult.violations.length > 0) {
            // Capture violation summary
            const violationSummaryName = `a11y_violations_summary_${timeTimestamp}_${dateTimestamp}_${testTitle}.json`;
            const violationSummary = {
                url: scanResult.url,
                timestamp: scanResult.timestamp,
                totalViolations: scanResult.violations.length,
                violationsByImpact: {
                    critical: scanResult.violations.filter((v) => v.impact === 'critical').length,
                    serious: scanResult.violations.filter((v) => v.impact === 'serious').length,
                    moderate: scanResult.violations.filter((v) => v.impact === 'moderate').length,
                    minor: scanResult.violations.filter((v) => v.impact === 'minor').length,
                },
                violations: scanResult.violations.map((v) => ({
                    id: v.id,
                    impact: v.impact,
                    description: v.description,
                    help: v.help,
                    helpUrl: v.helpUrl,
                    tags: v.tags,
                    nodeCount: v.nodes.length,
                })),
            };
            await testInfo.attach(
                violationSummaryName,
                { body: JSON.stringify(violationSummary, null, 2), contentType: 'application/json' }
            );

            // Capture violation screenshots
            await captureViolationScreenshots(page, scanResult.violations, page.url(), 3);
        }
    } catch (captureError) {
        console.error('Failed to capture a11y error artifacts:', captureError);
    }
}
