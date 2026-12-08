SET QUOTED_IDENTIFIER ON;
GO

IF OBJECT_ID(N'projects.TagTypes', N'U') IS NULL
BEGIN
    CREATE TABLE [projects].[TagTypes]
    (
        [Id] INT IDENTITY (1, 1) NOT NULL,
        [Name] NVARCHAR(200) NOT NULL,
        CONSTRAINT [PK_TagTypes] PRIMARY KEY CLUSTERED ([Id] ASC),
        CONSTRAINT [UQ_TagTypes_Name] UNIQUE ([Name])
    );
END
GO

IF COL_LENGTH(N'projects.QuotationItems', N'Tags') IS NULL
BEGIN
    ALTER TABLE [projects].[QuotationItems] ADD [Tags] NVARCHAR(MAX) NULL;
END
GO

IF OBJECT_ID(N'projects.TagTypes', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [projects].[TagTypes] WHERE [Name] = N'Certificate of FAA')
    INSERT INTO [projects].[TagTypes] ([Name]) VALUES (N'Certificate of FAA');

IF OBJECT_ID(N'projects.TagTypes', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [projects].[TagTypes] WHERE [Name] = N'Certificate of MFG')
    INSERT INTO [projects].[TagTypes] ([Name]) VALUES (N'Certificate of MFG');

IF OBJECT_ID(N'projects.TagTypes', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM [projects].[TagTypes] WHERE [Name] = N'C OF C')
    INSERT INTO [projects].[TagTypes] ([Name]) VALUES (N'C OF C');
GO
