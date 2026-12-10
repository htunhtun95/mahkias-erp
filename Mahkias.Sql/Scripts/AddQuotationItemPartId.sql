SET QUOTED_IDENTIFIER ON;
SET NOCOUNT ON;

IF COL_LENGTH(N'projects.QuotationItems', N'PartId') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [PartId] INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_QuotationItems_Parts')
BEGIN
    ALTER TABLE [projects].[QuotationItems]
        ADD CONSTRAINT [FK_QuotationItems_Parts]
        FOREIGN KEY ([PartId]) REFERENCES [projects].[Parts] ([Id]) ON DELETE SET NULL;
END

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_QuotationItems_PartId'
      AND object_id = OBJECT_ID(N'projects.QuotationItems')
)
BEGIN
    CREATE INDEX [IX_QuotationItems_PartId]
        ON [projects].[QuotationItems] ([PartId])
        WHERE [PartId] IS NOT NULL;
END
GO

UPDATE QI
SET PartId = Picked.Id
FROM [projects].[QuotationItems] AS QI
CROSS APPLY (
    SELECT TOP (1) P.Id
    FROM [projects].[Parts] AS P
    WHERE LOWER(LTRIM(RTRIM(P.PartNo))) = LOWER(LTRIM(RTRIM(QI.PartNo)))
      AND (SELECT COUNT(*) FROM dbo.SplitAlternativePartNumbers(P.PartNo)) = 1
    ORDER BY
        CASE
            WHEN EXISTS (
                SELECT 1
                FROM [projects].[Activities] AS A
                WHERE A.Id = QI.ActivityId
                  AND A.PartId = P.Id
            ) THEN 0
            ELSE 1
        END,
        P.Id
) AS Picked
WHERE QI.PartId IS NULL
  AND NULLIF(LTRIM(RTRIM(QI.PartNo)), N'') IS NOT NULL;
