SET QUOTED_IDENTIFIER ON;
SET NOCOUNT ON;

IF COL_LENGTH(N'projects.QuotationItems', N'Location') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [Location] NVARCHAR(1028) NULL;
END
GO
