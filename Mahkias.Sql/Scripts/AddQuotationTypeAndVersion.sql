SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH(N'projects.Quotations', N'QuotationTypeId') IS NULL
BEGIN
    ALTER TABLE [projects].[Quotations] ADD [QuotationTypeId] INT NULL;
END
GO

IF COL_LENGTH(N'projects.Quotations', N'VersionNumber') IS NULL
BEGIN
    ALTER TABLE [projects].[Quotations]
        ADD [VersionNumber] INT NOT NULL CONSTRAINT [DF_Quotations_VersionNumber] DEFAULT (1);
END
GO

IF COL_LENGTH(N'projects.Quotations', N'IsLatest') IS NULL
BEGIN
    ALTER TABLE [projects].[Quotations]
        ADD [IsLatest] BIT NOT NULL CONSTRAINT [DF_Quotations_IsLatest] DEFAULT (1);
END
GO

IF COL_LENGTH(N'projects.Quotations', N'RootQuotationId') IS NULL
BEGIN
    ALTER TABLE [projects].[Quotations] ADD [RootQuotationId] INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Quotations_ActivityTypes')
   AND COL_LENGTH(N'projects.Quotations', N'QuotationTypeId') IS NOT NULL
BEGIN
    ALTER TABLE [projects].[Quotations]
        ADD CONSTRAINT [FK_Quotations_ActivityTypes]
        FOREIGN KEY ([QuotationTypeId]) REFERENCES [projects].[ActivityTypes] ([Id]);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Quotations_RootQuotation')
   AND COL_LENGTH(N'projects.Quotations', N'RootQuotationId') IS NOT NULL
BEGIN
    ALTER TABLE [projects].[Quotations]
        ADD CONSTRAINT [FK_Quotations_RootQuotation]
        FOREIGN KEY ([RootQuotationId]) REFERENCES [projects].[Quotations] ([Id]);
END
GO

UPDATE [projects].[Quotations]
SET [RootQuotationId] = [Id]
WHERE [RootQuotationId] IS NULL;
GO
