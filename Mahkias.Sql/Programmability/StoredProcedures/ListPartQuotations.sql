CREATE PROCEDURE [dbo].[ListPartQuotations]
(
    @PartId INT
)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT
        QuotationItemId = QI.Id,
        QuotationId = Q.Id,
        Q.Code,
        SupplierId = S.Id,
        SupplierName = S.Name,
        Q.SupplierReference,
        QI.PartNo,
        QI.Quantity,
        Unit = COALESCE(NULLIF(LTRIM(RTRIM(U.Code)), N''), NULLIF(LTRIM(RTRIM(U.Name)), N'')),
        QI.Condition,
        QI.UnitPrice,
        QI.TotalPrice,
        CurrencyCode = C.Code,
        CurrencySymbol = C.Symbol,
        Q.QuotedDate,
        Q.ValidUntil,
        Match = CASE WHEN QI.PartId = @PartId THEN N'Main' ELSE N'Alternate' END,
        Projects =
        (
            SELECT
                P.Id AS id,
                label = COALESCE(NULLIF(LTRIM(RTRIM(P.Reference)), N''), P.Name)
            FROM projects.QuotationProjects AS QP
            INNER JOIN projects.Projects AS P
                ON P.Id = QP.ProjectId
               AND P.IsDeleted = 0
            WHERE QP.QuotationId = Q.Id
            ORDER BY label, P.Id
            FOR JSON PATH
        )
    FROM projects.QuotationItems AS QI
    INNER JOIN projects.Quotations AS Q
        ON Q.Id = QI.QuotationId
       AND Q.IsDeleted = 0
    INNER JOIN projects.Suppliers AS S
        ON S.Id = Q.SupplierId
    INNER JOIN dbo.Currencies AS C
        ON C.Id = QI.CurrencyId
    LEFT JOIN dbo.Units AS U
        ON U.Id = QI.UnitId
    WHERE QI.PartId = @PartId
       OR EXISTS
       (
           SELECT 1
           FROM projects.PartAlternates AS L
           WHERE L.PartId = @PartId
             AND L.AlternatePartId = QI.PartId
       )
    ORDER BY TRY_CONVERT(bigint, SUBSTRING(Q.Code, NULLIF(PATINDEX(N'%[0-9]%', Q.Code), 0), 20)) DESC,
             Q.Code DESC,
             QI.Id;
END
