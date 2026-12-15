using System.Text.Json.Serialization;
using Mahkias.Api.Helpers;

namespace Mahkias.Api.Modules.Projects
{
    public class CreateSupplierRequest
    {
        public string Name { get; set; }

        public string Reference { get; set; }
    }

    public class QuotationItemRequest
    {
        [JsonPropertyName("dsnNo")]
        public string DsnNo { get; set; }

        public string PartNo { get; set; }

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

        [JsonConverter(typeof(WholeQuantityConverter))]
        public int? Quantity { get; set; }

        public decimal? TotalPrice { get; set; }

        public int? ActivityId { get; set; }

        public int? PartId { get; set; }

        public bool LinkPart { get; set; }

        public List<int> ActivityIds { get; set; }

        public int? ActivityGroupId { get; set; }

        public int? CurrencyId { get; set; }

        public int? ActivityTypeId { get; set; }

        public int? ActivityLabelId { get; set; }
    }

    public class QuotationChargeRequest
    {
        public string Name { get; set; }

        public decimal? Amount { get; set; }
    }

    public class CreateQuotationRequest
    {
        public int SupplierId { get; set; }

        public string SupplierReference { get; set; }

        public string DriveFileLink { get; set; }

        public List<int> ProjectIds { get; set; } = new List<int>();

        public int? CurrencyId { get; set; }

        public DateTime? QuotedDate { get; set; }

        public DateTime? ValidUntil { get; set; }

        public string Remarks { get; set; }

        public int? QuotationTypeId { get; set; }

        public int? ActivityLabelId { get; set; }

        public int? SourceQuotationId { get; set; }

        public List<QuotationItemRequest> Items { get; set; } = new List<QuotationItemRequest>();

        public List<QuotationChargeRequest> Charges { get; set; }

        public string DuplicateHandling { get; set; }
    }

    public class QuotationImportForm
    {
        public int SupplierId { get; set; }

        public string SupplierReference { get; set; }

        public int? CurrencyId { get; set; }

        public string QuotedDate { get; set; }

        public string ValidUntil { get; set; }

        public string Remarks { get; set; }

        public int? QuotationTypeId { get; set; }

        public int? ActivityLabelId { get; set; }

        public int? SourceQuotationId { get; set; }

        public string Items { get; set; }

        public string Charges { get; set; }

        public IFormFile File { get; set; }

        public int DocumentId { get; set; }
    }

    public class QuotationExcelUploadForm
    {
        public IFormFile File { get; set; }

        public string DsnNoColumn { get; set; }

        public string PartNoColumn { get; set; }

        public string DescriptionColumn { get; set; }

        public string ConditionColumn { get; set; }

        public string ActivityTypeColumn { get; set; }

        public string UnitColumn { get; set; }

        public string LeadTimeColumn { get; set; }

        public string MinimumQtyColumn { get; set; }

        public string SerialNoColumn { get; set; }

        public string TsnColumn { get; set; }

        public string TsoColumn { get; set; }

        public string CsnColumn { get; set; }

        public string CsoColumn { get; set; }

        public string RemarksColumn { get; set; }

        public string ArcColumn { get; set; }

        public string TagsColumn { get; set; }

        public string AdditionalInfoColumn { get; set; }

        public string LocationColumn { get; set; }

        public string LabelColumn { get; set; }

        public string DefaultLabel { get; set; }

        public string CategoryColumn { get; set; }

        public string DefaultCategory { get; set; }

        public string QuotedDateColumn { get; set; }

        public string ValidUntilColumn { get; set; }

        public string UnitPriceColumn { get; set; }

        public string QuantityColumn { get; set; }

        public string TotalPriceColumn { get; set; }

        public string CurrencyColumn { get; set; }

        public string DefaultDsnNo { get; set; }

        public string DefaultPartNo { get; set; }

        public string DefaultDescription { get; set; }

        public string DefaultCondition { get; set; }

        public string DefaultActivityType { get; set; }

        public string DefaultUnit { get; set; }

        public string DefaultLeadTime { get; set; }

        public string DefaultMinimumQty { get; set; }

        public string DefaultQuotedDate { get; set; }

        public string DefaultValidUntil { get; set; }

        public string DefaultUnitPrice { get; set; }

        public string DefaultQuantity { get; set; }

        public string DefaultTotalPrice { get; set; }

        public int? CurrencyId { get; set; }

        public string SupplierReferenceColumn { get; set; }

        public string DefaultSupplierReference { get; set; }

        public string DuplicateHandling { get; set; }
    }
}
