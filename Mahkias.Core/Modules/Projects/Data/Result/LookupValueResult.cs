namespace Mahkias.Core.Modules.Projects.Data.Result
{
    public class LookupValueResult
    {
        public int Id { get; set; }

        public string Name { get; set; }

        public string Code { get; set; }

        public bool IsDefault { get; set; }
    }

    public class TagTypeResult
    {
        public int Id { get; set; }

        public string Name { get; set; }
    }
}
