CREATE TABLE [projects].[QuotationItems]
(
    [Id] INT IDENTITY (1, 1) NOT NULL,
    [QuotationId] INT NOT NULL,
    [ActivityId] INT NULL,
    [ActivityGroupId] INT NULL,
    [IsAlternativePart] BIT CONSTRAINT [DF_QuotationItems_IsAlternativePart] DEFAULT (0) NOT NULL,
    [AlternativePartId] INT NULL,
    [DsnNo] NVARCHAR(100) NULL,
    [PartNo] NVARCHAR(100) NULL,
    [PartId] INT NULL,
    [PartDescription] NVARCHAR(500) NULL,
    [CurrencyId] INT NOT NULL,
    [ExchangeRate] DECIMAL(18, 6) CONSTRAINT [DF_QuotationItems_ExchangeRate] DEFAULT (1.0) NOT NULL,
    [UnitPrice] DECIMAL(18, 2) NULL,
    [BaseUnitPrice] DECIMAL(18, 2) NULL,
    [Quantity] INT CONSTRAINT [DF_QuotationItems_Quantity] DEFAULT (1) NOT NULL,
    [TotalPrice] DECIMAL(18, 2) NULL,
    [BaseTotalPrice] DECIMAL(18, 2) NULL,
    [AwardedQuantity] INT CONSTRAINT [DF_QuotationItems_AwardedQuantity] DEFAULT (0) NOT NULL,
    [CreatedAt] DATETIME CONSTRAINT [DF_QuotationItems_CreatedAt] DEFAULT (GETDATE()) NOT NULL,
    [ModifiedAt] DATETIME NULL,
    [Condition] NVARCHAR(100) NULL,
    [SerialNo] NVARCHAR(100) NULL,
    [TSN] NVARCHAR(100) NULL,
    [TSO] NVARCHAR(100) NULL,
    [CSN] NVARCHAR(100) NULL,
    [CSO] NVARCHAR(100) NULL,
    [LeadTime] INT NULL,
    [MinimumQty] INT NULL,
    [Remarks] NVARCHAR(MAX) NULL,
    [ARC] NVARCHAR(MAX) NULL,
    [Tags] NVARCHAR(MAX) NULL,
    [AdditionalInfo] NVARCHAR(MAX) NULL,
    [Location] NVARCHAR(1028) NULL,
    [UnitId] INT NULL,
    [ConditionId] INT NULL,
    [ActivityTypeId] INT NULL,
    [ActivityLabelId] INT NULL,
    CONSTRAINT [PK_QuotationItems] PRIMARY KEY CLUSTERED ([Id] ASC),
    CONSTRAINT [FK_QuotationItems_Quotations] FOREIGN KEY ([QuotationId]) REFERENCES [projects].[Quotations] ([Id]) ON DELETE CASCADE,
    CONSTRAINT [FK_QuotationItems_Activities] FOREIGN KEY ([ActivityId]) REFERENCES [projects].[Activities] ([Id]) ON DELETE SET NULL,
    CONSTRAINT [FK_QuotationItems_ActivityGroups] FOREIGN KEY ([ActivityGroupId]) REFERENCES [projects].[ActivityGroups] ([Id]),
    CONSTRAINT [FK_QuotationItems_ActivityAlternativeParts] FOREIGN KEY ([AlternativePartId]) REFERENCES [projects].[ActivityAlternativeParts] ([Id]),
    CONSTRAINT [FK_QuotationItems_Currencies] FOREIGN KEY ([CurrencyId]) REFERENCES [dbo].[Currencies] ([Id]),
    CONSTRAINT [FK_QuotationItems_Units] FOREIGN KEY ([UnitId]) REFERENCES [dbo].[Units] ([Id]),
    CONSTRAINT [FK_QuotationItems_Conditions] FOREIGN KEY ([ConditionId]) REFERENCES [dbo].[Conditions] ([Id]),
    CONSTRAINT [FK_QuotationItems_ActivityTypes] FOREIGN KEY ([ActivityTypeId]) REFERENCES [projects].[ActivityTypes] ([Id]),
    CONSTRAINT [FK_QuotationItems_ActivityLabels] FOREIGN KEY ([ActivityLabelId]) REFERENCES [projects].[ActivityLabels] ([Id]) ON DELETE SET NULL,
    CONSTRAINT [FK_QuotationItems_Parts] FOREIGN KEY ([PartId]) REFERENCES [projects].[Parts] ([Id]) ON DELETE SET NULL
);

CREATE INDEX [IX_QuotationItems_PartId]
    ON [projects].[QuotationItems] ([PartId])
    WHERE [PartId] IS NOT NULL;

CREATE INDEX [IX_QuotationItems_QuotationId]
    ON [projects].[QuotationItems] ([QuotationId])
    INCLUDE ([ActivityId], [UnitPrice], [TotalPrice], [Quantity], [AwardedQuantity]);
