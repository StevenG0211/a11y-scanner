import { test as base, expect } from '@playwright/test';
import {
    checkAccesskeyUniqueness,
    checkAriaDialogName,
    checkAriaAllowedRole,
    checkAriaText,
    checkAriaTreeitemName,
    checkImageRedundantAlt,
    checkLabelTitleOnly,
    checkMetaViewportLarge,
    checkPresentationRoleConflict,
    checkScopeAttrValid,
    RuleCheckResult,
} from '../../utils/a11y-helpers';
import { logger } from '../../utils/logger';

type Fixtures = {
    /** Toggle the duplicate accesskey check per test if needed */
    accesskeyCheck: boolean;
    /** Navigate to URL and wait for content */
    navigateAndLabel: (
        url: string,
        options?: { waitFor?: string; loadState?: 'load' | 'domcontentloaded' | 'networkidle' }
    ) => Promise<void>;
};


const RULE_CHECKS: Array<{
    fn: (page: Parameters<typeof checkAriaDialogName>[0]) => Promise<RuleCheckResult>;
    id: string;
}> = [
    { fn: checkAriaDialogName, id: 'aria-dialog-name' },
    { fn: checkAriaAllowedRole, id: 'aria-allowed-role' },
    { fn: checkAriaText, id: 'aria-text' },
    { fn: checkAriaTreeitemName, id: 'aria-treeitem-name' },
    { fn: checkImageRedundantAlt, id: 'image-redundant-alt' },
    { fn: checkLabelTitleOnly, id: 'label-title-only' },
    { fn: checkMetaViewportLarge, id: 'meta-viewport-large' },
    { fn: checkPresentationRoleConflict, id: 'presentation-role-conflict' },
    { fn: checkScopeAttrValid, id: 'scope-attr-valid' },
];

export const test = base.extend<Fixtures>({
    accesskeyCheck: [true, { option: true }],

    navigateAndLabel: async ({ page }, use) => {
        const navigateAndLabel = async (
            url: string,
            options?: {
                waitFor?: string;
                loadState?: 'load' | 'domcontentloaded' | 'networkidle';
            }
        ) => {
            await page.goto(url);
            const loadState = options?.loadState ?? 'networkidle';
            await page.waitForLoadState(loadState, { timeout: 60000 }).catch(() => {
                return page.waitForLoadState('domcontentloaded', { timeout: 60000 });
            });
            if (options?.waitFor) {
                await page
                    .waitForSelector(options.waitFor, { timeout: 10000 })
                    .catch((err) => {
                        logger.debug(`Wait selector "${options.waitFor}" not found: ${err}`, 'wcag-fixtures');
                    });
            }
        };
        await use(navigateAndLabel);
    },

    page: async ({ page, accesskeyCheck }, use) => {
        await use(page);

        if (accesskeyCheck) {
            const accesskeys = await checkAccesskeyUniqueness(page);
            const status = accesskeys.duplicates.length === 0 ? 'PASS' : 'WARN';
            logger.info(`Accesskey check (${status}): ${accesskeys.summary}`, 'wcag-fixtures');
            if (accesskeys.reference) {
                logger.debug(`Reference: ${accesskeys.reference}`, 'wcag-fixtures');
            }
        }

        for (const { fn, id } of RULE_CHECKS) {
            const result = await fn(page);
            const status = result.violations.length === 0 ? 'PASS' : 'WARN';
            logger.info(`${id} (${status}): ${result.summary}`, 'wcag-fixtures');
            if (result.reference) {
                logger.debug(`Reference: ${result.reference}`, 'wcag-fixtures');
            }
        }
    },
});

export { expect };
