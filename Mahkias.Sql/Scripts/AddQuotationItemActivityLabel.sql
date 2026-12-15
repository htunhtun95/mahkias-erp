SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH(N'projects.QuotationItems', N'ActivityLabelId') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [ActivityLabelId] INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_QuotationItems_ActivityLabels')
   AND COL_LENGTH(N'projects.QuotationItems', N'ActivityLabelId') IS NOT NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems]
        ADD CONSTRAINT [FK_QuotationItems_ActivityLabels]
        FOREIGN KEY ([ActivityLabelId]) REFERENCES [projects].[ActivityLabels] ([Id]) ON DELETE SET NULL;
END
GO
