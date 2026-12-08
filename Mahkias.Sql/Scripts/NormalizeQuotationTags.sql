SET QUOTED_IDENTIFIER ON;
GO

UPDATE [projects].[QuotationItems]
SET [Tags] = NULL
WHERE [Tags] IS NOT NULL
  AND NULLIF(LTRIM(RTRIM([Tags])), N'') IS NULL;
GO

UPDATE [projects].[QuotationItems]
SET [Tags] = N'["' + STRING_ESCAPE(LTRIM(RTRIM([Tags])), 'json') + N'"]'
WHERE [Tags] IS NOT NULL
  AND ISNULL(ISJSON([Tags]), 0) <> 1;
GO
