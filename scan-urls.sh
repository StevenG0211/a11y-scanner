#!/bin/bash

#######################################################################
# Multi-URL Accessibility Scanner
#
# Usage:
#   ./scan-urls.sh                              # Basic scan
#   ./scan-urls.sh --config my-urls.json        # Custom config
#   ./scan-urls.sh --auth                       # With authentication
#   ./scan-urls.sh --config my-urls.json --auth # Combined
#   ./scan-urls.sh --help                       # Show help
#
# This script:
#   1. Runs accessibility scans on all URLs defined in scan-config.json
#   2. Generates individual audit reports for each URL
#   3. Consolidates all reports into a single HTML/MD report
#######################################################################

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Default values
CONFIG_PATH=""
USE_AUTH="false"
SHOW_HELP=false

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        --config|-c)
            CONFIG_PATH="$2"
            shift 2
            ;;
        --auth|-a)
            USE_AUTH="true"
            shift
            ;;
        --help|-h)
            SHOW_HELP=true
            shift
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            echo "Use --help for usage information"
            exit 1
            ;;
    esac
done

# Show help
if [ "$SHOW_HELP" = true ]; then
    echo ""
    echo -e "${BLUE}Multi-URL Accessibility Scanner${NC}"
    echo ""
    echo "Usage:"
    echo "  ./scan-urls.sh [options]"
    echo ""
    echo "Options:"
    echo "  --config, -c <path>    Path to custom config file (default: scan-config.json)"
    echo "  --auth, -a             Use authentication (requires auth.json)"
    echo "  --help, -h             Show this help message"
    echo ""
    echo "Examples:"
    echo "  ./scan-urls.sh                              # Basic scan"
    echo "  ./scan-urls.sh --config my-urls.json        # Custom config"
    echo "  ./scan-urls.sh --auth                       # With authentication"
    echo "  ./scan-urls.sh --config my-urls.json --auth # Combined"
    echo ""
    echo "Authentication Setup:"
    echo "  To create an auth.json file for sites requiring login:"
    echo "  npx playwright codegen --save-storage=auth.json https://yoursite.com/login"
    echo ""
    exit 0
fi

echo ""
echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}   Multi-URL Accessibility Scanner${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# Check if config file exists
if [ -n "$CONFIG_PATH" ]; then
    if [ ! -f "$CONFIG_PATH" ]; then
        echo -e "${RED}Error: Config file not found: $CONFIG_PATH${NC}"
        exit 1
    fi
    echo -e "${GREEN}Using config:${NC} $CONFIG_PATH"
    export SCAN_CONFIG_PATH="$CONFIG_PATH"
else
    if [ ! -f "scan-config.json" ]; then
        echo -e "${RED}Error: scan-config.json not found in current directory${NC}"
        echo "Create a scan-config.json file or use --config to specify a path"
        exit 1
    fi
    echo -e "${GREEN}Using config:${NC} scan-config.json"
fi

# Determine config file path for reading auth settings
EFFECTIVE_CONFIG="${CONFIG_PATH:-scan-config.json}"

# Check if auth is required in config file (read auth.required from JSON)
CONFIG_AUTH_REQUIRED=$(node -e "
  try {
    const config = require('./${EFFECTIVE_CONFIG}');
    console.log(config.auth?.required === true ? 'true' : 'false');
  } catch (e) {
    console.log('false');
  }
" 2>/dev/null || echo "false")

# Enable auth if --auth flag was passed OR if config has auth.required: true
if [ "$USE_AUTH" = "true" ] || [ "$CONFIG_AUTH_REQUIRED" = "true" ]; then
    USE_AUTH="true"
fi

# Set auth environment variable
export USE_AUTH="$USE_AUTH"
if [ "$USE_AUTH" = "true" ]; then
    echo -e "${GREEN}Authentication:${NC} Enabled"
    if [ "$CONFIG_AUTH_REQUIRED" = "true" ] && [ -z "$1" ]; then
        echo -e "${BLUE}  (via config: auth.required=true)${NC}"
    fi
    # Get auth file path from config
    AUTH_FILE=$(node -e "
      try {
        const config = require('./${EFFECTIVE_CONFIG}');
        console.log(config.auth?.storagePath || './auth.json');
      } catch (e) {
        console.log('./auth.json');
      }
    " 2>/dev/null || echo "./auth.json")
    if [ ! -f "$AUTH_FILE" ]; then
        echo -e "${YELLOW}Warning: Auth file not found: $AUTH_FILE${NC}"
        echo "Run: npx playwright codegen --save-storage=$AUTH_FILE <your-login-url>"
    fi
else
    echo -e "${GREEN}Authentication:${NC} Disabled"
fi

echo ""
echo -e "${BLUE}Step 1/3: Cleaning previous reports...${NC}"
# Create reports directory if it doesn't exist
mkdir -p reports

# Clean old audit files (keep screenshots and other assets)
rm -f reports/*-a11y-audit.json
rm -f reports/*-a11y-audit.md
rm -f reports/consolidated-a11y-report.*
rm -f reports/a11y-audit-report-*.zip

echo -e "${GREEN}Done${NC}"
echo ""

echo -e "${BLUE}Step 2/3: Running accessibility scans...${NC}"
echo ""

# Run Playwright tests (report generated silently; view later with: npm run report)
if npx playwright test tests/a11y/url-scan.spec.ts; then
    echo ""
    echo -e "${GREEN}All scans completed successfully${NC}"
else
    echo ""
    echo -e "${YELLOW}Some tests may have failed. Generating report anyway...${NC}"
fi

echo ""
echo -e "${BLUE}Step 3/3: Generating consolidated report...${NC}"
echo ""

# Generate consolidated report
npm run report:generate

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}   Scan Complete!${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo -e "Reports available at:"
echo -e "  ${BLUE}A11Y report:${NC} reports/consolidated-a11y-report.html"
echo -e "  ${BLUE}Markdown:${NC} reports/consolidated-a11y-report.md"
echo -e "  ${BLUE}Playwright report:${NC} playwright-report/ (view with: npm run report)"
echo ""
echo -e "To view reports:"
echo -e "  ${YELLOW}open reports/consolidated-a11y-report.html${NC}"
echo -e "  ${YELLOW}npm run report:serve${NC}  (serve A11Y reports)"
echo -e "  ${YELLOW}npm run report${NC}        (open Playwright report)"
echo ""
