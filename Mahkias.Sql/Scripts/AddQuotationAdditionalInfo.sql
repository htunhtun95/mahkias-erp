SET QUOTED_IDENTIFIER ON;
GO

IF TYPE_ID(N'dbo.LongTextListType') IS NULL
    EXEC(N'CREATE TYPE [dbo].[LongTextListType] AS TABLE ([RowNumber] INT NOT NULL, [Value] NVARCHAR(MAX) NULL);');
GO

IF COL_LENGTH(N'projects.QuotationItems', N'AdditionalInfo') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [AdditionalInfo] NVARCHAR(MAX) NULL;
END
GO
