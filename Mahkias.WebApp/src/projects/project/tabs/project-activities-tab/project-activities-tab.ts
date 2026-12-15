import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { forkJoin, of, Subscription, throwError } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { MaterialModule } from '../../../../app/material-module';
import { AutoGrowDirective } from '../../../../core/auto-grow';
import { blockEnterSubmit } from '../../../../core/block-enter-submit';
import { whileBusy } from '../../../../core/while-busy';
import { Activity, ActivityGroup, ActivityLabel, ActivityQuotationLink, ActivityType, LookupValue, PartSuggestion, Project, ProjectApiService, PurchaseOrderTraceLine } from '../../../../core/services/project-api.service';
import { QuotationDataDialog, QuotationDataRow, QuotationDataState } from './quotation-data-dialog';
import { formatMoney } from '../../../money-format';
import { applyPartInput, applyPartPick, keepsSelectedMain, partNumberPreview, PartPickState, splitAlternativePartNumbers } from '../../../part-numbers';
import { PurchaseOrderSync } from '../../../purchase-order-sync';
import { QuotationSync } from '../../../quotation-sync';
import { ActivityGroupDialog } from './activity-group-dialog';
import { RenameLabelDialog } from './rename-label-dialog';
import { AssignGroupDialog } from './assign-group-dialog';
import { AssignLabelDialog } from './assign-label-dialog';
import { GroupDetailDialog } from './group-detail-dialog';
import { AddActivityDialog } from '../../../add-activity-dialog/add-activity-dialog';
import { ActivityItemDetailsDialog } from '../../../add-activity-dialog/activity-item-details-dialog';
import { ConfirmDialog } from '../../../confirm-dialog/confirm-dialog';
import { EditActivityDialog } from '../../../edit-activity-dialog/edit-activity-dialog';
import { ImportActivityDialog } from '../../../import-activity-dialog/import-activity-dialog';
import { LookupComboboxComponent } from '../../../lookup-combobox/lookup-combobox';
import { PartSuggestComponent } from '../../../part-suggest/part-suggest';
import { activitiesAfterGroupMove, identityConflictMessage, isCategoryScope, labelsAfterAssignment, labelsAfterRemoval, labelsWithDirectMembers, pendingCategoryLabel } from '../../../activity-identity';
import { canonicalCondition, canonicalUnit } from '../../../quotation-lookups';
import {
  activityHasLabel,
  activitySharesType,
  applyLabelFilter as filterActivitiesByLabel,
  directLabels as labelsOnActivity,
  GroupBlock,
  groupFullySelected,
  groupPartlySelected,
  activityLabelIds,
  groupLabelIds,
  labelSelectionMode as selectionUsesLabels,
  labelToolbarActions,
  labelsForType,
  labelsOfType,
  LabelRemovalPlan,
  planLabelRemoval as buildLabelRemoval,
  planOpenLabelRemoval as buildOpenLabelRemoval,
  scopedLabels,
  selectionNote as describeSelection,
  selectionType as sharedSelectionType,
  syncGroupSelection,
  TypeSection,
} from './activity-structure';

@Component({
  selector: 'app-project-activities-tab',
  standalone: true,
  imports: [FormsModule, MaterialModule, AutoGrowDirective, LookupComboboxComponent, PartSuggestComponent],
  templateUrl: './project-activities-tab.html',
  styleUrl: './project-activities-tab.css',
})
export class ProjectActivitiesTabComponent implements OnChanges, OnDestroy {
  private api = inject(ProjectApiService);
  private dialog = inject(MatDialog);
  private snackBar = inject(MatSnackBar);
  private quotationSync = inject(QuotationSync);
  private purchaseOrderSync = inject(PurchaseOrderSync);
  private host = inject(ElementRef<HTMLElement>);
  private syncSub: Subscription;
  private poSyncSub: Subscription;
  private unitSub: Subscription;
  private conditionSub: Subscription;
  private linkRequest = 0;
  private poRequest = 0;
  private seenProjectId = 0;
  private listVersion = 0;
  private poLinesLoaded = false;
  private detailState: QuotationDataState | null = null;
  private linksVersion = 0;
  private sectionsKey = Number.NaN;
  private sectionsCache: TypeSection[] = [];
  private labelCounts = new Map<string, number>();
  private lowestByActivity = new Map<number, ActivityQuotationLink>();
  private quoteCountByActivity = new Map<number, number>();

  @Input({ required: true }) project!: Project;
  @Input() types: ActivityType[] = [];
  @Input() activityFilter = '';
  @Input() quoteFilters: Array<'quoted' | 'unquoted'> = [];
  @Input() typeFilterIds: number[] = [];
  @Output() reload = new EventEmitter<void>();
  @Output() activitiesChange = new EventEmitter<void>();
  @Output() failed = new EventEmitter<string>();

  onFieldEnter(event: Event) {
    blockEnterSubmit(event);
  }
  isSaving = false;
  deletingId: number | null = null;
  groups: ActivityGroup[] = [];
  labels: ActivityLabel[] = [];
  private labelSelection = new Map<number, number | null>();
  expandedGroupIds = new Set<number>();
  poLines: PurchaseOrderTraceLine[] = [];
  poLinesLoading = false;
  linksLoading = false;
  quotationLinks = new Map<number, ActivityQuotationLink[]>();
  selectedIds = new Set<number>();
  selectedGroupIds = new Set<number>();
  selectionError = '';
  batchSubmitted = false;
  batchError = '';
  units: LookupValue[] = [];
  conditions: LookupValue[] = [];
  unitOptions: string[] = [];
  conditionOptions: string[] = [];
  readonly searchThreshold = 10;
  private editing = new Set<string>();
  private drafts = new Map<number, ActivityDraft>();

  constructor() {
    this.syncSub = this.quotationSync.changes$.subscribe((projectId) => {
      if (projectId === this.project?.id) {
        this.loadQuotationLinks();
      }
    });
    this.poSyncSub = this.purchaseOrderSync.changes$.subscribe((projectId) => {
      if (projectId === this.project?.id) {
        this.loadPurchaseOrderLines();
      }
    });
    this.unitSub = this.api.units().subscribe((units) => {
      this.units = units ?? [];
      this.unitOptions = this.units.map((unit) => unit.name).filter((name) => !!name);
      this.normalizeOpenDrafts();
    });
    this.conditionSub = this.api.conditions().subscribe((conditions) => {
      this.conditions = conditions ?? [];
      this.conditionOptions = this.conditions.map((condition) => condition.name).filter((name) => !!name);
      this.normalizeOpenDrafts();
    });
  }

