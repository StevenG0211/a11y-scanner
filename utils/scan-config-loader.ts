import * as fs from 'fs';
import * as path from 'path';

/**
 * Configuration for WCAG scanning options
 */
export interface ScanConfig {
    /** WCAG conformance levels to test: 'A', 'AA', and/or 'AAA' */
    wcagLevels: Array<'A' | 'AA' | 'AAA'>;
    /** @deprecated Use wcagLevels instead. Single level for backward compatibility */
    wcagLevel?: 'A' | 'AA' | 'AAA';
    /** Axe-core tags to run (auto-generated from wcagLevels if not provided) */
    tags: string[];
    /** Navigation timeout in milliseconds */
    timeout: number;
    /** Maximum screenshots per violation type */
    maxScreenshotsPerViolation?: number;
}

/**
 * Authentication configuration
 */
export interface AuthConfig {
    /** Whether authentication is required */
    required: boolean;
    /** Path to the Playwright storage state file */
    storagePath: string;
}

/**
 * URL entry configuration
 */
export interface UrlEntry {
    /** Display name for the URL (used in reports) */
    name: string;
    /** Relative path (used with baseUrl) */
    path?: string;
    /** Full URL (overrides baseUrl + path) */
    url?: string;
    /** CSS selector to wait for before scanning */
    waitFor?: string;
    /** Whether to skip this URL */
    skip?: boolean;
}

/**
 * Complete scan configuration schema
 */
export interface ScanConfigFile {
    /** Scanning options */
    scanConfig: ScanConfig;
    /** Base URL for relative paths */
    baseUrl: string;
    /** Authentication configuration */
    auth: AuthConfig;
    /** List of URLs to scan */
    urls: UrlEntry[];
}

/**
 * WCAG level to axe-core tags mapping
 */
const WCAG_LEVEL_TAGS: Record<'A' | 'AA' | 'AAA', string> = {
    'A': 'wcag22a',
    'AA': 'wcag22aa',
    'AAA': 'wcag22aaa',
};

/**
 * Converts WCAG levels array to axe-core tags
 */
export function wcagLevelsToTags(levels: Array<'A' | 'AA' | 'AAA'>): string[] {
    return levels.map(level => WCAG_LEVEL_TAGS[level]);
}

/**
 * Returns internal level tags (wcag22a, wcag22aa, wcag22aaa) for the config's wcagLevels.
 * Used by tests so only violations at configured levels can fail the assertion.
 */
export function getConfiguredLevelTags(config: ScanConfigFile): string[] {
    return wcagLevelsToTags(config.scanConfig.wcagLevels);
}

/**
 * Default configuration values
 */
const DEFAULT_CONFIG: Partial<ScanConfigFile> = {
    scanConfig: {
        wcagLevels: ['A', 'AA'],
        tags: ['wcag22a', 'wcag22aa'],
        timeout: 30000,
        maxScreenshotsPerViolation: 3,
    },
    auth: {
        required: false,
        storagePath: './auth.json',
    },
};

/**
 * Loads and validates the scan configuration file
 * @param configPath - Path to the configuration file (default: ./scan-config.json)
 * @returns Validated configuration object
 */
export function loadScanConfig(configPath?: string): ScanConfigFile {
    const resolvedPath = configPath || path.join(process.cwd(), 'scan-config.json');
    
    if (!fs.existsSync(resolvedPath)) {
        throw new Error(`Configuration file not found: ${resolvedPath}`);
    }

    let rawConfig: unknown;
    try {
        const content = fs.readFileSync(resolvedPath, 'utf-8');
        rawConfig = JSON.parse(content);
    } catch (error) {
        throw new Error(`Failed to parse configuration file: ${error}`);
    }

    return validateAndMergeConfig(rawConfig as Partial<ScanConfigFile>);
}

/**
 * Validates the configuration and merges with defaults
 */
function validateAndMergeConfig(config: Partial<ScanConfigFile>): ScanConfigFile {
    // Validate required fields
    if (!config.baseUrl && !config.urls?.every(u => u.url)) {
        throw new Error('Configuration must include either baseUrl or full URLs for each entry');
    }

    if (!config.urls || config.urls.length === 0) {
        throw new Error('Configuration must include at least one URL entry');
    }

    // Validate URL entries
    for (const entry of config.urls) {
        if (!entry.name) {
            throw new Error('Each URL entry must have a name');
        }
        if (!entry.path && !entry.url) {
            throw new Error(`URL entry "${entry.name}" must have either path or url`);
        }
    }

    // Handle backward compatibility: convert wcagLevel to wcagLevels
    let wcagLevels = config.scanConfig?.wcagLevels;
    if (!wcagLevels && config.scanConfig?.wcagLevel) {
        // Old format: single wcagLevel - convert to array based on level
        // AA includes A, AAA includes A and AA
        const level = config.scanConfig.wcagLevel;
        if (level === 'A') {
            wcagLevels = ['A'];
        } else if (level === 'AA') {
            wcagLevels = ['A', 'AA'];
        } else if (level === 'AAA') {
            wcagLevels = ['A', 'AA', 'AAA'];
        }
    }

    // Use default if still not set
    wcagLevels = wcagLevels || DEFAULT_CONFIG.scanConfig!.wcagLevels;

    // Auto-generate tags from wcagLevels if tags not explicitly provided
    const tags = config.scanConfig?.tags || wcagLevelsToTags(wcagLevels!);

    // Merge with defaults
    const merged: ScanConfigFile = {
        scanConfig: {
            ...DEFAULT_CONFIG.scanConfig!,
            ...config.scanConfig,
            wcagLevels: wcagLevels!,
            tags,
        },
        baseUrl: config.baseUrl || '',
        auth: {
            ...DEFAULT_CONFIG.auth!,
            ...config.auth,
        },
        urls: config.urls,
    };

    return merged;
}

/**
 * Resolves the full URL for a URL entry
 */
export function resolveUrl(entry: UrlEntry, baseUrl: string): string {
    if (entry.url) {
        return entry.url;
    }
    
    // Ensure baseUrl doesn't end with slash and path starts with slash
    const base = baseUrl.replace(/\/$/, '');
    const urlPath = entry.path?.startsWith('/') ? entry.path : `/${entry.path || ''}`;
    
    return `${base}${urlPath}`;
}

/**
 * Converts a name to a URL-safe slug for filenames
 */
export function slugify(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

/**
 * Gets the storage state path if authentication is enabled
 */
export function getStorageStatePath(config: ScanConfigFile, useAuth: boolean): string | undefined {
    if (!useAuth || !config.auth.required) {
        return undefined;
    }
    
    const storagePath = config.auth.storagePath;
    const resolvedPath = path.isAbsolute(storagePath) 
        ? storagePath 
        : path.join(process.cwd(), storagePath);
    
    if (!fs.existsSync(resolvedPath)) {
        console.warn(`Warning: Auth storage file not found: ${resolvedPath}`);
        console.warn('Run: npx playwright codegen --save-storage=auth.json <your-login-url>');
        return undefined;
    }
    
    return resolvedPath;
}

/**
 * Gets active URLs (excluding skipped entries)
 */
export function getActiveUrls(config: ScanConfigFile): UrlEntry[] {
    return config.urls.filter(entry => !entry.skip);
}
