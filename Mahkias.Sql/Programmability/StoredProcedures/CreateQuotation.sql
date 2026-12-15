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
    @QuotationTypeId INT = NULL,
    @ActivityLabelId INT = NULL,
    @SourceQuotationId INT = NULL,
    @ProjectIds [dbo].[NumberTableType] READONLY,
    -- NumericValue1 = ActivityId, NumericValue2 = ActivityGroupId, NumericValue3 = AlternativePartId, NumericValue4 = Quantity, NumericValue5 = CurrencyId, NumericValue6 = MinimumQty, NumericValue7 = ActivityTypeId
    -- BitValue1 = IsAlternativePart
    -- TextValue1 = DsnNo, TextValue2 = PartNo, TextValue3 = PartDescription, TextValue4 = Condition, TextValue5 = LeadTime (days), TextValue6 = Unit
    -- TextValue7 = JSON {"SerialNo","TSN","TSO","CSN","CSO","Location"}
    -- NumericValue8 = row number matching @AdditionalInfo.RowNumber, NumericValue9 = PartId, NumericValue10 = line ActivityLabelId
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

        IF @QuotationTypeId IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM projects.ActivityTypes WHERE Id = @QuotationTypeId)
        BEGIN
            ;THROW 50017, N'Quotation type is not a valid activity type.', 1;
        END

        IF @ActivityLabelId IS NOT NULL
           AND NOT EXISTS (
                SELECT 1
                FROM projects.ActivityLabels AS L
                INNER JOIN @ProjectIds AS P ON P.NumericID = L.ProjectId
                WHERE L.Id = @ActivityLabelId
                  AND L.IsCategory = 1
                  AND (@QuotationTypeId IS NULL OR L.ActivityTypeId = @QuotationTypeId)
           )
        BEGIN
            ;THROW 50018, N'The quotation label is not a valid label for this type.', 1;
        END

        IF EXISTS (
            SELECT 1
            FROM @Items AS I
            WHERE NULLIF(I.NumericValue10, 0) IS NOT NULL
              AND NOT EXISTS (
                    SELECT 1
                    FROM projects.ActivityLabels AS L
                    INNER JOIN @ProjectIds AS P ON P.NumericID = L.ProjectId
                    WHERE L.Id = I.NumericValue10
                      AND L.IsCategory = 1
                      AND (@QuotationTypeId IS NULL OR L.ActivityTypeId = @QuotationTypeId)
              )
        )
        BEGIN
            ;THROW 50018, N'The line category is not a valid category for this type.', 1;
        END

        DECLARE @SourceRoot INT = NULL;
        DECLARE @SourceVersion INT = NULL;
        IF @SourceQuotationId IS NOT NULL
        BEGIN
            DECLARE @SourceLatest BIT = NULL;
            SELECT @SourceRoot = ISNULL(RootQuotationId, Id),
                   @SourceVersion = VersionNumber,
                   @SourceLatest = IsLatest
            FROM projects.Quotations
            WHERE Id = @SourceQuotationId
              AND IsDeleted = 0;

            IF @SourceRoot IS NULL
            BEGIN
                ;THROW 50014, N'The quotation to revise could not be found.', 1;
            END

            IF @SourceLatest <> 1
            BEGIN
                ;THROW 50015, N'Only the latest quotation version can be revised.', 1;
            END
        END

        IF EXISTS (
            SELECT 1
            FROM @Items AS I
            WHERE NULLIF(LTRIM(RTRIM(I.TextValue2)), N'') IS NOT NULL
              AND (SELECT COUNT(*) FROM dbo.SplitAlternativePartNumbers(I.TextValue2)) > 1
        )
        BEGIN
            ;THROW 51000, N'Enter one part number. Alternate parts are not used on quotations.', 1;
        END

        DECLARE @Id INT;

        INSERT INTO projects.Quotations (SupplierId, Code, SupplierReference, DriveFileLink, CurrencyId, ExchangeRate, BaseTotalAmount, QuotedDate, ValidUntil, Remarks, QuotationTypeId, ActivityLabelId, VersionNumber, IsLatest)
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
            NULLIF(LTRIM(RTRIM(@Remarks)), N''),
            @QuotationTypeId,
            @ActivityLabelId,
            1,
            1
        );

        SET @Id = CAST(SCOPE_IDENTITY() AS INT);

        DECLARE @VersionNumber INT = 1;
        DECLARE @RootId INT = @Id;
        IF @SourceQuotationId IS NOT NULL
        BEGIN
            UPDATE projects.Quotations
            SET IsLatest = 0,
                ModifiedAt = GETDATE()
            WHERE IsDeleted = 0
              AND ISNULL(RootQuotationId, Id) = @SourceRoot;

            SET @VersionNumber = @SourceVersion + 1;
            SET @RootId = @SourceRoot;
        END

        UPDATE projects.Quotations
        SET Code = CASE
                WHEN @Id <= 99999 THEN N'Q-' + RIGHT(N'00000' + CAST(@Id AS NVARCHAR(10)), 5)
                ELSE N'Q-' + CAST(@Id AS NVARCHAR(20))
            END,
            QuotationTypeId = @QuotationTypeId,
            ActivityLabelId = @ActivityLabelId,
            VersionNumber = @VersionNumber,
            IsLatest = 1,
            RootQuotationId = @RootId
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
            PartId,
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
            ActivityLabelId,
            Remarks,
            ARC,
            Tags,
            AdditionalInfo,
            Location
        )
        SELECT
            @Id,
            NULLIF(I.NumericValue1, 0),
            NULLIF(I.NumericValue2, 0),
            ISNULL(I.BitValue1, 0),
            NULLIF(I.NumericValue3, 0),
            LEFT(NULLIF(LTRIM(RTRIM(I.TextValue1)), N''), 100),
            LEFT(NULLIF(LTRIM(RTRIM(I.TextValue2)), N''), 100),
            COALESCE(RequestedPart.Id, ActivityPart.Id, ExistingPart.Id),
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
            NULLIF(I.NumericValue10, 0),
            NULLIF(LTRIM(RTRIM(I.TextValue8)), N''),
            NULLIF(LTRIM(RTRIM(I.TextValue9)), N''),
            NULLIF(LTRIM(RTRIM(I.TextValue10)), N''),
            NULLIF(LTRIM(RTRIM(Extra.Value)), N''),
            LEFT(NULLIF(LTRIM(RTRIM(JSON_VALUE(I.TextValue7, '$.Location'))), N''), 1028)
        FROM @Items AS I
        LEFT JOIN @AdditionalInfo AS Extra ON Extra.RowNumber = I.NumericValue8
        OUTER APPLY (
            SELECT TOP (1) P.Id
            FROM projects.Parts AS P
            WHERE P.Id = NULLIF(I.NumericValue9, 0)
              AND LOWER(LTRIM(RTRIM(P.PartNo))) = LOWER(LTRIM(RTRIM(I.TextValue2)))
        ) AS RequestedPart
        OUTER APPLY (
            SELECT TOP (1) P.Id
            FROM projects.Activities AS A
            INNER JOIN projects.Parts AS P ON P.Id = A.PartId
            WHERE A.Id = NULLIF(I.NumericValue1, 0)
              AND LOWER(LTRIM(RTRIM(P.PartNo))) = LOWER(LTRIM(RTRIM(I.TextValue2)))
        ) AS ActivityPart
        OUTER APPLY (
            SELECT TOP (1) P.Id
            FROM projects.Parts AS P
            WHERE LOWER(LTRIM(RTRIM(P.PartNo))) = LOWER(LTRIM(RTRIM(I.TextValue2)))
              AND (SELECT COUNT(*) FROM dbo.SplitAlternativePartNumbers(P.PartNo)) = 1
            ORDER BY P.Id
        ) AS ExistingPart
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
