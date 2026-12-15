export interface InheritedActivityType {
  id: number | null;
  manual: boolean;
}

export function inheritedActivityType(
  saved: number | null | undefined,
  quotationTypeId: number | null,
  fallback: number | null,
): InheritedActivityType {
  if (saved != null && saved > 0 && saved !== quotationTypeId) {
    return { id: saved, manual: true };
  }
  if (saved != null && saved > 0) {
    return { id: saved, manual: false };
  }
  const inherited = quotationTypeId ?? (fallback != null && fallback > 0 ? fallback : null);
  return { id: inherited, manual: false };
}
