DROP PROCEDURE IF EXISTS [dbo].[ProcessCheckout];
GO

CREATE PROCEDURE ProcessCheckout
    @user_id INT,
    @items NVARCHAR(MAX),
    @message NVARCHAR(MAX) = NULL OUTPUT,
    @resident_id INT,
    @new_transaction_id UNIQUEIDENTIFIER,
    @original_transaction_id UNIQUEIDENTIFIER = NULL,
    @expected_resident_id INT = NULL
AS
BEGIN
    SET NOCOUNT ON;

    print @user_id
    print @items

    -- Validate JSON
    IF ISJSON(@items) = 0
    BEGIN
        THROW 51002, 'Invalid JSON format', 1;
    END
    
    -- Create a table variable to hold our parsed JSON items
    DECLARE @CartItems CartItemsType
    
    -- Parse the JSON array into our table variable
    INSERT INTO @CartItems (ItemId, Quantity, AdditionalNotes)
    SELECT 
        ItemId = JSON_VALUE([value], '$.id'),
        Quantity = JSON_VALUE([value], '$.quantity'),
        AdditionalNotes = JSON_VALUE([value], '$.additional_notes')
    FROM OPENJSON(@items, '$')

    -- Check if the cart exceeds the item limit
    -- Plymouth no longer wants to enforce limits. Commenting out for now. 
    -- BEGIN TRY
    --     EXEC CheckCartItemLimit @CartItems;
    -- END TRY
    -- BEGIN CATCH
    --     print 'Error in cart item limit'
    --     SELECT 
    --         'Error' AS Status,
    --         ERROR_MESSAGE() AS message;
    --     RETURN;
    -- END CATCH

    -- ****************************************
    -- Commented out because we are not using this procedure.
    -- It happens frequently that the inventory is off. 
    -- Rejecting the checkout does not make much sence, 
    -- when a customer arrives with an article that, according to inventory, is not available.
    -- ****************************************
    --
    -- Check if we have sufficient inventory for all items
    -- BEGIN TRY
    --     EXEC CheckInsufficientInventory @CartItems;
    -- END TRY
    -- BEGIN CATCH
    --     SELECT 
    --         'Error' AS Status,
    --         ERROR_MESSAGE() AS message;
    --     RETURN;
    -- END CATCH

    -- Check if there is no violation of the max per category
    -- Plymouth no longer wants to check Limits. Commenting out for now. 
    -- BEGIN TRY
    --     EXEC CheckCategoryCheckoutLimit @CartItems;
    -- END TRY
    -- BEGIN CATCH
    --     SELECT 
    --         'Error' AS Status,
    --         ERROR_MESSAGE() AS message;
    --     RETURN;
    -- END CATCH
    
    BEGIN TRANSACTION

    BEGIN TRY
        DECLARE @transaction_resident_id INT = @resident_id;

        -- Check if the transaction ID already exists
        IF EXISTS (SELECT 1 FROM Transactions WHERE id = @new_transaction_id)
        BEGIN
            ROLLBACK TRANSACTION;
            SELECT
                'Error' AS Status,
                'DUPLICATE_TRANSACTION' AS ErrorCode,
                'Transaction with this ID already exists.' AS message;
            RETURN;
        END

        -- Ensure the original checkout's resident has not changed.
        IF @original_transaction_id IS NOT NULL
        BEGIN
            DECLARE @current_resident_id INT;

            IF NOT EXISTS (
                SELECT 1
                FROM dbo.Transactions WITH (UPDLOCK, HOLDLOCK)
                WHERE id = @original_transaction_id
                    AND parent_transaction_id IS NULL
            )
            BEGIN
                THROW 51004, 'Original checkout transaction not found.', 1;
            END;

            SELECT @current_resident_id = resident_id
            FROM dbo.Transactions
            WHERE id = @original_transaction_id
                AND parent_transaction_id IS NULL;

            IF @expected_resident_id IS NULL
                AND @current_resident_id IS NOT NULL
            BEGIN
                THROW 51005, 'Expected resident ID is missing.', 1;
            END;

            IF (
                @current_resident_id <> @expected_resident_id
                OR (@current_resident_id IS NULL AND @expected_resident_id IS NOT NULL)
            )
            BEGIN
                THROW 51006, 'Resident has changed. Please refresh and try again.', 1;
            END;

            SET @transaction_resident_id = @current_resident_id;
        END;

        -- Update inventory
        UPDATE i
        SET i.quantity = i.quantity - ci.Quantity
        FROM Items i
        JOIN @CartItems ci ON i.id = ci.ItemId
        
        -- Log each item in the transaction
        DECLARE @CurrentItemId INT
        DECLARE @CurrentQuantity INT
        DECLARE @CurrentAdditionalNotes NVARCHAR(255)
        DECLARE @transaction_type INT = CASE WHEN @original_transaction_id IS NOT NULL THEN 4 ELSE 1 END

        DECLARE item_cursor CURSOR FOR
        SELECT ItemId, Quantity, AdditionalNotes FROM @CartItems

        OPEN item_cursor
        FETCH NEXT FROM item_cursor INTO @CurrentItemId, @CurrentQuantity, @CurrentAdditionalNotes

        EXEC LogTransaction
            @user_id = @user_id,
            @transaction_type = @transaction_type,
            @resident_id = @transaction_resident_id,
            @new_transaction_id = @new_transaction_id,
            @parent_transaction_id = @original_transaction_id;

        WHILE @@FETCH_STATUS = 0
        BEGIN
            EXEC LogTransactionItem
                @transaction_id = @new_transaction_id,
                @item_id = @CurrentItemId,
                @quantity = @CurrentQuantity,
                @additional_notes = @CurrentAdditionalNotes;
                
            FETCH NEXT FROM item_cursor INTO @CurrentItemId, @CurrentQuantity, @CurrentAdditionalNotes
            
        END
        
        CLOSE item_cursor
        DEALLOCATE item_cursor
        
        COMMIT TRANSACTION
        
        -- Return success status with transaction ID
        SELECT 
            'Success' as Status,
            @new_transaction_id AS message
        
    END TRY
    BEGIN CATCH
        -- Rollback transaction if any error occurs
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION
            
        -- Clean up cursor if still open
        IF CURSOR_STATUS('local', 'item_cursor') >= 0
        BEGIN
            CLOSE item_cursor
            DEALLOCATE item_cursor
        END
        
        SELECT 
            'Error' AS Status,
            CONCAT(
                'Error: ', ERROR_MESSAGE(),
                ', Error Number: ', ERROR_NUMBER(),
                ', State: ', ERROR_STATE()
            ) AS message;
            
    END CATCH
END