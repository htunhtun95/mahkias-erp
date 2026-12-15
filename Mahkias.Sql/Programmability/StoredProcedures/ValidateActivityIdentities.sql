-- Case-sensitive DSN and main part checks inside one activity type.
-- The part key is the first piece of dbo.SplitAlternativePartNumbers, so an alternate does not make a different identity.
-- No label and IsCategory = 0 labels share one bucket. Each IsCategory = 1 label is its own bucket.
CREATE PROCEDURE [dbo].[ValidateActivityIdentities]
(
    @ProjectId INT,
    @ActivityIds NVARCHAR(MAX) = NULL
)
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @Dsn NVARCHAR(100);
    DECLARE @Part NVARCHAR(4000);
    DECLARE @ScopeId INT;

    ;WITH Members AS (
        SELECT
            A.Id,
            A.ActivityTypeId AS TypeId,
            A.ActivityGroupId,
            Dsn = LTRIM(RTRIM(A.DSNNo)),
            Part = Main.PartValue
        FROM projects.Activities AS A
        CROSS APPLY (
            SELECT TOP (1) PartValue = LEFT(LTRIM(RTRIM(S.PartValue)), 4000)
            FROM dbo.SplitAlternativePartNumbers(A.PartNo) AS S
            ORDER BY S.SortOrder
        ) AS Main
        WHERE A.ProjectId = @ProjectId
          AND A.IsDeleted = 0
          AND A.ActivityTypeId IS NOT NULL
          AND NULLIF(LTRIM(RTRIM(A.DSNNo)), N'') IS NOT NULL
          AND NULLIF(Main.PartValue, N'') IS NOT NULL
    ),
    NonCategory AS (
        SELECT M.Id AS ActivityId, L.Id AS LabelId
        FROM Members AS M
        INNER JOIN projects.ActivityLabelActivities AS LA ON LA.ActivityId = M.Id
        INNER JOIN projects.ActivityLabels AS L
            ON L.Id = LA.ActivityLabelId
           AND L.IsCategory = 1
           AND L.ActivityTypeId = M.TypeId
        UNION
        SELECT M.Id, L.Id
        FROM Members AS M
        INNER JOIN projects.ActivityLabelGroups AS LG ON LG.ActivityGroupId = M.ActivityGroupId
        INNER JOIN projects.ActivityLabels AS L
            ON L.Id = LG.ActivityLabelId
           AND L.IsCategory = 1
           AND L.ActivityTypeId = M.TypeId
        WHERE M.ActivityGroupId IS NOT NULL
    ),
    Scoped AS (
        SELECT
            M.Id,
            M.TypeId,
            Dsn = M.Dsn COLLATE Latin1_General_BIN2,
            Part = M.Part COLLATE Latin1_General_BIN2,
            N.LabelId AS ScopeId
        FROM Members AS M
        INNER JOIN NonCategory AS N ON N.ActivityId = M.Id
        UNION ALL
        SELECT
            M.Id,
            M.TypeId,
            M.Dsn COLLATE Latin1_General_BIN2,
            M.Part COLLATE Latin1_General_BIN2,
            CAST(NULL AS INT)
        FROM Members AS M
        WHERE NOT EXISTS (
            SELECT 1 FROM NonCategory AS N WHERE N.ActivityId = M.Id
        )
    ),
    Duplicates AS (
        SELECT S.TypeId, S.ScopeId, S.Dsn, S.Part
        FROM Scoped AS S
        GROUP BY S.TypeId, S.ScopeId, S.Dsn, S.Part
        HAVING COUNT(*) > 1
    )
    SELECT TOP (1)
        @Dsn = D.Dsn,
        @Part = D.Part,
        @ScopeId = D.ScopeId
    FROM Duplicates AS D
    WHERE @ActivityIds IS NULL
       OR EXISTS (
            SELECT 1
            FROM Scoped AS Hit
            WHERE Hit.TypeId = D.TypeId
              AND ((Hit.ScopeId = D.ScopeId) OR (Hit.ScopeId IS NULL AND D.ScopeId IS NULL))
              AND Hit.Dsn = D.Dsn
              AND Hit.Part = D.Part
              AND EXISTS (
                  SELECT 1
                  FROM STRING_SPLIT(@ActivityIds, N',') AS Wanted
                  WHERE TRY_CAST(Wanted.value AS INT) = Hit.Id
              )
       );

    IF @Dsn IS NOT NULL
    BEGIN
        DECLARE @Message NVARCHAR(800) = CASE
            WHEN @ScopeId IS NULL THEN N'DSN ' + @Dsn + N' and part ' + LEFT(@Part, 400) + N' already exist for this type among activities with no label or a non-category label.'
            ELSE N'DSN ' + @Dsn + N' and part ' + LEFT(@Part, 400) + N' already exist for this type in the same label scope.'
        END;
        THROW 51020, @Message, 1;
    END
END
