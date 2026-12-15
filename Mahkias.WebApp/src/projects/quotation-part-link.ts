import { Activity, ActivityLabel } from '../core/services/project-api.service';
import { keepsSelectedMain, splitAlternativePartNumbers } from './part-numbers';
import { matchQuotationScope } from './quotation-map';

export interface QuotationPartLink {
  partId: number | null;
  linkPart: boolean;
}

export interface QuotationPartEntry {
  partNo: string;
  partId: number | null;
  pickedPartNo?: string | null;
  activityId?: number | null;
}

export interface ProjectQuotationPartEntry extends QuotationPartEntry {
  dsnNo: string;
  activityId: number | null;
}

export interface ProjectQuotationPartScope {
  activities: Activity[];
  labels: ActivityLabel[];
  typeId: number | null;
  scopeLabelId: number | null;
  listedOnProject: boolean;
}

/** Standalone add and edit: a catalog pick reuses that part; a typed number uses the existing create path. */
export function standaloneQuotationPartLink(entry: QuotationPartEntry, listedOnProject = false): QuotationPartLink {
  const linked = entry.activityId != null && entry.activityId > 0;
  return {
    partId: pickedPartId(entry),
    linkPart: !linked && singlePart(entry.partNo) && !listedOnProject,
  };
}

/**
 * Project add, edit, and import.
 * A line mapped by type, label scope, DSN, and part uses the activity part and does not create a catalog part.
 * Extend the mapped branch when New versus existing part choices are added.
 * Unmapped lines keep the previous catalog lookup.
 */
export function projectQuotationPartLink(entry: ProjectQuotationPartEntry, scope: ProjectQuotationPartScope): QuotationPartLink {
  const partId = pickedPartId(entry);
  if (mappedProjectActivity(entry, scope) != null) {
    return { partId, linkPart: false };
  }
  return {
    partId,
    linkPart: singlePart(entry.partNo) && !scope.listedOnProject,
  };
}

function mappedProjectActivity(entry: ProjectQuotationPartEntry, scope: ProjectQuotationPartScope): number | null {
  if (entry.activityId != null && entry.activityId > 0) {
    return entry.activityId;
  }
  return matchQuotationScope(
    entry.dsnNo,
    entry.partNo,
    scope.activities,
    scope.labels,
    scope.typeId,
    '',
    scope.scopeLabelId,
  ).activityId;
}

function pickedPartId(entry: QuotationPartEntry): number | null {
  const id = keepsSelectedMain(entry.partNo, entry.pickedPartNo) ? entry.partId : null;
  return id != null && id > 0 ? id : null;
}

function singlePart(partNo: string | null | undefined): boolean {
  const part = (partNo ?? '').trim();
  return part.length > 0 && splitAlternativePartNumbers(part).length <= 1;
}
