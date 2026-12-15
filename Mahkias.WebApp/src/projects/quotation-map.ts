import { Activity, ActivityGroup, ActivityLabel, ActivityType, QuotationItemInput } from '../core/services/project-api.service';
import { isCategoryScope } from './activity-identity';
import { activityHasLabel } from './project/tabs/project-activities-tab/activity-structure';
import { splitAlternativePartNumbers } from './part-numbers';

export interface AllocationSlice {
  activityId: number;
  dsnNo: string;
  quantity: number;
  required: number;
}

export interface AllocatedLine {
  dsnNo: string;
  partNo: string;
  activityIds: number[];
  manual: boolean;
  allocations: AllocationSlice[];
  groupId: number | null;
}

export interface PartSuggestion {
  kind: 'part' | 'group';
  label: string;
  value: string;
  groupId: number | null;
}

export interface ActivitySuggestion {
  activityId: number;
  dsnNo: string;
  partNo: string;
  label: string;
  role: 'primary' | 'alternate';
  description: string;
  source?: 'activity' | 'part';
  partId?: number | null;
  group?: string;
}

export function activitySuggestions(query: string, activities: Activity[]): ActivitySuggestion[] {
  const text = (query ?? '').trim().toLowerCase();
  const items: ActivitySuggestion[] = [];
  const seen = new Set<string>();
  for (const activity of activities ?? []) {
    const dsn = (activity.dsnNo ?? '').trim();
    const description = (activity.description ?? '').trim();
    for (const entry of suggestionPartEntries(activity)) {
      const key = `${activity.id}|${entry.part.toLowerCase()}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const label = [dsn, entry.part].filter((value) => value.length > 0).join(' - ');
      const haystack = `${dsn} ${entry.part} ${description} ${label}`.toLowerCase();
      if (text && !haystack.includes(text)) {
        continue;
      }
      items.push({
        activityId: activity.id,
        dsnNo: dsn,
        partNo: entry.part,
        label,
        role: entry.role,
        description,
      });
    }
  }
  items.sort((left, right) => {
    const dsn = left.dsnNo.localeCompare(right.dsnNo, undefined, { numeric: true, sensitivity: 'base' });
    if (dsn !== 0) {
      return dsn;
    }
    if (left.role !== right.role) {
      return left.role === 'primary' ? -1 : 1;
    }
    return left.partNo.localeCompare(right.partNo, undefined, { numeric: true, sensitivity: 'base' });
  });
  return items.slice(0, 12);
}

function suggestionPartEntries(activity: Activity): { part: string; role: 'primary' | 'alternate' }[] {
  const entries: { part: string; role: 'primary' | 'alternate' }[] = [];
  const seen = new Set<string>();
  const add = (part: string, role: 'primary' | 'alternate') => {
    const key = part.toLowerCase();
    if (!part || seen.has(key)) {
      return;
    }
    seen.add(key);
    entries.push({ part, role });
  };
  add((activity.mainPartNo ?? '').trim(), 'primary');
  for (const value of activity.alternativePartNos ?? []) {
    add((value ?? '').trim(), 'alternate');
  }
  if (!entries.length) {
    add((activity.partNo ?? '').trim(), 'primary');
  }
  return entries;
}

export function partSuggestions(query: string, activities: Activity[], groups: ActivityGroup[]): PartSuggestion[] {
  const text = (query ?? '').trim().toLowerCase();
  const parts = new Map<string, string>();
  for (const activity of activities) {
    for (const value of [activity.mainPartNo, activity.partNo, ...(activity.alternativePartNos ?? [])]) {
      const part = (value ?? '').trim();
      const key = part.toLowerCase();
      if (part && !parts.has(key)) {
        parts.set(key, part);
      }
    }
  }
  const partHits = [...parts.values()]
    .filter((part) => !text || part.toLowerCase().includes(text))
    .sort((left, right) => left.localeCompare(right))
    .slice(0, 8)
    .map((part) => ({ kind: 'part' as const, label: part, value: part, groupId: null }));
  const groupHits = (groups ?? [])
    .filter((group) => (group.name ?? '').trim() && (!text || group.name.toLowerCase().includes(text)))
    .slice(0, 8)
    .map((group) => ({
      kind: 'group' as const,
      label: `Group: ${group.name.trim()}`,
      value: group.name.trim(),
      groupId: group.id,
    }));
  return [...partHits, ...groupHits];
}

export function applyAllocation(line: AllocatedLine, quantity: number, activities: Activity[], edited: 'dsn' | 'part' | 'qty' | 'manual' | 'group'): void {
  const quoted = quantity >= 1 ? quantity : 0;
  if (!(line.partNo ?? '').trim() && !(line.dsnNo ?? '').trim()) {
    line.activityIds = [];
    line.allocations = [];
    line.manual = false;
    line.groupId = null;
    return;
  }
  if (edited === 'dsn' || edited === 'part' || edited === 'group') {
    line.manual = false;
  }

  const dsnHits = activitiesMatchingDsn(line.dsnNo, activities);
  if (edited === 'dsn' && dsnHits.length > 0) {
    line.groupId = null;
  }
  if (line.groupId != null && !line.manual) {
    const pool = sortByDsn(activities.filter((activity) => activity.activityGroupId === line.groupId));
    line.allocations = allocateQuantity(quoted, pool);
    line.activityIds = line.allocations.map((slice) => slice.activityId);
    if (pool.length === 1 && line.allocations.length === 1 && !(line.dsnNo ?? '').trim()) {
      line.dsnNo = line.allocations[0].dsnNo;
    }
    return;
  }

  const candidates = matchCandidates(line.dsnNo, line.partNo, activities);
  const pool = line.manual
    ? sortByDsn(activities.filter((activity) => line.activityIds.includes(activity.id)))
    : candidates;
  line.allocations = allocateQuantity(quoted, pool);
  if (!line.manual) {
    line.activityIds = line.allocations.map((slice) => slice.activityId);
    if (candidates.length === 1 && line.allocations.length === 1 && (edited === 'part' || !(line.dsnNo ?? '').trim())) {
      line.dsnNo = line.allocations[0].dsnNo;
    }
  } else if (line.activityIds.length === 1) {
    const selected = activities.find((activity) => activity.id === line.activityIds[0]);
    if (selected) {
      line.dsnNo = (selected.dsnNo ?? '').trim();
    }
  }
}

export function excessQuantity(quantity: number, allocations: AllocationSlice[]): number {
  const required = allocations.reduce((sum, slice) => sum + slice.required, 0);
  return quantity > required && allocations.length > 0 ? quantity - required : 0;
}

export function excessLabel(quantity: number, allocations: AllocationSlice[]): string {
  const excess = excessQuantity(quantity, allocations);
  return excess > 0 ? `Excess Qty (+${excess})` : '';
}

export function allocationSummary(allocations: AllocationSlice[]): string {
  if (allocations.length < 2) {
    return '';
  }
  return allocations.map((slice) => `${slice.dsnNo || 'DSN'} × ${slice.quantity}`).join(', ');
}

export function allocatedItems(line: {
  dsnNo: string;
  partNo: string;
  description: string;
  unitPrice: number | null;
  quantity: number;
  totalPrice: number | null;
  allocations: AllocationSlice[];
}): QuotationItemInput[] {
  const partNo = line.partNo.trim();
  const description = line.description.trim();
  const slices = line.allocations.filter((slice) => slice.quantity > 0);
  if (slices.length === 0) {
    return [{
      dsnNo: line.dsnNo.trim(),
      partNo,
      description,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      totalPrice: line.totalPrice,
      activityId: null,
      activityGroupId: null,
    }];
  }
  if (slices.length === 1) {
    return [{
      dsnNo: slices[0].dsnNo || line.dsnNo.trim(),
      partNo,
      description,
      unitPrice: line.unitPrice,
      quantity: slices[0].quantity,
      totalPrice: line.totalPrice,
      activityId: slices[0].activityId,
      activityGroupId: null,
    }];
  }

  let remaining = line.totalPrice ?? 0;
  return slices.map((slice, index) => {
    const last = index === slices.length - 1;
    let totalPrice = line.totalPrice;
    if (line.totalPrice != null && line.quantity > 0) {
      totalPrice = last ? round4(remaining) : round4((line.totalPrice * slice.quantity) / line.quantity);
      if (!last) {
        remaining = round4(remaining - (totalPrice ?? 0));
      }
    } else if (line.unitPrice != null) {
      totalPrice = round4(line.unitPrice * slice.quantity);
    }
    return {
      dsnNo: slice.dsnNo,
      partNo,
      description,
      unitPrice: line.unitPrice,
      quantity: slice.quantity,
      totalPrice,
      activityId: slice.activityId,
      activityGroupId: null,
    };
  });
}

export interface QuotationScopeMatch {
  activityId: number | null;
  error: string | null;
}

export function mainPartKey(partNo: string | null | undefined): string {
  return (splitAlternativePartNumbers(partNo)[0]?.value ?? '').trim();
}

export function activityInMappingScope(
  activity: Activity,
  labels: ActivityLabel[],
  typeId: number | null,
  scopeLabelId: number | null,
): boolean {
  if (typeId != null && activity.typeId !== typeId) {
    return false;
  }
  const scopes = categoryScopes(activity, labels, typeId);
  if (scopeLabelId == null) {
    return scopes.length === 0;
  }
  return scopes.some((label) => label.id === scopeLabelId);
}

export function projectActivityTypeIds(activities: Activity[]): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const activity of activities ?? []) {
    const typeId = activity.typeId;
    if (typeId != null && typeId > 0 && !seen.has(typeId)) {
      seen.add(typeId);
      ids.push(typeId);
    }
  }
  return ids;
}

export function quotationTypesForProject(types: ActivityType[], projectTypeIds: number[], linked: boolean): ActivityType[] {
  if (!linked || projectTypeIds.length === 0) {
    return types;
  }
  const used = new Set(projectTypeIds);
  const matched = types.filter((type) => used.has(type.id));
  return matched.length ? matched : types;
}

export function scopeLabelsForType(labels: ActivityLabel[], typeId: number | null): ActivityLabel[] {
  if (typeId == null) {
    return [];
  }
  return labels
    .filter((label) => label.typeId === typeId && isCategoryScope(label))
    .sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id);
}

export interface QuotationScopeIndex {
  typeIds: number[];
  scopeIdsByActivity: Map<number, number[]>;
}

export function buildQuotationScopeIndex(activities: Activity[], labels: ActivityLabel[]): QuotationScopeIndex {
  const typeIds: number[] = [];
  const seenTypes = new Set<number>();
  const scopeIdsByActivity = new Map<number, number[]>();
  const categoryScopes = (labels ?? []).filter((label) => isCategoryScope(label)).map((label) => ({
    id: label.id,
    typeId: label.typeId,
    activityIds: new Set(label.activityIds ?? []),
    groupIds: new Set(label.activityGroupIds ?? []),
  }));
  for (const activity of activities ?? []) {
    if (activity.typeId != null && activity.typeId > 0 && !seenTypes.has(activity.typeId)) {
      seenTypes.add(activity.typeId);
      typeIds.push(activity.typeId);
    }
    if (!categoryScopes.length) {
      continue;
    }
    const ids: number[] = [];
    for (const label of categoryScopes) {
      if (label.typeId !== activity.typeId) {
        continue;
      }
      const grouped = activity.activityGroupId != null && label.groupIds.has(activity.activityGroupId);
      if (label.activityIds.has(activity.id) || grouped) {
        ids.push(label.id);
      }
    }
    if (ids.length) {
      scopeIdsByActivity.set(activity.id, ids);
    }
  }
  return { typeIds, scopeIdsByActivity };
}

export function activityInScopeIndex(
  activity: Activity,
  index: QuotationScopeIndex,
  typeId: number | null,
  scopeLabelId: number | null,
): boolean {
  if (typeId != null && activity.typeId !== typeId) {
    return false;
  }
  const scopes = index.scopeIdsByActivity.get(activity.id);
  if (scopeLabelId == null) {
    return !scopes?.length;
  }
  return !!scopes?.includes(scopeLabelId);
}

export function activitiesInQuotationScope(
  activities: Activity[],
  index: QuotationScopeIndex,
  typeId: number | null,
  scopeLabelId: number | null,
): Activity[] {
  const matched: Activity[] = [];
  for (const activity of activities ?? []) {
    if (activityInScopeIndex(activity, index, typeId, scopeLabelId)) {
      matched.push(activity);
    }
  }
  return matched;
}

export interface QuotationIdentityHit {
  activityId: number;
  scopeIds: number[];
}

export interface QuotationTypeCatalog {
  typeId: number;
  categoryLabelIds: Set<number>;
  scopeLabels: ActivityLabel[];
  activitiesByScope: Map<number | null, Activity[]>;
  identityByScope: Map<string, number[]>;
  identityHits: Map<string, QuotationIdentityHit[]>;
}

export function buildQuotationTypeCatalog(
  activities: Activity[],
  labels: ActivityLabel[],
  typeId: number,
  scopeIndex: QuotationScopeIndex,
): QuotationTypeCatalog {
  const categoryLabelIds = new Set<number>();
  const scopeLabels: ActivityLabel[] = [];
  for (const label of labels ?? []) {
    if (label.typeId !== typeId || !isCategoryScope(label)) {
      continue;
    }
    scopeLabels.push(label);
    categoryLabelIds.add(label.id);
  }
  scopeLabels.sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id);

  const activitiesByScope = new Map<number | null, Activity[]>();
  const identityByScope = new Map<string, number[]>();
  const identityHits = new Map<string, QuotationIdentityHit[]>();
  const scoped: Activity[] = [];
  for (const activity of activities ?? []) {
    if (activity.typeId !== typeId) {
      continue;
    }
    scoped.push(activity);
    const scopeIds = scopeIndex.scopeIdsByActivity.get(activity.id) ?? [];
    const buckets: Array<number | null> = scopeIds.length ? scopeIds : [null];
    for (const scopeId of buckets) {
      const list = activitiesByScope.get(scopeId);
      if (list) {
        list.push(activity);
      } else {
        activitiesByScope.set(scopeId, [activity]);
      }
    }
    const dsn = (activity.dsnNo ?? '').trim();
    const part = mainPartKey(activity.mainPartNo || activity.partNo);
    if (!dsn || !part) {
      continue;
    }
    const identity = identityLookupKey(dsn, part);
    const hit = { activityId: activity.id, scopeIds };
    const hits = identityHits.get(identity);
    if (hits) {
      hits.push(hit);
    } else {
      identityHits.set(identity, [hit]);
    }
    for (const scopeId of buckets) {
      const key = scopeIdentityKey(scopeId, identity);
      const ids = identityByScope.get(key);
      if (ids) {
        ids.push(activity.id);
      } else {
        identityByScope.set(key, [activity.id]);
      }
    }
  }
  for (const list of activitiesByScope.values()) {
    list.sort(compareActivitiesByDsn);
  }
  return { typeId, categoryLabelIds, scopeLabels, activitiesByScope, identityByScope, identityHits };
}

export function matchIndexedQuotationScope(
  catalog: QuotationTypeCatalog,
  dsnNo: string,
  partNo: string,
  labels: ActivityLabel[],
  rowLabel: string | null | undefined,
  scopeLabelId: number | null,
): QuotationScopeMatch {
  const dsn = (dsnNo ?? '').trim();
  const part = mainPartKey(partNo);
  if (!dsn || !part) {
    return { activityId: directActivityId(dsnNo, partNo, catalog.activitiesByScope.get(scopeLabelId) ?? []), error: null };
  }
  const resolved = resolveScopeLabel(rowLabel, scopeLabelId, labels ?? [], catalog.typeId);
  if (resolved.error) {
    return { activityId: null, error: resolved.error };
  }
  const hits = catalog.identityHits.get(identityLookupKey(dsn, part)) ?? [];
  const chosenIds = catalog.identityByScope.get(scopeIdentityKey(resolved.id, identityLookupKey(dsn, part))) ?? [];
  if (hits.length <= 1) {
    return { activityId: chosenIds[0] ?? null, error: null };
  }
  if (chosenIds.length === 1) {
    return { activityId: chosenIds[0], error: null };
  }
  const names = indexedScopeNames(hits, catalog);
  if (chosenIds.length === 0) {
    const requested = (rowLabel ?? '').trim();
    if (!requested && scopeLabelId == null) {
      return { activityId: null, error: `Label is required for DSN ${dsn} and part ${part}. It matches ${names}.` };
    }
    const chosenName = resolved.id == null ? 'General' : catalog.scopeLabels.find((label) => label.id === resolved.id)?.name ?? 'that label';
    return { activityId: null, error: `Label ${chosenName} does not include DSN ${dsn} and part ${part} for this type. It matches ${names}.` };
  }
  const chosenName = resolved.id == null ? 'General' : catalog.scopeLabels.find((label) => label.id === resolved.id)?.name ?? 'that label';
  return { activityId: null, error: `DSN ${dsn} and part ${part} match more than one activity in ${chosenName}.` };
}

function identityLookupKey(dsn: string, part: string): string {
  return `${dsn}\n${part}`;
}

function scopeIdentityKey(scopeId: number | null, identity: string): string {
  return `${scopeId ?? ''}\n${identity}`;
}

function indexedScopeNames(hits: QuotationIdentityHit[], catalog: QuotationTypeCatalog): string {
  const names = new Set<string>();
  const labels = new Map(catalog.scopeLabels.map((label) => [label.id, label.name]));
  for (const hit of hits) {
    if (!hit.scopeIds.length) {
      names.add('General');
      continue;
    }
    for (const id of hit.scopeIds) {
      names.add(labels.get(id) ?? 'label');
    }
  }
  return [...names].join(', ');
}

function compareActivitiesByDsn(left: Activity, right: Activity): number {
  const leftText = (left.dsnNo ?? '').trim().toLowerCase();
  const rightText = (right.dsnNo ?? '').trim().toLowerCase();
  const leftNum = /^\d+$/.test(leftText) ? Number(leftText) : Number.MAX_SAFE_INTEGER;
  const rightNum = /^\d+$/.test(rightText) ? Number(rightText) : Number.MAX_SAFE_INTEGER;
  if (leftNum !== rightNum) {
    return leftNum - rightNum;
  }
  if (leftText !== rightText) {
    return leftText < rightText ? -1 : 1;
  }
  return left.id - right.id;
}

export function matchQuotationScope(
  dsnNo: string,
  partNo: string,
  activities: Activity[],
  labels: ActivityLabel[],
  typeId: number | null,
  rowLabel: string | null | undefined,
  scopeLabelId: number | null,
): QuotationScopeMatch {
  const dsn = (dsnNo ?? '').trim();
  const part = mainPartKey(partNo);
  const pool = (activities ?? []).filter((activity) => activityInMappingScope(activity, labels ?? [], typeId, scopeLabelId));
  if (!dsn || !part || typeId == null) {
    return { activityId: directActivityId(dsnNo, partNo, pool), error: null };
  }

  const resolved = resolveScopeLabel(rowLabel, scopeLabelId, labels ?? [], typeId);
  if (resolved.error) {
    return { activityId: null, error: resolved.error };
  }

  const hits = (activities ?? []).filter((activity) => activity.typeId === typeId && sameIdentity(activity, dsn, part));
  const chosen = hits.filter((activity) => activityInMappingScope(activity, labels ?? [], typeId, resolved.id));
  if (hits.length <= 1) {
    return { activityId: chosen[0]?.id ?? null, error: null };
  }
  if (chosen.length === 1) {
    return { activityId: chosen[0].id, error: null };
  }
  const names = scopeNameList(hits, labels ?? [], typeId);
  if (chosen.length === 0) {
    const requested = (rowLabel ?? '').trim();
    if (!requested && scopeLabelId == null) {
      return {
        activityId: null,
        error: `Label is required for DSN ${dsn} and part ${part}. It matches ${names}.`,
      };
    }
    const chosenName = resolved.id == null
      ? 'General'
      : (labels ?? []).find((label) => label.id === resolved.id)?.name ?? 'that label';
    return {
      activityId: null,
      error: `Label ${chosenName} does not include DSN ${dsn} and part ${part} for this type. It matches ${names}.`,
    };
  }
  const chosenName = resolved.id == null
    ? 'General'
    : (labels ?? []).find((label) => label.id === resolved.id)?.name ?? 'that label';
  return {
    activityId: null,
    error: `DSN ${dsn} and part ${part} match more than one activity in ${chosenName}.`,
  };
}

function resolveScopeLabel(
  rowLabel: string | null | undefined,
  scopeLabelId: number | null,
  labels: ActivityLabel[],
  typeId: number,
): { id: number | null; error: string | null } {
  const text = (rowLabel ?? '').trim();
  if (!text) {
    if (scopeLabelId == null) {
      return { id: null, error: null };
    }
    const selected = labels.find((label) => label.id === scopeLabelId && label.typeId === typeId && isCategoryScope(label));
    return { id: selected ? selected.id : null, error: null };
  }
  const shared = text.toLowerCase();
  if (shared === 'none' || shared === 'general') {
    return { id: null, error: null };
  }
  const named = labels.find((label) => label.typeId === typeId && label.name.trim().toLowerCase() === text.toLowerCase());
  if (!named) {
    return { id: null, error: `Label ${text} does not match a label for this type.` };
  }
  if (!isCategoryScope(named)) {
    return { id: null, error: null };
  }
  return { id: named.id, error: null };
}

function sameIdentity(activity: Activity, dsn: string, part: string): boolean {
  return (activity.dsnNo ?? '').trim() === dsn && mainPartKey(activity.mainPartNo || activity.partNo) === part;
}

function categoryScopes(activity: Activity, labels: ActivityLabel[], typeId: number | null): ActivityLabel[] {
  return labels.filter((label) =>
    isCategoryScope(label)
    && label.typeId === activity.typeId
    && (typeId == null || label.typeId === typeId)
    && activityHasLabel(activity, label));
}

function scopeNameList(activities: Activity[], labels: ActivityLabel[], typeId: number): string {
  const names = new Set<string>();
  for (const activity of activities) {
    const scopes = categoryScopes(activity, labels, typeId);
    if (!scopes.length) {
      names.add('General');
      continue;
    }
    for (const label of scopes) {
      names.add(label.name);
    }
  }
  return [...names].join(', ');
}

export function directActivityId(dsnNo: string, partNo: string, activities: Activity[]): number | null {
  const dsnHits = activitiesMatchingDsn(dsnNo, activities);
  const altHits = activitiesMatchingAlternative(partNo, activities);
  if (dsnHits.length === 1) {
    return dsnHits[0].id;
  }
  if (dsnHits.length > 1) {
    const narrowedAlt = dsnHits.filter((activity) => altHits.some((alt) => alt.id === activity.id));
    if (narrowedAlt.length === 1) {
      return narrowedAlt[0].id;
    }
    const part = (partNo ?? '').trim().toLowerCase();
    const narrowed = dsnHits.filter((activity) => partMatches(activity, part));
    return narrowed.length === 1 ? narrowed[0].id : null;
  }
  if (altHits.length === 1) {
    return altHits[0].id;
  }
  const partHits = activitiesMatchingPart(partNo, activities);
  return partHits.length === 1 ? partHits[0].id : null;
}

function activitiesMatchingAlternative(partNo: string, activities: Activity[]): Activity[] {
  const part = (partNo ?? '').trim().toLowerCase();
  if (!part) {
    return [];
  }
  return activities.filter((activity) => (activity.alternativePartNos ?? []).some((value) => (value ?? '').trim().toLowerCase() === part)
    && (activity.mainPartNo ?? '').trim().toLowerCase() !== part);
}

export function activitiesMatchingPart(partNo: string, activities: Activity[]): Activity[] {
  const part = (partNo ?? '').trim().toLowerCase();
  if (!part) {
    return [];
  }
  return activities.filter((activity) => partMatches(activity, part));
}

export function activityOptionLabel(activity: Activity, activities: Activity[]): string {
  const base = activityBaseLabel(activity);
  const duplicated = activities.filter((item) => activityBaseLabel(item) === base).length > 1;
  return duplicated ? `${base} · #${activity.id}` : base;
}

export function samePartNo(left: string, right: string): boolean {
  const part = (left ?? '').trim().toLowerCase();
  return !!part && part === (right ?? '').trim().toLowerCase();
}

function matchCandidates(dsnNo: string, partNo: string, activities: Activity[]): Activity[] {
  const dsnHits = activitiesMatchingDsn(dsnNo, activities);
  if (dsnHits.length > 0) {
    return sortByDsn(dsnHits);
  }
  return sortByDsn(activitiesMatchingPart(partNo, activities));
}

function allocateQuantity(quantity: number, pool: Activity[]): AllocationSlice[] {
  if (quantity < 1 || pool.length === 0) {
    return [];
  }
  if (pool.length === 1) {
    const activity = pool[0];
    return [{
      activityId: activity.id,
      dsnNo: (activity.dsnNo ?? '').trim(),
      quantity,
      required: requiredQuantity(activity),
    }];
  }

  const slices: AllocationSlice[] = [];
  let remaining = quantity;
  for (let index = 0; index < pool.length; index++) {
    const activity = pool[index];
    const required = requiredQuantity(activity);
    const last = index === pool.length - 1;
    const take = last ? remaining : Math.min(required, remaining);
    if (take > 0) {
      slices.push({
        activityId: activity.id,
        dsnNo: (activity.dsnNo ?? '').trim(),
        quantity: take,
        required,
      });
    }
    remaining -= take;
    if (remaining <= 0 && !last) {
      break;
    }
  }
  return slices;
}

function requiredQuantity(activity: Activity): number {
  if (activity.quantity == null || !Number.isFinite(Number(activity.quantity))) {
    return 1;
  }
  const rounded = Math.round(Number(activity.quantity));
  return rounded < 0 ? 0 : rounded;
}

function sortByDsn(activities: Activity[]): Activity[] {
  return [...activities].sort((left, right) => {
    const leftKey = dsnKey(left.dsnNo);
    const rightKey = dsnKey(right.dsnNo);
    if (leftKey.numeric !== rightKey.numeric) {
      return leftKey.numeric - rightKey.numeric;
    }
    if (leftKey.text !== rightKey.text) {
      return leftKey.text < rightKey.text ? -1 : 1;
    }
    return left.id - right.id;
  });
}

function dsnKey(dsnNo: string | null | undefined): { numeric: number; text: string } {
  const text = (dsnNo ?? '').trim().toLowerCase();
  if (/^\d+$/.test(text)) {
    return { numeric: Number(text), text };
  }
  return { numeric: Number.MAX_SAFE_INTEGER, text };
}

function activitiesMatchingDsn(dsnNo: string, activities: Activity[]): Activity[] {
  const dsn = (dsnNo ?? '').trim().toLowerCase();
  if (!dsn) {
    return [];
  }
  return activities.filter((activity) => (activity.dsnNo ?? '').trim().toLowerCase() === dsn);
}

function activityBaseLabel(activity: Activity): string {
  const dsn = (activity.dsnNo ?? '').trim();
  const part = (activity.mainPartNo || activity.partNo || '').trim();
  if (dsn && part) {
    return `${dsn} · ${part}`;
  }
  return dsn || part || `#${activity.id}`;
}

function partMatches(activity: Activity, part: string): boolean {
  const values = [activity.partNo, activity.mainPartNo ?? '', ...(activity.alternativePartNos ?? [])];
  return values.some((value) => (value ?? '').trim().toLowerCase() === part);
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
