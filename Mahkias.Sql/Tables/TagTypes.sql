CREATE TABLE [projects].[TagTypes]
(
    [Id] INT IDENTITY (1, 1) NOT NULL,
    [Name] NVARCHAR(200) NOT NULL,
    CONSTRAINT [PK_TagTypes] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [UQ_TagTypes_Name] UNIQUE ([Name])
);
