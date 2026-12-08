using System.Text.Json;

namespace Mahkias.Api.Helpers
{
    public static class TagJson
    {
        public static string Normalize(string value)
        {
            return Serialize(Parse(value));
        }

        public static string NormalizeImported(string value)
        {
            var text = value?.Trim();
            if (string.IsNullOrEmpty(text))
            {
                return null;
            }

            if (TryParseArray(text, out var parsed))
            {
                return Serialize(Clean(parsed));
            }

            return Serialize(Clean(text.Split('|')));
        }

        public static List<string> Parse(string value)
        {
            var text = value?.Trim();
            if (string.IsNullOrEmpty(text))
            {
                return new List<string>();
            }

            var source = TryParseArray(text, out var parsed) ? parsed : new List<string> { text };
            return Clean(source);
        }

        private static List<string> Clean(IEnumerable<string> source)
        {
            var tags = new List<string>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in source ?? Array.Empty<string>())
            {
                var tag = item?.Trim();
                if (string.IsNullOrEmpty(tag) || !seen.Add(tag))
                {
                    continue;
                }

                tags.Add(tag);
            }

            return tags;
        }

        private static string Serialize(List<string> tags)
        {
            return tags == null || tags.Count == 0 ? null : JsonSerializer.Serialize(tags);
        }

        private static bool TryParseArray(string text, out List<string> tags)
        {
            tags = null;
            if (!text.StartsWith("["))
            {
                return false;
            }

            try
            {
                using var document = JsonDocument.Parse(text);
                if (document.RootElement.ValueKind != JsonValueKind.Array)
                {
                    return false;
                }

                var parsed = new List<string>();
                foreach (var element in document.RootElement.EnumerateArray())
                {
                    if (element.ValueKind == JsonValueKind.String)
                    {
                        parsed.Add(element.GetString());
                    }
                    else if (element.ValueKind == JsonValueKind.Null)
                    {
                        parsed.Add(null);
                    }
                    else
                    {
                        return false;
                    }
                }

                tags = parsed;
                return true;
            }
            catch (JsonException)
            {
                return false;
            }
        }
    }
}
