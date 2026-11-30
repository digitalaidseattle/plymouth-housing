/**
 *  constants.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
export const VITE_APPLICATION_NAME = 'Plymouth Housing';

// Deployment environment, injected at build time per workflow (see the
// azure-static-web-apps-*.yml build steps). Unset locally, so local dev and any
// non-production build are treated as non-production and never blocked below.
export const ENVIRONMENT = import.meta.env.VITE_ENVIRONMENT ?? 'development';

export const API_HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/json;charset=utf-8',
  'X-MS-API-ROLE': '',
};

// Microsoft Static Web Apps behave differently when running locally versus when deployed.
// Locally, SWA intercepts calls to /data-api and forwards them to the backend API on localhost:5000
// When deployed, the call should go to /api, which SWA will route to the backend API.
const isLocal = import.meta.env.DEV;
const API_PREFIX = isLocal ? '/data-api/api' : '/api';

export const ENDPOINTS = {
  //tables
  USERS: API_PREFIX + '/users',
  ITEMS: API_PREFIX + '/items',
  CATEGORY: API_PREFIX + '/categories',
  BUILDINGS: API_PREFIX + '/building',
  UNITS: API_PREFIX + '/units',
  RESIDENTS: API_PREFIX + '/residents',
  //Stored Procedures
  VERIFY_PIN: API_PREFIX + '/verify-pin',
  CHECKOUT_GENERAL_ITEMS: API_PREFIX + '/checkout-general-items',
  CHECKOUT_WELCOME_BASKET: API_PREFIX + '/checkout-welcome-basket',
  PROCESS_INVENTORY_CHANGE: API_PREFIX + '/process-inventory-change',
  CHECK_PAST_CHECKOUT: API_PREFIX + '/check-past-checkout',
  PROCESS_INVENTORY_RESET_QUANTITY:
    API_PREFIX + '/process-inventory-reset-quantity',
  GET_CHECKOUT_HISTORY: API_PREFIX + '/get-checkout-history',
  GET_CHECKOUT_ITEM_TOTALS: API_PREFIX + '/get-checkout-item-totals',
  GET_INVENTORY_HISTORY: API_PREFIX + '/get-inventory-history',
  GET_LAST_RESIDENT_VISIT: API_PREFIX + '/get-last-resident-visit',
  MERGE_RESIDENTS: API_PREFIX + '/merge-residents',
  GET_TRANSACTION: API_PREFIX + '/get-transaction',
  //Views
  EXPANDED_ITEMS: API_PREFIX + '/itemswithcategory',
  CATEGORIZED_ITEMS: API_PREFIX + '/itemsbycategory',
  RESIDENTS_BY_BUILDING: API_PREFIX + '/residents-by-building',
  ASK_DATA: '/api/ask-data',
} as const;

export const SETTINGS = {
  itemsPerPage: 15,
  analyticsItemsPerPage: 10,
  askDataRecentQuestionsMax: 10,
  askDataWaitMs: 60_000,
  rowsPerPageOptions: [10, 15, 25, 50, 100],
  checkout_item_limit: 10,
  api_fetch_limit_items: 10000,
  api_fetch_limit_units: 1000,
  api_fetch_limit_residents: 10000,
  database_retry_attempts: 20,
  database_retry_delay: 5000,
  slow_request_threshold: 1000,
  inactivity_timeout: import.meta.env.DEV
    ? 8 * 60 * 60 * 1000 // 8 hours in milliseconds
    : 15 * 60 * 1000, // 15 minutes in milliseconds
  cache_ttl: 12 * 60 * 60 * 1000, // 12 hours in milliseconds
  analytics_cache_ttl: 60 * 60 * 1000, // 1 hour in milliseconds
};

// Shown first in the Ask the Data box. Each answers something the Analytics cards don't.
export const ASK_DATA_SUGGESTED_QUESTIONS = [
  'Which item categories were checked out the most this year?',
  'Which buildings have had no checkouts in the last 30 days?',
  'Which residents have not visited in the last 60 days, and when was their last visit?',
  'What are the median and average number of items per checkout this year?',
  'Which tracked appliances went to which residents this year?',
];

export const USER_ROLES = {
  ADMIN: 'admin',
  VOLUNTEER: 'volunteer',
  // Marks an account as test-only. Assigned to the accounts the E2E suite and
  // manual testers use, in addition to their functional admin/volunteer role.
  // The app refuses any account carrying this role when ENVIRONMENT is
  // 'production' (see MainLayout).
  TEST: 'test',
} as const;

// First entry of each list is that role's landing page.
export const ROLE_PAGES = {
  admin: [
    'admin-home',
    'inventory',
    'inventory-general',
    'inventory-welcome-basket',
    'checkout',
    'checkout-general',
    'checkout-welcome-basket',
    'people',
    'residents',
    'history',
    'catalog',
  ],
  volunteer: [
    'volunteer-home',
    'inventory',
    'inventory-general',
    'inventory-welcome-basket',
    'checkout',
    'checkout-general',
    'checkout-welcome-basket',
    'history',
  ],
} as const;

export const CATEGORY_IDS = {
  WELCOME_BASKET: 15,
  APPLIANCE: 2,
  HOME_GOODS: 1,
} as const;

export const WELCOME_BASKET_ITEMS = {
  TWIN: 171,
  FULL: 172,
} as const;

export const SPECIAL_ITEMS = {
  APPLIANCE_MISC: 166,
  RUG: 97,
} as const;

export const SPECIAL_UNITS = {
  WELCOME: 'welcome',
  VOUCHER: 'voucher',
} as const;

// Voucher-provider organizations. Their residents attach to a placeholder unit.
export const VOUCHER_BUILDING_CODES = ['SPC', 'SSP'] as const;
