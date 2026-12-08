/**
 *  analyticsUtils.test.ts
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import { describe, test, expect } from 'vitest';
import {
  buildAnalyticsSections,
  onlyAdds,
  summarizeCheckouts,
  groupByResident,
  countResidentsByBuilding,
  percentChange,
  previousPeriod,
  sortLowStockItems,
  sumItemsAdded,
  topItemsAdded,
} from './analyticsUtils';
import {
  CheckoutTransaction,
  InventoryItem,
  InventoryTransaction,
  TransactionType,
} from '../types/interfaces';

const baseTransaction: CheckoutTransaction = {
  building_id: 1,
  building_code: 'A',
  building_name: 'Building A',
  item_type: 'general',
  resident_id: 10,
  resident_name: 'Resident A',
  transaction_date: '2025-01-01T00:00:00Z',
  transaction_id: 'txn-1',
  unit_number: '101',
  user_id: 1,
  welcome_basket_item_id: null,
  welcome_basket_quantity: null,
  total_quantity: 5,
  is_edited: false,
};

const makeTransaction = (
  overrides: Partial<CheckoutTransaction>,
): CheckoutTransaction => ({ ...baseTransaction, ...overrides });

const baseItem: InventoryItem = {
  id: 1,
  name: 'Item A',
  type: 'General',
  description: '',
  quantity: 5,
  threshold: 5,
  category: 'Category A',
  status: 'Low Stock',
  is_archived: false,
};

const makeItem = (overrides: Partial<InventoryItem>): InventoryItem => ({
  ...baseItem,
  ...overrides,
});

// Midday local, so the instant lands on the intended day in any timezone.
const localNoon = ([year, month, day]: [number, number, number]) =>
  new Date(year, month, day, 12).toISOString();

// Mirrors useDateRangeFilter's formattedDateRange: local midnight start,
// local end-of-day end, each serialized with toISOString().
const localDateRange = (
  start: [number, number, number],
  end: [number, number, number] = start,
) => {
  const startDate = new Date(...start);
  startDate.setHours(0, 0, 0, 0);
  const endDate = new Date(...end);
  endDate.setHours(23, 59, 59, 999);
  return { startDate: startDate.toISOString(), endDate: endDate.toISOString() };
};

describe('summarizeCheckouts', () => {
  test('returns zeroed summary for an empty array', () => {
    const { startDate, endDate } = localDateRange([2025, 0, 1]);
    const result = summarizeCheckouts([], startDate, endDate);
    expect(result).toEqual({
      residentsServed: 0,
      checkouts: 0,
      itemsCheckedOut: 0,
      welcomeBaskets: 0,
      activeDays: 0,
      avgCheckoutsPerActiveDay: 0,
      rangeDays: 1,
    });
  });

  test('sums welcome basket quantities, treating null as zero', () => {
    const transactions = [
      makeTransaction({ transaction_id: 'txn-1' }),
      makeTransaction({ transaction_id: 'txn-2', welcome_basket_quantity: 2 }),
      makeTransaction({ transaction_id: 'txn-3', welcome_basket_quantity: 3 }),
    ];
    const { startDate, endDate } = localDateRange([2025, 0, 1]);
    const result = summarizeCheckouts(transactions, startDate, endDate);
    expect(result.welcomeBaskets).toBe(5);
  });

  test('counts distinct residents, checkouts, and total items', () => {
    const transactions = [
      makeTransaction({
        transaction_id: 'txn-1',
        resident_id: 10,
        total_quantity: 5,
      }),
      makeTransaction({
        transaction_id: 'txn-2',
        resident_id: 10,
        total_quantity: 3,
      }),
      makeTransaction({
        transaction_id: 'txn-3',
        resident_id: 20,
        total_quantity: 2,
      }),
    ];
    const { startDate, endDate } = localDateRange([2025, 0, 1]);
    const result = summarizeCheckouts(transactions, startDate, endDate);
    expect(result.residentsServed).toBe(2);
    expect(result.checkouts).toBe(3);
    expect(result.itemsCheckedOut).toBe(10);
  });

  test('treats a single-day range as 1 calendar day', () => {
    const transactions = [makeTransaction({})];
    const { startDate, endDate } = localDateRange([2025, 0, 1]);
    const result = summarizeCheckouts(transactions, startDate, endDate);
    expect(result.avgCheckoutsPerActiveDay).toBe(1);
  });

  test('divides checkouts by the days that had one, not the whole range', () => {
    const transactions = [
      makeTransaction({ transaction_date: localNoon([2025, 0, 1]) }),
      makeTransaction({
        transaction_id: 'txn-2',
        transaction_date: localNoon([2025, 0, 1]),
      }),
      makeTransaction({
        transaction_id: 'txn-3',
        transaction_date: localNoon([2025, 0, 3]),
      }),
    ];
    const { startDate, endDate } = localDateRange([2025, 0, 1], [2025, 0, 4]);
    const result = summarizeCheckouts(transactions, startDate, endDate);
    expect(result.activeDays).toBe(2);
    expect(result.avgCheckoutsPerActiveDay).toBe(1.5);
    expect(result.rangeDays).toBe(4);
  });
});

describe('groupByResident', () => {
  test('returns one row per resident with visits and items summed', () => {
    const result = groupByResident([
      makeTransaction({ transaction_id: 'txn-1', total_quantity: 5 }),
      makeTransaction({ transaction_id: 'txn-2', total_quantity: 3 }),
      makeTransaction({
        transaction_id: 'txn-3',
        resident_id: 20,
        total_quantity: 2,
      }),
    ]);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      resident_id: 10,
      visitCount: 2,
      total_quantity: 8,
      isDuplicate: true,
    });
    expect(result[1]).toMatchObject({ visitCount: 1, isDuplicate: false });
  });

  test('keeps the latest visit date whatever the input order', () => {
    const result = groupByResident([
      makeTransaction({
        transaction_id: 'txn-1',
        transaction_date: '2025-03-01T00:00:00Z',
      }),
      makeTransaction({
        transaction_id: 'txn-2',
        transaction_date: '2025-02-01T00:00:00Z',
      }),
    ]);
    expect(result[0].lastVisit).toBe('2025-03-01T00:00:00Z');
  });

  test('sorts by visits, then by most recent visit', () => {
    const result = groupByResident([
      makeTransaction({
        transaction_id: 'txn-1',
        resident_id: 1,
        transaction_date: '2025-01-01T00:00:00Z',
      }),
      makeTransaction({
        transaction_id: 'txn-2',
        resident_id: 2,
        transaction_date: '2025-02-01T00:00:00Z',
      }),
      makeTransaction({
        transaction_id: 'txn-3',
        resident_id: 3,
        transaction_date: '2025-01-01T00:00:00Z',
      }),
      makeTransaction({
        transaction_id: 'txn-4',
        resident_id: 3,
        transaction_date: '2025-01-02T00:00:00Z',
      }),
    ]);
    expect(result.map((r) => r.resident_id)).toEqual([3, 2, 1]);
  });

  test('keeps distinct residents sharing a name apart', () => {
    const result = groupByResident([
      makeTransaction({
        transaction_id: 'txn-1',
        resident_id: 10,
        resident_name: 'John Doe',
      }),
      makeTransaction({
        transaction_id: 'txn-2',
        resident_id: 11,
        resident_name: 'John Doe',
      }),
    ]);
    expect(result).toHaveLength(2);
    expect(result.map((r) => r.isDuplicate)).toEqual([false, false]);
  });

  test('relabels the welcome stand-in and never flags it as a repeat', () => {
    const result = groupByResident([
      makeTransaction({
        transaction_id: 'txn-1',
        resident_name: 'admin',
        unit_number: ' Welcome ',
      }),
      makeTransaction({
        transaction_id: 'txn-2',
        resident_name: 'admin',
        unit_number: ' Welcome ',
      }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      resident_name: 'Welcome Baskets',
      visitCount: 2,
      isDuplicate: false,
    });
  });
});

describe('countResidentsByBuilding', () => {
  test('returns an empty array for no transactions', () => {
    expect(countResidentsByBuilding([])).toEqual([]);
  });

  test('counts distinct residents per building and sorts descending', () => {
    const transactions = [
      makeTransaction({
        building_code: 'A',
        building_name: 'Building A',
        resident_id: 10,
      }),
      makeTransaction({
        building_code: 'A',
        building_name: 'Building A',
        resident_id: 10,
      }),
      makeTransaction({
        building_code: 'A',
        building_name: 'Building A',
        resident_id: 11,
      }),
      makeTransaction({
        building_code: 'B',
        building_name: 'Building B',
        resident_id: 20,
      }),
    ];
    const result = countResidentsByBuilding(transactions);
    expect(result).toEqual([
      {
        building_code: 'A',
        residentCount: 2,
        visitCount: 3,
      },
      {
        building_code: 'B',
        residentCount: 1,
        visitCount: 1,
      },
    ]);
  });

  test('reports visitCount separately from residentCount for a repeat visitor', () => {
    const transactions = [
      makeTransaction({
        building_code: 'A',
        building_name: 'Building A',
        resident_id: 10,
      }),
      makeTransaction({
        building_code: 'A',
        building_name: 'Building A',
        resident_id: 10,
      }),
    ];
    const result = countResidentsByBuilding(transactions);
    expect(result).toEqual([
      {
        building_code: 'A',
        residentCount: 1,
        visitCount: 2,
      },
    ]);
  });
});

describe('topItemsAdded', () => {
  const makeAdd = (
    overrides: Partial<InventoryTransaction>,
  ): InventoryTransaction => ({
    transaction_id: 'inv-1',
    user_id: 1,
    transaction_type: TransactionType.InventoryAdd,
    transaction_date: '2026-01-01T00:00:00Z',
    item_name: 'Item A',
    category_name: 'Category A',
    quantity: 1,
    ...overrides,
  });

  test('sums quantity per item and ranks highest first', () => {
    const result = topItemsAdded(
      [
        makeAdd({ transaction_id: 'a', item_name: 'Soap', quantity: 5 }),
        makeAdd({ transaction_id: 'b', item_name: 'Towels', quantity: 12 }),
        makeAdd({ transaction_id: 'c', item_name: 'Soap', quantity: 3 }),
      ],
      10,
    );
    expect(result).toEqual([
      { item_name: 'Towels', total_quantity: 12 },
      { item_name: 'Soap', total_quantity: 8 },
    ]);
  });

  test('caps the list at the given limit', () => {
    const result = topItemsAdded(
      [
        makeAdd({ transaction_id: 'a', item_name: 'A', quantity: 3 }),
        makeAdd({ transaction_id: 'b', item_name: 'B', quantity: 2 }),
        makeAdd({ transaction_id: 'c', item_name: 'C', quantity: 1 }),
      ],
      2,
    );
    expect(result.map((r) => r.item_name)).toEqual(['A', 'B']);
  });
});

describe('sumItemsAdded', () => {
  const makeAdd = (
    overrides: Partial<InventoryTransaction>,
  ): InventoryTransaction => ({
    transaction_id: 'inv-1',
    user_id: 1,
    transaction_type: TransactionType.InventoryAdd,
    transaction_date: '2026-01-01T00:00:00Z',
    item_name: 'Item A',
    category_name: 'Category A',
    quantity: 1,
    ...overrides,
  });

  test('totals the quantity across every transaction', () => {
    expect(
      sumItemsAdded([
        makeAdd({ transaction_id: 'a', quantity: 5 }),
        makeAdd({ transaction_id: 'b', quantity: 12 }),
        makeAdd({ transaction_id: 'c', quantity: 3 }),
      ]),
    ).toBe(20);
  });

  test('returns 0 for an empty range', () => {
    expect(sumItemsAdded([])).toBe(0);
  });
});

describe('percentChange', () => {
  test('returns null when previous is 0', () => {
    expect(percentChange(10, 0)).toBeNull();
  });

  test('returns the rounded percent increase', () => {
    expect(percentChange(15, 10)).toBe(50);
  });

  test('returns the rounded percent decrease', () => {
    expect(percentChange(5, 10)).toBe(-50);
  });
});

describe('previousPeriod', () => {
  test('returns an equal-length window ending immediately before startDate', () => {
    const range = localDateRange([2025, 1, 1], [2025, 1, 28]);
    const expected = localDateRange([2025, 0, 4], [2025, 0, 31]);

    expect(previousPeriod(range.startDate, range.endDate)).toEqual(expected);
  });

  test('returns a single-day window for a single-day range', () => {
    const range = localDateRange([2025, 0, 2]);
    const expected = localDateRange([2025, 0, 1]);

    expect(previousPeriod(range.startDate, range.endDate)).toEqual(expected);
  });

  test('keeps the day count across a spring clock change', () => {
    // 9 March 2025 is the US spring change, so the week itself is an hour short.
    const range = localDateRange([2025, 2, 9], [2025, 2, 15]);
    const expected = localDateRange([2025, 2, 2], [2025, 2, 8]);

    expect(previousPeriod(range.startDate, range.endDate)).toEqual(expected);
  });
});

describe('sortLowStockItems', () => {
  test('excludes items above their threshold', () => {
    const items = [
      makeItem({ id: 1, quantity: 10, threshold: 5 }),
      makeItem({ id: 2, quantity: 5, threshold: 5 }),
    ];
    expect(sortLowStockItems(items).map((item) => item.id)).toEqual([2]);
  });

  test('sorts Out of Stock items before Low Stock items', () => {
    const items = [
      makeItem({
        id: 1,
        name: 'B',
        quantity: 3,
        threshold: 5,
        status: 'Low Stock',
      }),
      makeItem({
        id: 2,
        name: 'A',
        quantity: 0,
        threshold: 5,
        status: 'Out of Stock',
      }),
    ];
    expect(sortLowStockItems(items).map((item) => item.id)).toEqual([2, 1]);
  });

  test('sorts Needs Review items before Out of Stock items', () => {
    const items = [
      makeItem({
        id: 1,
        name: 'A',
        quantity: 0,
        threshold: 5,
        status: 'Out of Stock',
      }),
      makeItem({
        id: 2,
        name: 'B',
        quantity: -2,
        threshold: 5,
        status: 'Needs Review',
      }),
    ];
    expect(sortLowStockItems(items).map((item) => item.id)).toEqual([2, 1]);
  });

  test('within the same status, sorts by ascending quantity-minus-threshold', () => {
    const items = [
      makeItem({ id: 1, name: 'A', quantity: 1, threshold: 5 }),
      makeItem({ id: 2, name: 'B', quantity: 4, threshold: 5 }),
    ];
    expect(sortLowStockItems(items).map((item) => item.id)).toEqual([1, 2]);
  });

  test('falls back to alphabetical order for equal deltas', () => {
    const items = [
      makeItem({ id: 1, name: 'Zebra', quantity: 4, threshold: 5 }),
      makeItem({ id: 2, name: 'Apple', quantity: 4, threshold: 5 }),
    ];
    expect(sortLowStockItems(items).map((item) => item.name)).toEqual([
      'Apple',
      'Zebra',
    ]);
  });

  test('does not mutate the original array', () => {
    const items = [
      makeItem({ id: 1, name: 'B', quantity: 4, threshold: 5 }),
      makeItem({ id: 2, name: 'A', quantity: 4, threshold: 5 }),
    ];
    const original = [...items];
    sortLowStockItems(items);
    expect(items).toEqual(original);
  });
});

describe('onlyAdds', () => {
  const makeRow = (
    overrides: Partial<InventoryTransaction>,
  ): InventoryTransaction => ({
    transaction_id: 'inv-1',
    user_id: 1,
    transaction_type: TransactionType.InventoryAdd,
    transaction_date: '2026-01-01T00:00:00Z',
    item_name: 'Item A',
    category_name: 'Category A',
    quantity: 1,
    ...overrides,
  });

  test('keeps adds and drops value corrections', () => {
    const rows = [
      makeRow({ transaction_id: 'a' }),
      makeRow({
        transaction_id: 'b',
        transaction_type: TransactionType.InventoryReplaceValue,
      }),
    ];
    expect(onlyAdds(rows).map((row) => row.transaction_id)).toEqual(['a']);
  });
});

describe('buildAnalyticsSections', () => {
  const sections = buildAnalyticsSections({
    dateRangeString: 'Aug 1 - Aug 31, 2026',
    buildingName: 'Building A',
    repeatsOnly: true,
    statTiles: [{ label: 'Checkouts', value: '12' }],
    residentsByBuilding: [
      {
        building_code: 'A',
        residentCount: 2,
        visitCount: 3,
      },
    ],
    topCheckedOutItems: [{ item_name: 'Soap', total_quantity: 9 }],
    topInventoryAdded: [{ item_name: 'Towels', total_quantity: 4 }],
    leastCheckedOutItems: [{ item_name: 'Mop', total_quantity: 0 }],
    detailRows: groupByResident([
      makeTransaction({
        unit_number: ' 101 ',
        transaction_date: '2026-08-12T12:00:00.000Z',
      }),
    ]),
    lowStockRows: [
      makeItem({ id: 1, name: 'Soap' }),
      makeItem({ id: 2, name: 'Mop' }),
    ],
    checkedOutById: new Map([[1, 9]]),
  });

  test('lists one section per panel, in the order the page shows them', () => {
    expect(sections.map((section) => section.title)).toEqual([
      'Filters',
      'Summary',
      'Residents Served by Building',
      'Top 10 Items Checked Out',
      'Top 10 Inventory Items Added',
      'Least Checked Out Items',
      'Residents Served',
      'Low Stock & High Need',
    ]);
  });

  test('takes the summary rows straight from the stat tiles', () => {
    expect(sections[1].rows).toEqual([['Checkouts', '12']]);
  });

  test('adds an average checkouts row when one is given', () => {
    const withAvg = buildAnalyticsSections({
      dateRangeString: 'Aug 1 - Aug 31, 2026',
      buildingName: 'Building A',
      repeatsOnly: true,
      statTiles: [{ label: 'Checkouts', value: '12' }],
      avgCheckoutsPerActiveDay: '2.5',
      residentsByBuilding: [],
      topCheckedOutItems: [],
      topInventoryAdded: [],
      leastCheckedOutItems: [],
      detailRows: [],
      lowStockRows: [],
      checkedOutById: new Map(),
    });
    expect(withAvg[1].rows).toEqual([
      ['Checkouts', '12'],
      ['Avg Checkouts / Active Day', '2.5'],
    ]);
  });

  test('labels each ranked panel with what its count means', () => {
    expect(sections.slice(3, 6).map((section) => section.headers)).toEqual([
      ['Item', 'Quantity'],
      ['Item', 'Quantity Added'],
      ['Item', 'Quantity'],
    ]);
  });

  test('trims the unit number and formats the transaction date', () => {
    expect(sections[6].rows[0]).toEqual([
      'Resident A',
      'A',
      '101',
      1,
      5,
      'Aug 12, 2026',
    ]);
  });

  test('leaves checked out blank for an item that never moved', () => {
    expect(sections[7].rows.map((row) => row[5])).toEqual([9, '']);
  });
});
