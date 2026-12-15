using Mahkias.Api.Helpers;
using Mahkias.Api.Security;
using Mahkias.Api.Modules.Projects;
using Mahkias.Api.Services;
using Mahkias.Core.Data;
using Mahkias.Core.Modules.Projects;
using Mahkias.Core.Modules.Projects.Data;
using Mahkias.Core.Modules.Projects.Data.Args;
using Mahkias.Core.Modules.Projects.Data.Result;
using Mahkias.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using System.Text.Json;

namespace Mahkias.Api.Controllers
{
    [ApiController]
    [RequireApiKey]
    public class QuotationController : Controller
    {
        private const long MaxImportFileBytes = 52_428_800;
        private const long MaxImportRequestBytes = 104_857_600;

        private readonly MahkiasDbContext _context;
        private readonly IUow _uow;
        private readonly IGoogleDriveService _drive;
        private readonly ProjectDriveFolders _folders;

        public QuotationController(MahkiasDbContext context, IUow uow, IGoogleDriveService drive, ProjectDriveFolders folders)
        {
            _context = context;
            _uow = uow;
            _drive = drive;
            _folders = folders;
        }

        [HttpGet("/api/quotations")]
        public async Task<IActionResult> List()
        {
            return Ok(await _uow.Quotations.ListAsync());
        }

        [HttpGet("/api/projects/{projectId}/quotations")]
        public async Task<IActionResult> ListForProject(int projectId)
        {
            if (!await ProjectExists(projectId))
            {
                return NotFound();
            }

            return Ok(await _uow.Quotations.GetByProjectAsync(projectId));
        }

        [HttpGet("/api/quotations/next-code")]
        public async Task<IActionResult> NextCode()
        {
            return Ok(new { code = await _uow.Quotations.NextCodeAsync() });
        }

        [HttpGet("/api/quotations/prices")]
        public async Task<IActionResult> PriceHistory([FromQuery] string[] partNo, [FromQuery] string[] alternate)
        {
            var parts = DistinctParts(partNo);
            var alternates = DistinctParts(alternate);
            if (parts.Count == 0 && alternates.Count == 0)
            {
                return BadRequest(new { message = "Part number is required." });
            }

            return Ok(await _uow.Quotations.GetPriceHistoryAsync(parts, alternates));
        }

        [HttpGet("/api/quotations/{id:int}")]
        public async Task<IActionResult> Detail(int id)
        {
            var detail = await _uow.Quotations.GetDetailAsync(id);
            return detail == null ? NotFound() : Ok(detail);
        }

        [HttpGet("/api/quotations/{id:int}/versions")]
        public async Task<IActionResult> Versions(int id)
        {
            var versions = await _uow.Quotations.ListVersionsAsync(id);
            return versions.Count == 0 ? NotFound() : Ok(versions);
        }

        [HttpGet("/api/projects/{projectId}/quotation-links")]
        public async Task<IActionResult> ActivityLinks(int projectId)
        {
            if (!await ProjectExists(projectId))
            {
                return NotFound();
            }

            return Ok(await _uow.Quotations.GetActivityLinksAsync(projectId));
        }

        [HttpPut("/api/quotations/{id:int}")]
        public async Task<IActionResult> Update(int id, [FromBody] CreateQuotationRequest request)
        {
            if (await _uow.Quotations.GetDetailAsync(id) == null)
            {
                return NotFound();
            }

            var prepared = await PrepareAsync(request);
            if (prepared.Error != null)
            {
                return prepared.Error;
            }

            bool updated;
            try
            {
                updated = await _uow.Quotations.UpdateAsync(id, prepared.Args);
            }
            catch (Exception ex) when (ex is InvalidOperationException || ex is SqlException)
            {
                return BadRequest(new { message = ex.Message });
            }
            if (!updated)
            {
                return NotFound();
            }

            var detail = await _uow.Quotations.GetDetailAsync(id);
            await this.WriteAll(_uow, prepared.Args.ProjectIds, "QuotationUpdated", ProjectHistoryText.QuotationUpdated(detail?.Code));
            return Ok(detail);
        }

        [HttpDelete("/api/quotations/{id:int}")]
        public async Task<IActionResult> Delete(int id)
        {
            var detail = await _uow.Quotations.GetDetailAsync(id);
            if (detail == null)
            {
                return NotFound();
            }

            var projectIds = await QuotationProjectIdsAsync(id);
            if (!await _uow.Quotations.DeleteAsync(id))
            {
                return NotFound();
            }

            await this.WriteAll(_uow, projectIds, "QuotationDeleted", ProjectHistoryText.QuotationDeleted(detail.Code));
            return NoContent();
        }

        [HttpPost("/api/quotations")]
        public async Task<IActionResult> Create([FromBody] CreateQuotationRequest request)
        {
            var prepared = await PrepareAsync(request);
            if (prepared.Error != null)
            {
                return prepared.Error;
            }

            int id;
            try
            {
                id = await _uow.Quotations.ImportAsync(prepared.Args, null, HttpContext.RequestAborted);
            }
            catch (Exception ex) when (ex is InvalidOperationException || ex is SqlException)
            {
                return BadRequest(new { message = ex.Message });
            }
            var saved = await _uow.Quotations.GetDetailAsync(id);
            var (historyAction, historySummary) = QuotationCreateHistory(saved?.Code, saved?.VersionNumber ?? 1);
            await this.WriteAll(_uow, prepared.Args.ProjectIds, historyAction, historySummary);
            return Ok(saved);
        }

