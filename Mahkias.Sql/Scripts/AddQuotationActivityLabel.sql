SET QUOTED_IDENTIFIER ON;
GO

IF COL_LENGTH(N'projects.Quotations', N'ActivityLabelId') IS NULL
BEGIN
    ALTER TABLE [projects].[Quotations] ADD [ActivityLabelId] INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_Quotations_ActivityLabels')
   AND COL_LENGTH(N'projects.Quotations', N'ActivityLabelId') IS NOT NULL
BEGIN
    ALTER TABLE [projects].[Quotations]
        ADD CONSTRAINT [FK_Quotations_ActivityLabels]
        FOREIGN KEY ([ActivityLabelId]) REFERENCES [projects].[ActivityLabels] ([Id]) ON DELETE SET NULL;
END
GO
