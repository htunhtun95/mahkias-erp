SET QUOTED_IDENTIFIER ON;
SET NOCOUNT ON;

IF COL_LENGTH(N'projects.ActivityLabels', N'IsCategory') IS NULL
BEGIN
    ALTER TABLE [projects].[ActivityLabels]
        ADD [IsCategory] BIT CONSTRAINT [DF_ActivityLabels_IsCategory] DEFAULT (1) NOT NULL;
END
GO
