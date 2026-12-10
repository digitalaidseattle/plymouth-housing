/**
 *  AddItemModal.test.tsx
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import AddItemModal from './AddItemModal';
import { UserContext } from '../contexts/UserContext';
import { InventoryItem, ClientPrincipal } from '../../types/interfaces';
import '@testing-library/jest-dom';

const mockUUID = 'a-random-uuid';
vi.stubGlobal('crypto', {
    randomUUID: () => mockUUID
});

const mockFetchData = vi.fn();
const mockHandleAddClose = vi.fn();
const mockSetShowResults = vi.fn();

const originalData: InventoryItem[] = [
    { id: 1, name: 'Item 1', type: 'General', quantity: 10, threshold: 2, description: 'Desc 1', category: 'Cat 1', status: 'Active', is_archived: false },
    { id: 2, name: 'Item 2', type: 'Welcome Basket', quantity: 5, threshold: 2, description: 'Desc 2', category: 'Cat 2', status: 'Active', is_archived: false },
    { id: 3, name: 'Archived Item', type: 'General', quantity: 1, threshold: 2, description: 'Desc 3', category: 'Cat 1', status: 'Active', is_archived: true },
];

const mockUser: ClientPrincipal = {
    userDetails: 'test-user',
    userId: '123',
    userRoles: ['admin']
};

const userContextValue = {
    user: mockUser,
    setUser: vi.fn(),
    loggedInUserId: 456,
    setLoggedInUserId: vi.fn(),
    activeVolunteers: [],
    setActiveVolunteers: vi.fn(),
    isLoading: false,
    pinVerified: false,
    setPinVerifiedForUserId: vi.fn(),
};

const renderComponent = () => {
    return render(
        <UserContext.Provider value={userContextValue}>
            <AddItemModal
                addModal={true}
                handleAddClose={mockHandleAddClose}
                fetchData={mockFetchData}
                originalData={originalData}
                showResults={false}
                setShowResults={mockSetShowResults}
            />
        </UserContext.Provider>
    );
};

describe('AddItemModal', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        global.fetch = vi.fn();
    });

    it('should handle a successful transaction', async () => {
        const mockSuccessResponse = { value: [{ Status: 'Success', message: mockUUID }] };
        (fetch as Mock).mockResolvedValue({
            ok: true,
            json: () => Promise.resolve(mockSuccessResponse),
        });

        renderComponent();

        // There is no label, so we get the first combobox for the type
        const typeSelect = screen.getAllByRole('combobox')[0];
        fireEvent.mouseDown(typeSelect);
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: 'General' }));
        });

        // The second combobox is for the item name
        const autocomplete = screen.getAllByRole('combobox')[1];
        fireEvent.change(autocomplete, { target: { value: 'Item 1' } });
        await waitFor(() => {
            // This will be in a listbox
            fireEvent.click(screen.getByRole('option', { name: /Item 1/ }));
        });

        const quantityInput = screen.getByRole('spinbutton');
        fireEvent.change(quantityInput, { target: { value: '5' } });

        fireEvent.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledTimes(1);
            const fetchCall = (fetch as Mock).mock.calls[0];
            const body = JSON.parse(fetchCall[1].body);
            expect(body.item[0].quantity).toBe(5);
            expect(body.new_transaction_id).toBe(mockUUID);
            expect(mockFetchData).toHaveBeenCalledTimes(1);
            expect(mockSetShowResults).toHaveBeenCalledWith(true);
        });
    });

    it('should handle a failing transaction (duplicate)', async () => {
        const mockErrorResponse = { value: [{ Status: 'Error', ErrorCode: 'DUPLICATE_TRANSACTION', message: 'Transaction with this ID already exists.' }] };
        (fetch as Mock).mockResolvedValue({
            ok: true, // The server returns 200 OK but with an error status in the body
            json: () => Promise.resolve(mockErrorResponse),
        });

        renderComponent();

        // Simulate user input
        const typeSelect = screen.getAllByRole('combobox')[0];
        fireEvent.mouseDown(typeSelect);
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: 'General' }));
        });

        const autocomplete = screen.getAllByRole('combobox')[1];
        fireEvent.change(autocomplete, { target: { value: 'Item 1' } });
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: /Item 1/ }));
        });

        const quantityInput = screen.getByRole('spinbutton');
        fireEvent.change(quantityInput, { target: { value: '5' } });

        // Submit form
        fireEvent.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledTimes(1);
            expect(screen.getByText('This transaction has already been submitted.')).toBeInTheDocument();
            expect(mockFetchData).not.toHaveBeenCalled();
            expect(mockSetShowResults).not.toHaveBeenCalled();
        });

        // Verify that the dialog close is scheduled but hasn't happened yet
        expect(mockHandleAddClose).not.toHaveBeenCalled();

        // Wait for the 2 second timeout and verify the dialog close was called
        await waitFor(() => {
            expect(mockHandleAddClose).toHaveBeenCalledTimes(1);
        }, { timeout: 3000 });
    });

    it('should display "Add Item - General" title and hide type dropdown when inventoryType="General"', () => {
        render(
            <UserContext.Provider value={userContextValue}>
                <AddItemModal
                    addModal={true}
                    handleAddClose={mockHandleAddClose}
                    fetchData={mockFetchData}
                    originalData={originalData}
                    showResults={false}
                    setShowResults={mockSetShowResults}
                    inventoryType="General"
                />
            </UserContext.Provider>
        );

        expect(screen.getByText('Add Item - General')).toBeInTheDocument();
        expect(screen.queryByText('Inventory Type')).not.toBeInTheDocument();
    });

    it('should display "Add Item - Welcome Basket" title and hide type dropdown when inventoryType="Welcome Basket"', () => {
        render(
            <UserContext.Provider value={userContextValue}>
                <AddItemModal
                    addModal={true}
                    handleAddClose={mockHandleAddClose}
                    fetchData={mockFetchData}
                    originalData={originalData}
                    showResults={false}
                    setShowResults={mockSetShowResults}
                    inventoryType="Welcome Basket"
                />
            </UserContext.Provider>
        );

        expect(screen.getByText('Add Item - Welcome Basket')).toBeInTheDocument();
        expect(screen.queryByText('Inventory Type')).not.toBeInTheDocument();
    });

    it('should only show General items in autocomplete when inventoryType="General"', async () => {
        render(
            <UserContext.Provider value={userContextValue}>
                <AddItemModal
                    addModal={true}
                    handleAddClose={mockHandleAddClose}
                    fetchData={mockFetchData}
                    originalData={originalData}
                    showResults={false}
                    setShowResults={mockSetShowResults}
                    inventoryType="General"
                />
            </UserContext.Provider>
        );

        const autocomplete = screen.getByRole('combobox');
        fireEvent.change(autocomplete, { target: { value: 'Item' } });

        await waitFor(() => {
            expect(screen.getByRole('option', { name: /Item 1/ })).toBeInTheDocument();
            expect(screen.queryByRole('option', { name: /Item 2/ })).not.toBeInTheDocument();
        });
    });

    it('should only show Welcome Basket items in autocomplete when inventoryType="Welcome Basket"', async () => {
        render(
            <UserContext.Provider value={userContextValue}>
                <AddItemModal
                    addModal={true}
                    handleAddClose={mockHandleAddClose}
                    fetchData={mockFetchData}
                    originalData={originalData}
                    showResults={false}
                    setShowResults={mockSetShowResults}
                    inventoryType="Welcome Basket"
                />
            </UserContext.Provider>
        );

        const autocomplete = screen.getByRole('combobox');
        fireEvent.change(autocomplete, { target: { value: 'Item' } });

        await waitFor(() => {
            expect(screen.getByRole('option', { name: /Item 2/ })).toBeInTheDocument();
            expect(screen.queryByRole('option', { name: /Item 1/ })).not.toBeInTheDocument();
        });
    });

    it('should display "Edit Item Quantity" title and show type dropdown when no inventoryType is provided', () => {
        renderComponent();

        expect(screen.getByText('Edit Item Quantity')).toBeInTheDocument();
        expect(screen.getByText('Inventory Type')).toBeInTheDocument();
    });

    it('should clear selected item when inventory type changes', async () => {
        renderComponent();

        // Select General type
        const typeSelect = screen.getAllByRole('combobox')[0];
        fireEvent.mouseDown(typeSelect);
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: 'General' }));
        });

        // Select Item 1 (a General item)
        const autocomplete = screen.getAllByRole('combobox')[1];
        fireEvent.change(autocomplete, { target: { value: 'Item 1' } });
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: /Item 1/ }));
        });

        // Verify Item 1 is selected
        expect(screen.getByText(/Current Quantity of this Item: 10/)).toBeInTheDocument();

        // Switch to Welcome Basket type
        fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: 'Welcome Basket' }));
        });

        // Previously selected item should be cleared
        expect(screen.queryByText(/Current Quantity of this Item/)).not.toBeInTheDocument();
        expect(screen.getAllByRole('combobox')[1]).toHaveValue('');

        // Only Welcome Basket items should be in the dropdown
        const itemAutocomplete = screen.getAllByRole('combobox')[1];
        fireEvent.change(itemAutocomplete, { target: { value: 'Item' } });
        await waitFor(() => {
            expect(screen.getByRole('option', { name: /Item 2/ })).toBeInTheDocument();
            expect(screen.queryByRole('option', { name: /Item 1/ })).not.toBeInTheDocument();
        });
    });

    it('should not list archived items in autocomplete', async () => {
        renderComponent();

        const typeSelect = screen.getAllByRole('combobox')[0];
        fireEvent.mouseDown(typeSelect);
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: 'General' }));
        });

        const autocomplete = screen.getAllByRole('combobox')[1];
        fireEvent.change(autocomplete, { target: { value: 'Item' } });
        await waitFor(() => {
            expect(screen.getByRole('option', { name: /Item 1/ })).toBeInTheDocument();
            expect(screen.queryByRole('option', { name: /Archived Item/ })).not.toBeInTheDocument();
        });
    });

    it('should show only the quantity error when quantity is 0, not the transaction ID error', async () => {
        renderComponent();

        // Select General type
        const typeSelect = screen.getAllByRole('combobox')[0];
        fireEvent.mouseDown(typeSelect);
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: 'General' }));
        });

        // Select an item
        const autocomplete = screen.getAllByRole('combobox')[1];
        fireEvent.change(autocomplete, { target: { value: 'Item 1' } });
        await waitFor(() => {
            fireEvent.click(screen.getByRole('option', { name: /Item 1/ }));
        });

        // Leave quantity at 0 and submit
        fireEvent.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(screen.getByText('"Quantity to add/remove" cannot be 0')).toBeInTheDocument();
        });

        // Should NOT show transaction ID error
        expect(screen.queryByText(/Transaction ID/i)).not.toBeInTheDocument();
    });
});