  labelMenu: { label: ActivityLabel; x: number; y: number } | null = null;
  private labelMenuListening = false;
  private readonly closeLabelMenuFromPointer = (event: Event) => {
    const target = event.target;
    if (target instanceof Node && this.host.nativeElement.querySelector('.label-context-menu')?.contains(target)) {
      return;
    }
    this.closeLabelMenu();
  };
  private readonly closeLabelMenuFromKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      this.closeLabelMenu();
    }
  };
  private readonly closeLabelMenuFromContext = (event: Event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('.label-pill')) {
      return;
    }
    this.closeLabelMenu();
  };

  ngOnDestroy() {
    this.closeLabelMenu();
    this.syncSub.unsubscribe();
    this.poSyncSub.unsubscribe();
    this.unitSub.unsubscribe();
    this.conditionSub.unsubscribe();
  }

  get hasActivities(): boolean {
    return (this.project?.activities?.length ?? 0) > 0;
  }

  ngOnChanges(changes: SimpleChanges) {
    const project = changes['project']?.currentValue as Project | undefined;
    if (!project?.id) {
      return;
    }
    const idChanged = project.id !== this.seenProjectId;
    this.seenProjectId = project.id;
    this.pruneSelection();
    if (idChanged) {
      this.poLines = [];
      this.poLinesLoaded = false;
      this.poLinesLoading = false;
      this.loadGroups();
      this.loadQuotationLinks();
      return;
    }
    this.loadQuotationLinks();
    this.loadLabels();
    if (this.poLinesLoaded || this.detailState) {
      this.loadPurchaseOrderLines();
    }
  }

  ordersFor(activityId: number): PurchaseOrderTraceLine[] {
    return this.poLines.filter((line) => line.activityId === activityId);
  }

  private ordersForGroup(activities: Activity[]): PurchaseOrderTraceLine[] {
    const ids = new Set(activities.map((activity) => activity.id));
    return this.poLines
      .filter((line) => line.activityId != null && ids.has(line.activityId))
      .sort((left, right) =>
        (left.dsnNo ?? '').localeCompare(right.dsnNo ?? '', undefined, { numeric: true, sensitivity: 'base' })
        || left.code.localeCompare(right.code, undefined, { numeric: true, sensitivity: 'base' })
        || left.lineId - right.lineId);
  }

  revealActivity(activityId: number) {
    const activity = this.project?.activities?.find((item) => item.id === activityId);
    if (!activity) {
      return;
    }
    if (activity.activityGroupId) {
      this.expandedGroupIds.add(activity.activityGroupId);
    }
    this.openActivityDetails(activity);
    setTimeout(() => {
      this.host.nativeElement.querySelector(`[data-activity-id="${activityId}"]`)?.scrollIntoView({ block: 'center' });
    });
  }

  toggleGroup(groupId: number) {
    if (this.expandedGroupIds.has(groupId)) {
      this.expandedGroupIds.delete(groupId);
      return;
    }
    this.expandedGroupIds.add(groupId);
  }

  isGroupOpen(groupId: number): boolean {
    return this.expandedGroupIds.has(groupId);
  }

  lowestLink(activity: Activity): ActivityQuotationLink | null {
    return this.lowestByActivity.get(activity.id) ?? null;
  }

  groupLowestLink(activities: Activity[]): ActivityQuotationLink | null {
    let best: ActivityQuotationLink | null = null;
    for (const activity of activities) {
      const link = this.lowestLink(activity);
      if (!link) {
        continue;
      }
      if (!best || this.comparablePrice(link) < this.comparablePrice(best)) {
        best = link;
      }
    }
    return best;
  }

  quoteCount(activity: Activity): number {
    return this.quoteCountByActivity.get(activity.id) ?? 0;
  }

  groupQuoteCount(activities: Activity[]): number {
    const ids = new Set<number>();
    for (const activity of activities) {
      for (const link of this.quotesFor(activity.id)) {
        ids.add(link.quotationId);
      }
    }
    return ids.size;
  }

  priceText(link: ActivityQuotationLink): string {
    if (link.unitPrice != null) {
      return formatMoney(link.unitPrice, link.currencySymbol, link.currencyCode);
    }
    return formatMoney(link.baseUnitPrice, '$', 'USD');
  }

  openActivityDetails(activity: Activity) {
    const state: QuotationDataState = {
      kind: 'item',
      activityId: activity.id,
      projectId: this.project.id,
      title: 'Activity Details',
      subtitle: this.itemSubtitle(activity),
      requiredQuantity: activity.quantity,
      serialNo: activity.serialNo,
      tsn: activity.tsn,
      tso: activity.tso,
      csn: activity.csn,
      cso: activity.cso,
      rows: this.itemQuoteRows(activity),
      activities: this.project.activities ?? [],
      orders: [],
    };
    this.ensurePurchaseOrders();
    state.orders = this.ordersFor(activity.id);
    state.ordersLoading = this.poLinesLoading;
    this.openQuotationView(state);
  }

  onActivityDetailsClick(activity: Activity, group: TypeSection, event: Event) {
    if (event.defaultPrevented || this.blocksActivityOpen(group, activity)) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest('.pick, .lowest-price, .row-actions, .more-cell, .part-edit, input, button, a, select, textarea, mat-form-field, app-part-suggest')) {
      return;
    }
    this.openActivityDetails(activity);
  }

  onActivityQuotesClick(activity: Activity, group: TypeSection, event: Event) {
    event.stopPropagation();
    if (this.blocksActivityOpen(group, activity)) {
      return;
    }
    this.openActivityQuotes(activity);
  }

  openActivityQuotes(activity: Activity) {
    const state: QuotationDataState = {
      kind: 'quotes',
      activityId: activity.id,
      projectId: this.project.id,
      title: 'Quotes',
      subtitle: this.itemSubtitle(activity),
      requiredQuantity: activity.quantity,
      serialNo: activity.serialNo,
      tsn: activity.tsn,
      tso: activity.tso,
      csn: activity.csn,
      cso: activity.cso,
      partNo: activity.partNo || null,
      mainPartNo: activity.mainPartNo || null,
      alternativePartNos: activity.alternativePartNos ?? [],
      rows: this.itemQuoteRows(activity),
      activities: this.project.activities ?? [],
      orders: [],
    };
    this.openQuotationView(state);
  }

  private blocksActivityOpen(group: TypeSection, activity: Activity): boolean {
    return this.isSaving || this.deletingId != null || this.isBatchEditing(group.typeId) || this.isRowEditable(group, activity);
  }

  openGroupQuotations(group: ActivityGroup, activities: Activity[]) {
    const state: QuotationDataState = {
      kind: 'group',
      groupId: group.id,
      projectId: this.project.id,
      title: 'Group Details',
      subtitle: group.name,
      rows: this.groupQuoteRows(activities),
      activities: this.project.activities ?? [],
      orders: [],
    };
    this.ensurePurchaseOrders();
    state.orders = this.ordersForGroup(activities);
    state.ordersLoading = this.poLinesLoading;
    this.openQuotationView(state);
  }

  private openQuotationView(state: QuotationDataState) {
    this.detailState = state;
    const ref = this.dialog.open(QuotationDataDialog, {
      disableClose: true,
      width: '100vw',
      maxWidth: '100vw',
      minWidth: '100vw',
      height: '100vh',
      maxHeight: '100vh',
      panelClass: ['add-project-dialog-panel', 'quotation-dialog-panel', 'po-new-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      autoFocus: 'first-tabbable',
      data: state,
    });
    ref.afterClosed().subscribe(() => {
      if (this.detailState === state) {
        this.detailState = null;
      }
    });
  }

  private itemSubtitle(activity: Activity): string {
    const part = activity.mainPartNo || activity.partNo || '—';
    return `DSN ${activity.dsnNo || '—'} · ${part}`;
  }

  private itemQuoteRows(activity: Activity): QuotationDataRow[] {
    return this.quotesFor(activity.id).map((link) => ({
      dsnNo: activity.dsnNo,
      partNo: activity.mainPartNo || activity.partNo || null,
      link,
    }));
  }

  private groupQuoteRows(activities: Activity[]): QuotationDataRow[] {
    return [...activities]
      .sort((left, right) => (left.dsnNo ?? '').localeCompare(right.dsnNo ?? '', undefined, { numeric: true, sensitivity: 'base' }))
      .map((activity) => ({
        dsnNo: activity.dsnNo,
        partNo: this.lowestLink(activity)?.partNo || activity.mainPartNo || activity.partNo || null,
        link: this.lowestLink(activity),
      }));
  }

  get activityGroups(): TypeSection[] {
    const key = this.viewKey();
    if (key !== this.sectionsKey) {
      this.sectionsKey = key;
      const visible = this.visibleProjectActivities();
      this.sectionsCache = this.composeActivityGroups(visible);
      this.labelCounts = this.countLabels(visible);
    }
    return this.sectionsCache;
  }

  private viewKey(): number {
    let hash = 2166136261;
    const mix = (value: number) => {
      hash ^= value | 0;
      hash = Math.imul(hash, 16777619);
    };
    const fold = (value: string | null | undefined) => {
      const text = value ?? '';
      let sum = text.length;
      for (let index = 0; index < text.length; index++) {
        sum = (sum + text.charCodeAt(index)) | 0;
      }
      mix(sum);
    };
    mix(this.project?.id ?? 0);
    mix(this.listVersion);
    mix(this.linksVersion);
    mix(this.types.length);
    mix(this.groups.length);
    mix(this.labels.length);
    fold(this.activityFilter);
    fold(this.quoteFilters.join(','));
    fold(this.typeFilterIds.join(','));
    for (const [typeId, labelId] of this.labelSelection) {
      mix(typeId);
      mix(labelId ?? 0);
    }
    const activities = this.project?.activities ?? [];
    mix(activities.length);
    for (const activity of activities) {
      mix(activity.id);
      mix(activity.activityGroupId ?? 0);
      mix(activity.typeId ?? 0);
      mix(activity.quantity ?? 0);
      fold(activity.dsnNo);
      fold(activity.partNo);
      fold(activity.description);
      fold(activity.serialNo);
      fold(activity.tsn);
      fold(activity.tso);
      fold(activity.csn);
      fold(activity.cso);
      fold(activity.unit);
      fold(activity.condition);
    }
    for (const group of this.groups) {
      mix(group.id);
      mix(group.typeId ?? 0);
      fold(group.name);
      fold(group.description);
    }
    for (const label of this.labels) {
      mix(label.id);
      mix(label.typeId);
      mix(isCategoryScope(label) ? 1 : 0);
      mix(label.activityIds.length);
      mix(label.activityGroupIds.length);
      fold(label.name);
    }
    return hash;
  }

  private composeActivityGroups(visible: Activity[]): TypeSection[] {
    const ungrouped = visible.filter((activity) => !activity.activityGroupId);
    const order = this.types.length
      ? this.types.map((type) => type.id)
      : [...new Set(visible.map((activity) => activity.typeId).filter((id): id is number => !!id))];

    const sections: TypeSection[] = [];
    for (const typeId of order) {
      if (this.typeFilterIds.length && !this.typeFilterIds.includes(typeId)) {
        continue;
      }
      const items = ungrouped.filter((activity) => activity.typeId === typeId);
      const blocks = this.groupBlocks(typeId);
      if (!items.length && !blocks.length) {
        continue;
      }
      const filtered = this.applyLabelFilter(typeId, items, blocks);
      const type = this.types.find((item) => item.id === typeId);
      sections.push({
        typeId,
        typeName: type?.name || items[0]?.type || blocks[0]?.activities[0]?.type || 'Activities',
        activities: filtered.activities,
        groups: filtered.groups.map((block) => ({
          ...block,
          quoteCount: this.groupQuoteCount(block.activities),
          lowest: this.groupLowestLink(block.activities),
        })),
        shownCount: filtered.activities.length + filtered.groups.reduce((total, block) => total + block.activities.length, 0),
      });
    }

    const untyped = this.typeFilterIds.length ? [] : ungrouped.filter((activity) => !activity.typeId);
    if (untyped.length) {
      sections.push({ typeId: null, typeName: 'Untyped', activities: untyped, groups: [], shownCount: untyped.length });
    }

    return sections;
  }

  get batchEditing(): boolean {
    return this.editing.size > 0;
  }

  isBatchEditing(typeId: number | null): boolean {
    return this.editing.has(this.typeKey(typeId));
  }

  visibleActivities(group: TypeSection): Activity[] {
    return [
      ...group.activities,
      ...group.groups.flatMap((block) => block.activities),
    ];
  }

  isRowEditable(group: TypeSection, activity: Activity): boolean {
    return this.isBatchEditing(group.typeId) && this.visibleActivities(group).some((item) => item.id === activity.id);
  }

  toggleBatch(group: TypeSection) {
    const key = this.typeKey(group.typeId);
    if (this.editing.has(key)) {
      this.editing.delete(key);
      for (const activity of this.project?.activities ?? []) {
        if ((activity.typeId ?? null) === group.typeId) {
          this.drafts.delete(activity.id);
        }
      }
      if (!this.batchEditing) {
        this.batchError = '';
        this.batchSubmitted = false;
      }
      return;
    }

    this.editing.add(key);
    for (const activity of this.visibleActivities(group)) {
      this.ensureDraft(activity);
    }
  }

  cancelBatch() {
    this.editing.clear();
    this.drafts.clear();
    this.batchError = '';
    this.batchSubmitted = false;
  }

  draft(activity: Activity): ActivityDraft {
    return this.ensureDraft(activity);
  }

  setDraftPart(activity: Activity, value: string) {
    const draft = this.ensureDraft(activity);
    const next = applyPartInput(this.partPick(draft), value);
    this.writePartPick(draft, next);
  }

  pickDraftPart(activity: Activity, suggestion: PartSuggestion) {
    const draft = this.ensureDraft(activity);
    this.writePartPick(draft, applyPartPick(suggestion.partId, suggestion.partNo));
  }

  setQuantity(activity: Activity, value: number | string | null) {
    const draft = this.ensureDraft(activity);
    if (value == null || value === '') {
      draft.quantity = null;
      return;
    }
    draft.quantity = Number(value);
  }

  groupBudget(group: ActivityGroup): string {
    return formatMoney(group.budget, '$', 'USD');
  }

  partTitle(activity: Activity): string {
    return partNumberPreview(this.draft(activity).partNo) || "Use 'or', or '/' for alternates. A slash starts a new part only when the next segment has more than 3 characters (1001-11/B/1001-12/A). A size such as 1/2 stays in the part number.";
  }

  fieldInvalid(activity: Activity, field: 'dsnNo' | 'partNo' | 'quantity'): boolean {
    if (!this.batchSubmitted) {
      return false;
    }
    const draft = this.drafts.get(activity.id);
    if (!draft) {
      return false;
    }
    if (field === 'dsnNo') {
      return !draft.dsnNo.trim();
    }
    if (field === 'partNo') {
      return !draft.partNo.trim();
    }
    return !this.wholeQuantity(draft.quantity);
  }

  setDraftLookup(activity: Activity, field: 'unit' | 'condition', value: string) {
    this.draft(activity)[field] = value;
  }

  normalizeDraftLookup(activity: Activity, field: 'unit' | 'condition') {
    const draft = this.draft(activity);
    draft[field] = field === 'unit'
      ? canonicalUnit(draft.unit, this.units)
      : canonicalCondition(draft.condition, this.conditions);
  }

  saveBatch() {
    if (this.isSaving) {
      return;
    }

    this.batchSubmitted = true;
    this.batchError = '';
    const changed = this.changedDrafts();
    const invalid = changed.some(
      (item) => !item.draft.dsnNo.trim() || !item.draft.partNo.trim() || !this.wholeQuantity(item.draft.quantity),
    );
    if (invalid) {
      this.batchError = 'DSN no, part number, and a whole-number quantity are required on the highlighted rows.';
      return;
    }
    if (changed.some((item) => item.draft.dsnNo.trim().length > 100)) {
      this.batchError = 'DSN no must be 100 characters or fewer.';
      return;
    }
    if (changed.length === 0) {
      this.batchSubmitted = false;
      return;
    }

    const projected = (this.project.activities ?? []).map((activity) => {
      const change = changed.find((item) => item.activity.id === activity.id);
      if (!change) {
        return activity;
      }
      return { ...activity, dsnNo: change.draft.dsnNo.trim(), partNo: change.draft.partNo };
    });
    const identityError = identityConflictMessage(projected, this.labels);
    if (identityError) {
      this.batchError = identityError;
      return;
    }

    this.api
      .updateActivities(
        changed.map(({ activity, draft }) => {
          const selectedPartId = this.selectedPartId(draft);
          const descriptionChanged = (activity.description ?? '') !== draft.description.trim();
          return {
          id: activity.id,
          projectId: activity.projectId,
          dsnNo: draft.dsnNo.trim(),
          partNo: draft.partNo,
          partId: selectedPartId,
          linkPart: draft.partTouched || (descriptionChanged && selectedPartId != null),
          description: draft.description.trim(),
          quantity: draft.quantity,
          budget: activity.budget,
          typeId: activity.typeId,
          serialNo: draft.serialNo.trim(),
          tsn: draft.tsn.trim(),
          tso: draft.tso.trim(),
          csn: draft.csn.trim(),
          cso: draft.cso.trim(),
          unit: draft.unit.trim(),
          condition: draft.condition.trim(),
          };
        }),
      )
      .pipe(
        switchMap(() => this.labelSaves(changed)),
        whileBusy((busy) => (this.isSaving = busy)),
      )
      .subscribe({
        next: () => {
          this.cancelBatch();
          this.snackBar.open('Activities updated.', undefined, { duration: 3000 });
          this.reload.emit();
        },
        error: (err: HttpErrorResponse) => {
          const message = typeof err.error === 'string' ? err.error : err.error?.message;
          this.batchError = message || 'The activities could not be updated.';
        },
      });
  }

  openItemDetails(activity: Activity) {
    if (this.isSaving) {
      return;
    }
    const draft = this.draft(activity);
    this.dialog.open(ActivityItemDetailsDialog, {
      disableClose: false,
      width: '680px',
      maxWidth: '92vw',
      autoFocus: 'first-tabbable',
      panelClass: ['quote-item-details-panel', 'activity-item-details'],
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        dsnNo: draft.dsnNo,
        partNo: draft.partNo,
        label: draft.label,
        serialNo: draft.serialNo,
        tsn: draft.tsn,
        tso: draft.tso,
        csn: draft.csn,
        cso: draft.cso,
      },
    }).afterClosed().subscribe((result) => {
      if (!result) {
        return;
      }
      draft.label = result.label;
      draft.labelTouched = true;
      draft.serialNo = result.serialNo;
      draft.tsn = result.tsn;
      draft.tso = result.tso;
      draft.csn = result.csn;
      draft.cso = result.cso;
    });
  }

  private labelSaves(changed: Array<{ activity: Activity; draft: ActivityDraft }>) {
    const updates = changed.filter((item) => item.draft.label.trim() !== this.labelText(item.activity));
    if (!updates.length) {
      return of(null);
    }
    return forkJoin(updates.map((item) => this.saveItemLabel(item.activity, item.draft.label)));
  }

  private saveItemLabel(activity: Activity, label: string) {
    const name = label.trim();
    if (!name) {
      const message = this.labelRemovalConflict([activity.id], [], null);
      if (message) {
        return throwError(() => ({ error: { message } }));
      }
      return this.api.removeActivityLabels(this.project.id, activity.id);
    }
    if (!activity.typeId) {
      return of(null);
    }
    const existing = this.labels.find((item) => item.typeId === activity.typeId && item.name.trim().toLowerCase() === name.toLowerCase());
    const pendingId = -1;
    const labels = existing
      ? this.labels
      : [...this.labels, pendingCategoryLabel(this.project.id, name, activity.typeId, pendingId)];
    const message = identityConflictMessage(
      this.project.activities ?? [],
      labelsAfterAssignment(labels, [activity.id], [], [existing?.id ?? pendingId]),
    );
    if (message) {
      return throwError(() => ({ error: { message } }));
    }
    return this.api.createActivityLabel(this.project.id, name, activity.typeId, existing ? isCategoryScope(existing) : true).pipe(
      switchMap((created) => this.api.setActivityLabels(this.project.id, [activity.id], [created.id])),
    );
  }

  private labelText(activity: Activity): string {
    return this.directLabels(activity).map((label) => label.name).join(', ');
  }

  openImport() {
    const projectId = this.project.id;
    const ref = this.dialog.open(ImportActivityDialog, {
      disableClose: true,
      width: '100vw',
      maxWidth: '100vw',
      minWidth: '100vw',
      height: '100vh',
      maxHeight: '100vh',
      panelClass: ['add-project-dialog-panel', 'quotation-dialog-panel', 'po-new-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: { projectId, types: this.types },
    });

    ref.afterClosed().subscribe((saved) => {
      if (saved) {
        this.reload.emit();
      }
    });
  }

  openAddActivity() {
    const projectId = this.project.id;
    const ref = this.dialog.open(AddActivityDialog, {
      disableClose: true,
      width: '100vw',
      maxWidth: '100vw',
      minWidth: '100vw',
      height: '100vh',
      maxHeight: '100vh',
      panelClass: ['add-project-dialog-panel', 'quotation-dialog-panel', 'po-new-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: { projectId, types: this.types, activities: this.project.activities ?? [], labels: this.labels },
    });

    ref.afterClosed().subscribe((saved) => {
      if (saved) {
        this.reload.emit();
      }
    });
  }

  openEditActivity(activity: Activity) {
    const ref = this.dialog.open(EditActivityDialog, {
      disableClose: true,
      width: '100vw',
      maxWidth: '100vw',
      minWidth: '100vw',
      height: '100vh',
      maxHeight: '100vh',
      panelClass: ['add-project-dialog-panel', 'quotation-dialog-panel', 'po-new-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        activity,
        types: this.types,
        activities: this.project.activities ?? [],
        labels: this.labels,
      },
    });

    ref.afterClosed().subscribe((updated: Activity | false | undefined) => {
      if (!updated || !this.project.activities) {
        return;
      }

      this.project.activities = this.project.activities.map((item) => (item.id === updated.id ? updated : item));
      const draft = this.drafts.get(updated.id);
      if (draft) {
        draft.dsnNo = updated.dsnNo ?? '';
        const linkedPartNo = this.linkedPartNo(updated);
        draft.initialPartNo = updated.partNo ?? '';
        draft.initialPartId = linkedPartNo ? updated.partId ?? null : null;
        draft.initialPickedPartNo = linkedPartNo;
        this.writePartPick(draft, this.initialPart(draft));
        draft.description = updated.description ?? '';
        draft.quantity = updated.quantity == null ? null : Number(updated.quantity);
        draft.serialNo = updated.serialNo ?? '';
        draft.tsn = updated.tsn ?? '';
        draft.tso = updated.tso ?? '';
        draft.csn = updated.csn ?? '';
        draft.cso = updated.cso ?? '';
      }
      this.listVersion++;
      this.activitiesChange.emit();
    });
  }

  deleteActivity(activity: Activity) {
    if (this.deletingId != null || this.isSaving) {
      return;
    }

    const ref = this.dialog.open(ConfirmDialog, {
      disableClose: true,
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        title: 'Delete Activity',
        message: 'Are you sure you want to delete this activity?',
        confirmLabel: 'Delete',
      },
    });

    ref.afterClosed().subscribe((confirmed) => {
      if (!confirmed || this.deletingId != null) {
        return;
      }

      this.api.deleteActivity(activity.id).pipe(whileBusy((busy) => {
        this.deletingId = busy ? activity.id : null;
      })).subscribe({
        next: () => {
          this.project.activities = (this.project.activities ?? []).filter((item) => item.id !== activity.id);
          this.drafts.delete(activity.id);
          if (this.selectedIds.delete(activity.id)) {
            this.syncSelectionError();
          }
          this.activitiesChange.emit();
        },
        error: () => this.failed.emit('The activity could not be deleted.'),
      });
    });
  }

  editGroup(group: ActivityGroup) {
    this.openGroupDialog(group);
  }

  ungroup(group: ActivityGroup) {
    if (this.members(group.id).length === 0) {
      return;
    }
    this.confirmUngroup(
      'Ungroup Activities',
      'Ungroup these activities? They will return to the activity list, and this group will be deleted.',
      () => {
        const ids = this.members(group.id).map((activity) => activity.id);
        if (this.rejectIdentity(activitiesAfterGroupMove(this.project.activities ?? [], ids, null))) {
          return;
        }
        this.api.deleteActivityGroup(this.project.id, group.id).subscribe({
          next: () => this.reload.emit(),
          error: (error: HttpErrorResponse) => this.failed.emit(this.readError(error, 'The group could not be ungrouped.')),
        });
      },
    );
  }

  ungroupActivity(activity: Activity) {
    this.confirmUngroup(
      'Remove from Group',
      'Remove this activity from its group? It will return to the general list. An empty group is deleted.',
      () => this.unassignActivities([activity.id]),
      'Remove from Group',
    );
  }

  directLabels(activity: Activity): ActivityLabel[] {
    return labelsOnActivity(this.labels, activity);
  }

  removeFromLabel(activity: Activity) {
    const labels = this.labelTargets(activity);
    if (!labels.length) {
      return;
    }
    const names = labels.map((label) => label.name).join(', ');
    this.confirmUngroup(
      'Remove from Label',
      `Remove this activity from ${names}? It stays on the project and returns to the full list for this type.`,
      () => this.clearLabels(activity, labels),
      'Remove from Label',
    );
  }

  deleteGroup(group: ActivityGroup) {
    const ref = this.dialog.open(ConfirmDialog, {
      disableClose: true,
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        title: 'Delete Group',
        message: 'Delete this group? Activities in it stay on the project as standalone activities.',
        confirmLabel: 'Delete',
      },
    });
    ref.afterClosed().subscribe((confirmed) => {
      if (!confirmed) {
        return;
      }
      this.api.deleteActivityGroup(this.project.id, group.id).subscribe({
        next: () => {
          this.reload.emit();
        },
        error: () => this.failed.emit('The group could not be deleted.'),
      });
    });
  }

  isSelected(activity: Activity): boolean {
    return this.selectedIds.has(activity.id);
  }

  get selectingGrouped(): boolean {
    return this.selectedActivities().some((activity) => !!activity.activityGroupId);
  }

  get labelSelectionMode(): boolean {
    return selectionUsesLabels(this.selectedGroupIds.size, this.selectedActivities());
  }

  get selectionNote(): string {
    return describeSelection(this.selectedIds.size, this.selectedGroupIds.size);
  }

  isSelectionDisabled(activity: Activity): boolean {
    if (this.isSaving || this.deletingId != null) {
      return true;
    }
    const locked = this.selectionType();
    if (locked === undefined || this.isSelected(activity)) {
      return false;
    }
    return (activity.typeId ?? null) !== locked;
  }

  isGroupSelected(group: ActivityGroup): boolean {
    return this.selectedGroupIds.has(group.id);
  }

  isGroupChecked(group: ActivityGroup): boolean {
    return groupFullySelected(this.members(group.id), this.selectedIds);
  }

  isGroupIndeterminate(group: ActivityGroup): boolean {
    return groupPartlySelected(this.members(group.id), this.selectedIds);
  }

  isGroupSelectionDisabled(group: ActivityGroup): boolean {
    if (this.isSaving || this.deletingId != null || group.typeId == null) {
      return true;
    }
    const locked = this.selectionType();
    if (locked === undefined || this.isGroupChecked(group) || this.isGroupIndeterminate(group)) {
      return false;
    }
    return group.typeId !== locked;
  }

  toggleGroupSelected(group: ActivityGroup, checked: boolean) {
    if (checked && this.isGroupSelectionDisabled(group)) {
      return;
    }
    for (const activity of this.members(group.id)) {
      if (checked) {
        if (!this.isSelectionDisabled(activity)) {
          this.selectedIds.add(activity.id);
        }
      } else {
        this.selectedIds.delete(activity.id);
      }
    }
    this.syncParentGroup(group.id);
    this.syncSelectionError();
  }

  toggleSelected(activity: Activity, checked: boolean) {
    if (checked && this.isSelectionDisabled(activity)) {
      return;
    }
    if (checked) {
      this.selectedIds.add(activity.id);
    } else {
      this.selectedIds.delete(activity.id);
    }
    if (activity.activityGroupId != null) {
      this.syncParentGroup(activity.activityGroupId);
    }
    this.syncSelectionError();
  }

  private syncParentGroup(groupId: number) {
    syncGroupSelection(groupId, this.members(groupId), this.selectedIds, this.selectedGroupIds);
  }

  clearSelection() {
    this.selectedIds.clear();
    this.selectedGroupIds.clear();
    this.syncSelectionError();
  }

  removeSelectedFromGroups() {
    const ids = this.selectedActivities()
      .filter((activity) => !!activity.activityGroupId)
      .map((activity) => activity.id);
    if (ids.length === 0) {
      return;
    }
    this.unassignActivities(ids);
  }

  assignSelected() {
    if (this.selectedIds.size === 0 || this.selectingGrouped) {
      return;
    }
    const selected = this.selectedActivities();
    if (!activitySharesType(selected)) {
      this.selectionError = 'Activities in a group must share the same type.';
      this.failed.emit(this.selectionError);
      return;
    }
    this.syncSelectionError();
    const ref = this.dialog.open(AssignGroupDialog, {
      disableClose: true,
      width: '90vw',
      maxWidth: '520px',
      minWidth: 'min(440px, 96vw)',
      maxHeight: '90vh',
      panelClass: ['add-project-dialog-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: { groups: this.compatibleGroups(selected[0].typeId) },
    });
    ref.afterClosed().subscribe((result: number | { name: string } | false) => {
      if (!result) {
        return;
      }
      const ids = [...this.selectedIds];
      const apply = (groupId: number) => {
        if (this.rejectIdentity(activitiesAfterGroupMove(this.project.activities ?? [], ids, groupId))) {
          return;
        }
        this.api.assignActivities(this.project.id, ids, groupId).subscribe({
          next: () => {
            this.selectedIds.clear();
            this.reload.emit();
          },
          error: (error: HttpErrorResponse) => this.failed.emit(error.error?.message || 'The activities could not be added to the group.'),
        });
      };
      if (typeof result === 'number') {
        apply(result);
        return;
      }
      this.api.createActivityGroup(this.project.id, result.name, '').subscribe({
        next: (group) => apply(group.id),
        error: () => this.failed.emit('The group could not be created.'),
      });
    });
  }

  openGroupDetail(groupId: number | null | undefined) {
    const group = this.groups.find((item) => item.id === groupId);
    if (!group) {
      return;
    }
    const ref = this.dialog.open(GroupDetailDialog, {
      disableClose: true,
      width: '100vw',
      maxWidth: '100vw',
      minWidth: '100vw',
      height: '100vh',
      maxHeight: '100vh',
      panelClass: ['add-project-dialog-panel', 'quotation-dialog-panel', 'po-new-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        group,
        activities: (this.project.activities ?? []).filter((activity) => activity.activityGroupId === group.id),
        canDelete: group.typeId == null || !(this.project.activities ?? []).some((activity) => activity.activityGroupId === group.id),
      },
    });
    ref.afterClosed().subscribe((action) => {
      if (action === 'edit') {
        this.editGroup(group);
      }
      if (action === 'ungroup') {
        this.ungroup(group);
      }
      if (action === 'delete') {
        this.deleteGroup(group);
      }
    });
  }

  assignToGroup(activity: Activity) {
    if (!activitySharesType([activity])) {
      this.failed.emit('Activities in a group must share the same type.');
      return;
    }
    const ref = this.dialog.open(AssignGroupDialog, {
      disableClose: true,
      width: '90vw',
      maxWidth: '520px',
      minWidth: 'min(440px, 96vw)',
      maxHeight: '90vh',
      panelClass: ['add-project-dialog-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: { groups: this.compatibleGroups(activity.typeId) },
    });
    ref.afterClosed().subscribe((result: number | { name: string } | false) => {
      if (!result) {
        return;
      }
      const apply = (groupId: number) => {
        if (this.rejectIdentity(activitiesAfterGroupMove(this.project.activities ?? [], [activity.id], groupId))) {
          return;
        }
        this.api.assignActivityGroup(this.project.id, activity.id, groupId).subscribe({
          next: () => this.reload.emit(),
          error: (error: HttpErrorResponse) => this.failed.emit(error.error?.message || 'The activity could not be added to the group.'),
        });
      };
      if (typeof result === 'number') {
        apply(result);
        return;
      }
      this.api.createActivityGroup(this.project.id, result.name, '').subscribe({
        next: (group) => apply(group.id),
        error: () => this.failed.emit('The group could not be created.'),
      });
    });
  }

  removeFromGroup(activity: Activity) {
    if (this.rejectIdentity(activitiesAfterGroupMove(this.project.activities ?? [], [activity.id], null))) {
      return;
    }
    this.api.assignActivityGroup(this.project.id, activity.id, null).subscribe({
      next: () => this.reload.emit(),
      error: (error: HttpErrorResponse) => this.failed.emit(this.readError(error, 'The activity could not be removed from the group.')),
    });
  }

  labelsFor(typeId: number | null): ActivityLabel[] {
    return labelsForType(this.labels, typeId);
  }

  isLabelSelected(typeId: number | null, labelId: number | null): boolean {
    if (typeId == null) {
      return labelId == null;
    }
    return (this.labelSelection.get(typeId) ?? null) === labelId;
  }

  openLabelMenu(label: ActivityLabel, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!this.project?.id || this.isSaving || this.deletingId != null) {
      this.closeLabelMenu();
      return;
    }
    const margin = 8;
    this.labelMenu = {
      label,
      x: Math.max(margin, Math.min(event.clientX, window.innerWidth - 176 - margin)),
      y: Math.max(margin, Math.min(event.clientY, window.innerHeight - 48 - margin)),
    };
    this.bindLabelMenu();
    requestAnimationFrame(() => this.clampLabelMenu());
  }

  private bindLabelMenu() {
    if (this.labelMenuListening) {
      return;
    }
    this.labelMenuListening = true;
    document.addEventListener('contextmenu', this.closeLabelMenuFromContext, true);
    document.addEventListener('keydown', this.closeLabelMenuFromKey);
    window.addEventListener('scroll', this.closeLabelMenuFromPointer, true);
    setTimeout(() => {
      if (!this.labelMenuListening) {
        return;
      }
      document.addEventListener('click', this.closeLabelMenuFromPointer);
    });
  }

  private clampLabelMenu() {
    const menu = this.host.nativeElement.querySelector('.label-context-menu');
    if (!(menu instanceof HTMLElement) || !this.labelMenu) {
      return;
    }
    const rect = menu.getBoundingClientRect();
    const margin = 8;
    let x = this.labelMenu.x;
    let y = this.labelMenu.y;
    if (rect.right > window.innerWidth - margin) {
      x -= rect.right - (window.innerWidth - margin);
    }
    if (rect.bottom > window.innerHeight - margin) {
      y -= rect.bottom - (window.innerHeight - margin);
    }
    x = Math.max(margin, x);
    y = Math.max(margin, y);
    if (x !== this.labelMenu.x || y !== this.labelMenu.y) {
      this.labelMenu = { ...this.labelMenu, x, y };
    }
  }

  closeLabelMenu() {
    this.labelMenu = null;
    if (!this.labelMenuListening) {
      return;
    }
    this.labelMenuListening = false;
    document.removeEventListener('click', this.closeLabelMenuFromPointer);
    document.removeEventListener('contextmenu', this.closeLabelMenuFromContext, true);
    document.removeEventListener('keydown', this.closeLabelMenuFromKey);
    window.removeEventListener('scroll', this.closeLabelMenuFromPointer, true);
  }

  renameLabel(label: ActivityLabel) {
    this.closeLabelMenu();
    if (!this.project?.id || this.isSaving || this.deletingId != null) {
      return;
    }
    const previous = label.name;
    const ref = this.dialog.open(RenameLabelDialog, {
      disableClose: true,
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: { label, labels: this.labels },
    });
    ref.afterClosed().subscribe((saved) => {
      const name = String(saved?.name ?? '').trim();
      if (!name || name === previous.trim()) {
        return;
      }
      this.api.updateActivityLabel(this.project.id, label.id, name).subscribe({
        next: (updated) => {
          const nextName = updated?.name?.trim() || name;
          this.labels = this.labels.map((item) => item.id === label.id ? { ...item, ...updated, name: nextName } : item);
          for (const activity of this.project?.activities ?? []) {
            const draft = this.drafts.get(activity.id);
            if (draft && !draft.labelTouched) {
              draft.label = this.labelText(activity);
            }
          }
          this.listVersion++;
          this.loadLabels();
        },
        error: (error: HttpErrorResponse) => this.failed.emit(error.error?.message || 'The label could not be renamed.'),
      });
    });
  }

  selectLabel(typeId: number | null, labelId: number | null) {
    if (typeId == null) {
      return;
    }
    if (labelId == null) {
      this.labelSelection.delete(typeId);
      return;
    }
    this.labelSelection.set(typeId, labelId);
  }

  labelMatchCount(typeId: number | null, label: ActivityLabel | null): number {
    if (typeId == null) {
      return 0;
    }
    this.activityGroups;
    return this.labelCounts.get(label ? `${typeId}:${label.id}` : `${typeId}:`) ?? 0;
  }

  private countLabels(visible: Activity[]): Map<string, number> {
    const counts = new Map<string, number>();
    const labelsByType = new Map<number, ActivityLabel[]>();
    for (const label of this.labels) {
      if (label.typeId == null) {
        continue;
      }
      const list = labelsByType.get(label.typeId) ?? [];
      list.push(label);
      labelsByType.set(label.typeId, list);
    }
    for (const activity of visible) {
      if (activity.typeId == null) {
        continue;
      }
      const allKey = `${activity.typeId}:`;
      counts.set(allKey, (counts.get(allKey) ?? 0) + 1);
      for (const label of labelsByType.get(activity.typeId) ?? []) {
        if (activityHasLabel(activity, label)) {
          const key = `${activity.typeId}:${label.id}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    return counts;
  }

  get labelActions(): { assign: boolean; remove: boolean } {
    const typeId = this.selectionType();
    const activeLabelId = typeof typeId === 'number' ? (this.labelSelection.get(typeId) ?? null) : null;
    const memberships = [
      ...this.selectedActivities().map((activity) => activityLabelIds(this.labels, activity)),
      ...this.selectedGroups().map((group) => groupLabelIds(this.labels, group)),
    ];
    return labelToolbarActions(activeLabelId, memberships);
  }

  assignSelectedLabels() {
    const typeId = this.selectionType();
    if (typeId == null) {
      this.selectionError = 'A label can only be attached within one activity type.';
      this.failed.emit(this.selectionError);
      return;
    }
    this.syncSelectionError();
    this.openLabelDialog(typeId, [...this.selectedIds], [...this.selectedGroupIds]);
  }

  removeSelectedFromLabels() {
    const label = this.activeFilterLabel();
    const plan = label ? this.planLabelRemoval(label) : this.planOpenLabelRemoval();
    if (!plan.activityIds.length && !plan.groupIds.length) {
      return;
    }
    const target = label ? label.name : 'their labels';
    this.confirmUngroup(
      'Remove from Label',
      `Remove the selection from ${target}? Activities stay in their group or on the type list.`,
      () => this.applyLabelRemoval(label, plan),
      'Remove from Label',
    );
  }

  private activeFilterLabel(): ActivityLabel | null {
    const typeId = this.selectionType();
    if (typeof typeId !== 'number') {
      return null;
    }
    const labelId = this.labelSelection.get(typeId) ?? null;
    if (labelId == null) {
      return null;
    }
    return this.labels.find((label) => label.id === labelId && label.typeId === typeId) ?? null;
  }

  private planOpenLabelRemoval(): LabelRemovalPlan {
    return buildOpenLabelRemoval(
      this.selectedActivities(),
      this.selectedGroups(),
      (activity) => this.directLabels(activity),
      (group) => this.groupLabelTargets(group),
    );
  }

  private planLabelRemoval(label: ActivityLabel): LabelRemovalPlan {
    return buildLabelRemoval(
      label,
      this.selectedActivities(),
      this.selectedGroups(),
      this.selectedIds,
      this.selectedGroupIds,
      (groupId) => this.members(groupId),
    );
  }

  private applyLabelRemoval(label: ActivityLabel | null, plan: LabelRemovalPlan) {
    let nextLabels = labelsAfterRemoval(this.labels, plan.activityIds, plan.groupIds, label?.id ?? null);
    if (label && plan.keepers.length) {
      nextLabels = labelsWithDirectMembers(nextLabels, label.id, plan.keepers.map((activity) => activity.id));
    }
    const message = identityConflictMessage(this.project.activities ?? [], nextLabels);
    if (message) {
      this.report(message);
      return;
    }
    const remove = () => {
      this.api.removeLabelMembers(this.project.id, plan.activityIds, plan.groupIds, label?.id ?? null).subscribe({
        next: () => {
          this.clearSelection();
          this.loadLabels();
        },
        error: (error: HttpErrorResponse) => this.report(this.readError(error, 'The selection could not be removed from the label.')),
      });
    };
    this.keepLabelOn(label, plan.keepers, remove);
  }

  private keepLabelOn(label: ActivityLabel | null, keepers: Activity[], done: () => void) {
    if (!label || keepers.length === 0) {
      done();
      return;
    }
    const batches = new Map<string, { ids: number[]; labelIds: number[] }>();
    for (const activity of keepers) {
      const labelIds = [...new Set([...this.directLabels(activity).map((item) => item.id), label.id])].sort((left, right) => left - right);
      const key = labelIds.join(',');
      const batch = batches.get(key) ?? { ids: [], labelIds };
      batch.ids.push(activity.id);
      batches.set(key, batch);
    }
    const queue = [...batches.values()];
    const next = () => {
      const batch = queue.shift();
      if (!batch) {
        done();
        return;
      }
      this.api.setActivityLabels(this.project.id, batch.ids, batch.labelIds).subscribe({
        next: () => next(),
        error: (error: HttpErrorResponse) => this.report(this.readError(error, 'The selection could not be removed from the label.')),
      });
    };
    next();
  }

  groupLabelTargets(group: ActivityGroup): ActivityLabel[] {
    const labels = this.labels
      .filter((label) => label.typeId === group.typeId && (label.activityGroupIds ?? []).includes(group.id))
      .sort((left, right) => left.name.localeCompare(right.name));
    const activeId = group.typeId == null ? null : (this.labelSelection.get(group.typeId) ?? null);
    return scopedLabels(labels, activeId);
  }

  removeGroupFromLabel(group: ActivityGroup) {
    const labels = this.groupLabelTargets(group);
    if (!labels.length) {
      return;
    }
    const names = labels.map((label) => label.name).join(', ');
    const labelId = labels.length === 1 ? labels[0].id : null;
    this.confirmUngroup(
      'Remove from Label',
      `Remove ${group.name} from ${names}? The group stays under its activity type.`,
      () => {
        const removalLabelId = labels.length === 1 ? labelId : null;
        const message = this.labelRemovalConflict([], [group.id], removalLabelId);
        if (message) {
          this.report(message);
          return;
        }
        this.api.removeLabelMembers(this.project.id, [], [group.id], removalLabelId).subscribe({
          next: () => this.loadLabels(),
          error: (error: HttpErrorResponse) => this.report(this.readError(error, 'The group could not be removed from the label.')),
        });
      },
      'Remove from Label',
    );
  }

  private openLabelDialog(typeId: number | null | undefined, activityIds: number[], groupIds: number[]) {
    if (typeId == null) {
      this.failed.emit('A label can only be attached within one activity type.');
      return;
    }
    const ref = this.dialog.open(AssignLabelDialog, {
      disableClose: true,
      width: '90vw',
      maxWidth: '520px',
      minWidth: 'min(440px, 96vw)',
      maxHeight: '90vh',
      panelClass: ['add-project-dialog-panel', 'app-dialog-pane'],
      backdropClass: 'add-project-dialog-backdrop',
      data: { labels: labelsOfType(this.labels, typeId), activityIds, groupIds },
    });
    ref.afterClosed().subscribe((result: { labelIds: number[]; name: string } | false) => {
      if (!result) {
        return;
      }
      const apply = (labelIds: number[]) => {
        this.saveLabelMembers(activityIds, groupIds, labelIds);
      };
      const name = result.name?.trim();
      if (!name) {
        apply(result.labelIds);
        return;
      }
      const existing = this.labels.find((item) => item.typeId === typeId && item.name.trim().toLowerCase() === name.toLowerCase());
      if (existing) {
        const labelIds = result.labelIds.includes(existing.id) ? result.labelIds : [...result.labelIds, existing.id];
        const message = identityConflictMessage(
          this.project.activities ?? [],
          labelsAfterAssignment(this.labels, activityIds, groupIds, labelIds),
        );
        if (message) {
          this.failed.emit(message);
          return;
        }
        apply(labelIds);
        return;
      }
      const pendingId = -1;
      const message = identityConflictMessage(
        this.project.activities ?? [],
        labelsAfterAssignment(
          [...this.labels, pendingCategoryLabel(this.project.id, name, typeId, pendingId, false)],
          activityIds,
          groupIds,
          [...result.labelIds, pendingId],
        ),
      );
      if (message) {
        this.failed.emit(message);
        return;
      }
      this.api.createActivityLabel(this.project.id, name, typeId, false).subscribe({
        next: (label) => apply([...result.labelIds, label.id]),
        error: (error: HttpErrorResponse) => this.failed.emit(error.error?.message || 'The label could not be created.'),
      });
    });
  }

  private saveLabelMembers(activityIds: number[], groupIds: number[], labelIds: number[]) {
    const identityError = identityConflictMessage(
      this.project.activities ?? [],
      labelsAfterAssignment(this.labels, activityIds, groupIds, labelIds),
    );
    if (identityError) {
      this.report(identityError);
      return;
    }
    const finish = () => {
      this.clearSelection();
      this.loadLabels();
    };
    const saveGroups = () => {
      if (!groupIds.length) {
        finish();
        return;
      }
      this.api.setGroupLabels(this.project.id, groupIds, labelIds).subscribe({
        next: finish,
        error: (error: HttpErrorResponse) => this.report(this.readError(error, 'The labels could not be saved.')),
      });
    };
    if (!activityIds.length) {
      saveGroups();
      return;
    }
    this.api.setActivityLabels(this.project.id, activityIds, labelIds).subscribe({
      next: saveGroups,
      error: (error: HttpErrorResponse) => this.report(this.readError(error, 'The labels could not be saved.')),
    });
  }

  private selectedGroups(): ActivityGroup[] {
    return this.groups.filter((group) => this.selectedGroupIds.has(group.id));
  }

  private selectionType(): number | null | undefined {
    return sharedSelectionType(this.selectedActivities(), this.selectedGroups());
  }

  private loadGroups() {
    this.api.activityGroups(this.project.id).subscribe({
      next: (groups) => {
        this.groups = groups;
        const live = new Set(groups.map((group) => group.id));
        for (const id of [...this.selectedGroupIds]) {
          if (!live.has(id)) {
            this.selectedGroupIds.delete(id);
          }
        }
        for (const group of groups) {
          this.syncParentGroup(group.id);
        }
        this.loadLabels();
      },
      error: () => this.loadLabels(),
    });
  }

  refreshLabels() {
    if (!this.project?.id) {
      return;
    }
    this.loadLabels();
  }

  private loadLabels() {
    this.api.activityLabels(this.project.id).subscribe({
      next: (labels) => {
        this.labels = labels ?? [];
        for (const [typeId, labelId] of [...this.labelSelection]) {
          if (labelId != null && !labelsForType(this.labels, typeId).some((label) => label.id === labelId)) {
            this.labelSelection.delete(typeId);
          }
        }
        for (const activity of this.project?.activities ?? []) {
          const draft = this.drafts.get(activity.id);
          if (draft && !draft.labelTouched) {
            draft.label = this.labelText(activity);
          }
        }
      },
      error: () => this.failed.emit('Labels could not be loaded.'),
    });
  }

  private applyLabelFilter(typeId: number, activities: Activity[], groups: GroupBlock[]): { activities: Activity[]; groups: GroupBlock[] } {
    const labelId = this.labelSelection.get(typeId) ?? null;
    const label = labelId == null ? null : this.labels.find((item) => item.id === labelId && item.typeId === typeId) ?? null;
    return filterActivitiesByLabel(label ?? null, activities, groups);
  }

  private loadPurchaseOrderLines() {
    if (!this.project?.id) {
      this.poLines = [];
      this.poLinesLoading = false;
      return;
    }
    const request = ++this.poRequest;
    const projectId = this.project.id;
    this.poLinesLoading = true;
    if (this.detailState) {
      this.detailState.ordersLoading = true;
    }
    this.api.purchaseOrderLines(projectId).subscribe({
      next: (lines) => {
        if (request !== this.poRequest || projectId !== this.project?.id) {
          return;
        }
        this.poLines = lines ?? [];
        this.poLinesLoaded = true;
        this.poLinesLoading = false;
        this.publishDetail();
      },
      error: () => {
        if (request !== this.poRequest || projectId !== this.project?.id) {
          return;
        }
        this.poLines = [];
        this.poLinesLoaded = true;
        this.poLinesLoading = false;
        this.publishDetail();
      },
    });
  }

  private loadQuotationLinks() {
    if (!this.project?.id) {
      return;
    }
    const request = ++this.linkRequest;
    const projectId = this.project.id;
    this.linksLoading = true;
    this.api.quotationLinks(projectId).subscribe({
      next: (links) => {
        if (request !== this.linkRequest || projectId !== this.project?.id) {
          return;
        }
        this.quotationLinks = this.groupQuotes(links);
        this.linksLoading = false;
        this.publishDetail();
      },
      error: () => {
        if (request !== this.linkRequest || projectId !== this.project?.id) {
          return;
        }
        this.linksLoading = false;
      },
    });
  }

  private quotesFor(activityId: number): ActivityQuotationLink[] {
    return this.quotationLinks.get(activityId) ?? [];
  }

  private groupQuotes(links: ActivityQuotationLink[]): Map<number, ActivityQuotationLink[]> {
    const grouped = new Map<number, ActivityQuotationLink[]>();
    this.lowestByActivity = new Map<number, ActivityQuotationLink>();
    this.quoteCountByActivity = new Map<number, number>();
    for (const link of links) {
      if (link.unitPrice == null && link.baseUnitPrice == null) {
        continue;
      }
      const rows = grouped.get(link.activityId) ?? [];
      rows.push(link);
      grouped.set(link.activityId, rows);
    }
    for (const [activityId, rows] of grouped) {
      rows.sort((left, right) => (this.comparablePrice(left) - this.comparablePrice(right)) || (left.quotationId - right.quotationId) || ((left.itemId ?? 0) - (right.itemId ?? 0)));
      const quotations = new Set<number>();
      rows.forEach((row, index) => {
        row.lowest = index === 0;
        quotations.add(row.quotationId);
      });
      grouped.set(activityId, rows);
      if (rows[0]) {
        this.lowestByActivity.set(activityId, rows[0]);
      }
      this.quoteCountByActivity.set(activityId, quotations.size);
    }
    this.linksVersion++;
    return grouped;
  }

  private comparablePrice(link: ActivityQuotationLink): number {
    const base = link.baseUnitPrice ?? link.unitPrice;
    return base == null ? Number.POSITIVE_INFINITY : Number(base);
  }

  private publishDetail() {
    const state = this.detailState;
    if (!state) {
      return;
    }
    if ((state.kind === 'item' || state.kind === 'quotes') && state.activityId) {
      const activity = (this.project.activities ?? []).find((item) => item.id === state.activityId);
      if (!activity) {
        return;
      }
      state.subtitle = this.itemSubtitle(activity);
      state.requiredQuantity = activity.quantity;
      state.serialNo = activity.serialNo;
      state.tsn = activity.tsn;
      state.tso = activity.tso;
      state.csn = activity.csn;
      state.cso = activity.cso;
      state.rows = this.itemQuoteRows(activity);
      if (state.kind === 'item') {
        state.orders = this.ordersFor(activity.id);
        state.ordersLoading = this.poLinesLoading;
      }
      return;
    }
    if (state.kind === 'group' && state.groupId) {
      const group = this.groups.find((item) => item.id === state.groupId);
      if (group) {
        state.subtitle = group.name;
      }
      const activities = (this.project.activities ?? []).filter((item) => item.activityGroupId === state.groupId);
      state.projectId = this.project.id;
      state.rows = this.groupQuoteRows(activities);
      state.orders = this.ordersForGroup(activities);
      state.ordersLoading = this.poLinesLoading;
    }
  }

  private ensurePurchaseOrders() {
    if (!this.poLinesLoaded && !this.poLinesLoading) {
      this.loadPurchaseOrderLines();
    }
  }

  private openGroupDialog(group?: ActivityGroup) {
    const ref = this.dialog.open(ActivityGroupDialog, {
      disableClose: true,
      width: '520px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: { group, types: group ? this.types : [] },
    });
    ref.afterClosed().subscribe((saved) => {
      if (!saved?.name) {
        return;
      }
      const request = group
        ? this.api.updateActivityGroup(this.project.id, group.id, saved.name, saved.description ?? '', saved.typeId, saved.budget)
        : this.api.createActivityGroup(this.project.id, saved.name, saved.description ?? '');
      request.subscribe({
        next: (savedGroup) => {
          if (savedGroup) {
            const known = this.groups.some((item) => item.id === savedGroup.id);
            this.groups = known
              ? this.groups.map((item) => (item.id === savedGroup.id ? savedGroup : item))
              : [...this.groups, savedGroup];
          }
          this.listVersion++;
          this.loadGroups();
          this.activitiesChange.emit();
        },
        error: () => this.failed.emit('The group could not be saved.'),
      });
    });
  }

  private pruneSelection() {
    const live = new Set((this.project?.activities ?? []).map((activity) => activity.id));
    let removed = false;
    for (const id of [...this.selectedIds]) {
      if (!live.has(id)) {
        this.selectedIds.delete(id);
        removed = true;
      }
    }
    for (const group of this.groups) {
      this.syncParentGroup(group.id);
    }
    if (removed) {
      this.syncSelectionError();
    }
  }

  private syncSelectionError() {
    this.selectionError = '';
    this.failed.emit('');
  }

  labelTargets(activity: Activity): ActivityLabel[] {
    const activeId = activity.typeId == null ? null : (this.labelSelection.get(activity.typeId) ?? null);
    return scopedLabels(this.directLabels(activity), activeId);
  }

  private clearLabels(activity: Activity, labels: ActivityLabel[]) {
    const labelId = labels.length === 1 ? labels[0].id : null;
    const message = this.labelRemovalConflict([activity.id], [], labelId);
    if (message) {
      this.report(message);
      return;
    }
    const request = labels.length === 1
      ? this.api.removeActivityLabel(this.project.id, activity.id, labels[0].id)
      : this.api.removeActivityLabels(this.project.id, activity.id);
    request.subscribe({
      next: () => this.loadLabels(),
      error: (error: HttpErrorResponse) => this.report(this.readError(error, 'The activity could not be removed from the label.')),
    });
  }

  private confirmUngroup(title: string, message: string, onConfirm: () => void, confirmLabel = 'Ungroup') {
    const ref = this.dialog.open(ConfirmDialog, {
      disableClose: true,
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        title,
        message,
        confirmLabel,
      },
    });
    ref.afterClosed().subscribe((confirmed) => {
      if (confirmed) {
        onConfirm();
      }
    });
  }

  private rejectIdentity(activities: Activity[]): boolean {
    const message = identityConflictMessage(activities, this.labels);
    if (!message) {
      return false;
    }
    this.report(message);
    return true;
  }

  private labelRemovalConflict(activityIds: number[], groupIds: number[], labelId: number | null): string | null {
    return identityConflictMessage(
      this.project.activities ?? [],
      labelsAfterRemoval(this.labels, activityIds, groupIds, labelId),
    );
  }

  private report(message: string) {
    this.failed.emit(message);
    this.snackBar.open(message, 'Dismiss', { duration: 8000 });
  }

  private readError(error: HttpErrorResponse, fallback: string): string {
    const message = typeof error.error === 'string' ? error.error : error.error?.message;
    return message || fallback;
  }

  private unassignActivities(ids: number[]) {
    if (this.rejectIdentity(activitiesAfterGroupMove(this.project.activities ?? [], ids, null))) {
      return;
    }
    this.api.assignActivities(this.project.id, ids, null).subscribe({
      next: () => {
        ids.forEach((id) => this.selectedIds.delete(id));
        this.syncSelectionError();
        this.reload.emit();
      },
      error: (error: HttpErrorResponse) => this.failed.emit(this.readError(error, 'The activities could not be removed from their groups.')),
    });
  }

  private selectedActivities(): Activity[] {
    return (this.project.activities ?? []).filter((activity) => this.selectedIds.has(activity.id));
  }

  private compatibleGroups(typeId: number | null | undefined): ActivityGroup[] {
    return this.groups.filter((group) => group.typeId == null || group.typeId === typeId);
  }

  private visibleProjectActivities(): Activity[] {
    const query = this.activeFilter;
    return [...(this.project?.activities ?? [])]
      .filter((activity) => this.matchesActivity(activity, query))
      .sort((left, right) => compareDsnNo(left.dsnNo, right.dsnNo));
  }

  private memberIndexSource: Activity[] | null = null;
  private membersByGroup = new Map<number, Activity[]>();

  private members(groupId: number): Activity[] {
    const activities = this.project?.activities ?? [];
    if (this.memberIndexSource !== activities) {
      const grouped = new Map<number, Activity[]>();
      for (const activity of activities) {
        if (!activity.activityGroupId) {
          continue;
        }
        const list = grouped.get(activity.activityGroupId) ?? [];
        list.push(activity);
        grouped.set(activity.activityGroupId, list);
      }
      this.memberIndexSource = activities;
      this.membersByGroup = grouped;
    }
    return this.membersByGroup.get(groupId) ?? [];
  }

  private visibleMembers(groupId: number): Activity[] {
    const query = this.activeFilter;
    return this.members(groupId)
      .filter((activity) => this.matchesActivity(activity, query))
      .sort((left, right) => compareDsnNo(left.dsnNo, right.dsnNo));
  }

  private matchesActivity(activity: Activity, query: string): boolean {
    return (!query || this.matchesFilter(activity, query)) && this.matchesQuote(activity) && this.matchesType(activity);
  }

  private matchesQuote(activity: Activity): boolean {
    const wantQuoted = this.quoteFilters.includes('quoted');
    const wantUnquoted = this.quoteFilters.includes('unquoted');
    if (wantQuoted === wantUnquoted) {
      return true;
    }
    const quoted = this.quotesFor(activity.id).length > 0;
    return quoted ? wantQuoted : wantUnquoted;
  }

  private matchesType(activity: Activity): boolean {
    if (!this.typeFilterIds.length) {
      return true;
    }
    return activity.typeId != null && this.typeFilterIds.includes(activity.typeId);
  }

  private groupBlocks(typeId: number): GroupBlock[] {
    return this.groups
      .filter((group) => {
        if (group.typeId === typeId) {
          return true;
        }
        return group.typeId == null && this.members(group.id).some((activity) => activity.typeId === typeId);
      })
      .map((group) => ({ group, activities: this.visibleMembers(group.id) }))
      .filter((block) => block.activities.length > 0)
      .sort((left, right) => left.group.name.localeCompare(right.group.name));
  }

  private normalizeOpenDrafts() {
    for (const draft of this.drafts.values()) {
      draft.unit = canonicalUnit(draft.unit, this.units);
      draft.condition = canonicalCondition(draft.condition, this.conditions);
    }
  }

  private displayLookup(value: string | null | undefined, field: 'unit' | 'condition'): string {
    const canonical = field === 'unit'
      ? canonicalUnit(value ?? '', this.units)
      : canonicalCondition(value ?? '', this.conditions);
    return canonical || (field === 'unit' ? 'EA' : 'NE');
  }

  private typeKey(typeId: number | null): string {
    return typeId == null ? 'untyped' : String(typeId);
  }

  private ensureDraft(activity: Activity): ActivityDraft {
    const existing = this.drafts.get(activity.id);
    if (existing) {
      return existing;
    }
    const linkedPartNo = this.linkedPartNo(activity);
    const draft: ActivityDraft = {
      dsnNo: activity.dsnNo ?? '',
      partNo: activity.partNo ?? '',
      partId: linkedPartNo ? activity.partId ?? null : null,
      pickedPartNo: linkedPartNo,
      initialPartNo: activity.partNo ?? '',
      initialPartId: linkedPartNo ? activity.partId ?? null : null,
      initialPickedPartNo: linkedPartNo,
      partTouched: false,
      description: activity.description ?? '',
      quantity: activity.quantity == null ? null : Number(activity.quantity),
      serialNo: activity.serialNo ?? '',
      tsn: activity.tsn ?? '',
      tso: activity.tso ?? '',
      csn: activity.csn ?? '',
      cso: activity.cso ?? '',
      label: this.labelText(activity),
      labelTouched: false,
      unit: this.displayLookup(activity.unit, 'unit'),
      condition: this.displayLookup(activity.condition, 'condition'),
    };
    this.drafts.set(activity.id, draft);
    return draft;
  }

  private changedDrafts(): Array<{ activity: Activity; draft: ActivityDraft }> {
    const editingIds = new Set<number>();
    for (const group of this.activityGroups) {
      if (!this.isBatchEditing(group.typeId)) {
        continue;
      }
      for (const activity of this.visibleActivities(group)) {
        editingIds.add(activity.id);
      }
    }

    const changed: Array<{ activity: Activity; draft: ActivityDraft }> = [];
    for (const activity of this.project?.activities ?? []) {
      if (!editingIds.has(activity.id)) {
        continue;
      }
      const draft = this.drafts.get(activity.id);
      if (!draft || !this.draftChanged(activity, draft)) {
        continue;
      }
      changed.push({ activity, draft });
    }
    return changed;
  }

  private draftChanged(activity: Activity, draft: ActivityDraft): boolean {
    const quantity = activity.quantity == null ? null : Number(activity.quantity);
    const selectedPartId = this.selectedPartId(draft);
    return (activity.dsnNo ?? '') !== draft.dsnNo.trim()
      || (activity.partNo ?? '') !== draft.partNo
      || (draft.partTouched && selectedPartId !== (activity.partId ?? null))
      || (activity.description ?? '') !== draft.description.trim()
      || quantity !== draft.quantity
      || (activity.serialNo ?? '') !== draft.serialNo.trim()
      || (activity.tsn ?? '') !== draft.tsn.trim()
      || (activity.tso ?? '') !== draft.tso.trim()
      || (activity.csn ?? '') !== draft.csn.trim()
      || (activity.cso ?? '') !== draft.cso.trim()
      || this.labelText(activity) !== draft.label.trim()
      || this.displayLookup(activity.unit, 'unit') !== draft.unit.trim()
      || this.displayLookup(activity.condition, 'condition') !== draft.condition.trim();
  }

  quantityLabel(activity: Activity): string {
    const quantity = activity.quantity == null ? '' : this.compactQuantity(Number(activity.quantity));
    const unit = (activity.unit ?? '').trim();
    return `${quantity}${unit}` || '—';
  }

  usageDetails(activity: Activity): { label: string; value: string }[] {
    return [
      { label: 'SerialNo', value: activity.serialNo },
      { label: 'TSN', value: activity.tsn },
      { label: 'TSO', value: activity.tso },
      { label: 'CSN', value: activity.csn },
      { label: 'CSO', value: activity.cso },
    ]
      .map((field) => ({ label: field.label, value: (field.value ?? '').trim() }))
      .filter((field) => field.value.length > 0);
  }

  private compactQuantity(value: number): string {
    if (!Number.isFinite(value)) {
      return '';
    }
    return Number.isInteger(value) ? String(value) : String(value);
  }

  private partPick(draft: ActivityDraft): PartPickState {
    return {
      partNo: draft.partNo,
      partId: draft.partId,
      pickedPartNo: draft.pickedPartNo,
    };
  }

  private initialPart(draft: ActivityDraft): PartPickState {
    return {
      partNo: draft.initialPartNo,
      partId: draft.initialPartId,
      pickedPartNo: draft.initialPickedPartNo,
    };
  }

  private writePartPick(draft: ActivityDraft, next: PartPickState) {
    draft.partNo = next.partNo;
    draft.partId = next.partId;
    draft.pickedPartNo = next.pickedPartNo;
    const initial = this.initialPart(draft);
    draft.partTouched = next.partNo !== initial.partNo
      || next.partId !== initial.partId
      || next.pickedPartNo !== initial.pickedPartNo;
  }

  private selectedPartId(draft: ActivityDraft): number | null {
    return keepsSelectedMain(draft.partNo, draft.pickedPartNo) ? draft.partId : null;
  }

  private linkedPartNo(activity: Activity): string | null {
    if (!activity.partId) {
      return null;
    }
    return splitAlternativePartNumbers(activity.partNo)[0]?.value ?? null;
  }

  private wholeQuantity(value: number | null): boolean {
    return value != null && Number.isInteger(value) && value >= 0;
  }

  private get activeFilter(): string {
    if ((this.project?.activities?.length ?? 0) <= this.searchThreshold) {
      return '';
    }
    return this.activityFilter.trim().toLowerCase();
  }

  private matchesFilter(activity: Activity, query: string): boolean {
    const fields = [
      activity.dsnNo,
      activity.partNo,
      activity.mainPartNo,
      ...(activity.alternativePartNos ?? []),
      activity.description,
    ];
    return fields.some((value) => (value ?? '').toLowerCase().includes(query));
  }

}

interface ActivityDraft {
  dsnNo: string;
  partNo: string;
  partId: number | null;
  pickedPartNo: string | null;
  initialPartNo: string;
  initialPartId: number | null;
  initialPickedPartNo: string | null;
  partTouched: boolean;
  description: string;
  quantity: number | null;
  serialNo: string;
  tsn: string;
  tso: string;
  csn: string;
  cso: string;
  label: string;
  labelTouched: boolean;
  unit: string;
  condition: string;
}

export function compareDsnNo(left: string | null | undefined, right: string | null | undefined) {
  const dsnA = left || '';
  const dsnB = right || '';
  return dsnA.localeCompare(dsnB, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