        [HttpPost("/api/projects/{projectId:int}/quotations/import")]
        [RequestSizeLimit(MaxImportRequestBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = MaxImportRequestBytes)]
        public async Task<IActionResult> Import(int projectId, [FromForm] QuotationImportForm form, CancellationToken cancellationToken)
        {
            if (form == null)
            {
                return BadRequest(new { message = "Quotation details are required." });
            }

            List<QuotationItemRequest> items;
            try
            {
                items = string.IsNullOrWhiteSpace(form.Items)
                    ? new List<QuotationItemRequest>()
                    : JsonSerializer.Deserialize<List<QuotationItemRequest>>(form.Items, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                      ?? new List<QuotationItemRequest>();
            }
            catch (JsonException)
            {
                return BadRequest(new { message = "Quotation items could not be read." });
            }

            var charges = ReadFormCharges(form.Charges);
            if (charges.Error != null)
            {
                return BadRequest(new { message = charges.Error });
            }

            var request = new CreateQuotationRequest
            {
                SupplierId = form.SupplierId,
                SupplierReference = form.SupplierReference,
                CurrencyId = form.CurrencyId,
                ProjectIds = new List<int> { projectId },
                Remarks = TrimOptional(form.Remarks),
                QuotationTypeId = form.QuotationTypeId,
                ActivityLabelId = form.ActivityLabelId,
                SourceQuotationId = form.SourceQuotationId,
                Items = items,
                Charges = charges.Charges,
            };
            var dateError = ApplyFormDates(form, request);
            if (dateError != null)
            {
                return dateError;
            }

            var prepared = await PrepareAsync(request);
            if (prepared.Error != null)
            {
                return prepared.Error;
            }

            MemoryStream buffer = null;
            string uploadName = null;
            string contentType = null;
            string fileType = null;
            var file = form.File;
            if (file != null && file.Length > 0)
            {
                if (file.Length > MaxImportFileBytes)
                {
                    return BadRequest(new { message = "Each document must be 50 MB or smaller." });
                }

                if (!DriveDocumentTypes.TryDescribe(file.FileName, out uploadName, out contentType, out fileType, out var fileError))
                {
                    return BadRequest(new { message = fileError });
                }

                buffer = new MemoryStream();
                await file.CopyToAsync(buffer, cancellationToken);
                buffer.Position = 0;
            }

            try
            {
                var id = await _uow.Quotations.ImportAsync(
                    prepared.Args,
                    buffer == null ? null : (quotationId, token) => UploadQuotationFileAsync(projectId, quotationId, 0, uploadName, contentType, fileType, buffer, token),
                    cancellationToken);
                var saved = (await _uow.Quotations.GetByProjectAsync(projectId)).FirstOrDefault(item => item.Id == id);
                var (historyAction, historySummary) = QuotationCreateHistory(saved?.Code, saved?.VersionNumber ?? 1);
                await this.WriteAll(_uow, prepared.Args.ProjectIds, historyAction, historySummary);
                if (buffer != null)
                {
                    await this.WriteAll(_uow, prepared.Args.ProjectIds, "DocumentUploaded", ProjectHistoryText.DocumentsUploaded(new[] { uploadName }, saved?.Code));
                }
                return Ok(saved);
            }
            catch (Exception ex) when (ex is InvalidOperationException || ex is SqlException)
            {
                return BadRequest(new { message = ex.Message });
            }
            finally
            {
                if (buffer != null)
                {
                    await buffer.DisposeAsync();
                }
            }
        }

        [HttpPost("/api/projects/{projectId:int}/quotations/{quotationId:int}/save")]
        [RequestSizeLimit(MaxImportRequestBytes)]
        [RequestFormLimits(MultipartBodyLengthLimit = MaxImportRequestBytes)]
        public async Task<IActionResult> Save(int projectId, int quotationId, [FromForm] QuotationImportForm form, CancellationToken cancellationToken)
        {
            if (form == null)
            {
                return BadRequest(new { message = "Quotation details are required." });
            }

            if (form.File == null || form.File.Length == 0)
            {
                return BadRequest(new { message = "Choose a document to upload." });
            }

            List<QuotationItemRequest> items;
            try
            {
                items = string.IsNullOrWhiteSpace(form.Items)
                    ? new List<QuotationItemRequest>()
                    : JsonSerializer.Deserialize<List<QuotationItemRequest>>(form.Items, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                      ?? new List<QuotationItemRequest>();
            }
            catch (JsonException)
            {
                return BadRequest(new { message = "Quotation items could not be read." });
            }

            var charges = ReadFormCharges(form.Charges);
            if (charges.Error != null)
            {
                return BadRequest(new { message = charges.Error });
            }

            var request = new CreateQuotationRequest
            {
                SupplierId = form.SupplierId,
                SupplierReference = form.SupplierReference,
                CurrencyId = form.CurrencyId,
                ProjectIds = new List<int> { projectId },
                Remarks = TrimOptional(form.Remarks),
                QuotationTypeId = form.QuotationTypeId,
                ActivityLabelId = form.ActivityLabelId,
                SourceQuotationId = form.SourceQuotationId,
                Items = items,
                Charges = charges.Charges,
            };
            var dateError = ApplyFormDates(form, request);
            if (dateError != null)
            {
                return dateError;
            }

            var prepared = await PrepareAsync(request);
            if (prepared.Error != null)
            {
                return prepared.Error;
            }

            if (form.File.Length > MaxImportFileBytes)
            {
                return BadRequest(new { message = "Each document must be 50 MB or smaller." });
            }

            if (!DriveDocumentTypes.TryDescribe(form.File.FileName, out var uploadName, out var contentType, out var fileType, out var fileError))
            {
                return BadRequest(new { message = fileError });
            }

            var buffer = new MemoryStream();
            await form.File.CopyToAsync(buffer, cancellationToken);
            buffer.Position = 0;
            try
            {
                await _uow.Quotations.SaveExistingAsync(
                    quotationId,
                    prepared.Args,
                    (id, token) => UploadQuotationFileAsync(projectId, id, form.DocumentId, uploadName, contentType, fileType, buffer, token),
                    cancellationToken);
                var saved = await _uow.Quotations.GetDetailAsync(quotationId);
                if (saved == null)
                {
                    return NotFound();
                }

                await this.WriteAll(_uow, prepared.Args.ProjectIds, "QuotationUpdated", ProjectHistoryText.QuotationUpdated(saved.Code));
                var documentAction = form.DocumentId > 0 ? "DocumentUpdated" : "DocumentUploaded";
                var documentSummary = form.DocumentId > 0
                    ? ProjectHistoryText.DocumentReplaced(null, uploadName, saved.Code)
                    : ProjectHistoryText.DocumentsUploaded(new[] { uploadName }, saved.Code);
                await this.WriteAll(_uow, prepared.Args.ProjectIds, documentAction, documentSummary);
                return Ok(saved);
            }
            catch (Exception ex) when (ex is InvalidOperationException || ex is SqlException)
            {
                return BadRequest(new { message = ex.Message });
            }
            finally
            {
                await buffer.DisposeAsync();
            }
        }

        private async Task<CreateQuotationDocumentArgs> UploadQuotationFileAsync(int projectId, int quotationId, int documentId, string uploadName, string contentType, string fileType, MemoryStream buffer, CancellationToken cancellationToken)
        {
            var folderId = await _folders.EnsureQuotationsFolderAsync(projectId, cancellationToken);
            if (string.IsNullOrWhiteSpace(folderId))
            {
                throw new InvalidOperationException("The quotation folder could not be prepared.");
            }

            buffer.Position = 0;
            var uploaded = await _drive.UploadAsync(folderId, uploadName, contentType, buffer, cancellationToken);
            if (documentId > 0)
            {
                return new UpdateQuotationDocumentArgs
                {
                    ProjectId = projectId,
                    QuotationId = quotationId,
                    DocumentId = documentId,
                    FileName = string.IsNullOrWhiteSpace(uploaded.FileName) ? uploadName : uploaded.FileName,
                    FileType = fileType,
                    GoogleDriveFileId = uploaded.FileId,
                    WebViewLink = uploaded.WebViewLink ?? string.Empty,
                    FileSize = buffer.Length,
                };
            }

            return new CreateQuotationDocumentArgs
            {
                ProjectId = projectId,
                QuotationId = quotationId,
                FileName = string.IsNullOrWhiteSpace(uploaded.FileName) ? uploadName : uploaded.FileName,
                FileType = fileType,
                GoogleDriveFileId = uploaded.FileId,
                WebViewLink = uploaded.WebViewLink ?? string.Empty,
                FileSize = buffer.Length,
            };
        }

        [HttpPost("/api/projects/{projectId}/quotations/excel/mapping")]
        public Task<IActionResult> ExcelMapping(int projectId, IFormFile file) => ReadExcelMapping(projectId, file);

        [HttpPost("/api/quotations/excel/mapping")]
        public Task<IActionResult> ExcelMappingStandalone(IFormFile file) => ReadExcelMapping(null, file);

        private async Task<IActionResult> ReadExcelMapping(int? projectId, IFormFile file)
        {
            if (projectId.HasValue && !await ProjectExists(projectId.Value))
            {
                return NotFound();
            }

            if (file == null || file.Length == 0)
            {
                return BadRequest(new { message = "Choose an Excel or CSV file." });
            }

            using var stream = file.OpenReadStream();
            var sheet = ActivityExcelReader.Read(stream, file.FileName);
            return Ok(new
            {
                columns = sheet.Columns.Select(column => new { column.Letter, column.Header }),
                rowCount = sheet.Rows.Count,
                suggested = new
                {
                    dsnNo = Suggest(sheet.Columns, "dsnno", "dsn", "dsnnumber"),
                    partNo = Suggest(sheet.Columns, "partno", "partnumber", "part"),
                    description = Suggest(sheet.Columns, "description", "desc"),
                    condition = Suggest(sheet.Columns, "condition", "itemcondition", "cond"),
                    activityType = Suggest(sheet.Columns, "activitytype", "type", "acttype"),
                    unit = Suggest(sheet.Columns, "uom", "unitofmeasure", "unitcode", "unit"),
                    leadTime = Suggest(sheet.Columns, "leadtime", "lead", "deliveryleadtime"),
                    minimumQty = Suggest(sheet.Columns, "minimumqty", "moq", "minqty", "minimumorderqty", "minimumquantity"),
                    serialNo = Suggest(sheet.Columns, "serialno", "serialnumber", "serial", "sn"),
                    tsn = Suggest(sheet.Columns, "tsn", "timesincenew"),
                    tso = Suggest(sheet.Columns, "tso", "timesinceoverhaul"),
                    csn = Suggest(sheet.Columns, "csn", "cyclessincenew"),
                    cso = Suggest(sheet.Columns, "cso", "cyclessinceoverhaul"),
                    remarks = Suggest(sheet.Columns, "remarks", "remark", "itemremarks", "lineremarks"),
                    arc = Suggest(sheet.Columns, "arc"),
                    tags = Suggest(sheet.Columns, "tags", "tag", "tagtype"),
                    additionalInfo = Suggest(sheet.Columns, "additionalinfo", "additionalinformation"),
                    location = Suggest(sheet.Columns, "location", "itemlocation", "linelocation"),
                    label = Suggest(sheet.Columns, "activitylabel", "label"),
                    quotedDate = Suggest(sheet.Columns, "quoteddate", "quotedate", "quotationdate", "quotedon"),
                    validUntil = Suggest(sheet.Columns, "validuntil", "validto", "expirydate", "expiry", "validthru"),
                    unitPrice = Suggest(sheet.Columns, "unitprice", "price", "unitcost"),
                    quantity = Suggest(sheet.Columns, "quantity", "qty"),
                    totalPrice = Suggest(sheet.Columns, "totalprice", "total", "linetotal"),
                    currency = Suggest(sheet.Columns, "currency", "currencycode", "ccy"),
                    supplierReference = Suggest(sheet.Columns, "supplierquotationref", "supplierquoteref", "supplierreference", "quotationref", "quotationreference", "quoteref"),
                }
            });
        }

        [HttpPost("/api/projects/{projectId}/quotations/excel/validate")]
        public Task<IActionResult> ExcelValidate(int projectId, [FromForm] QuotationExcelUploadForm form) => ValidateExcel(projectId, form);

        [HttpPost("/api/quotations/excel/validate")]
        public Task<IActionResult> ExcelValidateStandalone([FromForm] QuotationExcelUploadForm form) => ValidateExcel(null, form);

        private async Task<IActionResult> ValidateExcel(int? projectId, [FromForm] QuotationExcelUploadForm form)
        {
            if (projectId.HasValue && !await ProjectExists(projectId.Value))
            {
                return NotFound();
            }

            if (form?.File == null || form.File.Length == 0)
            {
                return BadRequest(new { message = "Choose an Excel or CSV file." });
            }

            var missingFields = new List<string>();
            if (projectId.HasValue && string.IsNullOrWhiteSpace(form.DsnNoColumn) && string.IsNullOrWhiteSpace(form.DefaultDsnNo))
            {
                missingFields.Add("DSN No");
            }

            if (string.IsNullOrWhiteSpace(form.PartNoColumn) && string.IsNullOrWhiteSpace(form.DefaultPartNo))
            {
                missingFields.Add("Part No");
            }

            if (missingFields.Count > 0)
            {
                return BadRequest(new { message = "Please select a Column Index or enter a Default Value for this required field.", fields = missingFields });
            }

            ActivitySheet sheet;
            using (var stream = form.File.OpenReadStream())
            {
                sheet = ActivityExcelReader.Read(stream, form.File.FileName);
            }

            var plan = QuotationExcelPlanner.Plan(sheet, form);
            var activities = projectId.HasValue
                ? await _uow.Quotations.GetActivitiesForMappingAsync(new[] { projectId.Value })
                : Array.Empty<QuotationMapActivity>();
            var currencies = await _uow.Currencies.ListActiveAsync();
            var units = await _uow.Lookups.ListUnitsAsync();
            var conditions = await _uow.Lookups.ListConditionsAsync();
            var activityTypes = await _context.ActivityTypes.AsNoTracking().ToListAsync();
            var errors = plan.Errors.ToList();
            var items = new List<object>();
            var choices = new List<object>();
            DateTime? quotedDate = null;
            DateTime? validUntil = null;
            if (errors.Count == 0)
            {
                foreach (var row in plan.Rows)
                {
                    if (!SameDate(ref quotedDate, row.QuotedDate))
                    {
                        errors.Add(new ActivityImportIssue { Row = row.Row, Field = "Quoted Date", Message = "Quoted date does not match the other rows." });
                    }

                    if (!SameDate(ref validUntil, row.ValidUntil))
                    {
                        errors.Add(new ActivityImportIssue { Row = row.Row, Field = "Valid Until", Message = "Valid until does not match the other rows." });
                    }

                    var quantity = row.Quantity < 1 ? 1 : row.Quantity;
                    TryPrice(row.UnitPrice, row.TotalPrice, EffectiveQuantity(row.MinimumQty, quantity), out var unit, out var total);
                    var match = QuotationAllocator.Direct(row.DsnNo, row.PartNo, activities);
                    var activityTypeId = MatchActivityType(row.ActivityType, activityTypes);
                    if (!string.IsNullOrWhiteSpace(row.ActivityType) && activityTypeId == null)
                    {
                        errors.Add(new ActivityImportIssue { Row = row.Row, Field = "Activity Type", Message = "'" + row.ActivityType.Trim() + "' is not a valid activity type." });
                    }
                    else if (activityTypeId == null && match?.ActivityTypeId is int linkedTypeId)
                    {
                        activityTypeId = linkedTypeId;
                    }
                    items.Add(new
                    {
                        row = row.Row,
                        dsnNo = row.DsnNo,
                        partNo = row.PartNo,
                        description = row.Description,
                        condition = LookupText.Canonical(row.Condition, null, conditions),
                        activityTypeId,
                        unit = LookupText.Canonical(row.UnitName, null, units),
                        leadTime = row.LeadTime,
                        minimumQty = row.MinimumQty,
                        serialNo = row.SerialNo,
                        tsn = row.Tsn,
                        tso = row.Tso,
                        csn = row.Csn,
                        cso = row.Cso,
                        remarks = row.Remarks,
                        arc = row.ARC,
                        tags = row.Tags,
                        additionalInfo = row.AdditionalInfo,
                        location = row.Location,
                        label = row.Label,
                        unitPrice = unit,
                        quantity,
                        totalPrice = total,
                        currencyId = ResolveImportedCurrency(row.CurrencyCode, form.CurrencyId, currencies),
                        currencyExplicit = IsKnownCurrency(row.CurrencyCode, currencies),
                        priceWarning = row.PriceWarning,
                        unitExplicit = row.UnitExplicit,
                        totalExplicit = row.TotalExplicit,
                        activityId = match?.Id,
                        activityGroupId = (int?)null,
                        allocations = Array.Empty<object>(),
                    });
                }
            }

            if (errors.Count == 0 && quotedDate.HasValue && validUntil.HasValue && validUntil.Value.Date < quotedDate.Value.Date)
            {
                errors.Add(new ActivityImportIssue { Row = 0, Field = "Valid Until", Message = "Valid until cannot be earlier than the quoted date." });
            }

            return Ok(new
            {
                valid = errors.Count == 0,
                ready = errors.Count == 0 && choices.Count == 0 ? items.Count : 0,
                rowCount = sheet.Rows.Count,
                errorCount = errors.Count,
                errors,
                items = errors.Count == 0 ? items : new List<object>(),
                choices = errors.Count == 0 ? choices : new List<object>(),
                quotedDate = errors.Count == 0 ? quotedDate : null,
                validUntil = errors.Count == 0 ? validUntil : null,
            });
        }

        private async Task<(IActionResult Error, CreateQuotationArgs Args)> PrepareAsync(CreateQuotationRequest request)
        {
            if (request == null)
            {
                return (BadRequest(new { message = "Quotation details are required." }), null);
            }

            if (request.SupplierId <= 0)
            {
                return (BadRequest(new { message = "Supplier is required." }), null);
            }

            if (request.QuotedDate.HasValue && request.ValidUntil.HasValue && request.ValidUntil.Value.Date < request.QuotedDate.Value.Date)
            {
                return (BadRequest(new { message = "Valid until cannot be earlier than the quoted date." }), null);
            }

            var projectIds = (request.ProjectIds ?? new List<int>()).Where(id => id > 0).Distinct().ToList();
            if (projectIds.Count > 0)
            {
                var existingProjects = await _context.Projects.AsNoTracking().Where(project => projectIds.Contains(project.Id)).Select(project => project.Id).ToListAsync();
                if (existingProjects.Count != projectIds.Count)
                {
                    return (BadRequest(new { message = "One of the selected projects could not be found." }), null);
                }
            }

            var filled = (request.Items ?? new List<QuotationItemRequest>())
                .Select((item, index) => new { item, row = index + 1 })
                .Where(entry => !IsBlank(entry.item))
                .ToList();
            if (filled.Count == 0)
            {
                return (BadRequest(new { message = "Enter at least one quotation item." }), null);
            }

            var activities = await _uow.Quotations.GetActivitiesForMappingAsync(projectIds);
            var groups = await GroupsForAsync(projectIds);
            var currencies = await _uow.Currencies.ListActiveAsync();
            var activityTypeIds = (await _context.ActivityTypes.AsNoTracking().Select(type => type.Id).ToListAsync()).ToHashSet();
            if (request.QuotationTypeId is > 0 && !activityTypeIds.Contains(request.QuotationTypeId.Value))
            {
                return (BadRequest(new { message = "Quotation type is not a valid activity type." }), null);
            }

            if (request.SourceQuotationId is > 0)
            {
                var source = await _uow.Quotations.GetDetailAsync(request.SourceQuotationId.Value);
                if (source == null)
                {
                    return (BadRequest(new { message = "The quotation to revise could not be found." }), null);
                }

                if (!source.IsLatest)
                {
                    return (BadRequest(new { message = "Only the latest quotation version can be revised." }), null);
                }
            }
            var headerCurrencyId = ResolveCurrencyId(request.CurrencyId, null, currencies);
            var handling = QuotationItemMapper.NormalizeHandling(request.DuplicateHandling);
            var errors = new List<ActivityImportIssue>();
            var writes = new List<QuotationItemWrite>();
            foreach (var entry in filled)
            {
                if (projectIds.Count > 0 && string.IsNullOrWhiteSpace(entry.item.DsnNo))
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "DSN No", Message = "DSN number is required." });
                }

                if (string.IsNullOrWhiteSpace(entry.item.PartNo))
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Part No", Message = "Part number is required." });
                }
                else if (entry.item.PartNo.Trim().Length > 100)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Part No", Message = "Part number must be 100 characters or fewer." });
                }

