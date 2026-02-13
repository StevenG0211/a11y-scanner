#!/usr/bin/env npx ts-node

/**
 * Interactive Configuration Script for scan-config.json
 * 
 * This script guides users through setting up their accessibility scan configuration
 * with interactive prompts for base URL, WCAG level, authentication, and URLs to scan.
 * 
 * Usage: npm run config:setup
 */

import * as fs from 'fs';
import * as path from 'path';
import * as inquirer from 'inquirer';

// Colors for console output (matching scan-urls.sh style)
const colors = {
  red: '\x1b[0;31m',
  green: '\x1b[0;32m',
  yellow: '\x1b[1;33m',
  blue: '\x1b[0;34m',
  nc: '\x1b[0m' // No Color
};

// Type definitions
type WcagLevel = 'A' | 'AA' | 'AAA';

interface UrlConfig {
  name: string;
  path?: string;
  url?: string;
  waitFor: string;
}

interface ScanConfig {
  scanConfig: {
    wcagLevels: WcagLevel[];
    tags: string[];
    timeout: number;
    maxScreenshotsPerViolation: number;
  };
  baseUrl: string;
  auth: {
    required: boolean;
    storagePath: string;
  };
  urls: UrlConfig[];
}

const CONFIG_FILE = 'scan-config.json';
const BACKUP_FILE = 'scan-config.backup.json';

// WCAG level to tag mapping
const wcagLevelToTag: Record<WcagLevel, string> = {
  'A': 'wcag22a',
  'AA': 'wcag22aa',
  'AAA': 'wcag22aaa'
};

/**
 * Convert WCAG levels array to axe-core tags
 */
function wcagLevelsToTags(levels: WcagLevel[]): string[] {
  return levels.map(level => wcagLevelToTag[level]);
}

/**
 * Print colored message to console
 */
function print(color: keyof typeof colors, message: string): void {
  console.log(`${colors[color]}${message}${colors.nc}`);
}

/**
 * Validate URL format
 */
function isValidUrl(input: string): boolean | string {
  try {
    new URL(input);
    return true;
  } catch {
    return 'Please enter a valid URL (e.g., https://example.com)';
  }
}

/**
 * Validate positive number
 */
function isPositiveNumber(input: string): boolean | string {
  const num = parseInt(input, 10);
  if (isNaN(num) || num <= 0) {
    return 'Please enter a positive number';
  }
  return true;
}

/**
 * Load existing configuration if it exists
 */
function loadExistingConfig(): ScanConfig | null {
  const configPath = path.join(process.cwd(), CONFIG_FILE);
  if (fs.existsSync(configPath)) {
    try {
      const content = fs.readFileSync(configPath, 'utf-8');
      return JSON.parse(content) as ScanConfig;
    } catch {
      print('yellow', 'Warning: Could not parse existing config file');
      return null;
    }
  }
  return null;
}

/**
 * Backup existing configuration
 */
function backupConfig(): void {
  const configPath = path.join(process.cwd(), CONFIG_FILE);
  const backupPath = path.join(process.cwd(), BACKUP_FILE);
  if (fs.existsSync(configPath)) {
    fs.copyFileSync(configPath, backupPath);
    print('green', `Backed up existing config to ${BACKUP_FILE}`);
  }
}

/**
 * Save configuration to file
 */
function saveConfig(config: ScanConfig): void {
  const configPath = path.join(process.cwd(), CONFIG_FILE);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  print('green', `Configuration saved to ${CONFIG_FILE}`);
}

/**
 * Get default config structure
 */
function getDefaultConfig(): ScanConfig {
  return {
    scanConfig: {
      wcagLevels: ['A', 'AA'],
      tags: ['wcag22a', 'wcag22aa'],
      timeout: 30000,
      maxScreenshotsPerViolation: 3
    },
    baseUrl: '',
    auth: {
      required: false,
      storagePath: './auth.json'
    },
    urls: []
  };
}

/**
 * Prompt for mode selection when config exists
 */
async function promptModeSelection(): Promise<string> {
  const { mode } = await inquirer.prompt([
    {
      type: 'list',
      name: 'mode',
      message: 'What would you like to do?',
      choices: [
        { name: 'Start fresh (replace all settings)', value: 'fresh' },
        { name: 'Update settings (keep existing URLs)', value: 'update' },
        { name: 'Add more URLs (keep everything, just add pages)', value: 'add-urls' },
        { name: 'Cancel', value: 'cancel' }
      ]
    }
  ]);
  return mode;
}

/**
 * Prompt for base configuration settings
 */
