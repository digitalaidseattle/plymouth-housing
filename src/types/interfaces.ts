/**
 *  interfaces.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
// ─── Checkout / Cart ─────────────────────────────────────────────────────────

export type CheckoutType = 'general' | 'welcomeBasket';

export type CheckoutItemProp = {
  id: number;
  name: string;
  quantity: number;
  description: string;
  additional_notes?: string;
};

export type CheckoutHistoryItem = {
  item_id: number;
  timesCheckedOut: number;
  additionalNotes: string;
};

export type TransactionItem = {
  id: number;
  item_id: number;
  quantity: number;
  transaction_id: string;
  additional_notes: string;
};

export type CategoryProps = {
  id: number;
  category: string;
  items: CheckoutItemProp[];
  checkout_limit: number;
  categoryCount: number;
};

export type CheckoutCardProps = {
  item: CheckoutItemProp;
  categoryCheckout: CategoryProps;
  addItemToCart: (
    item: CheckoutItemProp,
    quantity: number,
    categoryId: number,
  ) => void;
  removeItemFromCart: (itemId: number, categoryId: number) => void;
  removeButton: boolean;
  disableAdd?: boolean;
  categoryLimit: number;
  categoryName: string;
  categoryId: number;
  checkoutType?: CheckoutType;
  checkoutHistory?: CheckoutHistoryItem[];
  // Name of the welcome-basket item currently in the cart (across all categories),
  // derived by the parent. Used to lock the page to a single basket type.
  selectedWelcomeItemName?: string;
};

export type ShoppingCart = {
  user_id: string;
  items: CheckoutItemProp[];
};

export type ResidentFormError = {
  buildingError: boolean;
  unitError: boolean;
  nameError: boolean;
};

// ─── Users / Auth ─────────────────────────────────────────────────────────────

export interface ClientPrincipal {
  userDetails: string;
  userId: string;
  userRoles: string[];
}

export interface UserContextType {
  user: ClientPrincipal | null;
  setUser: (user: ClientPrincipal | null) => void;
  loggedInUserId: number | null;
  setLoggedInUserId: (loggedInVolunteer: number | null) => void;
  activeVolunteers: User[];
  setActiveVolunteers: (activeVolunteers: User[]) => void;
  isLoading: boolean;
  pinVerified: boolean;
  setPinVerifiedForUserId: (userId: number | null) => void;
}

// BaseUser defines the common properties shared by all user types.
export type BaseUser = {
  id: number;
  name: string;
  active: boolean;
  created_at: string;
  last_signed_in: string | null;
  role: string;
};

// AdminUser extends BaseUser and represents an admin user.
export type AdminUser = BaseUser & {
  role: 'admin';
  PIN: null;
};

// VolunteerUser extends BaseUser and represents a volunteer user.
export type VolunteerUser = BaseUser & {
  role: 'volunteer';
  PIN: string;
};

// User is a union type that can be either an AdminUser or a VolunteerUser.
// Using a union type for User allows us to enforce different constraints
// This approach aim to provide compile-time safety and better code maintainability.
export type User = AdminUser | VolunteerUser;

// ─── Inventory ────────────────────────────────────────────────────────────────

export type InventoryResult = {
  Status: string;
  ErrorCode?: string;
  message?: string;
};

export type InventoryItem = {
  id: number;
  name: string;
  type: string;
  description: string;
  quantity: number;
  threshold: number;
  category: string;
  status: string;
  is_archived: boolean;
};

export type CategoryItem = {
  id: number;
  name: string;
  item_limit: number;
};

export type AdminItem = {
  id: number;
  name: string;
  type: string;
  category_id: number;
  category_name?: string;
  description: string | null;
  quantity: number;
  threshold: number;
  items_per_basket: number | null;
  is_archived: boolean;
};

// ─── Location / Residents ─────────────────────────────────────────────────────

export type Building = {
  id: number;
  name: string;
  code: string;
};

export type Unit = {
  id: number;
  unit_number: string;
};

export type ResidentInfo = {
  id: number;
  name: string;
  unit: Unit;
  building: Building;
  lastVisitDate?: string | null;
};

export type ResidentNameOption = {
  inputValue?: string;
  name: string;
  id?: number;
  lastVisitDate?: string | null;
};

// ─── History / Transactions ───────────────────────────────────────────────────

export enum TransactionType {
  Checkout = 1,
  InventoryAdd = 2,
  InventoryReplaceValue = 3,
  CheckoutEdit = 4,
}

export type CheckoutTransaction = {
  building_id: number;
  building_code: string;
  building_name: string;
  item_type: 'general' | 'welcome';
  resident_id: number;
  resident_name: string;
  transaction_date: string;
  transaction_id: string;
  unit_number: string;
  user_id: number;
  welcome_basket_item_id: number | null;
  welcome_basket_quantity: number | null;
  total_quantity: number;
  is_edited: boolean;
  items?: TransactionItem[];
};

export type InventoryTransaction = {
  category_name: string;
  item_name: string;
  quantity: number;
  transaction_date: string;
  transaction_id: string;
  transaction_type:
    TransactionType.InventoryAdd | TransactionType.InventoryReplaceValue;
  user_id: number;
};

export interface EditTransactionState {
  originalTransaction: CheckoutTransaction | null;
  correctionTransactions: CheckoutTransaction[];
  effectiveItems: CheckoutItemProp[];
  itemNames: Map<number, string>;
}

export type TransactionsByUser<T> = {
  user_id: number;
  transactions: T[];
};

export type CheckoutRow = {
  user_id: number;
  transaction_id: string;
  transaction_type: number;
  parent_transaction_id: string | null;
  resident_id: number;
  resident_name: string;
  unit_number: string;
  building_id: number;
  building_code: string;
  building_name: string;
  transaction_date: string;
  total_quantity: number;
  welcome_basket_item_id: number | null;
  welcome_basket_quantity: number | null;
};

export type TransactionHistoryRow = {
  transaction_id: string;
  user_id: number;
  transaction_type: number;
  parent_transaction_id: string | null;
  resident_id: number;
  resident_name: string;
  unit_number: string;
  building_id: number;
  building_code: string;
  building_name: string;
  transaction_date: string;
  items: string; // JSON string, parsed to TransactionItem[]
};

export type RankedItem = {
  item_name: string;
  total_quantity: number;
};

export type CheckoutItemTotal = RankedItem & {
  item_id: number;
  checkout_count: number;
};

export type BuildingResidents = {
  building_code: string;
  residentCount: number;
  visitCount: number;
};

export type ResidentVisits = {
  resident_id: number;
  resident_name: string;
  building_code: string;
  unit_number: string;
  visitCount: number;
  total_quantity: number;
  lastVisit: string;
  isDuplicate: boolean;
};

export type AnalyticsSummary = {
  residentsServed: number;
  checkouts: number;
  itemsCheckedOut: number;
  welcomeBaskets: number;
  activeDays: number;
  avgCheckoutsPerActiveDay: number;
  rangeDays: number;
};

export type AnalyticsRangeData = {
  currentRows: CheckoutTransaction[];
  previousRows: CheckoutTransaction[];
  inventoryAdds: InventoryTransaction[];
  previousInventoryAdds: InventoryTransaction[];
};

export type InventoryRow = {
  user_id: number;
  transaction_id: string;
  transaction_type: number;
  transaction_date: string;
  item_name: string;
  category_name: string;
  quantity: number;
};

// ─── Ask the Data ─────────────────────────────────────────────────────────────

// The generated query and the rows it returned. Only the app ever sees the rows.
export type AskDataAnswer = {
  sql: string;
  display: 'number' | 'bar' | 'table';
  title: string;
  columns: string[];
  rows: (string | number)[][];
  truncated: boolean;
  model: string;
  totalTokens: number;
  questionsUsed: number;
  questionLimit: number;
};

// ─── Context Types ────────────────────────────────────────────────────────────

export interface SpinUpContextType {
  showDialog: boolean;
  retryCount: number;
  setShowDialog: (show: boolean) => void;
  setRetryCount: (count: number) => void;
}

export interface DrawerOpenContextType {
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
}

// ─── API ──────────────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  value: T;
}

export interface ApiConfig {
  url: string;
  role: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: object;
}

// ─── Date Range ───────────────────────────────────────────────────────────────

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'this week'
  | 'this month'
  | 'this year'
  | 'last year'
  | 'last month'
  | 'last 30 days'
  | 'custom';

// A range already serialized for the API: local midnight to local end of day.
export type DateRangeStrings = {
  startDate: string;
  endDate: string;
};

export type DateRange = {
  startDate: Date;
  endDate: Date;
  isCustom?: boolean;
};

// ─── Snackbar ─────────────────────────────────────────────────────────────────

export type SnackbarState = {
  open: boolean;
  message: string;
  severity: 'success' | 'error' | 'warning' | 'info';
};

// ─── Inline Table Editing ─────────────────────────────────────────────────────

export type EditState = {
  id: number | null;
  field: string | null;
  value: string | number;
};

// ─── Data Table ───────────────────────────────────────────────────────────────

export type Column<T> = {
  label: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
};

// ─── CSV Export ───────────────────────────────────────────────────────────────

export type CsvValue = string | number | null | undefined;

export interface CsvSection {
  title: string;
  headers: string[];
  rows: CsvValue[][];
}