                if (!string.IsNullOrWhiteSpace(entry.item.DsnNo) && entry.item.DsnNo.Trim().Length > 100)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "DSN No", Message = "DSN number must be 100 characters or fewer." });
                }

                if (!string.IsNullOrWhiteSpace(entry.item.Condition) && entry.item.Condition.Trim().Length > 100)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Condition", Message = "Condition must be 100 characters or fewer." });
                }

                foreach (var field in new (string Name, string Value)[]
                {
                    ("SerialNo", entry.item.SerialNo),
                    ("TSN", entry.item.TSN),
                    ("TSO", entry.item.TSO),
                    ("CSN", entry.item.CSN),
                    ("CSO", entry.item.CSO),
                })
                {
                    if (!string.IsNullOrWhiteSpace(field.Value) && field.Value.Trim().Length > 100)
                    {
                        errors.Add(new ActivityImportIssue { Row = entry.row, Field = field.Name, Message = field.Name + " must be 100 characters or fewer." });
                    }
                }

                if (!string.IsNullOrWhiteSpace(entry.item.Unit) && entry.item.Unit.Trim().Length > 100)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Unit", Message = "Unit must be 100 characters or fewer." });
                }

                if (!string.IsNullOrWhiteSpace(entry.item.Location) && entry.item.Location.Trim().Length > 1028)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Location", Message = "Location must be 1028 characters or fewer." });
                }

                if (entry.item.LeadTime is < 0)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Lead Time", Message = LeadTimeDays.Message });
                }

                if (entry.item.MinimumQty is < 1)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "MOQ", Message = "Minimum quantity must be a positive number." });
                }

                if (entry.item.ActivityTypeId is > 0 && !activityTypeIds.Contains(entry.item.ActivityTypeId.Value))
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Activity Type", Message = "Activity type is not valid." });
                }

                if ((projectIds.Count > 0 && string.IsNullOrWhiteSpace(entry.item.DsnNo))
                    || (!string.IsNullOrWhiteSpace(entry.item.DsnNo) && entry.item.DsnNo.Trim().Length > 100)
                    || string.IsNullOrWhiteSpace(entry.item.PartNo)
                    || entry.item.PartNo.Trim().Length > 100
                    || (!string.IsNullOrWhiteSpace(entry.item.Condition) && entry.item.Condition.Trim().Length > 100)
                    || (!string.IsNullOrWhiteSpace(entry.item.Unit) && entry.item.Unit.Trim().Length > 100)
                    || (!string.IsNullOrWhiteSpace(entry.item.Location) && entry.item.Location.Trim().Length > 1028)
                    || entry.item.LeadTime is < 0
                    || entry.item.MinimumQty is < 1
                    || (entry.item.ActivityTypeId is > 0 && !activityTypeIds.Contains(entry.item.ActivityTypeId.Value)))
                {
                    continue;
                }

                var quantity = entry.item.Quantity ?? 1;
                if (quantity < 1)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Qty", Message = "Quantity must be a whole number of at least 1." });
                    continue;
                }

                if (!TryPrice(entry.item.UnitPrice, entry.item.TotalPrice, EffectiveQuantity(entry.item.MinimumQty, quantity), out var unit, out var total))
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Unit Price", Message = "Price must be a valid number." });
                    continue;
                }

                var mapError = AppendWrites(writes, entry.item, activities, groups, quantity, unit, total, ResolveCurrencyId(entry.item.CurrencyId, headerCurrencyId, currencies));
                if (mapError != null)
                {
                    errors.Add(new ActivityImportIssue { Row = entry.row, Field = "Part No", Message = mapError });
                }
            }

            if (errors.Count == 0 && handling == "merge")
            {
                writes = MergeWrites(writes);
            }

            if (errors.Count > 0)
            {
                return (BadRequest(new
                {
                    message = "Some quotation items need attention before they can be saved.",
                    errors,
                }), null);
            }

            if (writes.Count == 0)
            {
                return (BadRequest(new { message = "Enter at least one quotation item." }), null);
            }

            var charges = NormalizeCharges(request.Charges);
            if (charges.Error != null)
            {
                return (BadRequest(new { message = charges.Error }), null);
            }

            int? currencyId = headerCurrencyId;

            return (null, new CreateQuotationArgs
            {
                SupplierId = request.SupplierId,
                SupplierReference = TrimTo(request.SupplierReference, 100),
                DriveFileLink = request.DriveFileLink?.Trim(),
                CurrencyId = currencyId,
                QuotedDate = request.QuotedDate?.Date,
                ValidUntil = request.ValidUntil?.Date,
                Remarks = TrimOptional(request.Remarks),
                QuotationTypeId = request.QuotationTypeId is > 0 ? request.QuotationTypeId : null,
                ActivityLabelId = request.ActivityLabelId is > 0 ? request.ActivityLabelId : null,
                SourceQuotationId = request.SourceQuotationId is > 0 ? request.SourceQuotationId : null,
                ProjectIds = projectIds,
                Items = writes,
                Charges = charges.Charges,
            });
        }

        private static (string Error, List<QuotationChargeRequest> Charges) ReadFormCharges(string json)
        {
            if (json == null)
            {
                return (null, null);
            }

            if (string.IsNullOrWhiteSpace(json))
            {
                return (null, new List<QuotationChargeRequest>());
            }

            try
            {
                var charges = JsonSerializer.Deserialize<List<QuotationChargeRequest>>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                    ?? new List<QuotationChargeRequest>();
                return (null, charges);
            }
            catch (JsonException)
            {
                return ("Additional charges could not be read.", null);
            }
        }

        private static (string Error, List<QuotationChargeWrite> Charges) NormalizeCharges(IEnumerable<QuotationChargeRequest> charges)
        {
            if (charges == null)
            {
                return (null, null);
            }

            var writes = new List<QuotationChargeWrite>();
            var sort = 0;
            foreach (var charge in charges)
            {
                var name = charge?.Name?.Trim() ?? string.Empty;
                var hasAmount = charge?.Amount != null;
                if (name.Length == 0 && !hasAmount)
                {
                    continue;
                }

                if (name.Length == 0)
                {
                    return ("Each additional charge needs a name.", null);
                }

                if (name.Length > 200)
                {
                    return ("Additional charge names must be 200 characters or fewer.", null);
                }

                if (!hasAmount || charge.Amount < 0)
                {
                    return ("Each additional charge needs an amount of zero or more.", null);
                }

                writes.Add(new QuotationChargeWrite
                {
                    Name = name,
                    Amount = decimal.Round(charge.Amount.Value, 2, MidpointRounding.AwayFromZero),
                    SortOrder = sort++,
                });
            }

            return (null, writes);
        }

        private async Task<IReadOnlyList<QuotationMapGroup>> GroupsForAsync(IReadOnlyList<int> projectIds)
        {
            var groups = new List<QuotationMapGroup>();
            foreach (var projectId in projectIds.Distinct())
            {
                foreach (var group in await _uow.ActivityGroups.ListAsync(projectId))
                {
                    groups.Add(new QuotationMapGroup
                    {
                        Id = group.Id,
                        ProjectId = group.ProjectId,
                        Name = group.Name,
                    });
                }
            }

            return groups;
        }

        private static string AppendWrites(
            List<QuotationItemWrite> writes,
            QuotationItemRequest item,
            IReadOnlyList<QuotationMapActivity> activities,
            IReadOnlyList<QuotationMapGroup> groups,
            int quantity,
            decimal? unit,
            decimal? total,
            int? currencyId)
        {
            QuotationMapActivity match = null;
            var mappedByClient = item.ActivityId is > 0;
            if (mappedByClient)
            {
                match = activities.FirstOrDefault(activity => activity.Id == item.ActivityId.Value);
                if (match == null)
                {
                    return "The selected activity is not on this project.";
                }
            }
            else
            {
                match = QuotationAllocator.Direct(item.DsnNo, item.PartNo, activities);
            }

            var linkPart = CatalogLink(item.LinkPart, activities.Count > 0 && mappedByClient);
            if (match == null)
            {
                writes.Add(WriteItem(item, null, null, false, null, item.DsnNo, quantity, unit, total, currencyId, linkPart));
                return null;
            }

            var slice = QuotationAllocator.Allocate(quantity, new[] { match }, item.PartNo)[0];
            writes.Add(WriteItem(item, slice.ActivityId, null, slice.IsAlternativePart, slice.AlternativePartId, item.DsnNo, quantity, unit, total, currencyId, linkPart));
            return null;
        }

        private static bool CatalogLink(bool requested, bool mappedProjectActivity)
        {
            return mappedProjectActivity ? false : requested;
        }

        private static QuotationItemWrite WriteItem(
            QuotationItemRequest item,
            int? activityId,
            int? activityGroupId,
            bool isAlternativePart,
            int? alternativePartId,
            string dsnNo,
            int quantity,
            decimal? unit,
            decimal? total,
            int? currencyId,
            bool linkPart)
        {
            return new QuotationItemWrite
            {
                ActivityId = activityId,
                ActivityGroupId = activityGroupId,
                IsAlternativePart = isAlternativePart,
                AlternativePartId = alternativePartId,
                DsnNo = string.IsNullOrWhiteSpace(dsnNo) ? item.DsnNo?.Trim() : dsnNo.Trim(),
                PartNo = item.PartNo.Trim(),
                PartDescription = item.Description?.Trim(),
                Condition = TrimOptional(item.Condition),
                SerialNo = TrimOptional(item.SerialNo),
                TSN = TrimOptional(item.TSN),
                TSO = TrimOptional(item.TSO),
                CSN = TrimOptional(item.CSN),
                CSO = TrimOptional(item.CSO),
                Remarks = TrimOptional(item.Remarks),
                ARC = TrimOptional(item.ARC),
                Tags = TagJson.Normalize(item.Tags),
                AdditionalInfo = TrimOptional(item.AdditionalInfo),
                Location = TrimOptional(item.Location),
                Unit = TrimOptional(item.Unit),
                LeadTime = item.LeadTime is < 0 ? null : item.LeadTime,
                MinimumQty = item.MinimumQty is > 0 ? item.MinimumQty : null,
                ActivityTypeId = item.ActivityTypeId is > 0 ? item.ActivityTypeId : null,
                UnitPrice = unit,
                Quantity = quantity,
                TotalPrice = total,
                CurrencyId = currencyId,
                PartId = item.PartId is > 0 ? item.PartId : null,
                LinkPart = linkPart,
            };
        }

        private static int? MatchActivityType(string raw, IReadOnlyList<ActivityType> types)
        {
            if (string.IsNullOrWhiteSpace(raw) || types == null || types.Count == 0)
            {
                return null;
            }

            var text = LookupText.Fold(raw);
            if (int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id))
            {
                var byId = types.FirstOrDefault(type => type.Id == id);
                if (byId != null)
                {
                    return byId.Id;
                }
            }

            return types.FirstOrDefault(type => LookupText.Equals(type.Name, text) || LookupText.Equals(type.Slug, text))?.Id;
        }

        private static List<QuotationMapLink> ResolveLinks(
            QuotationItemRequest item,
            IReadOnlyList<QuotationMapActivity> activities,
            IReadOnlyList<QuotationMapGroup> groups,
            string handling,
            out string error)
        {
            error = null;
            if (item.ActivityId.HasValue || item.ActivityGroupId.HasValue)
            {
                if (item.ActivityId.HasValue && activities.All(activity => activity.Id != item.ActivityId.Value))
                {
                    error = "The selected activity is not on this project.";
                    return new List<QuotationMapLink>();
                }

                if (item.ActivityGroupId.HasValue && groups.All(group => group.Id != item.ActivityGroupId.Value))
                {
                    error = "The selected group is not on this project.";
                    return new List<QuotationMapLink>();
                }

                var activity = item.ActivityId.HasValue ? activities.First(match => match.Id == item.ActivityId.Value) : null;
                var alternative = activity?.Alternatives.FirstOrDefault(match => string.Equals(match.AlternativePartNo?.Trim(), item.PartNo?.Trim(), StringComparison.OrdinalIgnoreCase));
                return new List<QuotationMapLink>
                {
                    new QuotationMapLink
                    {
                        ActivityId = item.ActivityId,
                        ActivityGroupId = item.ActivityGroupId,
                        IsAlternativePart = alternative != null,
                        AlternativePartId = alternative?.Id,
                    },
                };
            }

            var outcome = QuotationItemMapper.Map(item.DsnNo, item.PartNo, activities, groups, handling);
            if (outcome.Status == QuotationMapStatus.Ambiguous)
            {
                error = outcome.Message;
                return new List<QuotationMapLink>();
            }

            return outcome.Links;
        }

        private static List<QuotationItemWrite> MergeWrites(List<QuotationItemWrite> writes)
        {
            return writes
                .GroupBy(item => (item.ActivityId, item.ActivityGroupId, (item.PartNo ?? string.Empty).Trim().ToUpperInvariant()))
                .Select(group =>
                {
                    var first = group.First();
                    var quantity = group.Sum(item => item.Quantity);
                    decimal? total = group.All(item => item.TotalPrice == null && item.UnitPrice == null)
                        ? null
                        : group.Sum(item => item.TotalPrice ?? (item.UnitPrice.HasValue ? decimal.Round(item.UnitPrice.Value * EffectiveQuantity(item.MinimumQty, item.Quantity), 4, MidpointRounding.AwayFromZero) : 0));
                    decimal? unit = total.HasValue && quantity > 0
                        ? decimal.Round(total.Value / quantity, 4, MidpointRounding.AwayFromZero)
                        : null;
                    return new QuotationItemWrite
                    {
                        ActivityId = first.ActivityId,
                        ActivityGroupId = first.ActivityGroupId,
                        IsAlternativePart = first.IsAlternativePart,
                        AlternativePartId = first.AlternativePartId,
                        DsnNo = first.DsnNo,
                        PartNo = first.PartNo,
                        PartDescription = first.PartDescription,
                        Condition = first.Condition,
                        SerialNo = first.SerialNo,
                        TSN = first.TSN,
                        TSO = first.TSO,
                        CSN = first.CSN,
                        CSO = first.CSO,
                        Remarks = first.Remarks,
                        ARC = first.ARC,
                        Tags = first.Tags,
                        AdditionalInfo = first.AdditionalInfo,
                        Location = first.Location,
                        Unit = first.Unit,
                        LeadTime = first.LeadTime,
                        MinimumQty = first.MinimumQty,
                        ActivityTypeId = first.ActivityTypeId,
                        UnitPrice = unit,
                        Quantity = quantity,
                        TotalPrice = total,
                        CurrencyId = first.CurrencyId,
                        PartId = first.PartId,
                        LinkPart = first.LinkPart,
                    };
                })
                .ToList();
        }

        private static (string Action, string Summary) QuotationCreateHistory(string code, int versionNumber)
        {
            var version = versionNumber > 1 ? versionNumber : 1;
            return version > 1
                ? ("QuotationVersionCreated", ProjectHistoryText.QuotationVersionCreated(code, version))
                : ("QuotationCreated", ProjectHistoryText.QuotationCreated(code, version));
        }

        private async Task<bool> ProjectExists(int projectId)
        {
            return await _context.Projects.AsNoTracking().AnyAsync(project => project.Id == projectId);
        }

        private Task<List<int>> QuotationProjectIdsAsync(int quotationId)
        {
            return _context.Database
                .SqlQuery<int>($"SELECT QP.ProjectId AS Value FROM projects.QuotationProjects AS QP WHERE QP.QuotationId = {quotationId}")
                .ToListAsync();
        }

        private static bool SameDate(ref DateTime? current, DateTime? next)
        {
            if (!next.HasValue)
            {
                return true;
            }

            if (!current.HasValue)
            {
                current = next.Value.Date;
                return true;
            }

            return current.Value.Date == next.Value.Date;
        }

        private IActionResult ApplyFormDates(QuotationImportForm form, CreateQuotationRequest request)
        {
            if (!TryFormDate(form?.QuotedDate, out var quotedDate, out var quotedError))
            {
                return BadRequest(new { message = "Quoted date " + quotedError });
            }

            if (!TryFormDate(form?.ValidUntil, out var validUntil, out var validError))
            {
                return BadRequest(new { message = "Valid until " + validError });
            }

            request.QuotedDate = quotedDate;
            request.ValidUntil = validUntil;
            return null;
        }

        private static bool TryFormDate(string value, out DateTime? date, out string error)
        {
            date = null;
            error = null;
            if (string.IsNullOrWhiteSpace(value))
            {
                return true;
            }

            if (DateTime.TryParse(value.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AllowWhiteSpaces, out var parsed)
                || DateTime.TryParse(value.Trim(), CultureInfo.CurrentCulture, DateTimeStyles.AllowWhiteSpaces, out parsed))
            {
                date = parsed.Date;
                return true;
            }

            error = "'" + value.Trim() + "' is not a valid date.";
            return false;
        }

        private static string TrimOptional(string value)
        {
            var text = value?.Trim();
            return string.IsNullOrEmpty(text) ? null : text;
        }

        private static bool IsBlank(QuotationItemRequest item)
        {
            if (item == null)
            {
                return true;
            }

            return !item.UnitPrice.HasValue && !item.TotalPrice.HasValue;
        }

        private static int? ResolveCurrencyId(int? preferred, int? fallback, IReadOnlyList<CurrencyResult> currencies)
        {
            if (preferred is > 0 && currencies.Any(currency => currency.Id == preferred.Value))
            {
                return preferred;
            }

            if (fallback is > 0 && currencies.Any(currency => currency.Id == fallback.Value))
            {
                return fallback;
            }

            return currencies.FirstOrDefault(currency => currency.IsDefault)?.Id
                ?? currencies.FirstOrDefault(currency => string.Equals(currency.Code, "USD", StringComparison.OrdinalIgnoreCase))?.Id;
        }

        private static int? ResolveImportedCurrency(string code, int? headerCurrencyId, IReadOnlyList<CurrencyResult> currencies)
        {
            var matched = MatchCurrency(code, currencies);
            return matched?.Id ?? ResolveCurrencyId(headerCurrencyId, null, currencies);
        }

        private static bool IsKnownCurrency(string code, IReadOnlyList<CurrencyResult> currencies)
        {
            return MatchCurrency(code, currencies) != null;
        }

        private static CurrencyResult MatchCurrency(string code, IReadOnlyList<CurrencyResult> currencies)
        {
            if (string.IsNullOrWhiteSpace(code))
            {
                return null;
            }

            return LookupText.MatchCurrency(code, currencies);
        }

        private static int EffectiveQuantity(int? minimumQty, int quantity)
        {
            return QuotationPricing.EffectiveQuantity(minimumQty, quantity);
        }

        private static bool TryPrice(decimal? unitPrice, decimal? totalPrice, int quantity, out decimal? unit, out decimal? total)
        {
            unit = null;
            total = null;
            if (!unitPrice.HasValue && !totalPrice.HasValue)
            {
                return true;
            }

            if (unitPrice.HasValue && unitPrice.Value < 0)
            {
                return false;
            }

            if (totalPrice.HasValue && totalPrice.Value < 0)
            {
                return false;
            }

            if (unitPrice.HasValue && totalPrice.HasValue)
            {
                unit = decimal.Round(unitPrice.Value, 4, MidpointRounding.AwayFromZero);
                total = decimal.Round(totalPrice.Value, 4, MidpointRounding.AwayFromZero);
                return true;
            }

            if (unitPrice.HasValue)
            {
                unit = decimal.Round(unitPrice.Value, 4, MidpointRounding.AwayFromZero);
                total = decimal.Round(unit.Value * quantity, 4, MidpointRounding.AwayFromZero);
                return true;
            }

            if (totalPrice.HasValue && quantity > 0)
            {
                if (totalPrice.Value < 0)
                {
                    return false;
                }

                total = decimal.Round(totalPrice.Value, 4, MidpointRounding.AwayFromZero);
                unit = decimal.Round(total.Value / quantity, 4, MidpointRounding.AwayFromZero);
                return true;
            }

            return false;
        }

        private static object PricedItem(string dsnNo, string partNo, string description, decimal? unitPrice, decimal? totalPrice, int quantity)
        {
            TryPrice(unitPrice, totalPrice, quantity < 1 ? 1 : quantity, out var unit, out var total);
            return new
            {
                dsnNo,
                partNo,
                description,
                unitPrice = unit,
                quantity = quantity < 1 ? 1 : quantity,
                totalPrice = total,
            };
        }

        private static string TrimTo(string value, int length)
        {
            var text = value?.Trim();
            if (string.IsNullOrEmpty(text))
            {
                return null;
            }

            return text.Length <= length ? text : text.Substring(0, length);
        }

        private static string Suggest(IReadOnlyList<ActivityColumn> columns, params string[] names)
        {
            return columns.FirstOrDefault(column => names.Contains(Normalize(column.Header)))?.Letter;
        }

        private static string Normalize(string value)
        {
            return new string((value ?? string.Empty).Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
        }

        private static List<string> DistinctParts(IEnumerable<string> values)
        {
            return (values ?? Array.Empty<string>())
                .Select(value => value?.Trim())
                .Where(value => !string.IsNullOrWhiteSpace(value))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
    }
}
