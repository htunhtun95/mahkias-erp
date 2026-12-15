using Mahkias.Api.Helpers;
using Mahkias.Api.Security;
using Mahkias.Api.Modules.Projects;
using Mahkias.Api.Services;
using Mahkias.Core.Data;
using Mahkias.Core.Modules.Projects.Data.Args;
using Mahkias.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Mahkias.Api.Controllers
{
    [ApiController]
    [RequireApiKey]
    [Route("projects")]
    public class ProjectController : Controller
    {
        private readonly ILogger<ProjectController> _logger;
        private readonly MahkiasDbContext _context;
        private readonly IUow _uow;
        private readonly ProjectDriveFolders _folders;

        public ProjectController(ILogger<ProjectController> logger, MahkiasDbContext context, IUow uow, ProjectDriveFolders folders)
        {
            _logger = logger;
            _context = context;
            _uow = uow;
            _folders = folders;
        }

        [HttpGet("/api/projects")]
        public async Task<IActionResult> List(
            [FromQuery] string search,
            [FromQuery] int pageNumber = 1,
            [FromQuery] int pageSize = 50,
            [FromQuery] string sortBy = "createdAt",
            [FromQuery] string sortDirection = "desc")
        {
            var result = await _uow.Projects.SearchAsync(new SearchProjectArgs
            {
                SearchTerm = search,
                PageNumber = pageNumber < 1 ? 1 : pageNumber,
                PageSize = pageSize is 10 or 20 or 50 or 100 ? pageSize : 20,
                SortBy = sortBy,
                SortDirection = sortDirection
            });

            var projects = result.Items.Select(p => new ProjectResponse
            {
                Id = p.Id,
                Name = p.Name,
                Reference = p.Reference,
                Description = p.Description,
                Deadline = p.Deadline,
                FiscalYear = p.FiscalYear,
                CreatedAt = p.CreatedAt,
                ModifiedAt = p.ModifiedAt
            }).ToList();

            return Ok(new ProjectListResponse
            {
                Items = projects,
                TotalCount = result.TotalResults
            });
        }

        [HttpPost("/api/projects")]
        public async Task<IActionResult> Create([FromBody] CreateProjectRequest request)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.Name))
            {
                return BadRequest("Name is required.");
            }

            var fiscalYearError = FiscalYearError(request.FiscalYear);
            if (fiscalYearError != null)
            {
                return fiscalYearError;
            }

            var id = await _uow.Projects.AddAsync(new UpsertProjectArgs
            {
                Name = request.Name.Trim(),
                Reference = request.Reference?.Trim(),
                Description = request.Description?.Trim(),
                Deadline = request.Deadline,
                FiscalYear = request.FiscalYear
            });

            if (id < 0)
            {
                return BadRequest(new { message = "Reference code already exists." });
            }

            await RecordAsync(id, "Created", ProjectHistoryText.Created(request.Name));

            try
            {
                await _folders.EnsureManagedFoldersAsync(id);
            }
            catch (InvalidOperationException ex)
            {
                _logger.LogWarning(ex, "Google Drive folder was not created for project {ProjectId}.", id);
            }

            return Ok(await ProjectResponseAsync(id));
        }

        [HttpPut("/api/projects/{id}")]
        public async Task<IActionResult> Update(int id, [FromBody] CreateProjectRequest request)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.Name))
            {
                return BadRequest("Name is required.");
            }

            var fiscalYearError = FiscalYearError(request.FiscalYear);
            if (fiscalYearError != null)
            {
                return fiscalYearError;
            }

            var before = await _context.Projects.AsNoTracking().FirstOrDefaultAsync(project => project.Id == id);
            var current = await _uow.ProjectDocuments.GetDriveFolderAsync(id);
            var name = request.Name.Trim();
            var reference = request.Reference?.Trim();
            var folderNameChanged = current.Exists && (
                !string.Equals(current.Name?.Trim(), name, StringComparison.Ordinal)
                || !string.Equals(current.Reference?.Trim() ?? string.Empty, reference ?? string.Empty, StringComparison.Ordinal));

            var status = await _uow.Projects.UpdateAsync(id, new UpsertProjectArgs
            {
                Name = name,
                Reference = reference,
                Description = request.Description?.Trim(),
                Deadline = request.Deadline,
                FiscalYear = request.FiscalYear
            });

            if (status < 0)
            {
                return BadRequest(new { message = "Reference code already exists." });
            }

            if (status == 0)
            {
                return NotFound();
            }

            if (before != null)
            {
                var fields = new List<string>();
                if (!string.Equals(before.Name?.Trim(), name, StringComparison.Ordinal))
                {
                    fields.Add("name");
                }
                if (!string.Equals(before.Reference?.Trim() ?? string.Empty, reference ?? string.Empty, StringComparison.Ordinal))
                {
                    fields.Add("reference");
                }
                if (!string.Equals(before.Description?.Trim() ?? string.Empty, request.Description?.Trim() ?? string.Empty, StringComparison.Ordinal))
                {
                    fields.Add("description");
                }
                if (before.Deadline?.Date != request.Deadline?.Date)
                {
                    fields.Add("deadline");
                }
                if (before.FiscalYear != request.FiscalYear)
                {
                    fields.Add("fiscal year");
                }
                await RecordAsync(id, "Updated", ProjectHistoryText.Updated(fields));
            }

            if (folderNameChanged)
            {
                try
                {
                    await _folders.RenameProjectFolderAsync(id);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Google Drive folder was not renamed for project {ProjectId}.", id);
                }
            }

            try
            {
                await _folders.EnsureManagedFoldersAsync(id);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Google Drive folders were not linked for project {ProjectId}.", id);
            }

            return Ok(await ProjectResponseAsync(id));
        }

        [HttpDelete("/api/projects/{id}")]
        public async Task<IActionResult> Delete(int id)
        {
            if (!await ProjectExists(id))
            {
                return NotFound();
            }

            var before = await _context.Projects.AsNoTracking().FirstOrDefaultAsync(project => project.Id == id);
            var deleted = await _uow.Projects.DeleteAsync(id);
            if (!deleted)
            {
                return NotFound();
            }

            if (before != null)
            {
                await RecordAsync(id, "Deleted", ProjectHistoryText.Deleted(before.Name));
            }

            return NoContent();
        }

        [HttpGet("/api/projects/{id}/history")]
        public async Task<IActionResult> History(int id, [FromQuery] bool includePurchaseOrders = false)
        {
            if (!await ProjectExists(id))
            {
                return NotFound();
            }

            return Ok(await _uow.ProjectHistory.ListAsync(id, includePurchaseOrders));
        }

        [HttpGet("/api/projects/{id}")]
        public async Task<IActionResult> Get(int id, [FromQuery] string sortBy = "createdAt", [FromQuery] string sortDirection = "desc")
        {
            var project = await _context.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id);
            if (project == null)
            {
                return NotFound();
            }

            var activities = await _uow.Activities.GetByProjectAsync(id, sortBy, sortDirection);
            return Ok(new ProjectResponse
            {
                Id = project.Id,
                Name = project.Name,
                Reference = project.Reference,
                Description = project.Description,
                Deadline = project.Deadline,
                FiscalYear = project.FiscalYear,
                CreatedAt = project.CreatedAt,
                ModifiedAt = project.ModifiedAt,
                Activities = activities.Select(ToResponse).ToList()
            });
        }

        [HttpPost("/api/projects/{id}/activities")]
        public async Task<IActionResult> AddActivity(int id, [FromBody] CreateActivityRequest request)
        {
            if (!await ProjectExists(id))
            {
                return NotFound();
            }

            if (request == null || string.IsNullOrWhiteSpace(request.PartNo))
            {
                return BadRequest("Part no is required.");
            }

            if (request.TypeId == null || request.TypeId <= 0)
            {
                return BadRequest(new { message = "Type is required." });
            }

            var createdId = await _uow.Activities.CreateAsync(ToArgs(id, request));
            if (createdId <= 0)
            {
                return BadRequest("Part no is required.");
            }

            if (!string.IsNullOrWhiteSpace(request.Label))
            {
                var assigned = await _uow.ActivityLabels.AssignActivityAsync(id, createdId, request.TypeId.Value, request.Label);
                if (!string.IsNullOrEmpty(assigned.Error) || assigned.Missing || assigned.Updated <= 0)
                {
                    await _uow.Activities.DeleteAsync(createdId);
                    return BadRequest(new { message = string.IsNullOrEmpty(assigned.Error) ? "The label could not be assigned." : assigned.Error });
                }
            }
            else
            {
                try
                {
                    await _uow.Activities.EnsureIdentitiesAsync(id, createdId);
                }
                catch (InvalidOperationException ex)
                {
                    await _uow.Activities.DeleteAsync(createdId);
                    return BadRequest(new { message = ex.Message });
                }
            }

            await RecordAsync(id, "ActivityAdded", ProjectHistoryText.Added(request));

            var created = (await _uow.Activities.GetByProjectAsync(id)).FirstOrDefault(activity => activity.Id == createdId);
            return Ok(created == null ? new ActivityResponse { Id = createdId, ProjectId = id, PartNo = request.PartNo } : ToResponse(created));
        }

        [HttpPost("/api/projects/{id}/activities/bulk")]
        public async Task<IActionResult> BulkActivities(int id, [FromBody] BulkActivitiesRequest request)
        {
            if (!await ProjectExists(id))
            {
                return NotFound();
            }

            var activities = (request?.Activities ?? new List<CreateActivityRequest>()).Select(activity => ToArgs(id, activity)).ToList();
            int inserted;
            try
            {
                inserted = await _uow.Activities.BulkInsertAsync(id, activities, linkParts: true);
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
            if (inserted > 0)
            {
                await RecordAsync(id, "ActivityAdded", ProjectHistoryText.Added(activities));
            }
            return Ok(new { inserted });
        }

        [HttpPost("/api/projects/{id}/activities/excel/mapping")]
        public async Task<IActionResult> ExcelMapping(int id, IFormFile file)
        {
            if (!await ProjectExists(id))
            {
                return NotFound();
            }

            if (file == null || file.Length == 0)
            {
                return BadRequest("Choose an Excel or CSV file.");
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
                    type = Suggest(sheet.Columns, "type", "activitytype"),
                    quantity = Suggest(sheet.Columns, "quantity", "qty"),
                    budget = Suggest(sheet.Columns, "budget", "price", "cost"),
                    label = Suggest(sheet.Columns, "label", "labels", "activitylabel"),
                    unit = Suggest(sheet.Columns, "unit", "uom", "unitofmeasure"),
                    condition = Suggest(sheet.Columns, "condition", "cond"),
                    serialNo = Suggest(sheet.Columns, "serialno", "serialnumber", "serial"),
                    tsn = Suggest(sheet.Columns, "tsn"),
                    tso = Suggest(sheet.Columns, "tso"),
                    csn = Suggest(sheet.Columns, "csn"),
                    cso = Suggest(sheet.Columns, "cso")
                }
            });
        }

        [HttpPost("/api/projects/{id}/activities/excel/validate")]
        public Task<IActionResult> ExcelValidate(int id, [FromForm] ActivityExcelUploadForm form)
        {
            return ExcelImport(id, form, commit: false);
        }

        [HttpPost("/api/projects/{id}/activities/excel/upload")]
        public Task<IActionResult> ExcelUpload(int id, [FromForm] ActivityExcelUploadForm form)
        {
            return ExcelImport(id, form, commit: true);
        }

        private async Task<IActionResult> ExcelImport(int id, ActivityExcelUploadForm form, bool commit)
        {
            if (!await ProjectExists(id))
            {
                return NotFound();
            }

            if (form?.File == null || form.File.Length == 0)
            {
                return BadRequest("Choose an Excel or CSV file.");
            }

            var missingConfiguration = new List<string>();
            if (string.IsNullOrWhiteSpace(form.DsnNoColumn) && string.IsNullOrWhiteSpace(form.DefaultDsnNo))
            {
                missingConfiguration.Add("DSN No");
            }

            if (string.IsNullOrWhiteSpace(form.PartNoColumn) && string.IsNullOrWhiteSpace(form.DefaultPartNo))
            {
                missingConfiguration.Add("Part No");
            }

            if (string.IsNullOrWhiteSpace(form.TypeColumn) && string.IsNullOrWhiteSpace(form.DefaultTypeId))
            {
                missingConfiguration.Add("Type");
            }

            if (missingConfiguration.Count > 0)
            {
                return BadRequest(new
                {
                    message = "Please select a Column Index or enter a Default Value for this required field.",
                    fields = missingConfiguration
                });
            }

            ActivitySheet sheet;
            using (var stream = form.File.OpenReadStream())
            {
                sheet = ActivityExcelReader.Read(stream, form.File.FileName);
            }

            if (sheet.Rows.Count == 0)
            {
                return BadRequest(new { message = "The file has no data rows." });
            }

            var types = await _context.ActivityTypes.AsNoTracking().ToListAsync();
            var units = await _uow.Lookups.ListUnitsAsync();
            var conditions = await _uow.Lookups.ListConditionsAsync();
            var plan = ActivityImportValidator.Plan(sheet, form, types, units, conditions);
            if (plan.Errors.Count == 0)
            {
                plan.Errors.AddRange(await _uow.Activities.ValidateImportAsync(id, plan.Rows));
            }

            if (plan.Errors.Count > 0)
            {
                var payload = new
                {
                    valid = false,
                    ready = 0,
                    rowCount = sheet.Rows.Count,
                    errorCount = plan.Errors.Count,
                    message = "Validation failed.",
                    errors = plan.Errors.Select(issue => new { row = issue.Row, field = issue.Field, message = issue.Message })
                };
                return commit ? BadRequest(payload) : Ok(payload);
            }

            if (!commit)
            {
                return Ok(new
                {
                    valid = true,
                    ready = plan.Rows.Count,
                    rowCount = sheet.Rows.Count,
                    errorCount = 0,
                    errors = Array.Empty<object>()
                });
            }

            var activities = plan.Rows.Select(row => new CreateActivityArgs
            {
                ProjectId = id,
                PartNo = row.PartNo,
                Budget = row.Budget,
                Description = row.Description,
                DSNNo = row.DSNNo,
                Quantity = row.Quantity,
                TypeId = row.TypeId,
                Label = row.Label,
                Unit = row.Unit,
                Condition = row.Condition,
                SerialNo = row.SerialNo,
                TSN = row.TSN,
                TSO = row.TSO,
                CSN = row.CSN,
                CSO = row.CSO
            }).ToList();
            int inserted;
            try
            {
                inserted = await _uow.Activities.BulkInsertAsync(id, activities);
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { message = ex.Message });
            }
            if (inserted > 0)
            {
                await RecordAsync(id, "ActivityAdded", ProjectHistoryText.Added(activities));
            }
            return Ok(new { inserted });
        }

        private Task RecordAsync(int projectId, string action, string summary)
        {
            if (string.IsNullOrWhiteSpace(summary))
            {
                return Task.CompletedTask;
            }

            return _uow.ProjectHistory.AddAsync(new ProjectHistoryWrite
            {
                ProjectId = projectId,
                Action = action,
                Summary = summary,
                ActorName = this.ActorName(),
                ActorEmail = this.ActorEmail(),
            });
        }

        private async Task<bool> ProjectExists(int id)
        {
            return await _context.Projects.AnyAsync(project => project.Id == id);
        }

        private static CreateActivityArgs ToArgs(int projectId, CreateActivityRequest request)
        {
            return new CreateActivityArgs
            {
                ProjectId = projectId,
                PartNo = request?.PartNo,
                PartId = request?.PartId > 0 ? request.PartId : null,
                Budget = request?.Budget,
                Description = request?.Description,
                DSNNo = request?.DSNNo,
                Quantity = request?.Quantity,
                TypeId = request?.TypeId > 0 ? request.TypeId : null,
                Label = string.IsNullOrWhiteSpace(request?.Label) ? null : request.Label.Trim(),
                Unit = string.IsNullOrWhiteSpace(request?.Unit) ? null : request.Unit.Trim(),
                Condition = string.IsNullOrWhiteSpace(request?.Condition) ? null : request.Condition.Trim(),
                SerialNo = string.IsNullOrWhiteSpace(request?.SerialNo) ? null : request.SerialNo.Trim(),
                TSN = string.IsNullOrWhiteSpace(request?.TSN) ? null : request.TSN.Trim(),
                TSO = string.IsNullOrWhiteSpace(request?.TSO) ? null : request.TSO.Trim(),
                CSN = string.IsNullOrWhiteSpace(request?.CSN) ? null : request.CSN.Trim(),
                CSO = string.IsNullOrWhiteSpace(request?.CSO) ? null : request.CSO.Trim()
            };
        }

        private static ActivityResponse ToResponse(Mahkias.Core.Modules.Projects.Data.Result.ProjectActivityResult activity)
        {
            return new ActivityResponse
            {
                Id = activity.Id,
                ProjectId = activity.ProjectId,
                PartNo = activity.PartNo,
                PartId = activity.PartId,
                MainPartNo = activity.MainPartNo,
                AlternativePartNos = activity.AlternativePartNos ?? new List<string>(),
                Budget = activity.Budget,
                Description = activity.Description,
                DSNNo = activity.DSNNo,
                Quantity = activity.Quantity,
                Unit = activity.Unit,
                Condition = activity.Condition,
                SerialNo = activity.SerialNo,
                TSN = activity.TSN,
                TSO = activity.TSO,
                CSN = activity.CSN,
                CSO = activity.CSO,
                TypeId = activity.TypeId,
                Type = string.IsNullOrWhiteSpace(activity.Type) ? null : activity.Type,
                CreatedAt = activity.CreatedAt,
                ModifiedAt = activity.ModifiedAt,
                ActivityGroupId = activity.ActivityGroupId,
                ActivityGroupName = string.IsNullOrWhiteSpace(activity.ActivityGroupName) ? null : activity.ActivityGroupName,
                QuoteReceived = activity.QuoteReceived,
                DeliveryProgress = activity.DeliveryProgress
            };
        }

        private async Task<ProjectResponse> ProjectResponseAsync(int id)
        {
            var project = await _context.Projects.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id);
            return new ProjectResponse
            {
                Id = id,
                Name = project?.Name,
                Reference = project?.Reference,
                Description = project?.Description,
                Deadline = project?.Deadline,
                FiscalYear = project?.FiscalYear,
                CreatedAt = project?.CreatedAt,
                ModifiedAt = project?.ModifiedAt
            };
        }

        private IActionResult FiscalYearError(int? fiscalYear)
        {
            var twoDigit = fiscalYear is >= 0 and <= 99;
            var fourDigit = fiscalYear is >= 1000 and <= 9999;
            if (fiscalYear != null && !twoDigit && !fourDigit)
            {
                return BadRequest(new { message = "Fiscal year must be a 2-digit or 4-digit year, or left blank." });
            }

            return null;
        }

        private static string Suggest(IReadOnlyList<ActivityColumn> columns, params string[] names)
        {
            return columns.FirstOrDefault(column => names.Contains(Normalize(column.Header)))?.Letter;
        }

        private static string Normalize(string value)
        {
            return new string((value ?? string.Empty).Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
        }

        [HttpGet("/api/lookup/activity-types")]
        public async Task<IActionResult> ActivityTypes()
        {
            var types = await _context.ActivityTypes
                .OrderBy(t => t.Id)
                .Select(t => new ActivityTypeResponse
                {
                    Id = t.Id,
                    Name = t.Name,
                    Slug = t.Slug
                })
                .ToListAsync();

            return Ok(types);
        }
    }
}