async function promptBaseConfig(existing?: ScanConfig): Promise<Partial<ScanConfig>> {
  const defaults = existing || getDefaultConfig();
  
  const answers = await inquirer.prompt([
    {
      type: 'input',
      name: 'baseUrl',
      message: 'Enter the base URL of the site to scan:',
      default: defaults.baseUrl || undefined,
      validate: isValidUrl
    },
    {
      type: 'checkbox',
      name: 'wcagLevels',
      message: 'Select WCAG compliance levels to test (use space to select):',
      choices: [
        { name: 'A (Basic)', value: 'A' },
        { name: 'AA (Recommended)', value: 'AA' },
        { name: 'AAA (Highest)', value: 'AAA' }
      ],
      default: defaults.scanConfig.wcagLevels,
      validate: (input: string[]) => {
        if (input.length === 0) {
          return 'Please select at least one WCAG level';
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'timeout',
      message: 'Scan timeout in milliseconds:',
      default: defaults.scanConfig.timeout.toString(),
      validate: isPositiveNumber,
      filter: (input: string) => parseInt(input, 10)
    },
    {
      type: 'input',
      name: 'maxScreenshots',
      message: 'Maximum screenshots per violation:',
      default: defaults.scanConfig.maxScreenshotsPerViolation.toString(),
      validate: isPositiveNumber,
      filter: (input: string) => parseInt(input, 10)
    }
  ]);

  const wcagLevels = answers.wcagLevels as WcagLevel[];

  return {
    baseUrl: answers.baseUrl,
    scanConfig: {
      wcagLevels,
      tags: wcagLevelsToTags(wcagLevels),
      timeout: answers.timeout,
      maxScreenshotsPerViolation: answers.maxScreenshots
    }
  };
}

/**
 * Prompt for authentication settings
 */
async function promptAuth(existing?: ScanConfig): Promise<ScanConfig['auth']> {
  const defaults = existing?.auth || { required: false, storagePath: './auth.json' };

  const { authRequired } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'authRequired',
      message: 'Does this site require authentication?',
      default: defaults.required
    }
  ]);

  if (authRequired) {
    const { storagePath } = await inquirer.prompt([
      {
        type: 'input',
        name: 'storagePath',
        message: 'Path to auth storage file:',
        default: defaults.storagePath
      }
    ]);
    return { required: true, storagePath };
  }

  return { required: false, storagePath: defaults.storagePath };
}

/**
 * Prompt for a single URL entry
 */
async function promptUrlEntry(baseUrl: string): Promise<UrlConfig> {
  const answers = await inquirer.prompt([
    {
      type: 'input',
      name: 'name',
      message: 'Page name (e.g., "Homepage", "About Us"):',
      validate: (input: string) => input.trim() ? true : 'Page name is required'
    },
    {
      type: 'input',
      name: 'pathOrUrl',
      message: `Path (relative to ${baseUrl}) or full URL:`,
      validate: (input: string) => input.trim() ? true : 'Path or URL is required'
    },
    {
      type: 'input',
      name: 'waitFor',
      message: 'Wait for element (CSS selector):',
      default: 'main'
    }
  ]);

  const urlConfig: UrlConfig = {
    name: answers.name,
    waitFor: answers.waitFor
  };

  // Determine if it's a full URL or a path
  if (answers.pathOrUrl.startsWith('http://') || answers.pathOrUrl.startsWith('https://')) {
    urlConfig.url = answers.pathOrUrl;
  } else {
    // Ensure path starts with /
    urlConfig.path = answers.pathOrUrl.startsWith('/') ? answers.pathOrUrl : '/' + answers.pathOrUrl;
  }

  return urlConfig;
}

/**
 * Prompt for multiple URL entries
 */
async function promptUrls(baseUrl: string, existingUrls: UrlConfig[] = []): Promise<UrlConfig[]> {
  const urls: UrlConfig[] = [...existingUrls];

  console.log('');
  print('blue', 'Add URLs to scan');
  console.log('');

  let addMore = true;
  while (addMore) {
    const urlConfig = await promptUrlEntry(baseUrl);
    urls.push(urlConfig);
    
    console.log('');
    const { continueAdding } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'continueAdding',
        message: 'Add another URL?',
        default: true
      }
    ]);
    addMore = continueAdding;
    console.log('');
  }

  return urls;
}

/**
 * Display configuration summary
 */
