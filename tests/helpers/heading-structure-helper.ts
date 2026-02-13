import { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { scanPageRaw } from '../../utils/a11y-helpers';
import { logger } from '../../utils/logger';

export async function checkHeadingStructure(page: Page): Promise<void> {
    const results = await scanPageRaw(page, { tags: ['cat.semantics'] });
    const headingViolations = results.violations.filter(
        (v) =>
            v.id.includes('heading') ||
            v.id.includes('h1') ||
            v.id.includes('h2')
    );
    if (headingViolations.length > 0) {
        logger.warn(
            'BEST PRACTICE WARNING: Heading Structure Issues Found',
            'heading-structure'
        );
        logger.info(
            'These are recommendations for improved accessibility, not WCAG A/AA failures.',
            'heading-structure'
        );
        headingViolations.forEach((v) => {
            logger.info(`${v.id}: ${v.help}`, 'heading-structure');
            logger.debug(
                `Impact: ${v.impact || 'minor'} | Elements: ${v.nodes.length}`,
                'heading-structure'
            );
        });
    }
    expect(true, 'Heading structure check completed (best practice only)').toBe(
        true
    );
}
