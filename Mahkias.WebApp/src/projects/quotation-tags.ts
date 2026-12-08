export function parseTags(value: string | null | undefined): string[] {
  const text = (value ?? '').trim();
  if (!text) {
    return [];
  }
  const parsed = tryParseTagArray(text);
  return normalizeTagList(parsed ?? [text]);
}

export function serializeTags(values: string[] | null | undefined): string {
  const tags = normalizeTagList(values ?? []);
  return tags.length ? JSON.stringify(tags) : '';
}

export function formatTags(value: string | null | undefined): string {
  return parseTags(value).join('|');
}

export function normalizeTagList(values: string[]): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const tag = (value ?? '').trim();
    const key = tag.toLocaleLowerCase();
    if (!tag || seen.has(key)) {
      continue;
    }
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

function tryParseTagArray(text: string): string[] | null {
  if (!text.startsWith('[')) {
    return null;
  }
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const tags: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        tags.push(item);
      } else if (item == null) {
        tags.push('');
      } else {
        return null;
      }
    }
    return tags;
  } catch {
    return null;
  }
}
