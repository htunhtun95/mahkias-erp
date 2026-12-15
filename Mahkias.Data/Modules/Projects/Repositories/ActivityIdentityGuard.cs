using Mahkias.Core.Helpers;
using Microsoft.Data.SqlClient;
using System.Data;
using System.Linq;

namespace Mahkias.Data.Modules.Projects.Repositories
{
    internal static class ActivityIdentityGuard
    {
        public const int DuplicateNumber = 51020;

        public static async Task EnsureAsync(SqlConnection connection, SqlTransaction transaction, int projectId, IReadOnlyCollection<int>? activityIds = null)
        {
            using var command = new SqlCommand("dbo.ValidateActivityIdentities", connection, transaction)
            {
                CommandType = CommandType.StoredProcedure
            };
            command.Parameters.AddInt("ProjectId", projectId);
            if (activityIds != null)
            {
                var ids = string.Join(",", activityIds.Where(id => id > 0).Distinct());
                if (string.IsNullOrEmpty(ids))
                {
                    return;
                }

                command.Parameters.AddNVarCharMax("ActivityIds", ids, false);
            }
            try
            {
                await command.ExecuteNonQueryAsync();
            }
            catch (SqlException ex) when (ex.Number == DuplicateNumber)
            {
                throw new InvalidOperationException(ex.Message);
            }
        }

        public static async Task<int> ScalarAsync(SqlCommand command)
        {
            try
            {
                var value = await command.ExecuteScalarAsync();
                if (value == null || value == DBNull.Value)
                {
                    return 0;
                }

                return Convert.ToInt32(value);
            }
            catch (SqlException ex) when (ex.Number == DuplicateNumber)
            {
                throw new InvalidOperationException(ex.Message);
            }
        }
    }
}
