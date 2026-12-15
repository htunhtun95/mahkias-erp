using Mahkias.Api.Helpers;
using Mahkias.Api.Modules.Projects;
using Mahkias.Api.Security;
using Mahkias.Core.Data;
using Mahkias.Core.Modules.Projects.Data.Args;
using Mahkias.Core.Modules.Projects.Data.Result;
using Microsoft.AspNetCore.Mvc;

namespace Mahkias.Api.Controllers
{
    [ApiController]
    [RequireApiKey]
    [Route("activities")]
    public class ActivityController : Controller
    {
        private readonly IUow _uow;

        public ActivityController(IUow uow)
        {
            _uow = uow;
        }

        [HttpPut("/api/activities/batch")]
        public async Task<IActionResult> UpdateBatch([FromBody] BatchUpdateActivitiesRequest request)
        {
            var activities = request?.Activities ?? new List<BatchActivityUpdate>();
            if (activities.Count == 0)
            {
                return BadRequest(new { message = "At least one activity is required." });
            }

            var errors = new List<object>();
            foreach (var activity in activities)
            {
                if (activity == null || activity.Id <= 0)
                {
                    errors.Add(new { id = activity?.Id ?? 0, field = "Id", message = "Activity is required." });
                    continue;
                }

                if (activity.ProjectId <= 0)
                {
                    errors.Add(new { id = activity.Id, field = "Project", message = "Project is required." });
                }

                if (string.IsNullOrWhiteSpace(activity.DSNNo))
                {
                    errors.Add(new { id = activity.Id, field = "DSN No", message = "Field is missing." });
                }
                else if (activity.DSNNo.Trim().Length > 100)
                {
                    errors.Add(new { id = activity.Id, field = "DSN No", message = "DSN no must be 100 characters or fewer." });
                }

                if (string.IsNullOrWhiteSpace(activity.PartNo))
                {
                    errors.Add(new { id = activity.Id, field = "Part No", message = "Field is missing." });
                }

                if (activity.TypeId == null || activity.TypeId <= 0)
                {
                    errors.Add(new { id = activity.Id, field = "Type", message = "Field is missing." });
                }

                if (activity.Quantity == null || activity.Quantity < 0)
                {
                    errors.Add(new { id = activity.Id, field = "Quantity", message = "Quantity must be a whole number." });
                }
            }

            errors.AddRange(await GroupedTypeChangesAsync(activities));
            if (errors.Count > 0)
            {
                return BadRequest(new { message = "Activity updates failed validation.", errors });
            }

            var before = new Dictionary<int, ProjectActivityResult>();
            foreach (var projectId in activities.Select(activity => activity.ProjectId).Where(id => id > 0).Distinct())
            {
                foreach (var existing in await _uow.Activities.GetByProjectAsync(projectId))
                {
                    before[existing.Id] = existing;
                }
            }

            var writes = activities.Select(activity => new ActivityBatchUpdate
            {
                Id = activity.Id,
                Args = new CreateActivityArgs
                {
                    ProjectId = activity.ProjectId,
                    PartNo = activity.PartNo,
                    PartId = activity.PartId > 0 ? activity.PartId : null,
                    LinkPart = activity.LinkPart,
                    Budget = activity.Budget,
                    Description = activity.Description,
                    DSNNo = activity.DSNNo,
                    Quantity = activity.Quantity,
                    TypeId = activity.TypeId,
                    Unit = activity.Unit,
                    Condition = activity.Condition,
                    SerialNo = activity.SerialNo,
                    TSN = activity.TSN,
                    TSO = activity.TSO,
                    CSN = activity.CSN,
                    CSO = activity.CSO
                }
            }).ToList();
            int updated;
            try
            {
                updated = await _uow.Activities.UpdateBatchAsync(writes);
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { message = ex.Message });
            }

            if (updated <= 0)
            {
                return BadRequest(new { message = "The activities could not be updated." });
            }

            foreach (var write in writes)
            {
                if (!before.TryGetValue(write.Id, out var existing))
                {
                    continue;
                }

                await RecordAsync(write.Args.ProjectId, "ActivityUpdated", ProjectHistoryText.ActivityUpdate(existing, write.Args));
            }

            foreach (var projectId in activities.Select(activity => activity.ProjectId).Distinct())
            {
                try
                {
                    await _uow.ActivityLabels.ClearMismatchedAsync(projectId);
                }
                catch (InvalidOperationException ex)
                {
                    return BadRequest(new { message = ex.Message });
                }
            }

            return Ok(new { updated });
        }

        [HttpPut("/api/activities/{id}")]
        public async Task<IActionResult> Update(int id, [FromBody] UpdateActivityRequest request)
        {
            if (request == null || request.ProjectId <= 0)
            {
                return BadRequest("Project is required.");
            }

            if (string.IsNullOrWhiteSpace(request.PartNo))
            {
                return BadRequest("Part no is required.");
            }

            if (string.IsNullOrWhiteSpace(request.DSNNo))
            {
                return BadRequest(new { message = "DSN no is required." });
            }

            if (request.DSNNo.Trim().Length > 100)
            {
                return BadRequest(new { message = "DSN no must be 100 characters or fewer." });
            }

            var longField = LimitedField(request.Unit, "Unit")
                ?? LimitedField(request.Condition, "Condition")
                ?? LimitedField(request.SerialNo, "Serial no")
                ?? LimitedField(request.TSN, "TSN")
                ?? LimitedField(request.TSO, "TSO")
                ?? LimitedField(request.CSN, "CSN")
                ?? LimitedField(request.CSO, "CSO");
            if (longField != null)
            {
                return BadRequest(new { message = longField });
            }

            if (request.TypeId == null || request.TypeId <= 0)
            {
                return BadRequest(new { message = "Type is required." });
            }

            var current = (await _uow.Activities.GetByProjectAsync(request.ProjectId))
                .FirstOrDefault(item => item.Id == id);
            if (current == null)
            {
                return NotFound();
            }

            var args = new CreateActivityArgs
            {
                ProjectId = request.ProjectId,
                PartNo = request.PartNo,
                Budget = request.Budget,
                Description = request.Description,
                DSNNo = request.DSNNo,
                Quantity = request.Quantity,
                TypeId = request.TypeId > 0 ? request.TypeId : null,
                Unit = request.Unit,
                Condition = request.Condition,
                SerialNo = request.SerialNo,
                TSN = request.TSN,
                TSO = request.TSO,
                CSN = request.CSN,
                CSO = request.CSO
            };
            int updated;
            try
            {
                updated = await _uow.Activities.UpdateAsync(id, args);
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { message = ex.Message });
            }

