using Mahkias.Core.Helpers;
using Mahkias.Core.Modules.Projects;
using Mahkias.Core.Modules.Projects.Data.Result;
using Microsoft.Data.SqlClient;
using System.Data;

namespace Mahkias.Data.Modules.Projects.Repositories
{
    public class ActivityGroupRepository : AdoRepository<ActivityGroupEntity>, IActivityGroupRepository
    {
        public ActivityGroupRepository(string connectionString) : base(connectionString)
        {
        }

        public async Task<IReadOnlyList<ActivityGroupResult>> ListAsync(int projectId)
        {
            var groups = new List<ActivityGroupResult>();
            using var command = new SqlCommand(@"
SELECT Id, ProjectId, Name, Description, ActivityTypeId, Budget, CreatedAt, ModifiedAt
FROM projects.ActivityGroups
WHERE ProjectId = @ProjectId
ORDER BY Name, Id", _connection);
            command.Parameters.AddInt("ProjectId", projectId);
            _connection.Open();
            try
            {
                using var reader = await command.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    groups.Add(ReadGroup(reader));
                }
            }
            finally
            {
                _connection.Close();
            }

            return groups;
        }

        public async Task<int> CreateAsync(int projectId, string name, string description)
        {
            using var command = new SqlCommand(@"
INSERT INTO projects.ActivityGroups (ProjectId, Name, Description)
OUTPUT INSERTED.Id
VALUES (@ProjectId, @Name, @Description)", _connection);
            command.Parameters.AddInt("ProjectId", projectId);
            command.Parameters.AddNVarChar("Name", name.Trim(), 200);
            command.Parameters.Add(OptionalText("Description", NullIfBlank(description)));
            _connection.Open();
            try
            {
                return Convert.ToInt32(await command.ExecuteScalarAsync());
            }
            finally
            {
                _connection.Close();
            }
        }

        public async Task<bool> UpdateAsync(int id, int projectId, string name, string description, int? typeId, decimal? budget)
        {
            _connection.Open();
            SqlTransaction transaction = null;
            try
            {
                transaction = _connection.BeginTransaction();
                int? previousType;
                using (var read = new SqlCommand(@"
SELECT ActivityTypeId
FROM projects.ActivityGroups
WHERE Id = @Id AND ProjectId = @ProjectId", _connection, transaction))
                {
                    read.Parameters.AddInt("Id", id);
                    read.Parameters.AddInt("ProjectId", projectId);
                    using var reader = await read.ExecuteReaderAsync();
                    if (!await reader.ReadAsync())
                    {
                        transaction.Rollback();
                        return false;
                    }

                    previousType = reader.ReadNullableIntValue("ActivityTypeId");
                }

                var nextType = typeId.HasValue && typeId.Value > 0 ? typeId : previousType;
                using (var update = new SqlCommand(@"
UPDATE projects.ActivityGroups
SET Name = @Name,
    Description = @Description,
    ActivityTypeId = @TypeId,
    Budget = @Budget,
    ModifiedAt = GETDATE()
WHERE Id = @Id
  AND ProjectId = @ProjectId", _connection, transaction))
                {
                    update.Parameters.AddInt("Id", id);
                    update.Parameters.AddInt("ProjectId", projectId);
                    update.Parameters.AddNVarChar("Name", name.Trim(), 200);
                    update.Parameters.Add(OptionalText("Description", NullIfBlank(description)));
                    update.Parameters.Add(new SqlParameter("@TypeId", SqlDbType.Int)
                    {
                        Value = (object)nextType ?? DBNull.Value,
                    });
                    update.Parameters.AddNullableDecimal("Budget", budget, 18, 2);
                    await update.ExecuteNonQueryAsync();
                }

                if (nextType.HasValue && nextType != previousType)
                {
                    using var members = new SqlCommand(@"
UPDATE projects.Activities
SET ActivityTypeId = @TypeId,
    ModifiedAt = GETDATE()
WHERE ActivityGroupId = @Id
  AND ProjectId = @ProjectId", _connection, transaction);
                    members.Parameters.AddInt("TypeId", nextType.Value);
                    members.Parameters.AddInt("Id", id);
                    members.Parameters.AddInt("ProjectId", projectId);
                    await members.ExecuteNonQueryAsync();
                    var memberIds = new List<int>();
                    using var readMembers = new SqlCommand(@"
SELECT Id
FROM projects.Activities
WHERE ActivityGroupId = @Id
  AND ProjectId = @ProjectId
  AND IsDeleted = 0", _connection, transaction);
                    readMembers.Parameters.AddInt("Id", id);
                    readMembers.Parameters.AddInt("ProjectId", projectId);
                    using (var memberReader = await readMembers.ExecuteReaderAsync())
                    {
                        while (await memberReader.ReadAsync())
                        {
                            memberIds.Add(memberReader.GetInt32(0));
                        }
                    }

                    await ActivityIdentityGuard.EnsureAsync(_connection, transaction, projectId, memberIds);
                }

                transaction.Commit();
                return true;
            }
            catch
            {
                transaction?.Rollback();
                throw;
            }
            finally
            {
                transaction?.Dispose();
                _connection.Close();
            }
        }

        public async Task<bool> DeleteAsync(int id, int projectId)
        {
            _connection.Open();
            SqlTransaction transaction = null;
            try
            {
                transaction = _connection.BeginTransaction();
                var memberIds = new List<int>();
                using (var readMembers = new SqlCommand(@"
SELECT Id
FROM projects.Activities
WHERE ActivityGroupId = @Id
  AND ProjectId = @ProjectId
  AND IsDeleted = 0", _connection, transaction))
                {
                    readMembers.Parameters.AddInt("Id", id);
                    readMembers.Parameters.AddInt("ProjectId", projectId);
                    using var memberReader = await readMembers.ExecuteReaderAsync();
                    while (await memberReader.ReadAsync())
                    {
                        memberIds.Add(memberReader.GetInt32(0));
                    }
                }

                using (var clearItems = new SqlCommand(@"
UPDATE projects.QuotationItems
SET ActivityGroupId = NULL
WHERE ActivityGroupId = @Id", _connection, transaction))
                {
                    clearItems.Parameters.AddInt("Id", id);
                    await clearItems.ExecuteNonQueryAsync();
                }

                using (var clearActivities = new SqlCommand(@"
UPDATE projects.Activities
SET ActivityGroupId = NULL
WHERE ActivityGroupId = @Id
  AND ProjectId = @ProjectId", _connection, transaction))
                {
                    clearActivities.Parameters.AddInt("Id", id);
                    clearActivities.Parameters.AddInt("ProjectId", projectId);
                    await clearActivities.ExecuteNonQueryAsync();
                }

                int deleted;
                using (var remove = new SqlCommand(@"
DELETE FROM projects.ActivityGroups
WHERE Id = @Id AND ProjectId = @ProjectId", _connection, transaction))
                {
                    remove.Parameters.AddInt("Id", id);
                    remove.Parameters.AddInt("ProjectId", projectId);
                    deleted = await remove.ExecuteNonQueryAsync();
                }

                if (deleted == 0)
                {
                    transaction.Rollback();
                    return false;
                }

                await ActivityIdentityGuard.EnsureAsync(_connection, transaction, projectId, memberIds);
                transaction.Commit();
                return true;
            }
            catch
            {
                transaction?.Rollback();
                throw;
            }
            finally
            {
                transaction?.Dispose();
                _connection.Close();
            }
        }

        public async Task<ActivityGroupAssignResult> AssignManyAsync(int projectId, IReadOnlyList<int> activityIds, int? activityGroupId)
        {
            var ids = (activityIds ?? Array.Empty<int>()).Where(id => id > 0).Distinct().ToArray();
            if (ids.Length == 0)
            {
                return new ActivityGroupAssignResult { Error = "Select at least one activity." };
            }

            return await AssignCoreAsync(projectId, ids, activityGroupId);
        }

        public async Task<ActivityGroupAssignResult> AssignAsync(int projectId, int activityId, int? activityGroupId)
        {
            if (activityId <= 0)
            {
                return new ActivityGroupAssignResult { Missing = true };
            }

            return await AssignCoreAsync(projectId, new[] { activityId }, activityGroupId);
        }

        private async Task<ActivityGroupAssignResult> AssignCoreAsync(int projectId, int[] ids, int? activityGroupId)
        {
            var result = new ActivityGroupAssignResult();
            _connection.Open();
            try
            {
                if (activityGroupId.HasValue)
                {
                    var locked = await LockGroupTypeAsync(projectId, ids, activityGroupId.Value);
                    if (locked.Missing)
                    {
                        result.Missing = true;
                        return result;
                    }

                    if (!string.IsNullOrEmpty(locked.Error))
                    {
                        result.Error = locked.Error;
                        return result;
                    }
                }

                var previousGroups = await ReadActivityGroupsAsync(projectId, ids);
                using var command = new SqlCommand();
                var names = new string[ids.Length];
                for (var i = 0; i < ids.Length; i++)
                {
                    names[i] = "@A" + i;
                    command.Parameters.AddInt("A" + i, ids[i]);
                }

                command.CommandText = $@"
UPDATE projects.Activities
SET ActivityGroupId = @ActivityGroupId,
    ModifiedAt = GETDATE()
WHERE ProjectId = @ProjectId
  AND IsDeleted = 0
  AND Id IN ({string.Join(", ", names)})";
                command.Connection = _connection;
                command.Parameters.AddInt("ProjectId", projectId);
                command.Parameters.Add(new SqlParameter("@ActivityGroupId", SqlDbType.Int)
                {
                    Value = (object)activityGroupId ?? DBNull.Value,
                });
                result.Updated = await command.ExecuteNonQueryAsync();
                result.Missing = result.Updated == 0;
                if (result.Updated > 0)
                {
                    try
                    {
                        await ActivityIdentityGuard.EnsureAsync(_connection, null, projectId, ids);
                    }
                    catch (InvalidOperationException ex)
                    {
                        await RestoreActivityGroupsAsync(projectId, previousGroups);
                        result.Error = ex.Message;
                        result.Updated = 0;
                        result.Missing = false;
                        return result;
                    }

                    await DeleteEmptyGroupsAsync(projectId);
                }

                return result;
            }
            finally
            {
                _connection.Close();
            }
        }

        private async Task<Dictionary<int, int?>> ReadActivityGroupsAsync(int projectId, int[] ids)
        {
            var groups = new Dictionary<int, int?>();
            using var command = new SqlCommand();
            var names = new string[ids.Length];
            for (var i = 0; i < ids.Length; i++)
            {
                names[i] = "@G" + i;
                command.Parameters.AddInt("G" + i, ids[i]);
            }

            command.CommandText = $@"
SELECT Id, ActivityGroupId
FROM projects.Activities
WHERE ProjectId = @ProjectId
  AND IsDeleted = 0
  AND Id IN ({string.Join(", ", names)})";
            command.Connection = _connection;
            command.Parameters.AddInt("ProjectId", projectId);
            using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                groups[reader.ReadIntValue("Id")] = reader.ReadNullableIntValue("ActivityGroupId");
            }

            return groups;
        }

        private async Task RestoreActivityGroupsAsync(int projectId, Dictionary<int, int?> previous)
        {
            foreach (var pair in previous)
            {
                using var command = new SqlCommand(@"
UPDATE projects.Activities
SET ActivityGroupId = @ActivityGroupId,
    ModifiedAt = GETDATE()
WHERE Id = @Id
  AND ProjectId = @ProjectId
  AND IsDeleted = 0", _connection);
                command.Parameters.AddInt("Id", pair.Key);
                command.Parameters.AddInt("ProjectId", projectId);
                command.Parameters.Add(new SqlParameter("@ActivityGroupId", SqlDbType.Int)
                {
                    Value = (object)pair.Value ?? DBNull.Value,
                });
                await command.ExecuteNonQueryAsync();
            }
        }

        private async Task DeleteEmptyGroupsAsync(int projectId)
        {
            using var command = new SqlCommand(@"
DECLARE @Empty TABLE (Id INT PRIMARY KEY);

INSERT INTO @Empty (Id)
SELECT G.Id
FROM projects.ActivityGroups AS G
WHERE G.ProjectId = @ProjectId
  AND NOT EXISTS (
        SELECT 1
        FROM projects.Activities AS A
        WHERE A.ActivityGroupId = G.Id
          AND A.IsDeleted = 0
  );

UPDATE projects.QuotationItems
SET ActivityGroupId = NULL
WHERE ActivityGroupId IN (SELECT Id FROM @Empty);

UPDATE projects.Activities
SET ActivityGroupId = NULL
WHERE ActivityGroupId IN (SELECT Id FROM @Empty);

DELETE FROM projects.ActivityGroups
WHERE Id IN (SELECT Id FROM @Empty);", _connection);
            command.Parameters.AddInt("ProjectId", projectId);
            await command.ExecuteNonQueryAsync();
        }

        private async Task<ActivityGroupAssignResult> LockGroupTypeAsync(int projectId, int[] ids, int groupId)
        {
            var result = new ActivityGroupAssignResult();
            int? groupType = null;
            using (var group = new SqlCommand(@"
SELECT ActivityTypeId
FROM projects.ActivityGroups
WHERE Id = @Id AND ProjectId = @ProjectId", _connection))
            {
                group.Parameters.AddInt("Id", groupId);
                group.Parameters.AddInt("ProjectId", projectId);
                using var reader = await group.ExecuteReaderAsync();
                if (!await reader.ReadAsync())
                {
                    result.Missing = true;
                    return result;
                }

                groupType = reader.ReadNullableIntValue("ActivityTypeId");
            }

            var types = new List<int?>();
            using (var activities = new SqlCommand())
            {
                var names = new string[ids.Length];
                for (var i = 0; i < ids.Length; i++)
                {
                    names[i] = "@T" + i;
                    activities.Parameters.AddInt("T" + i, ids[i]);
                }

                activities.CommandText = $@"
SELECT ActivityTypeId
FROM projects.Activities
WHERE ProjectId = @ProjectId
  AND IsDeleted = 0
  AND Id IN ({string.Join(", ", names)})";
                activities.Connection = _connection;
                activities.Parameters.AddInt("ProjectId", projectId);
                using var reader = await activities.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    types.Add(reader.ReadNullableIntValue("ActivityTypeId"));
                }
            }

            if (types.Count != ids.Length)
            {
                result.Missing = true;
                return result;
            }

            var shared = types.Where(type => type.HasValue).Select(type => type.Value).Distinct().ToList();
            if (shared.Count != 1 || types.Any(type => !type.HasValue))
            {
                result.Error = "Activities in a group must share the same type.";
                return result;
            }

            if (groupType.HasValue && groupType.Value != shared[0])
            {
                result.Error = "Activities in a group must share the same type.";
                return result;
            }

            if (!groupType.HasValue)
            {
                using var lockType = new SqlCommand(@"
UPDATE projects.ActivityGroups
SET ActivityTypeId = @TypeId
WHERE Id = @Id
  AND ProjectId = @ProjectId
  AND ActivityTypeId IS NULL", _connection);
                lockType.Parameters.AddInt("TypeId", shared[0]);
                lockType.Parameters.AddInt("Id", groupId);
                lockType.Parameters.AddInt("ProjectId", projectId);
                await lockType.ExecuteNonQueryAsync();
            }

            return result;
        }

        public async Task AlignAfterTypeChangeAsync(int projectId, int activityId, int groupId, int typeId)
        {
            if (_connection.State != ConnectionState.Closed)
            {
                _connection.Close();
            }

            _connection.Open();
            try
            {
                var types = new List<int?>();
                using (var members = new SqlCommand(@"
SELECT ActivityTypeId
FROM projects.Activities
WHERE ProjectId = @ProjectId
  AND ActivityGroupId = @GroupId
  AND IsDeleted = 0", _connection))
                {
                    members.Parameters.AddInt("ProjectId", projectId);
                    members.Parameters.AddInt("GroupId", groupId);
                    using var reader = await members.ExecuteReaderAsync();
                    while (await reader.ReadAsync())
                    {
                        types.Add(reader.ReadNullableIntValue("ActivityTypeId"));
                    }
                }

                var shared = types.Where(type => type.HasValue).Select(type => type.Value).Distinct().ToList();
                if (types.Count > 0 && types.All(type => type.HasValue) && shared.Count == 1 && shared[0] == typeId)
                {
                    using var lockType = new SqlCommand(@"
UPDATE projects.ActivityGroups
SET ActivityTypeId = @TypeId
WHERE Id = @GroupId
  AND ProjectId = @ProjectId", _connection);
                    lockType.Parameters.AddInt("TypeId", typeId);
                    lockType.Parameters.AddInt("GroupId", groupId);
                    lockType.Parameters.AddInt("ProjectId", projectId);
                    await lockType.ExecuteNonQueryAsync();
                    return;
                }

                using var detach = new SqlCommand(@"
UPDATE projects.Activities
SET ActivityGroupId = NULL,
    ModifiedAt = GETDATE()
WHERE Id = @ActivityId
  AND ProjectId = @ProjectId
  AND IsDeleted = 0", _connection);
                detach.Parameters.AddInt("ActivityId", activityId);
                detach.Parameters.AddInt("ProjectId", projectId);
                await detach.ExecuteNonQueryAsync();
                try
                {
                    await ActivityIdentityGuard.EnsureAsync(_connection, null, projectId, new[] { activityId });
                }
                catch (InvalidOperationException)
                {
                    using var restore = new SqlCommand(@"
UPDATE projects.Activities
SET ActivityGroupId = @GroupId,
    ModifiedAt = GETDATE()
WHERE Id = @ActivityId
  AND ProjectId = @ProjectId
  AND IsDeleted = 0", _connection);
                    restore.Parameters.AddInt("GroupId", groupId);
                    restore.Parameters.AddInt("ActivityId", activityId);
                    restore.Parameters.AddInt("ProjectId", projectId);
                    await restore.ExecuteNonQueryAsync();
                    throw;
                }

                await DeleteEmptyGroupsAsync(projectId);
            }
            finally
            {
                _connection.Close();
            }
        }

        public override ActivityGroupEntity PopulateRecord(SqlDataReader reader)
        {
            throw new NotImplementedException();
        }

        private static ActivityGroupResult ReadGroup(SqlDataReader reader)
        {
            return new ActivityGroupResult
            {
                Id = reader.ReadIntValue("Id"),
                ProjectId = reader.ReadIntValue("ProjectId"),
                Name = reader.ReadStringValue("Name"),
                Description = reader.ReadStringValue("Description"),
                TypeId = reader.ReadNullableIntValue("ActivityTypeId"),
                Budget = reader.ReadNullableDecimalValue("Budget"),
                CreatedAt = reader.ReadDateTimeValue("CreatedAt"),
                ModifiedAt = reader.ReadNullableDateTimeValue("ModifiedAt"),
            };
        }

        private static SqlParameter OptionalText(string name, string value)
        {
            return new SqlParameter("@" + name, SqlDbType.NVarChar, -1)
            {
                Value = (object)value ?? DBNull.Value,
            };
        }

        private static string NullIfBlank(string value)
        {
            var text = value?.Trim();
            return string.IsNullOrEmpty(text) ? null : text;
        }
    }
}
