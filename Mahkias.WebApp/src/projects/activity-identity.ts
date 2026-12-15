import { Activity, ActivityLabel } from '../core/services/project-api.service';
import { splitAlternativePartNumbers } from './part-numbers';

export interface IdentityActivity {
  id: number;
  typeId?: number | null;
  activityGroupId?: number | null;
  dsnNo?: string | null;
  partNo?: string | null;
}

export interface IdentityLabel {
  id: number;
  name: string;
  typeId: number;
  isCategory?: boolean;
  activityIds?: number[];
  activityGroupIds?: number[];
}

export function isCategoryScope(label: { isCategory?: boolean | null }): boolean {
  return label.isCategory !== false;
}

export function pendingCategoryLabel(projectId: number, name: string, typeId: number, id = -1, isCategory = true): ActivityLabel {
  return {
    id,
    projectId,
    name,
    typeId,
    isCategory,
    activityIds: [],
    activityGroupIds: [],
  };
}

export function identityConflictMessage(activities: IdentityActivity[], labels: IdentityLabel[]): string | null {
  const seen = new Map<string, { dsn: string; part: string; scope: string | null }>();
  for (const activity of activities) {
    const dsn = (activity.dsnNo ?? '').trim();
    const part = identityPart(activity.partNo);
    if (!dsn || !part || activity.typeId == null) {
      continue;
    }

    for (const scope of identityScopes(activity, labels)) {
      const key = `${activity.typeId}\u0000${scope.id ?? ''}\u0000${dsn}\u0000${part}`;
      if (seen.has(key)) {
        return scope.name
          ? `DSN ${dsn} and part ${part} already exist for this type in ${scope.name}.`
          : `DSN ${dsn} and part ${part} already exist for this type among activities with no label or a non-category label.`;
      }
      seen.set(key, { dsn, part, scope: scope.name });
    }
  }

  return null;
}

export function newActivityIdentityConflict(
  activities: IdentityActivity[],
  labels: IdentityLabel[],
  rows: Array<{ dsnNo?: string | null; partNo?: string | null; typeId?: number | null; label?: string | null }>,
): string | null {
  const nextLabels = labels.map((label) => ({
    ...label,
    activityIds: [...(label.activityIds ?? [])],
    activityGroupIds: [...(label.activityGroupIds ?? [])],
  }));
  const incoming: IdentityActivity[] = [];
  let nextId = -1;
  let nextLabelId = -1000001;
  for (const row of rows) {
    const id = nextId;
    nextId -= 1;
    const typeId = row.typeId == null ? null : Number(row.typeId);
    const name = (row.label ?? '').trim();
    if (name && typeId != null) {
      let match = nextLabels.find((label) => label.typeId === typeId && label.name.trim().toLowerCase() === name.toLowerCase());
      if (!match) {
        match = pendingCategoryLabel(0, name, typeId, nextLabelId);
        nextLabelId -= 1;
        nextLabels.push(match);
      }
      if (isCategoryScope(match)) {
        match.activityIds = [...(match.activityIds ?? []), id];
      }
    }
    incoming.push({
      id,
      typeId,
      activityGroupId: null,
      dsnNo: row.dsnNo,
      partNo: row.partNo,
    });
  }

  return identityConflictMessage([...activities, ...incoming], nextLabels);
}

export function activitiesAfterGroupMove(activities: Activity[], activityIds: number[], groupId: number | null): Activity[] {
  const moving = new Set(activityIds);
  return activities.map((activity) => moving.has(activity.id) ? { ...activity, activityGroupId: groupId } : activity);
}

export function categoryPromotionConflict(
  activities: IdentityActivity[],
  labels: IdentityLabel[],
  labelId: number,
  isCategory: boolean,
): string | null {
  const label = labels.find((item) => item.id === labelId);
  if (!label || isCategoryScope(label) === isCategory) {
    return null;
  }

  const nextLabels = labels.map((item) => item.id === labelId ? { ...item, isCategory } : item);
  return identityConflictMessage(activities, nextLabels);
}

export function labelsAfterRemoval(
  labels: ActivityLabel[],
  activityIds: number[],
  groupIds: number[],
  labelId: number | null,
): ActivityLabel[] {
  const activities = new Set(activityIds);
  const groups = new Set(groupIds);
  return labels.map((label) => {
    if (labelId != null && label.id !== labelId) {
      return label;
    }
    return {
      ...label,
      activityIds: (label.activityIds ?? []).filter((id) => !activities.has(id)),
      activityGroupIds: (label.activityGroupIds ?? []).filter((id) => !groups.has(id)),
    };
  });
}

export function labelsWithDirectMembers(labels: ActivityLabel[], labelId: number, activityIds: number[]): ActivityLabel[] {
  const adding = activityIds.filter((id) => id > 0);
  return labels.map((label) => label.id === labelId
    ? { ...label, activityIds: [...new Set([...(label.activityIds ?? []), ...adding])] }
    : label);
}

export function labelsAfterAssignment(
  labels: ActivityLabel[],
  activityIds: number[],
  groupIds: number[],
  labelIds: number[],
): ActivityLabel[] {
  const activities = new Set(activityIds);
  const groups = new Set(groupIds);
  const selected = new Set(labelIds);
  return labels.map((label) => ({
    ...label,
    activityIds: [
      ...(label.activityIds ?? []).filter((id) => !activities.has(id)),
      ...(selected.has(label.id) ? activityIds : []),
    ],
    activityGroupIds: [
      ...(label.activityGroupIds ?? []).filter((id) => !groups.has(id)),
      ...(selected.has(label.id) ? groupIds : []),
    ],
  }));
}

function identityPart(partNo: string | null | undefined): string {
  return (splitAlternativePartNumbers(partNo)[0]?.value ?? '').trim();
}

function identityScopes(activity: IdentityActivity, labels: IdentityLabel[]): Array<{ id: number | null; name: string | null }> {
  const scopes = labels.filter((label) =>
    isCategoryScope(label)
    && label.typeId === activity.typeId
    && (
      (label.activityIds ?? []).includes(activity.id)
      || (activity.activityGroupId != null && (label.activityGroupIds ?? []).includes(activity.activityGroupId))
    ));
  if (!scopes.length) {
    return [{ id: null, name: null }];
  }
  return scopes.map((label) => ({ id: label.id, name: label.name }));
}
