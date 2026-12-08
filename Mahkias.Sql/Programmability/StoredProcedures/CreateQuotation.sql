-- Create with QUOTED_IDENTIFIER ON. Quotations.IX_Quotations_IsDeleted is a filtered index.
CREATE PROCEDURE [dbo].[CreateQuotation]
(
    @SupplierId INT,
    @SupplierReference NVARCHAR(100) = NULL,
    @DriveFileLink NVARCHAR(1000) = NULL,
    @CurrencyId INT = NULL,
    @QuotedDate DATETIME = NULL,
    @ValidUntil DATETIME = NULL,
    @Remarks NVARCHAR(MAX) = NULL,
    @ProjectIds [dbo].[NumberTableType] READONLY,
    -- NumericValue1 = ActivityId, NumericValue2 = ActivityGroupId, NumericValue3 = AlternativePartId, NumericValue4 = Quantity, NumericValue5 = CurrencyId, NumericValue6 = MinimumQty, NumericValue7 = ActivityTypeId
    -- BitValue1 = IsAlternativePart
    -- TextValue1 = DsnNo, TextValue2 = PartNo, TextValue3 = PartDescription, TextValue4 = Condition, TextValue5 = LeadTime (days), TextValue6 = Unit
    -- TextValue7 = JSON {"SerialNo","TSN","TSO","CSN","CSO"}
    -- NumericValue8 = row number matching @AdditionalInfo.RowNumber
    -- TextValue8 = Remarks, TextValue9 = ARC, TextValue10 = Tags
    -- DecimalValue1 = UnitPrice, DecimalValue2 = TotalPrice
    @Items [dbo].[DefaultGenericTableType] READONLY,
    -- RowNumber matches Items.NumericValue8. Value = AdditionalInfo.
    @AdditionalInfo [dbo].[LongTextListType] READONLY
)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    BEGIN TRY
        DECLARE @OwnTransaction BIT = 0;
        IF @@TRANCOUNT = 0
        BEGIN
            BEGIN TRANSACTION;
            SET @OwnTransaction = 1;
        END

        DECLARE @BaseCurrencyId INT;
        SELECT @BaseCurrencyId = Id
        FROM dbo.Currencies
        WHERE IsDefault = 1;

        IF @BaseCurrencyId IS NULL
        BEGIN
            ;THROW 50001, N'No default currency is configured.', 1;
        END

        DECLARE @ResolvedCurrencyId INT = @CurrencyId;
        IF @ResolvedCurrencyId IS NULL
           OR NOT EXISTS (
                SELECT 1
                FROM dbo.Currencies
                WHERE Id = @ResolvedCurrencyId
                  AND IsActive = 1
           )
        BEGIN
            SET @ResolvedCurrencyId = @BaseCurrencyId;
        END

        DECLARE @ExchangeRate DECIMAL(18, 6) = 1.0;
        IF @ResolvedCurrencyId <> @BaseCurrencyId
        BEGIN
            SELECT TOP (1) @ExchangeRate = Rate
            FROM dbo.ExchangeRates
            WHERE FromCurrencyId = @ResolvedCurrencyId
              AND ToCurrencyId = @BaseCurrencyId
              AND EffectiveDate <= CONVERT(DATE, GETDATE())
            ORDER BY EffectiveDate DESC, ExchangeRateId DESC;
        END

        DECLARE @Id INT;

        INSERT INTO projects.Quotations (SupplierId, Code, SupplierReference, DriveFileLink, CurrencyId, ExchangeRate, BaseTotalAmount, QuotedDate, ValidUntil, Remarks)
        VALUES (
            @SupplierId,
            N'T' + REPLACE(CONVERT(NVARCHAR(36), NEWID()), N'-', N''),
            NULLIF(LTRIM(RTRIM(@SupplierReference)), N''),
            NULLIF(LTRIM(RTRIM(@DriveFileLink)), N''),
            @ResolvedCurrencyId,
            @ExchangeRate,
            0,
            @QuotedDate,
            @ValidUntil,
            NULLIF(LTRIM(RTRIM(@Remarks)), N'')
        );

        SET @Id = CAST(SCOPE_IDENTITY() AS INT);

        UPDATE projects.Quotations
        SET Code = CASE
                WHEN @Id <= 99999 THEN N'Q-' + RIGHT(N'00000' + CAST(@Id AS NVARCHAR(10)), 5)
                ELSE N'Q-' + CAST(@Id AS NVARCHAR(20))
            END
        WHERE Id = @Id;

        INSERT INTO projects.QuotationProjects (QuotationId, ProjectId)
        SELECT DISTINCT @Id, P.NumericID
        FROM @ProjectIds AS P
        WHERE P.NumericID > 0;

        DECLARE @UnitSeed INT;
        SELECT @UnitSeed = ISNULL(MAX(Id), 0) FROM dbo.Units WITH (UPDLOCK, HOLDLOCK);

        ;WITH IncomingUnits AS (
            SELECT DISTINCT Value = LEFT(LTRIM(RTRIM(I.TextValue6)), 100)
            FROM @Items AS I
            WHERE NULLIF(LTRIM(RTRIM(I.TextValue6)), N'') IS NOT NULL
        ),
        MissingUnits AS (
            SELECT
                IncomingUnits.Value,
                Code = LEFT(REPLACE(IncomingUnits.Value, N' ', N''), 100)
            FROM IncomingUnits
            WHERE NOT EXISTS (
                SELECT 1
                FROM dbo.Units AS U
                WHERE UPPER(U.Name) = UPPER(IncomingUnits.Value)
            )
              AND NOT EXISTS (
                SELECT 1
                FROM dbo.Units AS U
                WHERE UPPER(U.Code) = UPPER(LEFT(REPLACE(IncomingUnits.Value, N' ', N''), 100))
              )
        )
        INSERT INTO dbo.Units (Id, Name, Code, IsDefault)
        SELECT
            @UnitSeed + ROW_NUMBER() OVER (ORDER BY MissingUnits.Value),
            MissingUnits.Value,
            MissingUnits.Code,
            0
        FROM MissingUnits
        WHERE MissingUnits.Code <> N'';

        DECLARE @ConditionSeed INT;
        SELECT @ConditionSeed = ISNULL(MAX(Id), 0) FROM dbo.Conditions WITH (UPDLOCK, HOLDLOCK);

        ;WITH IncomingConditions AS (
            SELECT DISTINCT Value = LEFT(LTRIM(RTRIM(I.TextValue4)), 100)
            FROM @Items AS I
            WHERE NULLIF(LTRIM(RTRIM(I.TextValue4)), N'') IS NOT NULL
        ),
        MissingConditions AS (
            SELECT
                IncomingConditions.Value,
                Code = LEFT(REPLACE(IncomingConditions.Value, N' ', N''), 100)
            FROM IncomingConditions
            WHERE NOT EXISTS (
                SELECT 1
                FROM dbo.Conditions AS C
                WHERE UPPER(C.Name) = UPPER(IncomingConditions.Value)
            )
              AND NOT EXISTS (
                SELECT 1
                FROM dbo.Conditions AS C
                WHERE UPPER(C.Code) = UPPER(LEFT(REPLACE(IncomingConditions.Value, N' ', N''), 100))
              )
        )
        INSERT INTO dbo.Conditions (Id, Name, Code)
        SELECT
            @ConditionSeed + ROW_NUMBER() OVER (ORDER BY MissingConditions.Value),
            MissingConditions.Value,
            MissingConditions.Code
        FROM MissingConditions
        WHERE MissingConditions.Code <> N'';

        INSERT INTO projects.QuotationItems
        (
            QuotationId,
            ActivityId,
            ActivityGroupId,
            IsAlternativePart,
            AlternativePartId,
            DsnNo,
            PartNo,
            PartDescription,
            CurrencyId,
            ExchangeRate,
            UnitPrice,
            BaseUnitPrice,
            Quantity,
            TotalPrice,
            BaseTotalPrice,
            AwardedQuantity,
            Condition,
            SerialNo,
            TSN,
            TSO,
            CSN,
            CSO,
            LeadTime,
            MinimumQty,
            UnitId,
            ConditionId,
            ActivityTypeId,
            Remarks,
            ARC,
            Tags,
            AdditionalInfo
        )
        SELECT
            @Id,
            NULLIF(I.NumericValue1, 0),
            NULLIF(I.NumericValue2, 0),
            ISNULL(I.BitValue1, 0),
            NULLIF(I.NumericValue3, 0),
            LEFT(NULLIF(LTRIM(RTRIM(I.TextValue1)), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(I.TextValue2)), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(I.TextValue3)), N''), 500),
            Resolved.CurrencyId,
            Resolved.Rate,
            CAST(I.DecimalValue1 AS DECIMAL(18, 2)),
            CAST(ROUND(I.DecimalValue1 * Resolved.Rate, 2) AS DECIMAL(18, 2)),
            ISNULL(I.NumericValue4, 1),
            CAST(I.DecimalValue2 AS DECIMAL(18, 2)),
            CAST(ROUND(I.DecimalValue2 * Resolved.Rate, 2) AS DECIMAL(18, 2)),
            0,
            LEFT(COALESCE(ConditionMatch.Name, NULLIF(LTRIM(RTRIM(I.TextValue4)), N'')), 100),
            LEFT(NULLIF(LTRIM(RTRIM(JSON_VALUE(I.TextValue7, '$.SerialNo'))), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(JSON_VALUE(I.TextValue7, '$.TSN'))), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(JSON_VALUE(I.TextValue7, '$.TSO'))), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(JSON_VALUE(I.TextValue7, '$.CSN'))), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(JSON_VALUE(I.TextValue7, '$.CSO'))), N''), 100),
            TRY_CONVERT(INT, NULLIF(LTRIM(RTRIM(I.TextValue5)), N'')),
            CASE WHEN I.NumericValue6 > 0 THEN I.NumericValue6 ELSE NULL END,
            UnitMatch.Id,
            ConditionMatch.Id,
            TypeMatch.Id,
            NULLIF(LTRIM(RTRIM(I.TextValue8)), N''),
            NULLIF(LTRIM(RTRIM(I.TextValue9)), N''),
            NULLIF(LTRIM(RTRIM(I.TextValue10)), N''),
            NULLIF(LTRIM(RTRIM(Extra.Value)), N'')
        FROM @Items AS I
        LEFT JOIN @AdditionalInfo AS Extra ON Extra.RowNumber = I.NumericValue8
        CROSS APPLY (
            SELECT
                CurrencyId = COALESCE(Active.Id, @ResolvedCurrencyId, @BaseCurrencyId),
                Rate = CASE
                    WHEN COALESCE(Active.Id, @ResolvedCurrencyId, @BaseCurrencyId) = @BaseCurrencyId THEN CAST(1.0 AS DECIMAL(18, 6))
                    ELSE ISNULL((
                        SELECT TOP (1) Rate
                        FROM dbo.ExchangeRates
                        WHERE FromCurrencyId = COALESCE(Active.Id, @ResolvedCurrencyId, @BaseCurrencyId)
                          AND ToCurrencyId = @BaseCurrencyId
                          AND EffectiveDate <= CONVERT(DATE, GETDATE())
                        ORDER BY EffectiveDate DESC, ExchangeRateId DESC
                    ), CAST(1.0 AS DECIMAL(18, 6)))
                END
            FROM (SELECT 1 AS Anchor) AS Anchor
            LEFT JOIN dbo.Currencies AS Active
                ON Active.Id = NULLIF(I.NumericValue5, 0)
               AND Active.IsActive = 1
        ) AS Resolved
        OUTER APPLY (
            SELECT TOP (1) U.Id, U.Name
            FROM dbo.Units AS U
            WHERE NULLIF(LTRIM(RTRIM(I.TextValue6)), N'') IS NOT NULL
              AND (
                    UPPER(U.Name) = UPPER(LEFT(LTRIM(RTRIM(I.TextValue6)), 100))
                 OR UPPER(U.Code) = UPPER(LEFT(REPLACE(LTRIM(RTRIM(I.TextValue6)), N' ', N''), 100))
              )
            ORDER BY CASE WHEN UPPER(U.Name) = UPPER(LEFT(LTRIM(RTRIM(I.TextValue6)), 100)) THEN 0 ELSE 1 END, U.Id
        ) AS UnitMatch
        OUTER APPLY (
            SELECT TOP (1) C.Id, C.Name
            FROM dbo.Conditions AS C
            WHERE NULLIF(LTRIM(RTRIM(I.TextValue4)), N'') IS NOT NULL
              AND (
                    UPPER(C.Name) = UPPER(LEFT(LTRIM(RTRIM(I.TextValue4)), 100))
                 OR UPPER(C.Code) = UPPER(LEFT(REPLACE(LTRIM(RTRIM(I.TextValue4)), N' ', N''), 100))
              )
            ORDER BY CASE WHEN UPPER(C.Name) = UPPER(LEFT(LTRIM(RTRIM(I.TextValue4)), 100)) THEN 0 ELSE 1 END, C.Id
        ) AS ConditionMatch
        OUTER APPLY (
            SELECT T.Id
            FROM projects.ActivityTypes AS T
            WHERE T.Id = NULLIF(I.NumericValue7, 0)
        ) AS TypeMatch;

        UPDATE projects.Quotations
        SET BaseTotalAmount = ROUND(ISNULL((
                SELECT SUM(BaseTotalPrice)
                FROM projects.QuotationItems
                WHERE QuotationId = @Id
            ), 0), 2)
        WHERE Id = @Id;

        IF @OwnTransaction = 1
        BEGIN
            COMMIT TRANSACTION;
        END

        SELECT Id = @Id;
    END TRY
    BEGIN CATCH
        IF @OwnTransaction = 1 AND @@TRANCOUNT > 0
        BEGIN
            ROLLBACK TRANSACTION;
        END

        ;THROW
    END CATCH
END
