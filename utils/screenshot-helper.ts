import { Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { SCREENSHOTS_DIR } from '../config';
import { delay } from './delay';
import { logger } from './logger';

// Ensure screenshots directory exists
export function ensureScreenshotDir(): void {
    if (!fs.existsSync(SCREENSHOTS_DIR)) {
        fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    }
}

/**
 * Sanitize a string for use in a filename
 */
function sanitizeFilename(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .substring(0, 50);
}

/**
 * Get the page identifier from URL
 */
function getPageIdentifier(url: string): string {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname;
        if (pathname === '/' || pathname === '') {
            return 'homepage';
        }
        return sanitizeFilename(pathname);
    } catch {
        return 'unknown';
    }
}

/**
 * Capture a screenshot of a specific element
 * @param page - Playwright page object
 * @param selector - CSS selector for the element
 * @param violationId - The axe violation ID
 * @param index - Index of the element within the violation
 * @param pageUrl - URL of the page being tested
 * @returns The relative path to the screenshot, or null if capture failed
 */
export async function captureElementScreenshot(
    page: Page,
    selector: string,
    violationId: string,
    index: number,
    pageUrl: string
): Promise<string | null> {
    ensureScreenshotDir();

    const pageId = getPageIdentifier(pageUrl);
    const filename = `${pageId}-${sanitizeFilename(violationId)}-${index}.png`;
    const filepath = path.join(SCREENSHOTS_DIR, filename);
    const relativePath = `test-screenshots/${filename}`;

    try {
        // Try to find the element using the selector
        const element = page.locator(selector).first();
        
        // Check if element exists and is visible
        const isVisible = await element.isVisible().catch(() => false);
        
        if (isVisible) {
            // Scroll element into view
            await element.scrollIntoViewIfNeeded().catch((err) => {
                logger.debug(`scrollIntoViewIfNeeded failed for ${selector}: ${err}`, 'screenshot-helper');
            });
            
            // Wait a moment for any animations
            await delay(100);
            
            // Capture screenshot of the element
            await element.screenshot({
                path: filepath,
                animations: 'disabled',
            });
            
            return relativePath;
        } else {
            // Element not visible, try to capture viewport with highlight
            // First, scroll to approximate location if possible
            await page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (el) {
                    el.scrollIntoView({ behavior: 'instant', block: 'center' });
                }
            }, selector).catch((err) => {
                logger.debug(`scrollIntoView failed for ${selector}: ${err}`, 'screenshot-helper');
            });
            
            await delay(100);
            
            // Capture full page screenshot as fallback
            await page.screenshot({
                path: filepath,
                fullPage: false,
            });
            
            return relativePath;
        }
    } catch (error) {
        // If element screenshot fails, capture viewport
        try {
            await page.screenshot({
                path: filepath,
                fullPage: false,
            });
            return relativePath;
        } catch {
            console.warn(`Failed to capture screenshot for ${violationId}[${index}]: ${error}`);
            return null;
        }
    }
}

/**
 * Capture screenshots for all violations from an axe scan
 * @param page - Playwright page object
 * @param violations - Array of axe violations
 * @param pageUrl - URL of the page being tested
 * @param maxScreenshotsPerViolation - Maximum screenshots to capture per violation type
 * @returns Map of violation IDs to arrays of screenshot paths
 */
export async function captureViolationScreenshots(
    page: Page,
    violations: Array<{
        id: string;
        nodes: Array<{
            target: string[];
            html: string;
        }>;
    }>,
    pageUrl: string,
    maxScreenshotsPerViolation: number = 3
): Promise<Map<string, Array<{ index: number; screenshotPath: string | null }>>> {
    ensureScreenshotDir();
    
    const screenshotMap = new Map<string, Array<{ index: number; screenshotPath: string | null }>>();

    for (const violation of violations) {
        const screenshots: Array<{ index: number; screenshotPath: string | null }> = [];
        
        // Limit screenshots per violation to avoid too many
        const nodesToCapture = violation.nodes.slice(0, maxScreenshotsPerViolation);
        
        for (let i = 0; i < nodesToCapture.length; i++) {
            const node = nodesToCapture[i];
            
            // Get the CSS selector from target array
            const selector = node.target[0];
            
            if (selector) {
                const screenshotPath = await captureElementScreenshot(
                    page,
                    selector,
                    violation.id,
                    i,
                    pageUrl
                );
                
                screenshots.push({
                    index: i,
                    screenshotPath,
                });
            }
        }
        
        screenshotMap.set(violation.id, screenshots);
    }

    return screenshotMap;
}

/**
 * Clean up old screenshots from the directory
 */
export function cleanScreenshotsDir(): void {
    if (fs.existsSync(SCREENSHOTS_DIR)) {
        const files = fs.readdirSync(SCREENSHOTS_DIR);
        for (const file of files) {
            if (file.endsWith('.png')) {
                fs.unlinkSync(path.join(SCREENSHOTS_DIR, file));
            }
        }
    }
}

/**
 * Get all screenshot files in the directory
 */
export function getScreenshotFiles(): string[] {
    if (!fs.existsSync(SCREENSHOTS_DIR)) {
        return [];
    }
    return fs.readdirSync(SCREENSHOTS_DIR).filter((f) => f.endsWith('.png'));
}