            if (updated <= 0)
            {
                return NotFound();
            }

            try
            {
                if (current.ActivityGroupId != null && current.TypeId != request.TypeId)
                {
                    await _uow.ActivityGroups.AlignAfterTypeChangeAsync(request.ProjectId, id, current.ActivityGroupId.Value, request.TypeId.Value);
                }

                await _uow.ActivityLabels.ClearMismatchedAsync(request.ProjectId);
                if (request.ClearGroup)
                {
                    var cleared = await _uow.ActivityGroups.AssignAsync(request.ProjectId, id, null);
                    if (!string.IsNullOrEmpty(cleared?.Error))
                    {
                        throw new InvalidOperationException(cleared.Error);
                    }
                }

                if (request.ClearLabel)
                {
                    var removed = await _uow.ActivityLabels.RemoveActivityAsync(request.ProjectId, id, request.LabelId);
                    if (!string.IsNullOrEmpty(removed?.Error))
                    {
                        throw new InvalidOperationException(removed.Error);
                    }

                    if (removed != null && removed.Missing)
                    {
                        return NotFound();
                    }
                }
            }
            catch (InvalidOperationException ex)
            {
                await RestoreActivityAsync(id, current);
                return BadRequest(new { message = ex.Message });
            }

            await RecordAsync(request.ProjectId, "ActivityUpdated", ProjectHistoryText.ActivityUpdate(current, args));

            var activity = (await _uow.Activities.GetByProjectAsync(request.ProjectId))
                .FirstOrDefault(item => item.Id == id);
            if (activity == null)
            {
                return NotFound();
            }

            return Ok(new ActivityResponse
            {
                Id = activity.Id,
                ProjectId = activity.ProjectId,
                PartNo = activity.PartNo,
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
            });
        }

        [HttpDelete("/api/activities/{id}")]
        public async Task<IActionResult> Delete(int id)
        {
            var identity = await _uow.Activities.FindIdentityAsync(id);
            var deleted = await _uow.Activities.DeleteAsync(id);
            if (deleted <= 0)
            {
                return NotFound();
            }

            if (identity != null)
            {
                await RecordAsync(identity.ProjectId, "ActivityRemoved", ProjectHistoryText.Removed(identity));
            }

            await _uow.ActivityLabels.DeleteEmptyForActivityAsync(id);
            return NoContent();
        }

        private async Task RestoreActivityAsync(int id, ProjectActivityResult current)
        {
            if (current.ActivityGroupId != null)
            {
                try
                {
                    await _uow.ActivityGroups.AssignAsync(current.ProjectId, id, current.ActivityGroupId);
                }
                catch (InvalidOperationException)
                {
                }
            }

            try
            {
                await _uow.Activities.UpdateAsync(id, new CreateActivityArgs
                {
                    ProjectId = current.ProjectId,
                    PartNo = current.PartNo,
                    PartId = current.PartId,
                    Budget = current.Budget,
                    Description = current.Description,
                    DSNNo = current.DSNNo,
                    Quantity = current.Quantity.HasValue ? Convert.ToInt32(decimal.Truncate(current.Quantity.Value)) : null,
                    TypeId = current.TypeId,
                    Unit = current.Unit,
                    Condition = current.Condition,
                    SerialNo = current.SerialNo,
                    TSN = current.TSN,
                    TSO = current.TSO,
                    CSN = current.CSN,
                    CSO = current.CSO,
                });
            }
            catch (InvalidOperationException)
            {
            }
        }

        private Task RecordAsync(int projectId, string action, string summary)
        {
            if (projectId <= 0 || string.IsNullOrWhiteSpace(summary))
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

        private async Task<List<object>> GroupedTypeChangesAsync(List<BatchActivityUpdate> activities)
        {
            var errors = new List<object>();
            foreach (var projectId in activities.Select(activity => activity.ProjectId).Where(id => id > 0).Distinct())
            {
                var current = await _uow.Activities.GetByProjectAsync(projectId);
                var byId = current.ToDictionary(activity => activity.Id);
                foreach (var update in activities.Where(activity => activity.ProjectId == projectId && activity.Id > 0))
                {
                    if (!byId.TryGetValue(update.Id, out var existing) || existing.ActivityGroupId == null)
                    {
                        continue;
                    }

                    if (existing.TypeId != update.TypeId)
                    {
                        errors.Add(new { id = update.Id, field = "Type", message = "Type cannot be changed while the activity belongs to a group." });
                    }
                }
            }

            return errors;
        }

        private static string LimitedField(string value, string label)
        {
            return !string.IsNullOrWhiteSpace(value) && value.Trim().Length > 100
                ? label + " must be 100 characters or fewer."
                : null;
        }
    }
}
