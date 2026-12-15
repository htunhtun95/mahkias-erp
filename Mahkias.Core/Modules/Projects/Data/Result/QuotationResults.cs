namespace Mahkias.Core.Modules.Projects.Data.Result
{
    public class SupplierResult
    {
        public int Id { get; set; }

        public string Name { get; set; }

        public string Reference { get; set; }

        public DateTime CreatedAt { get; set; }

        public DateTime? ModifiedAt { get; set; }

        public int QuotationCount { get; set; }
    }

    public class SupplierQuotationProjectResult
    {
        public int Id { get; set; }

        public string Reference { get; set; }

        public string Name { get; set; }
    }

    public class SupplierQuotationResult
    {
        public int Id { get; set; }

        public string Code { get; set; }

        public string SupplierReference { get; set; }

        public string ProjectNames { get; set; }

        public int? ProjectId { get; set; }

        public List<SupplierQuotationProjectResult> Projects { get; set; } = new List<SupplierQuotationProjectResult>();

        public int ItemCount { get; set; }

        public DateTime CreatedAt { get; set; }

        public DateTime? QuotedDate { get; set; }

        public DateTime? ValidUntil { get; set; }

        public int VersionNumber { get; set; }

        public bool IsLatest { get; set; }
    }

    public class SupplierDetailResult
    {
        public int Id { get; set; }

        public string Name { get; set; }

        public string Reference { get; set; }

        public DateTime CreatedAt { get; set; }

        public DateTime? ModifiedAt { get; set; }

        public int QuotationCount { get; set; }

        public int ProjectCount { get; set; }

        public List<SupplierQuotationResult> Quotations { get; set; } = new List<SupplierQuotationResult>();
    }

    public class SupplierDeleteResult
    {
        public bool Found { get; set; }

        public bool Deleted { get; set; }
    }

    public class QuotationMapAlternative
    {
        public int Id { get; set; }

        public int ActivityId { get; set; }

        public string MainPartNo { get; set; }

        public string AlternativePartNo { get; set; }
    }

    public class QuotationMapActivity
    {
        public int Id { get; set; }

        public int ProjectId { get; set; }

        public string DsnNo { get; set; }

        public string PartNo { get; set; }

        public string Description { get; set; }

        public decimal? Quantity { get; set; }

        public int? ActivityGroupId { get; set; }

        public int? ActivityTypeId { get; set; }

        public List<QuotationMapAlternative> Alternatives { get; set; } = new List<QuotationMapAlternative>();
    }

    public class QuotationMapGroup
    {
        public int Id { get; set; }

        public int ProjectId { get; set; }

        public string Name { get; set; }
    }

    public class QuotationListItem
    {
        public int Id { get; set; }

        public int SupplierId { get; set; }

        public string SupplierName { get; set; }

        public string Code { get; set; }

        public string SupplierReference { get; set; }

        public DateTime CreatedAt { get; set; }

        public DateTime? ModifiedAt { get; set; }

        public DateTime? QuotedDate { get; set; }

        public DateTime? ValidUntil { get; set; }

        public string Remarks { get; set; }

        public int? QuotationTypeId { get; set; }

        public int? ActivityLabelId { get; set; }

        public string QuotationType { get; set; }

        public int VersionNumber { get; set; }

        public bool IsLatest { get; set; }

        public int? RootQuotationId { get; set; }

        public int TotalVersions { get; set; }

        public int ItemCount { get; set; }

        public decimal TotalPrice { get; set; }

        public int CurrencyId { get; set; }

        public string CurrencyCode { get; set; }

        public string CurrencySymbol { get; set; }

        public decimal ExchangeRate { get; set; }

        public decimal BaseTotalAmount { get; set; }

        public List<int> ProjectIds { get; set; } = new List<int>();

        public string ProjectLabel { get; set; }
    }

    public class QuotationVersionItem
    {
        public int Id { get; set; }

        public string Code { get; set; }

        public int VersionNumber { get; set; }

        public bool IsLatest { get; set; }

        public DateTime? QuotedDate { get; set; }
    }

    public class QuotationLineResult
    {
        public int Id { get; set; }

        public string DsnNo { get; set; }

        public string PartNo { get; set; }

        public int? PartId { get; set; }

        public bool IsAlternativePart { get; set; }

        public string Description { get; set; }

        public string Condition { get; set; }

        public string SerialNo { get; set; }

        public string TSN { get; set; }

        public string TSO { get; set; }

        public string CSN { get; set; }

        public string CSO { get; set; }

        public string Remarks { get; set; }

        public string ARC { get; set; }

        public string Tags { get; set; }

        public string AdditionalInfo { get; set; }

        public string Location { get; set; }

        public string Unit { get; set; }

        public int? LeadTime { get; set; }

        public int? MinimumQty { get; set; }

        public decimal? UnitPrice { get; set; }

        public int Quantity { get; set; }

        public decimal? TotalPrice { get; set; }

        public int? ActivityId { get; set; }

        public string MappedActivity { get; set; }

        public int? CurrencyId { get; set; }

        public string CurrencyCode { get; set; }

        public string CurrencySymbol { get; set; }

        public decimal ExchangeRate { get; set; }

        public decimal? BaseUnitPrice { get; set; }

        public decimal? BaseTotalPrice { get; set; }

        public int? ActivityTypeId { get; set; }

        public string ActivityType { get; set; }

        public int? ActivityLabelId { get; set; }
    }

    public class QuotationChargeResult
    {
        public int Id { get; set; }

        public string Name { get; set; }

        public string Basis { get; set; }

        public decimal? Amount { get; set; }

        public decimal? Rate { get; set; }

        public decimal BaseAmount { get; set; }

        public int SortOrder { get; set; }
    }

    public class QuotationDetailResult : QuotationListItem
    {
        public List<QuotationLineResult> Items { get; set; } = new List<QuotationLineResult>();

        public List<QuotationChargeResult> Charges { get; set; } = new List<QuotationChargeResult>();
    }

    public class ActivityQuotationLink
    {
        public int ActivityId { get; set; }

        public int SupplierId { get; set; }

        public int ItemId { get; set; }

        public int QuotationId { get; set; }

        public string QuotationRef { get; set; }

        public string SupplierName { get; set; }

        public string SupplierQuotationRef { get; set; }

        public string PartNo { get; set; }

        public string Description { get; set; }

        public string SerialNo { get; set; }

        public string TSN { get; set; }

        public string TSO { get; set; }

        public string CSN { get; set; }

        public string CSO { get; set; }

        public string Remarks { get; set; }

        public string ARC { get; set; }

        public string Tags { get; set; }

        public string AdditionalInfo { get; set; }

        public string Location { get; set; }

        public string Condition { get; set; }

        public string Unit { get; set; }

        public int? LeadTime { get; set; }

        public int? MinimumQty { get; set; }

        public int Quantity { get; set; }

        public DateTime? QuotedDate { get; set; }

        public DateTime? ValidUntil { get; set; }

        public bool AlternativePart { get; set; }

        public decimal? UnitPrice { get; set; }

        public decimal? TotalPrice { get; set; }

        public string CurrencyCode { get; set; }

        public string CurrencySymbol { get; set; }

        public decimal? BaseUnitPrice { get; set; }

        public decimal? BaseTotalPrice { get; set; }

        public bool Lowest { get; set; }

        public int VersionNumber { get; set; }

        public bool IsLatest { get; set; }

        public DateTime RecordedAt { get; set; }
    }

    public class PartPriceHistoryItem
    {
        public int Id { get; set; }

        public int QuotationId { get; set; }

        public string QuotationReference { get; set; }

        public string SupplierName { get; set; }

        public string PartNo { get; set; }

        public string PartDescription { get; set; }

        public string SerialNo { get; set; }

        public string TSN { get; set; }

        public string TSO { get; set; }

        public string CSN { get; set; }

        public string CSO { get; set; }

        public string SupplierQuotationRef { get; set; }

        public string Condition { get; set; }

        public string Unit { get; set; }

        public int? LeadTime { get; set; }

        public string CurrencyCode { get; set; }

        public string CurrencySymbol { get; set; }

        public string ProjectLabel { get; set; }

        public List<int> ProjectIds { get; set; } = new List<int>();

        public bool Alternative { get; set; }

        public decimal UnitPrice { get; set; }

        public int Quantity { get; set; }

        public decimal TotalPrice { get; set; }

        public DateTime? QuotedDate { get; set; }

        public DateTime? ValidUntil { get; set; }

        public DateTime CreatedAt { get; set; }
    }
}
