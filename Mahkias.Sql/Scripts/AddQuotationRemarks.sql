IF COL_LENGTH(N'projects.Quotations', N'Remarks') IS NULL
BEGIN
    ALTER TABLE [projects].[Quotations] ADD [Remarks] NVARCHAR(MAX) NULL;
END

IF COL_LENGTH(N'projects.QuotationItems', N'Remarks') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [Remarks] NVARCHAR(MAX) NULL;
END

IF COL_LENGTH(N'projects.QuotationItems', N'ARC') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [ARC] NVARCHAR(MAX) NULL;
END