function displaySummary(config: ScanConfig): void {
  console.log('');
  print('blue', '========================================');
  print('blue', '   Configuration Summary');
  print('blue', '========================================');
  console.log('');
  console.log(`Base URL: ${colors.green}${config.baseUrl}${colors.nc}`);
  console.log(`WCAG Levels: ${colors.green}${config.scanConfig.wcagLevels.join(', ')}${colors.nc}`);
  console.log(`Axe Tags: ${colors.green}${config.scanConfig.tags.join(', ')}${colors.nc}`);
  console.log(`Timeout: ${colors.green}${config.scanConfig.timeout}ms${colors.nc}`);
  console.log(`Max Screenshots: ${colors.green}${config.scanConfig.maxScreenshotsPerViolation}${colors.nc}`);
  console.log(`Authentication: ${colors.green}${config.auth.required ? 'Required' : 'Not required'}${colors.nc}`);
  console.log('');
  console.log('URLs to scan:');
  config.urls.forEach((url, index) => {
    const target = url.url || `${config.baseUrl}${url.path}`;
    console.log(`  ${index + 1}. ${colors.green}${url.name}${colors.nc} - ${target}`);
  });
  console.log('');
}

/**
 * Confirm and save configuration
 */
async function confirmAndSave(config: ScanConfig, shouldBackup: boolean): Promise<boolean> {
  displaySummary(config);

  const { confirm } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirm',
      message: 'Save this configuration?',
      default: true
    }
  ]);

  if (confirm) {
    if (shouldBackup) {
      backupConfig();
    }
    saveConfig(config);
    return true;
  }

  print('yellow', 'Configuration not saved.');
  return false;
}

/**
 * Run fresh setup (new or replace all)
 */
async function runFreshSetup(): Promise<void> {
  const config = getDefaultConfig();
  
  // Get base configuration
  const baseConfig = await promptBaseConfig();
  config.baseUrl = baseConfig.baseUrl!;
  config.scanConfig = baseConfig.scanConfig!;
  
  // Get authentication settings
  config.auth = await promptAuth();
  
  // Get URLs
  config.urls = await promptUrls(config.baseUrl);
  
  // Confirm and save
  const existingConfig = loadExistingConfig();
  await confirmAndSave(config, existingConfig !== null);
}

/**
 * Run update settings (keep URLs)
 */
async function runUpdateSettings(existing: ScanConfig): Promise<void> {
  const config = { ...existing };
  
  // Get base configuration
  const baseConfig = await promptBaseConfig(existing);
  config.baseUrl = baseConfig.baseUrl!;
  config.scanConfig = baseConfig.scanConfig!;
  
  // Get authentication settings
  config.auth = await promptAuth(existing);
  
  // Keep existing URLs
  console.log('');
  print('blue', `Keeping ${existing.urls.length} existing URL(s)`);
  
  // Confirm and save
  await confirmAndSave(config, true);
}

/**
 * Run add URLs mode
 */
async function runAddUrls(existing: ScanConfig): Promise<void> {
  const config = { ...existing };
  
  console.log('');
  print('blue', `Current configuration has ${existing.urls.length} URL(s)`);
  
  // Add new URLs
  config.urls = await promptUrls(config.baseUrl, existing.urls);
  
  // Confirm and save
  await confirmAndSave(config, true);
}

/**
 * Main function
 */
async function main(): Promise<void> {
  console.log('');
  print('blue', '========================================');
  print('blue', '   Accessibility Scanner Configuration');
  print('blue', '========================================');
  console.log('');

  const existingConfig = loadExistingConfig();

  if (existingConfig) {
    print('green', `Found existing ${CONFIG_FILE}`);
    console.log('');
    
    const mode = await promptModeSelection();
    
    switch (mode) {
      case 'fresh':
        await runFreshSetup();
        break;
      case 'update':
        await runUpdateSettings(existingConfig);
        break;
      case 'add-urls':
        await runAddUrls(existingConfig);
        break;
      case 'cancel':
        print('yellow', 'Operation cancelled.');
        return;
    }
  } else {
    print('yellow', `No ${CONFIG_FILE} found. Starting fresh setup...`);
    console.log('');
    await runFreshSetup();
  }

  console.log('');
  print('green', '========================================');
  print('green', '   Setup Complete!');
  print('green', '========================================');
  console.log('');
  console.log('To run the accessibility scan:');
  console.log(`  ${colors.yellow}./scan-urls.sh${colors.nc}`);
  console.log('  or');
  console.log(`  ${colors.yellow}npm run scan:full${colors.nc}`);
  console.log('');
}

// Run the script
main().catch((error) => {
  print('red', `Error: ${error.message}`);
  process.exit(1);
});
