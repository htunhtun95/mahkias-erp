IF COL_LENGTH(N'projects.Projects', N'FiscalYear') IS NULL
BEGIN
    ALTER TABLE [projects].[Projects] ADD [FiscalYear] INT NULL;
END
