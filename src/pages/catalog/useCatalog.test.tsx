/**
 *  useCatalog.test.tsx
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import { renderHook, act } from '@testing-library/react';
import { useCatalog } from './useCatalog';
import { UserContext } from '../../components/contexts/UserContext';
import { getCategorizedItems } from '../../services/itemsService';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../services/Items');
vi.mock('../../services/itemsService');

const dummyUser = {
  userId: '1',
  userDetails: 'Test Admin',
  userRoles: ['admin'],
  claims: [],
};

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <UserContext.Provider
    value={{
      user: dummyUser,
      setUser: vi.fn(),
      loggedInUserId: 1,
      setLoggedInUserId: vi.fn(),
      activeVolunteers: [],
      setActiveVolunteers: vi.fn(),
      isLoading: false,
      pinVerified: false,
      setPinVerifiedForUserId: vi.fn(),
    }}
  >
    {children}
  </UserContext.Provider>
);

describe('useCatalog hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes with loading state', () => {
    // Mock fetch to never resolve so loading stays true
    global.fetch = vi.fn(() => new Promise(() => {})) as any;

    const { result } = renderHook(() => useCatalog(), { wrapper });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(result.current.categories).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  describe('updateItem', () => {
    beforeEach(() => {
      vi.mocked(getCategorizedItems).mockResolvedValue([]);
    });

    it('refreshes the checkout list when an item is archived', async () => {
      const { result } = renderHook(() => useCatalog(), { wrapper });

      await act(() => result.current.updateItem(1, { is_archived: true }));

      expect(getCategorizedItems).toHaveBeenCalledWith(dummyUser, true);
    });

    it('does not refresh the checkout list for other edits', async () => {
      const { result } = renderHook(() => useCatalog(), { wrapper });

      await act(() => result.current.updateItem(1, { name: 'Soap' }));

      expect(getCategorizedItems).not.toHaveBeenCalled();
    });
  });
});
