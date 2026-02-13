import { defineConfig, devices } from '@playwright/test';
import * as fs from 'fs';
import { BASE_URL } from './config';

// Determine storage state path for authentication
// Set USE_AUTH=true to enable authentication with auth.json
const getStorageState = (): string | undefined => {
    if (process.env.USE_AUTH !== 'true') {
        return undefined;
    }
    
    const authPath = process.env.AUTH_PATH || './auth.json';
    if (fs.existsSync(authPath)) {
        return authPath;
    }
    
    console.warn(`Warning: USE_AUTH is enabled but ${authPath} not found`);
    console.warn('Run: npx playwright codegen --save-storage=auth.json <your-login-url>');
    return undefined;
};

export default defineConfig({
    testDir: './tests',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 1 : undefined,

    reporter: [
        ['list'],
        ['html', { outputFolder: 'playwright-report', open: 'never' }],
        ['json', { outputFile: 'reports/test-results.json' }],
    ],

    use: {
        baseURL: BASE_URL,
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
        // Enable authentication via storageState when USE_AUTH=true
        storageState: getStorageState(),
    },

    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
    ],

    outputDir: 'test-results/',
});

