import * as path from 'path';

const base = process.env.BASE_URL ?? 'https://example.com/';
export const BASE_URL = base.endsWith('/') ? base : `${base}/`;

export const REPORTS_DIR = path.join(process.cwd(), 'reports');
export const SCREENSHOTS_DIR = path.join(REPORTS_DIR, 'test-screenshots');
