import { AfterViewInit, Component, ElementRef, OnDestroy, QueryList, ViewChild, ViewChildren, inject } from '@angular/core';
import { FormsModule, NgModel } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Observable, of, switchMap, tap } from 'rxjs';
import { MaterialModule } from '../../app/material-module';
import { DocumentManagerComponent, syncDocumentDrafts } from '../document-manager/document-manager';
import { documentAccept as acceptedDocuments } from '../document-library-dialog/document-library-dialog';
import { blockEnterSubmit } from '../../core/block-enter-submit';
import { closeOnEscape } from '../../core/close-on-escape';
import { leadTimeDays, leadTimeInvalid, leadTimeText, LeadTimeDaysDirective } from '../lead-time';
import { WholeQuantityDirective, isWholeQuantity } from '../whole-quantity';
import { SheetCellFocusDirective } from '../sheet-cell-focus';
import { whileBusy } from '../../core/while-busy';
import {
  Activity,
  ActivityImportIssue,
  ActivityLabel,
  ActivityType,
  Currency,
  ProjectApiService,
  QuotationDetail,
  QuotationDocument,
  QuotationItemInput,
  QuotationLine,
  Supplier,
} from '../../core/services/project-api.service';
import { ActivitySuggestion, activitiesInQuotationScope, buildQuotationScopeIndex, buildQuotationTypeCatalog, matchIndexedQuotationScope, matchQuotationScope, quotationTypesForProject, QuotationScopeIndex, QuotationTypeCatalog } from '../quotation-map';
import { applyPartInput, applyPartPick, splitAlternativePartNumbers } from '../part-numbers';
import { isCategoryScope } from '../activity-identity';
import { inheritedActivityType } from '../quotation-activity-type';
import { projectQuotationPartLink, standaloneQuotationPartLink } from '../quotation-part-link';
import { duplicateSupplierReferenceMessage, hasDuplicateSupplierReference } from '../../suppliers/supplier-reference';
import { QuotationDateFieldComponent } from '../quotation-date-field/quotation-date-field';
import { dateInputValue, pricedQuantity, quotationQuantity } from '../quotation-terms';
import { LookupComboboxComponent } from '../lookup-combobox/lookup-combobox';
import { LookupValue, canonicalCondition, canonicalUnit } from '../quotation-lookups';
import { formatMoney } from '../money-format';
import { QuotationChargeRow, QuotationChargesComponent, quotationChargeTotal, readQuotationCharges } from '../quotation-charges/quotation-charges';
import { ActivitySuggestComponent } from '../activity-suggest/activity-suggest';
import { QuotationItemDetails, QuotationItemDetailsDialog } from './quotation-item-details-dialog';

interface QuoteRow {
  key: string;
  manual: boolean;
  activityId: number | null;
  categoryId: number | null;
  dsnNo: string;
  partNo: string;
  description: string;
  descriptionRows: number;
  condition: string;
  serialNo: string;
  tsn: string;
  tso: string;
  csn: string;
  cso: string;
  remarks: string;
  arc: string;
  location: string;
  tags: string;
  additionalInfo: string;
  usageOwned: boolean;
  usageEdited: {
    serialNo: boolean;
    tsn: boolean;
    tso: boolean;
    csn: boolean;
    cso: boolean;
  };
  unitCode: string;
  leadTime: string;
  minimumQty: string;
  unitPrice: string;
  quantity: string;
  totalPrice: string;
  currencyId: number | null;
  currencyExplicit: boolean;
  typeId: number | null;
  typeName: string;
  activityTypeId: number | null;
  activityTypeManual: boolean;
  partId: number | null;
  pickedPartNo: string | null;
  initialPartNo: string;
  initialPartId: number | null;
  initialPickedPartNo: string | null;
  initialActivityId: number | null;
  unitExplicit: boolean;
  totalExplicit: boolean;
  combinedPart: boolean;
  currencyMark: string;
  moqText: string;
  moqShort: boolean;
  dsnInvalid: boolean;
  partInvalid: boolean;
  qtyInvalid: boolean;
  priceInvalid: boolean;
  leadInvalid: boolean;
}

@Component({
  selector: 'app-create-quotation-dialog',
  standalone: true,
  imports: [FormsModule, MaterialModule, QuotationDateFieldComponent, LookupComboboxComponent, QuotationChargesComponent, SheetCellFocusDirective, DocumentManagerComponent, LeadTimeDaysDirective, WholeQuantityDirective, ActivitySuggestComponent],
  templateUrl: './add-quotation-dialog.html',
  styleUrl: './add-quotation-dialog.css',
})
export class CreateQuotationDialogComponent implements AfterViewInit, OnDestroy {
  @ViewChild('supplierInput') private supplierInput?: ElementRef<HTMLInputElement>;
  @ViewChild('supplierField') private supplierField?: NgModel;
  @ViewChild('newSupplierField') private newSupplierField?: NgModel;
  @ViewChildren(QuotationDateFieldComponent) private dateFields?: QueryList<QuotationDateFieldComponent>;
  @ViewChild('library') private library?: DocumentManagerComponent;
  @ViewChild('quoteSheet') private quoteSheet?: ElementRef<HTMLTableElement>;
  @ViewChild('remarksBox') private remarksBox?: ElementRef<HTMLTextAreaElement>;

  private api = inject(ProjectApiService);
  private dialog = inject(MatDialog);
  private dialogRef = inject(MatDialogRef<CreateQuotationDialogComponent>);
  data = inject<{
    projectId?: number | null;
    activities: Activity[];
    quotation?: QuotationDetail;
    versionOf?: QuotationDetail;
    readOnly?: boolean;
    projectLabel?: string | null;
    lockProject?: boolean;
  }>(MAT_DIALOG_DATA);
  readonly lockProject = !!this.data.lockProject && (this.data.projectId ?? 0) > 0;
  selectedProjectId: number | null = (this.data.projectId ?? 0) > 0
    ? this.data.projectId!
    : (this.data.quotation?.projectIds?.[0] ?? this.data.versionOf?.projectIds?.[0] ?? null);
  quotationId = this.data.quotation?.id ?? null;
  readonly versionOf = this.data.versionOf ?? null;
  readonly readOnly = !!this.data.readOnly || this.data.quotation?.isLatest === false;
  readonly creating = this.quotationId == null;
  private readonly prefill = this.data.quotation ?? this.versionOf ?? null;
  savedDocuments: QuotationDocument[] = [];
  readonly documentAccept = acceptedDocuments;
  quotationCode = this.creating ? '' : (this.prefill?.code ?? '');
  rowFilter = '';
  private scopeIndex: QuotationScopeIndex = buildQuotationScopeIndex(this.data.activities ?? [], []);
  private readonly projectTypeIds = this.scopeIndex.typeIds;
  quotationTypeId: number | null = this.startingQuotationType();
  categoryView: number | null = null;
  private labelsLoaded = !((this.data.projectId ?? 0) > 0 || (this.prefill?.projectIds?.[0] ?? 0) > 0);
  private labels: ActivityLabel[] = [];
  currencies: Currency[] = [];
  units: LookupValue[] = [];
  conditions: LookupValue[] = [];
  activityTypes: ActivityType[] = [];
  currencyId: number | null = this.prefill?.currencyId ?? null;

  supplierQuotationRef = this.prefill?.supplierReference ?? '';
  quotedDate = dateInputValue(this.prefill?.quotedDate);
  validUntil = dateInputValue(this.prefill?.validUntil);
  remarks = this.prefill?.remarks ?? '';
  supplierQuery = this.prefill?.supplierName ?? '';
  supplierId: number | null = this.prefill?.supplierId ?? null;
  charges: QuotationChargeRow[] = (this.prefill?.charges ?? []).map((charge) => ({
    key: crypto.randomUUID(),
    name: charge.name ?? '',
    amount: charge.amount == null ? '' : String(charge.amount),
  }));
  suppliers: Supplier[] = [];
  supplierOpen = false;
  creatingSupplier = false;
  newSupplierName = '';
  newSupplierReference = '';
  referenceError = '';
  private readonly typeCatalogs = new Map<number, QuotationTypeCatalog>();
  private readonly currencyMarks = new Map<number, string>();
  private indexedActivities: Activity[] | null = null;
  private activityById = new Map<number, Activity>();
  rows: QuoteRow[] = this.creating ? [] : this.initialRows();
  preparing = this.creating;
  submitted = false;
  isSaving = false;
  error = '';
  private prepareFrame = 0;
  private viewReady = false;
  private listVersion = 0;
  private visibleVersion = -1;
  private visibleQuery = '';
  private readonly paintChunk = 20;
  private paintLimit = 20;
  private paintFrame = 0;
  private descriptionFitFrame = 0;
  private paintedKey = '';
  private paintedCache: QuoteRow[] = [];
  partEditorKey = '';
  lookupEditorKey = '';
  private unitNameList: string[] = [];
  private conditionNameList: string[] = [];
  private remarksFrame = 0;
  private readonly remarksMinHeight = 36;
  private readonly remarksMaxHeight = 160;
  private readonly minColumnWidth = 48;
  columnsResized = false;
  resizedWidths: number[] = [];
  private resizeDrag: { index: number; startX: number; startWidth: number } | null = null;

  ngAfterViewInit() {
    this.resizeRemarks();
    this.remarksFrame = requestAnimationFrame(() => this.resizeRemarks());
    this.viewReady = true;
    if (this.preparing) {
      this.schedulePrepare();
    }
    this.schedulePaint();
    this.scheduleDescriptionFit();
  }

  ngOnDestroy() {
    if (this.prepareFrame) {
      cancelAnimationFrame(this.prepareFrame);
    }
    if (this.paintFrame) {
      cancelAnimationFrame(this.paintFrame);
    }
    if (this.descriptionFitFrame) {
      cancelAnimationFrame(this.descriptionFitFrame);
    }
    cancelAnimationFrame(this.remarksFrame);
    this.endColumnResize();
  }

  resizeRemarks() {
    const field = this.remarksBox?.nativeElement;
    if (!field) {
      return;
    }

    field.style.height = 'auto';
    field.style.maxHeight = 'none';
    field.style.overflowY = 'hidden';
    const needed = field.scrollHeight;
    const next = Math.min(Math.max(needed, this.remarksMinHeight), this.remarksMaxHeight);
    field.style.maxHeight = '';
    field.style.height = `${next}px`;
    if (next < this.remarksMaxHeight && field.scrollHeight > field.clientHeight) {
      field.style.height = `${Math.min(next + field.scrollHeight - field.clientHeight, this.remarksMaxHeight)}px`;
    }
    field.style.overflowY = needed > this.remarksMaxHeight ? 'auto' : 'hidden';
  }

  resizedTableWidth(): number | null {
    if (!this.columnsResized) {
      return null;
    }
    return this.resizedWidths.reduce((sum, width) => sum + width, 0);
  }

  createColumnWidth(index: number): number | null {
    return this.columnsResized ? this.resizedWidths[index] : null;
  }

  columnIndex(slot: 'dsn' | 'part' | 'description' | 'category' | 'lead' | 'qty' | 'condition' | 'type' | 'unit' | 'total' | 'action'): number {
    const slots = ['dsn', 'part', 'description'];
    if (this.showCategories) {
      slots.push('category');
    }
    slots.push('lead', 'qty', 'condition', 'type', 'unit', 'total', 'action');
    return slots.indexOf(slot);
  }

  startColumnResize(event: MouseEvent, index: number) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const headers = this.quoteSheet?.nativeElement.querySelectorAll('thead th');
    if (!headers?.length) {
      return;
    }
    if (!this.columnsResized) {
      this.resizedWidths = [...headers].map((header) => Math.round(header.getBoundingClientRect().width));
      this.columnsResized = true;
    }
    this.resizeDrag = {
      index,
      startX: event.clientX,
      startWidth: this.resizedWidths[index] ?? this.minColumnWidth,
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', this.onColumnResizeMove);
    document.addEventListener('mouseup', this.endColumnResize);
  }

  private onColumnResizeMove = (event: MouseEvent) => {
    if (!this.resizeDrag) {
      return;
    }
    const next = Math.max(this.minColumnWidth, Math.round(this.resizeDrag.startWidth + event.clientX - this.resizeDrag.startX));
    this.resizedWidths[this.resizeDrag.index] = next;
  };

  private endColumnResize = () => {
    if (!this.resizeDrag) {
      return;
    }
    this.resizeDrag = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    document.removeEventListener('mousemove', this.onColumnResizeMove);
    document.removeEventListener('mouseup', this.endColumnResize);
    this.refitDescriptions();
  };

  constructor() {
    closeOnEscape(this.dialogRef, () => this.cancel());
    this.api.suppliers().subscribe({
      next: (suppliers) => {
        this.suppliers = suppliers;
      },
    });
    this.api.units().subscribe({
      next: (units) => {
        this.units = units ?? [];
        this.unitNameList = this.units.map((unit) => unit.name);
        for (const row of this.rows) {
          if (row.unitCode.trim()) {
            row.unitCode = canonicalUnit(row.unitCode, this.units);
          }
        }
      },
    });
    this.api.activityTypes().subscribe({
      next: (types) => {
        this.activityTypes = types ?? [];
      },
    });
    this.api.conditions().subscribe({
      next: (conditions) => {
        this.conditions = conditions ?? [];
        this.conditionNameList = this.conditions.map((condition) => condition.name);
        for (const row of this.rows) {
          if (row.condition.trim()) {
            row.condition = canonicalCondition(row.condition, this.conditions);
          }
        }
      },
    });
    this.api.currencies().subscribe({
      next: (currencies) => {
        this.currencies = currencies;
        this.rememberCurrencies();
        const base = currencies.find((currency) => currency.isDefault) ?? currencies.find((currency) => currency.code === 'USD');
        this.currencyId = base?.id ?? this.currencyId;
        for (const row of this.rows) {
          if (row.currencyId == null) {
            row.currencyId = this.currencyId;
          }
          this.refreshRowView(row);
        }
      },
    });
    if (this.linkedProjectId) {
      this.loadProjectLabels(this.linkedProjectId);
    }
    if (this.quotationId && this.linkedProjectId) {
      this.loadSavedDocuments();
    }
  }

  get activities(): Activity[] {
    return this.data.activities ?? [];
  }

  get linkedProjectId(): number | null {
    return this.selectedProjectId != null && this.selectedProjectId > 0 ? this.selectedProjectId : null;
  }

  get requiresDsn(): boolean {
    return this.linkedProjectId != null;
  }

  get canAddItems(): boolean {
    return !this.locked && !this.awaitingQuotationType;
  }

  get locked(): boolean {
    return this.isSaving || this.readOnly;
  }

  get dialogTitle(): string {
    if (this.readOnly) {
      return 'View Quotation';
    }
    if (this.versionOf) {
      return 'New Quotation Version';
    }
    return this.creating ? 'Create Quotation' : 'Edit Quotation';
  }

  get awaitingQuotationType(): boolean {
    return this.creating && !this.versionOf && !!this.linkedProjectId && this.projectTypeIds.length > 1 && this.quotationTypeId == null;
  }

  get quotationTypeMissing(): boolean {
    return this.quotationTypeId == null;
  }

  get quotationTypeErrorVisible(): boolean {
    return this.quotationTypeMissing && (this.submitted || (!this.creatingSupplier && !!this.supplierId) || this.seen.size > 0);
  }

  get suggestActivities(): Activity[] {
    const row = this.rows.find((item) => item.key === this.partEditorKey);
    return row ? this.activitiesForCategory(row.categoryId) : [];
  }

  get scopeLabels(): ActivityLabel[] {
    return this.quotationTypeId == null ? [] : this.catalogFor(this.quotationTypeId).scopeLabels;
  }

  get showCategories(): boolean {
    return !!this.linkedProjectId && this.scopeLabels.length > 0;
  }

  get quotationTypeChoices(): ActivityType[] {
    return quotationTypesForProject(this.activityTypes, this.projectTypeIds, !!this.linkedProjectId);
  }

  onQuotationType(typeId: number | null) {
    this.quotationTypeId = typeId;
    this.keepCategoryView();
    this.clearUnavailableCategories();
    this.syncCategoryColumns();
    if (this.creating && !this.versionOf && this.linkedProjectId) {
      this.rowFilter = '';
      this.rows = this.activityRows(typeId);
      this.applyInheritedActivityTypes();
      this.touchList();
      this.resetPaint();
      return;
    }
    this.relinkRows();
    this.applyInheritedActivityTypes();
    this.touchList();
  }

  onCategoryView(id: number | null) {
    const view = id == null ? null : Number(id);
    this.categoryView = view != null && view > 0 ? view : (view === 0 ? 0 : null);
    this.touchList();
  }

  onCategory(row: QuoteRow, id: number | null) {
    const categoryId = id == null ? null : Number(id);
    row.categoryId = categoryId != null && categoryId > 0 ? categoryId : null;
    this.linkRow(row);
    this.touchList();
  }

  private visibleCache: QuoteRow[] = [];

  get visibleRows(): QuoteRow[] {
    const query = this.rowFilter.trim().toLowerCase();
    const view = this.categoryView;
    if (!query && view == null) {
      return this.rows;
    }
    const cacheKey = `${query}|${view ?? 'all'}`;
    if (this.visibleQuery === cacheKey && this.visibleVersion === this.listVersion) {
      return this.visibleCache;
    }
    this.visibleQuery = cacheKey;
    this.visibleVersion = this.listVersion;
    this.visibleCache = this.rows.filter((row) => {
      if (view === 0 && row.categoryId != null) {
        return false;
      }
      if (view != null && view > 0 && row.categoryId !== view) {
        return false;
      }
      if (!query) {
        return true;
      }
      return row.dsnNo.toLowerCase().includes(query) || row.partNo.toLowerCase().includes(query);
    });
    return this.visibleCache;
  }

  get paintedRows(): QuoteRow[] {
    const rows = this.visibleRows;
    const filtered = this.rowFilter.trim();
    const limit = filtered ? rows.length : Math.min(rows.length, this.paintLimit);
    const key = `${this.listVersion}|${filtered}|${limit}|${rows.length}`;
    if (key === this.paintedKey) {
      return this.paintedCache;
    }
    this.paintedKey = key;
    this.paintedCache = limit >= rows.length ? rows : rows.slice(0, limit);
    return this.paintedCache;
  }

  openPartEditor(row: QuoteRow) {
    if (this.locked || this.partEditorKey === row.key) {
      return;
    }
    this.lookupEditorKey = '';
    this.partEditorKey = row.key;
  }

  releasePartEditor() {
    this.partEditorKey = '';
  }

  openLookup(row: QuoteRow, field: 'unit' | 'condition') {
    if (this.locked) {
      return;
    }
    const key = `${row.key}:${field}`;
    if (this.lookupEditorKey === key) {
      return;
    }
    this.partEditorKey = '';
    this.lookupEditorKey = key;
  }

  openLookupChevron(event: MouseEvent, row: QuoteRow, field: 'unit' | 'condition') {
    event.preventDefault();
    event.stopPropagation();
    this.openLookup(row, field);
  }

  releaseLookup() {
    this.lookupEditorKey = '';
  }

  onDescription(row: QuoteRow, value: string) {
    row.description = value;
    row.descriptionRows = descriptionRowCount(value);
  }

  fitDescription(field: HTMLTextAreaElement | null) {
    if (!field) {
      return;
    }
    const value = field.value ?? '';
    if (!value.trim()) {
      field.style.removeProperty('height');
      return;
    }
    field.style.setProperty('height', '44px', 'important');
    if (field.scrollHeight <= field.clientHeight + 1) {
      field.style.removeProperty('height');
      return;
    }
    field.style.setProperty('height', `${field.scrollHeight}px`, 'important');
  }

  private touchList() {
    this.listVersion++;
  }

  onDsn(row: QuoteRow) {
    this.linkRow(row);
  }

  addItems() {
    if (!this.canAddItems) {
      return;
    }
    this.rowFilter = '';
    this.rows = [...this.rows, ...Array.from({ length: 5 }, () => this.blankRow())];
    this.touchList();
    this.schedulePaint();
  }

  setDsn(row: QuoteRow, value: string) {
    row.dsnNo = value;
    this.onDsn(row);
    this.refreshRowView(row);
    this.touchList();
  }

  setPart(row: QuoteRow, value: string) {
    const next = applyPartInput({
      partNo: row.partNo,
      partId: row.partId,
      pickedPartNo: row.pickedPartNo,
    }, value);
    row.partNo = next.partNo;
    row.partId = next.partId;
    row.pickedPartNo = next.pickedPartNo;
    if (this.partCombined(row)) {
      row.partId = null;
      row.pickedPartNo = null;
    }
    this.onPart(row);
    this.refreshRowView(row);
    this.touchList();
  }

  choosePartSuggestion(row: QuoteRow, suggestion: ActivitySuggestion) {
    if (suggestion.source === 'part' && suggestion.partId) {
      this.chooseCatalogPart(row, suggestion);
      return;
    }
    this.chooseActivity(row, suggestion);
  }

  chooseActivity(row: QuoteRow, suggestion: ActivitySuggestion) {
    const activity = this.activityFor(suggestion.activityId);
    const catalog = this.catalogSelection(activity, suggestion.partNo);
    row.partId = catalog.partId;
    row.pickedPartNo = catalog.pickedPartNo;
    row.activityId = suggestion.activityId;
    if (activity) {
      const scopes = this.scopeIndex.scopeIdsByActivity.get(activity.id) ?? [];
      if (row.categoryId == null || !scopes.includes(row.categoryId)) {
        row.categoryId = this.categoryForActivity(activity);
      }
    }
    row.dsnNo = suggestion.dsnNo;
    row.partNo = suggestion.partNo;
    row.typeId = activity?.typeId ?? null;
    row.typeName = row.typeId == null ? '' : (activity?.type?.trim() || 'Type');
    if (!activity) {
      return;
    }
    row.description = (activity.description ?? '').trim();
    row.condition = this.lookupOrDefault(activity.condition, 'condition');
    row.unitCode = this.lookupOrDefault(activity.unit, 'unit');
    if (!row.activityTypeManual) {
      row.activityTypeId = activity.typeId ?? this.quotationTypeId;
    }
    row.quantity = this.activityQuantity(activity);
    row.usageOwned = false;
    if (!row.usageEdited.serialNo) {
      row.serialNo = (activity.serialNo ?? '').trim();
    }
    if (!row.usageEdited.tsn) {
      row.tsn = (activity.tsn ?? '').trim();
    }
    if (!row.usageEdited.tso) {
      row.tso = (activity.tso ?? '').trim();
    }
    if (!row.usageEdited.csn) {
      row.csn = (activity.csn ?? '').trim();
    }
    if (!row.usageEdited.cso) {
      row.cso = (activity.cso ?? '').trim();
    }
    this.recalculate(row);
    this.refreshRowView(row);
  }

  private chooseCatalogPart(row: QuoteRow, suggestion: ActivitySuggestion) {
    const next = applyPartPick(suggestion.partId ?? 0, suggestion.partNo);
    row.partNo = next.partNo;
    row.partId = next.partId;
    row.pickedPartNo = next.pickedPartNo;
    row.activityId = null;
    if (!row.description.trim() && suggestion.description.trim()) {
      row.description = suggestion.description.trim();
    }
    this.refreshRowView(row);
  }

  partCombined(row: QuoteRow): boolean {
    return row.combinedPart;
  }

  openDetails(row: QuoteRow) {
    if (this.isSaving) {
      return;
    }
    this.dialog.open(QuotationItemDetailsDialog, {
      disableClose: false,
      width: '1160px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'first-tabbable',
      panelClass: ['quote-item-details-panel', 'quotation-item-details'],
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        dsnNo: row.dsnNo,
        partNo: row.partNo,
        minimumQty: row.minimumQty,
        serialNo: row.serialNo,
        tsn: row.tsn,
        tso: row.tso,
        csn: row.csn,
        cso: row.cso,
        remarks: row.remarks,
        arc: row.arc,
        location: row.location,
        tags: row.tags,
        additionalInfo: row.additionalInfo,
        readOnly: this.readOnly,
        currencyId: row.currencyId ?? this.currencyId,
        currencies: this.currencies.map((currency) => ({ id: currency.id, code: currency.code })),
      } satisfies QuotationItemDetails,
    }).afterClosed().subscribe((result) => {
      if (!result) {
        return;
      }
      if (result.currencyId !== undefined) {
        row.currencyId = result.currencyId;
        this.onRowCurrency(row);
      }
      row.minimumQty = result.minimumQty;
      row.serialNo = result.serialNo;
      row.tsn = result.tsn;
      row.tso = result.tso;
      row.csn = result.csn;
      row.cso = result.cso;
      row.remarks = result.remarks;
      row.arc = result.arc;
      row.location = result.location;
      row.tags = result.tags;
      row.additionalInfo = result.additionalInfo;
      row.usageEdited = { serialNo: true, tsn: true, tso: true, csn: true, cso: true };
      this.onMinimum(row);
    });
  }

  onPart(row: QuoteRow) {
    this.linkRow(row);
  }

  get filteredSuppliers(): Supplier[] {
    const query = this.supplierQuery.trim().toLowerCase();
    if (!query) {
      return this.suppliers.slice(0, 8);
    }
    return this.suppliers
      .filter((supplier) => supplier.name.toLowerCase().includes(query) || (supplier.reference ?? '').toLowerCase().includes(query))
      .slice(0, 8);
  }

  onFieldEnter(event: Event) {
    blockEnterSubmit(event);
  }

  onSupplierInput(value: string) {
    this.supplierQuery = value;
    this.supplierId = null;
    this.supplierOpen = true;
  }

  chooseSupplier(supplier: Supplier) {
    this.supplierId = supplier.id;
    this.supplierQuery = supplier.name;
    this.supplierOpen = false;
  }

  startNewSupplier() {
    this.creatingSupplier = true;
    this.newSupplierName = this.supplierQuery.trim();
    this.newSupplierReference = '';
    this.supplierId = null;
    this.supplierOpen = false;
  }

  cancelNewSupplier() {
    this.creatingSupplier = false;
    this.newSupplierName = '';
    this.newSupplierReference = '';
    this.supplierQuery = '';
    this.supplierId = null;
    this.supplierOpen = false;
  }

  clearSupplier() {
    if (this.isSaving) {
      return;
    }
    this.creatingSupplier = false;
    this.newSupplierName = '';
    this.newSupplierReference = '';
    this.supplierQuery = '';
    this.supplierId = null;
    this.supplierOpen = true;
    setTimeout(() => {
      this.supplierField?.control.markAsDirty();
      this.supplierInput?.nativeElement.focus();
    });
  }

  closeSuppliers() {
    setTimeout(() => {
      if (document.activeElement === this.supplierInput?.nativeElement) {
        return;
      }
      this.supplierOpen = false;
    }, 150);
  }

  onUnit(row: QuoteRow) {
    row.unitExplicit = !!row.unitPrice.trim();
    if (!row.unitExplicit) {
      if (!row.totalExplicit) {
        row.totalPrice = '';
      }
      this.refreshRowView(row);
      return;
    }
    this.recalculate(row);
    this.refreshRowView(row);
  }

  onTotal(row: QuoteRow) {
    row.totalExplicit = !!row.totalPrice.trim();
    if (!row.totalExplicit) {
      if (!row.unitExplicit) {
        row.unitPrice = '';
      }
      this.refreshRowView(row);
      return;
    }
    this.recalculate(row);
    this.refreshRowView(row);
  }

  onQuantity(row: QuoteRow) {
    this.recalculate(row);
    this.refreshRowView(row);
  }

  onMinimum(row: QuoteRow) {
    this.recalculate(row);
    this.refreshRowView(row);
  }

  onQuantityBlur(row: QuoteRow) {
    if (!row.quantity.trim()) {
      row.quantity = '1';
    }
    this.recalculate(row);
    this.refreshRowView(row);
  }

  private seen = new Set<string>();

  private fieldStarted(field?: NgModel): boolean {
    return !!field?.touched || !!field?.dirty;
  }

  get supplierErrorVisible(): boolean {
    return !this.supplierId && this.fieldStarted(this.supplierField);
  }

  get newSupplierErrorVisible(): boolean {
    return !this.newSupplierName.trim() && this.fieldStarted(this.newSupplierField);
  }

  touch(row: QuoteRow, field: string) {
    this.seen.add(`${row.key}:${field}`);
  }

  interacted(row: QuoteRow, field: string): boolean {
    return this.seen.has(`${row.key}:${field}`);
  }

  get validationMessage(): string {
    if (this.creatingSupplier && !this.newSupplierName.trim()) {
      return 'Supplier name is required.';
    }
    if (!this.creatingSupplier && !this.supplierId) {
      return 'Choose a supplier.';
    }
    if (this.quotationTypeMissing) {
      return 'Select a quotation type.';
    }
    if (this.datesInvalid) {
      return 'Enter a valid date.';
    }
    if (this.dateOrderError) {
      return this.dateOrderError;
    }
    const filled = this.rows.filter((row) => this.isPriced(row));
    if (!filled.length) {
      return this.requiresDsn
        ? 'Enter a unit price or total price for at least one activity.'
        : 'Enter a unit price or total price for at least one item.';
    }
    if (filled.some((row) => (this.requiresDsn && !row.dsnNo.trim()) || !row.partNo.trim() || !this.validQuantity(row.quantity) || !this.validOptionalQuantity(row.minimumQty) || this.priceBroken(row))) {
      return this.requiresDsn
        ? 'DSN number, part number, and quantity are required. Check the highlighted rows.'
        : 'Part number and quantity are required. Check the highlighted rows.';
    }
    if (filled.some((row) => this.partCombined(row))) {
      return 'Enter one part number. Alternate parts are not used on quotations.';
    }
    if (filled.some((row) => leadTimeInvalid(row.leadTime))) {
      return 'Lead time must be a whole number of days, or left blank.';
    }
    const charges = readQuotationCharges(this.charges).error;
    if (charges) {
      return charges;
    }
    return '';
  }

  get canSave(): boolean {
    return !this.validationMessage;
  }

  get visibleValidationMessage(): string {
    if (!this.validationMessage) {
      return '';
    }
    if (this.creatingSupplier && !this.newSupplierName.trim()) {
      return this.newSupplierErrorVisible ? this.validationMessage : '';
    }
    if (!this.creatingSupplier && !this.supplierId) {
      return this.supplierErrorVisible ? this.validationMessage : '';
    }
    if (this.quotationTypeErrorVisible) {
      return this.validationMessage;
    }
    if (this.datesInvalid || this.dateOrderError || this.seen.size || readQuotationCharges(this.charges).error || this.rows.some((row) => this.isPriced(row) && (leadTimeInvalid(row.leadTime) || this.partCombined(row)))) {
      return this.validationMessage;
    }
    return '';
  }

  invalid(row: QuoteRow, field: 'dsn' | 'part' | 'price' | 'qty'): boolean {
    if (!this.isPriced(row)) {
      return false;
    }
    if (field === 'dsn') {
      return this.requiresDsn && !row.dsnNo.trim();
    }
    if (field === 'part') {
      return !row.partNo.trim() || this.partCombined(row);
    }
    if (field === 'qty') {
      return !this.validQuantity(row.quantity);
    }
    if (!row.unitPrice.trim() && !row.totalPrice.trim()) {
      return false;
    }
    if (row.unitPrice.trim() && this.money(row.unitPrice) == null) {
      return true;
    }
    return !!row.totalPrice.trim() && this.money(row.totalPrice) == null;
  }

  leadBroken(row: QuoteRow): boolean {
    return leadTimeInvalid(row.leadTime);
  }

  onRowCurrency(row: QuoteRow) {
    row.currencyExplicit = true;
    this.refreshRowView(row);
  }

  onLead(row: QuoteRow) {
    this.refreshRowView(row);
  }

  onActivityType(row: QuoteRow, typeId: number | null) {
    row.activityTypeId = typeId;
    row.activityTypeManual = typeId !== this.quotationTypeId;
  }

  currencyMark(currencyId: number | null): string {
    return this.markFor(currencyId);
  }

  get chargeSymbol(): string {
    return this.currencyMark(this.currencyId);
  }

  get currencyCode(): string {
    return this.currencies.find((currency) => currency.id === this.currencyId)?.code || 'USD';
  }

  get subtotal(): number {
    return roundMoney(this.rows.reduce((sum, row) => sum + (this.isPriced(row) ? (this.money(row.totalPrice) ?? 0) : 0), 0));
  }

  get chargesAmount(): number {
    return roundMoney(quotationChargeTotal(this.charges));
  }

  get grandTotal(): number {
    return roundMoney(this.subtotal + this.chargesAmount);
  }

  totalsMoney(value: number): string {
    return formatMoney(value, this.chargeSymbol, this.currencyCode);
  }

  get conditionNames(): string[] {
    return this.conditionNameList;
  }

  get unitNames(): string[] {
    return this.unitNameList;
  }

  normalizeUnit(row: QuoteRow) {
    row.unitCode = canonicalUnit(row.unitCode, this.units);
  }

  normalizeCondition(row: QuoteRow) {
    row.condition = canonicalCondition(row.condition, this.conditions);
  }

  cancel() {
    if (this.isSaving || this.preparing) {
      return;
    }
    this.dialogRef.close(false);
  }

  save() {
    if (this.isSaving || this.readOnly) {
      return;
    }
    this.submitted = true;
    this.error = '';
    const datesInvalid = this.revealInvalidDates();
    if (!this.supplierReady()) {
      return;
    }
    if (this.quotationTypeMissing) {
      this.error = 'Select a quotation type.';
      return;
    }
    if (datesInvalid) {
      return;
    }
    for (const row of this.rows) {
      if (!row.quantity.trim()) {
        row.quantity = '1';
      }
      this.recalculate(row);
    }
    const filled = this.rows.filter((row) => this.isPriced(row));
    if (filled.length === 0) {
      this.error = this.requiresDsn
        ? 'Enter a unit price or total price for at least one activity.'
        : 'Enter a unit price or total price for at least one item.';
      return;
    }
    if (filled.some((row) => (this.requiresDsn && !row.dsnNo.trim()) || !row.partNo.trim() || !this.validQuantity(row.quantity) || !this.validOptionalQuantity(row.minimumQty) || this.invalid(row, 'price'))) {
      this.error = this.requiresDsn
        ? 'DSN number, part number, and quantity are required. Check the highlighted rows.'
        : 'Part number and quantity are required. Check the highlighted rows.';
      return;
    }
    if (filled.some((row) => this.partCombined(row))) {
      this.error = 'Enter one part number. Alternate parts are not used on quotations.';
      return;
    }
    if (filled.some((row) => row.dsnNo.trim().length > 100)) {
      this.error = 'DSN number must be 100 characters or fewer.';
      return;
    }
    if (filled.some((row) => row.partNo.trim().length > 100)) {
      this.error = 'Part number must be 100 characters or fewer.';
      return;
    }
    if (filled.some((row) => leadTimeInvalid(row.leadTime))) {
      this.error = 'Lead time must be a whole number of days, or left blank.';
      return;
    }
    if (this.dateOrderError) {
      return;
    }
    const charges = readQuotationCharges(this.charges);
    if (charges.error) {
      this.error = charges.error;
      return;
    }

    for (const row of filled) {
      this.linkRow(row);
    }
    const items: QuotationItemInput[] = filled.map((row) => {
      const partLink = this.linkedProjectId
        ? projectQuotationPartLink({
          dsnNo: row.dsnNo,
          partNo: row.partNo,
          partId: row.partId,
          pickedPartNo: row.pickedPartNo,
          activityId: row.activityId,
        }, {
          activities: this.activities,
          labels: this.labels,
          typeId: this.quotationTypeId,
          scopeLabelId: row.categoryId,
          listedOnProject: this.partListedOnProject(row.partNo),
        })
        : standaloneQuotationPartLink({
          partNo: row.partNo,
          partId: row.partId,
          pickedPartNo: row.pickedPartNo,
          activityId: row.activityId,
        }, this.partListedOnProject(row.partNo));
      return {
        dsnNo: row.dsnNo.trim(),
        partNo: row.partNo.trim(),
        description: row.description.trim(),
        condition: row.condition.trim(),
        serialNo: row.serialNo.trim(),
        tsn: row.tsn.trim(),
        tso: row.tso.trim(),
        csn: row.csn.trim(),
        cso: row.cso.trim(),
        remarks: row.remarks.trim(),
        arc: row.arc.trim(),
        location: row.location.trim(),
        tags: row.tags.trim(),
        additionalInfo: row.additionalInfo.trim(),
        unit: row.unitCode.trim(),
        leadTime: leadTimeDays(row.leadTime),
        minimumQty: this.optionalQuantity(row.minimumQty),
        unitPrice: this.money(row.unitPrice),
        quantity: this.quantity(row),
        totalPrice: this.money(row.totalPrice),
        activityId: row.activityId,
        activityLabelId: row.categoryId,
        partId: partLink.partId,
        linkPart: partLink.linkPart,
        activityGroupId: null,
        currencyId: row.currencyId ?? this.currencyId,
        activityTypeId: row.activityTypeId,
      };
    });

    this.dialogRef.disableClose = true;
    let quotationSaved = false;
    this.withSupplier()
      .pipe(
        switchMap(() => {
          const body = {
            supplierId: this.supplierId!,
            supplierReference: this.supplierQuotationRef.trim(),
            currencyId: this.currencyId,
            quotedDate: this.quotedDate || null,
            validUntil: this.validUntil || null,
            remarks: this.remarks.trim(),
            quotationTypeId: this.quotationTypeId,
            activityLabelId: null,
            sourceQuotationId: this.versionOf?.id ?? null,
            items,
            charges: charges.charges,
          };
          const projectIds = this.projectIdsForSave();
          const saved = !this.quotationId
            ? (this.versionOf || !(this.lockProject && projectIds[0])
              ? this.api.createQuotation({ ...body, projectIds })
              : this.api.importQuotation(projectIds[0], body, null))
            : this.api.updateQuotation(this.quotationId, {
              supplierId: body.supplierId,
              supplierReference: body.supplierReference,
              currencyId: body.currencyId,
              quotedDate: body.quotedDate,
              validUntil: body.validUntil,
              remarks: body.remarks,
              quotationTypeId: body.quotationTypeId,
              activityLabelId: body.activityLabelId,
              items: body.items,
              charges: body.charges,
              projectIds,
            });
          return saved.pipe(
            switchMap((result) => {
              quotationSaved = true;
              const id = this.quotationId || result?.id;
              if (id) {
                this.quotationId = id;
              }
              const drafts = this.library?.capture() ?? [];
              if (!this.linkedProjectId || !id || !this.library?.hasChanges) {
                return of(result);
              }
              return syncDocumentDrafts(this.api, 'quotation', this.linkedProjectId, id, drafts, false);
            }),
          );
        }),
        whileBusy((busy) => (this.isSaving = busy)),
      )
      .subscribe({
        next: () => {
          const projectIds = new Set([
            ...(this.data.quotation?.projectIds ?? []),
            ...this.projectIdsForSave(),
          ]);
          for (const projectId of projectIds) {
            if (projectId > 0) {
              this.api.forgetProject(projectId);
            }
          }
          this.dialogRef.close(this.creating ? (this.quotationId || true) : true);
        },
        error: (error: HttpErrorResponse) => {
          if (quotationSaved) {
            this.loadSavedDocuments();
            this.error = this.driveError(error) || 'The quotation was saved, but the documents could not be updated.';
            return;
          }
          if (this.creatingSupplier) {
            this.referenceError = error.error?.message || 'The supplier could not be created.';
            this.error = this.referenceError;
            return;
          }
          const issues = (error.error?.errors as ActivityImportIssue[] | undefined) ?? [];
          this.error = issues.length
            ? issues.map((issue) => `Row ${issue.row}: [${issue.field}] ${issue.message}`).join(' ')
            : error.error?.message || 'The quotation could not be saved.';
        },
      });
  }

  private loadSavedDocuments() {
    if (!this.quotationId) {
      return;
    }
    this.api.quotationDocuments(this.linkedProjectId!, this.quotationId).subscribe({
      next: (documents) => {
        this.savedDocuments = documents ?? [];
        this.library?.replace(this.savedDocuments);
      },
    });
  }

  private driveError(error: HttpErrorResponse): string {
    const body = error.error;
    return typeof body === 'string' ? body : body?.message || '';
  }

  get dateOrderError(): string {
    if (this.quotedDate && this.validUntil && this.validUntil < this.quotedDate) {
      return 'Valid until cannot be earlier than the quoted date.';
    }
    return '';
  }

  private revealInvalidDates(): boolean {
    const invalid = this.dateFields?.some((field) => field.invalid) ?? false;
    this.dateFields?.forEach((field) => {
      if (field.invalid) {
        field.reveal();
      }
    });
    return invalid;
  }

  private get datesInvalid(): boolean {
    return this.dateFields?.some((field) => field.invalid) ?? false;
  }

  private priceBroken(row: QuoteRow): boolean {
    if (row.unitPrice.trim() && this.money(row.unitPrice) == null) {
      return true;
    }
    return !!row.totalPrice.trim() && this.money(row.totalPrice) == null;
  }

  private supplierReady(): boolean {
    if (this.creatingSupplier) {
      if (!this.newSupplierName.trim()) {
        this.error = 'Supplier name is required.';
        return false;
      }
      const reference = this.newSupplierReference.trim();
      if (reference && hasDuplicateSupplierReference(reference, this.suppliers)) {
        this.referenceError = duplicateSupplierReferenceMessage(reference);
        this.error = this.referenceError;
        return false;
      }
      return true;
    }
    if (!this.supplierId) {
      this.error = 'Choose a supplier.';
      return false;
    }
    return true;
  }

  private withSupplier(): Observable<Supplier | null> {
    if (!this.creatingSupplier) {
      return of(null);
    }
    const reference = this.newSupplierReference.trim();
    return this.api.createSupplier(this.newSupplierName.trim(), reference || undefined).pipe(
      tap((supplier) => this.adoptSupplier(supplier)),
    );
  }

  private adoptSupplier(supplier: Supplier) {
    this.suppliers = [...this.suppliers.filter((item) => item.id !== supplier.id), supplier]
      .sort((left, right) => left.name.localeCompare(right.name));
    this.supplierId = supplier.id;
    this.supplierQuery = supplier.name;
    this.creatingSupplier = false;
    this.newSupplierName = '';
    this.newSupplierReference = '';
    this.supplierOpen = false;
  }

  private syncRowLookups() {
    for (const row of this.rows) {
      if (row.unitCode.trim()) {
        row.unitCode = canonicalUnit(row.unitCode, this.units);
      }
      if (row.condition.trim()) {
        row.condition = canonicalCondition(row.condition, this.conditions);
      }
      if (row.currencyId == null) {
        row.currencyId = this.currencyId;
      }
    }
  }

  private loadProjectLabels(projectId: number) {
    this.api.activityLabels(projectId).subscribe({
      next: (labels) => {
        if (this.linkedProjectId !== projectId) {
          return;
        }
        this.labels = labels ?? [];
        this.labelsLoaded = true;
        this.rebuildScopeIndex();
        this.keepCategoryView();
        this.syncCategoryColumns();
        if (!this.creating) {
          this.rows = this.initialRows();
          this.syncRowLookups();
          this.touchList();
        }
        this.schedulePrepare();
      },
      error: () => {
        this.labelsLoaded = true;
        this.rebuildScopeIndex();
        this.schedulePrepare();
      },
    });
  }

  private projectIdsForSave(): number[] {
    if (this.lockProject) {
      const existing = (this.data.quotation?.projectIds ?? []).filter((id) => id > 0);
      if (existing.length) {
        return existing;
      }
    }
    return this.linkedProjectId ? [this.linkedProjectId] : [];
  }

  private startingQuotationType(): number | null {
    const saved = this.prefill?.quotationTypeId ?? null;
    if (saved) {
      return saved;
    }
    if (!this.creating || this.versionOf || !(this.data.projectId || this.data.quotation?.projectIds?.[0])) {
      return null;
    }
    const types = this.distinctProjectTypeIds();
    return types.length === 1 ? types[0] : null;
  }

  distinctProjectTypeIds(): number[] {
    return this.projectTypeIds;
  }

  private activityRows(typeId: number | null): QuoteRow[] {
    if (this.projectTypeIds.length > 1 && typeId == null) {
      return [];
    }
    return this.activitiesForType(typeId).map((activity) => this.rowFromActivity(activity, null));
  }

  private initialRows(): QuoteRow[] {
    if (this.versionOf) {
      return (this.versionOf.items ?? []).map((item, index) => this.rowFromItem(item, index));
    }
    if (this.creating && this.activities.length === 0) {
      return Array.from({ length: 5 }, () => this.blankRow());
    }
    if (this.creating && this.linkedProjectId) {
      return this.activityRows(this.quotationTypeId);
    }
    const items = [...(this.data.quotation?.items ?? [])];
    const used = new Set<number>();
    const quoted: QuoteRow[] = [];
    const available: QuoteRow[] = [];
    for (const activity of this.sortedActivities()) {
      const item = this.takeItem(activity, items, used);
      const row = this.rowFromActivity(activity, item);
      (item ? quoted : available).push(row);
    }
    items.forEach((item, index) => {
      if (!used.has(index)) {
        quoted.push(this.rowFromItem(item, index));
      }
    });
    return this.creating ? [...available, ...quoted] : quoted;
  }

  private sortedActivities(): Activity[] {
    return this.sortActivities(this.activities);
  }

  private takeItem(activity: Activity, items: QuotationLine[], used: Set<number>): QuotationLine | null {
    const byId = items.findIndex((item, index) => !used.has(index) && item.activityId === activity.id);
    if (byId >= 0) {
      used.add(byId);
      return items[byId];
    }
    const byIdentity = items.findIndex((item, index) => !used.has(index) && this.sameText(item.dsnNo, activity.dsnNo) && this.sameActivityPart(item.partNo, activity));
    if (byIdentity >= 0) {
      used.add(byIdentity);
      return items[byIdentity];
    }
    return null;
  }

  private rowFromActivity(activity: Activity, item: QuotationLine | null): QuoteRow {
    const partNo = item?.partNo?.trim() || (activity.mainPartNo || activity.partNo || '').trim();
    const catalog = this.catalogSelection(activity, partNo);
    const activityType = inheritedActivityType(item?.activityTypeId, this.quotationTypeId, activity.typeId ?? null);
    const row = this.priceRow({
      key: `activity-${activity.id}`,
      manual: false,
      activityId: activity.id,
      categoryId: this.categoryForActivity(activity),
      dsnNo: item?.dsnNo?.trim() || (activity.dsnNo ?? '').trim(),
      partNo,
      partId: catalog.partId,
      pickedPartNo: catalog.pickedPartNo,
      initialPartNo: partNo,
      initialPartId: catalog.partId,
      initialPickedPartNo: catalog.pickedPartNo,
      description: item?.description?.trim() || (activity.description ?? '').trim(),
      condition: item ? (item.condition?.trim() || '') : this.lookupOrDefault(activity.condition, 'condition'),
      serialNo: item ? (item.serialNo ?? '').trim() : (activity.serialNo ?? '').trim(),
      tsn: item ? (item.tsn ?? '').trim() : (activity.tsn ?? '').trim(),
      tso: item ? (item.tso ?? '').trim() : (activity.tso ?? '').trim(),
      csn: item ? (item.csn ?? '').trim() : (activity.csn ?? '').trim(),
      cso: item ? (item.cso ?? '').trim() : (activity.cso ?? '').trim(),
      remarks: (item?.remarks ?? '').trim(),
      arc: (item?.arc ?? '').trim(),
      location: (item?.location ?? '').trim(),
      tags: (item?.tags ?? '').trim(),
      additionalInfo: (item?.additionalInfo ?? '').trim(),
      usageOwned: item != null,
      usageEdited: { serialNo: false, tsn: false, tso: false, csn: false, cso: false },
      unitCode: item ? (item.unit?.trim() || '') : this.lookupOrDefault(activity.unit, 'unit'),
      leadTime: leadTimeText(item?.leadTime),
      minimumQty: item?.minimumQty ? String(item.minimumQty) : '',
      quantity: item ? String(item.quantity || 1) : this.activityQuantity(activity),
      unitPrice: item?.unitPrice == null ? '' : String(item.unitPrice),
      totalPrice: item?.totalPrice == null ? '' : String(item.totalPrice),
      currencyId: item?.currencyId ?? null,
      currencyExplicit: item?.currencyId != null,
      typeId: activity.typeId ?? null,
      typeName: activity.typeId == null ? '' : (activity.type?.trim() || 'Type'),
      activityTypeId: activityType.id,
      activityTypeManual: activityType.manual,
    });
    return row;
  }

  private applyInheritedActivityTypes() {
    for (const row of this.rows) {
      if (row.activityTypeManual) {
        continue;
      }
      row.activityTypeId = this.quotationTypeId;
    }
  }

  private lookupOrDefault(value: string | null | undefined, kind: 'unit' | 'condition'): string {
    const canonical = kind === 'unit'
      ? canonicalUnit(value ?? '', this.units)
      : canonicalCondition(value ?? '', this.conditions);
    return canonical.trim() || (kind === 'unit' ? 'EA' : 'NE');
  }

  private rowFromItem(item: QuotationLine, index: number): QuoteRow {
    const categoryId = this.storedCategory(item, this.activityFor(item.activityId ?? null));
    const activityId = this.matchRowActivity(item.dsnNo ?? '', item.partNo ?? '', categoryId);
    const activity = this.activityFor(activityId);
    const partNo = item.partNo ?? '';
    const catalog = this.catalogSelection(activity, partNo);
    const storedId = item.isAlternativePart || item.partId == null || item.partId <= 0 ? null : item.partId;
    const partId = storedId ?? catalog.partId;
    const pickedPartNo = storedId ? partNo : catalog.pickedPartNo;
    const activityType = inheritedActivityType(item.activityTypeId, this.quotationTypeId, activity?.typeId ?? null);
    return this.priceRow({
      key: `item-${item.id ?? index}`,
      manual: false,
      activityId,
      categoryId,
      dsnNo: item.dsnNo ?? '',
      partNo,
      partId,
      pickedPartNo,
      initialPartNo: partNo,
      initialPartId: partId,
      initialPickedPartNo: pickedPartNo,
      description: item.description ?? '',
      condition: item.condition ?? '',
      serialNo: (item.serialNo ?? '').trim(),
      tsn: (item.tsn ?? '').trim(),
      tso: (item.tso ?? '').trim(),
      csn: (item.csn ?? '').trim(),
      cso: (item.cso ?? '').trim(),
      remarks: (item.remarks ?? '').trim(),
      arc: (item.arc ?? '').trim(),
      location: (item.location ?? '').trim(),
      tags: (item.tags ?? '').trim(),
      additionalInfo: (item.additionalInfo ?? '').trim(),
      usageOwned: true,
      usageEdited: { serialNo: false, tsn: false, tso: false, csn: false, cso: false },
      unitCode: item.unit?.trim() || '',
      leadTime: leadTimeText(item.leadTime),
      minimumQty: item.minimumQty ? String(item.minimumQty) : '',
      quantity: String(item.quantity || 1),
      unitPrice: item.unitPrice == null ? '' : String(item.unitPrice),
      totalPrice: item.totalPrice == null ? '' : String(item.totalPrice),
      currencyId: item.currencyId ?? null,
      currencyExplicit: item.currencyId != null,
      typeId: activity?.typeId ?? null,
      typeName: activity?.typeId == null ? '' : (activity.type?.trim() || 'Type'),
      activityTypeId: activityType.id,
      activityTypeManual: activityType.manual,
    });
  }

  private blankRow(): QuoteRow {
    return this.priceRow({
      key: `manual-${crypto.randomUUID()}`,
      manual: true,
      activityId: null,
      categoryId: this.categoryView != null && this.categoryView > 0 ? this.categoryView : null,
      dsnNo: '',
      partNo: '',
      description: '',
      condition: this.lookupOrDefault('', 'condition'),
      serialNo: '',
      tsn: '',
      tso: '',
      csn: '',
      cso: '',
      remarks: '',
      arc: '',
      location: '',
      tags: '',
      additionalInfo: '',
      usageOwned: false,
      usageEdited: { serialNo: false, tsn: false, tso: false, csn: false, cso: false },
      unitCode: this.lookupOrDefault('', 'unit'),
      leadTime: '',
      minimumQty: '',
      quantity: '1',
      unitPrice: '',
      totalPrice: '',
      currencyId: this.currencyId,
      currencyExplicit: false,
      typeId: this.quotationTypeId,
      typeName: this.activityTypes.find((type) => type.id === this.quotationTypeId)?.name ?? '',
      activityTypeId: this.quotationTypeId,
      activityTypeManual: false,
    });
  }

  private priceRow(row: Omit<QuoteRow, 'descriptionRows' | 'activityTypeManual' | 'unitExplicit' | 'totalExplicit' | 'combinedPart' | 'currencyMark' | 'moqText' | 'moqShort' | 'dsnInvalid' | 'partInvalid' | 'qtyInvalid' | 'priceInvalid' | 'leadInvalid' | 'partId' | 'pickedPartNo' | 'initialPartNo' | 'initialPartId' | 'initialPickedPartNo' | 'initialActivityId' | 'categoryId'> & Partial<Pick<QuoteRow, 'activityTypeManual' | 'partId' | 'pickedPartNo' | 'initialPartNo' | 'initialPartId' | 'initialPickedPartNo' | 'initialActivityId' | 'categoryId'>>): QuoteRow {
    const partId = row.partId ?? null;
    const pickedPartNo = row.pickedPartNo ?? null;
    const unitPrice = row.unitPrice ?? '';
    const totalPrice = row.totalPrice ?? '';
    const priced: QuoteRow = {
      ...row,
      partNo: row.partNo ?? '',
      unitPrice,
      totalPrice,
      quantity: row.quantity ?? '',
      minimumQty: row.minimumQty ?? '',
      leadTime: row.leadTime ?? '',
      description: row.description ?? '',
      dsnNo: row.dsnNo ?? '',
      partId,
      pickedPartNo,
      initialPartNo: row.initialPartNo ?? row.partNo ?? '',
      initialPartId: row.initialPartId ?? partId,
      initialPickedPartNo: row.initialPickedPartNo ?? pickedPartNo,
      initialActivityId: row.initialActivityId ?? row.activityId,
      categoryId: row.categoryId ?? null,
      activityTypeManual: row.activityTypeManual ?? false,
      descriptionRows: 1,
      unitExplicit: !!unitPrice.trim(),
      totalExplicit: !!totalPrice.trim(),
      combinedPart: false,
      currencyMark: '$',
      moqText: '',
      moqShort: false,
      dsnInvalid: false,
      partInvalid: false,
      qtyInvalid: false,
      priceInvalid: false,
      leadInvalid: false,
    };
    if (priced.unitExplicit && priced.totalExplicit && this.pricesMatch(priced)) {
      priced.totalExplicit = false;
    }
    this.recalculate(priced);
    this.refreshRowView(priced);
    return priced;
  }

  private pricesMatch(row: QuoteRow): boolean {
    const unit = this.money(row.unitPrice);
    const total = this.money(row.totalPrice);
    if (unit == null || total == null) {
      return false;
    }
    return Math.abs(unit * this.effectiveQuantity(row) - total) <= 0.01;
  }

  private activityFor(activityId: number | null): Activity | undefined {
    if (!this.activityById || this.indexedActivities !== this.activities) {
      this.indexedActivities = this.activities;
      this.activityById = new Map((this.activities ?? []).map((activity) => [activity.id, activity]));
    }
    return activityId == null ? undefined : this.activityById.get(activityId);
  }

  private schedulePrepare() {
    if (!this.preparing || this.prepareFrame) {
      return;
    }
    this.prepareFrame = requestAnimationFrame(() => {
      this.prepareFrame = requestAnimationFrame(() => {
        this.prepareFrame = 0;
        this.finishPrepare();
      });
    });
  }

  private finishPrepare() {
    if (!this.preparing || !this.viewReady || (this.creating && this.linkedProjectId && !this.labelsLoaded)) {
      return;
    }
    this.rows = this.initialRows();
    this.syncRowLookups();
    this.touchList();
    this.preparing = false;
    this.resetPaint();
  }

  private rebuildScopeIndex() {
    this.scopeIndex = buildQuotationScopeIndex(this.activities, this.labels);
    this.typeCatalogs.clear();
  }

  private catalogFor(typeId: number): QuotationTypeCatalog {
    const cached = this.typeCatalogs?.get(typeId);
    if (cached) {
      return cached;
    }
    const catalog = buildQuotationTypeCatalog(this.activities, this.labels, typeId, this.scopeIndex);
    this.typeCatalogs?.set(typeId, catalog);
    return catalog;
  }

  private activitiesForType(typeId: number | null): Activity[] {
    if (typeId == null) {
      return this.sortActivities(this.activities);
    }
    return this.sortActivities(this.activities.filter((activity) => activity.typeId === typeId));
  }

  private activitiesForCategory(categoryId: number | null): Activity[] {
    if (this.quotationTypeId == null) {
      return this.sortActivities(activitiesInQuotationScope(this.activities, this.scopeIndex, null, categoryId));
    }
    return this.catalogFor(this.quotationTypeId).activitiesByScope?.get(categoryId) ?? [];
  }

  private categoryForActivity(activity: Activity | null | undefined): number | null {
    if (!activity) {
      return null;
    }
    const ids = this.scopeIndex.scopeIdsByActivity.get(activity.id) ?? [];
    if (!ids.length) {
      return null;
    }
    const named = ids
      .map((id) => this.labels.find((label) => label.id === id))
      .filter((label): label is ActivityLabel => !!label)
      .sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id);
    return named[0]?.id ?? ids[0];
  }

  private storedCategory(item: QuotationLine, activity: Activity | undefined): number | null {
    const saved = item.activityLabelId;
    if (saved != null && saved > 0 && this.labels.some((label) => label.id === saved && isCategoryScope(label))) {
      return saved;
    }
    if (activity) {
      const ids = this.scopeIndex.scopeIdsByActivity.get(activity.id) ?? [];
      const header = this.prefill?.activityLabelId ?? null;
      if (header != null && ids.includes(header)) {
        return header;
      }
      return this.categoryForActivity(activity);
    }
    const header = this.prefill?.activityLabelId ?? null;
    return header != null && this.labels.some((label) => label.id === header && isCategoryScope(label)) ? header : null;
  }

  private sortActivities(activities: Activity[]): Activity[] {
    return [...activities].sort((left, right) => {
      const leftKey = this.dsnKey(left.dsnNo);
      const rightKey = this.dsnKey(right.dsnNo);
      if (leftKey.numeric !== rightKey.numeric) {
        return leftKey.numeric - rightKey.numeric;
      }
      if (leftKey.text !== rightKey.text) {
        return leftKey.text < rightKey.text ? -1 : 1;
      }
      return left.id - right.id;
    });
  }

  private categoryColumnVisible = false;

  private syncCategoryColumns() {
    const visible = this.showCategories;
    if (visible === this.categoryColumnVisible) {
      return;
    }
    this.categoryColumnVisible = visible;
    this.columnsResized = false;
    this.resizedWidths = [];
  }

  private keepCategoryView() {
    if (this.categoryView != null && this.categoryView > 0 && !this.scopeLabels.some((label) => label.id === this.categoryView)) {
      this.categoryView = null;
    }
  }

  private clearUnavailableCategories() {
    const ids = new Set(this.scopeLabels.map((label) => label.id));
    for (const row of this.rows) {
      if (row.categoryId != null && !ids.has(row.categoryId)) {
        row.categoryId = null;
      }
    }
  }

  private relinkRows() {
    for (const row of this.rows) {
      this.linkRow(row);
    }
  }

  private linkRow(row: QuoteRow) {
    const nextId = this.matchRowActivity(row.dsnNo, row.partNo, row.categoryId);
    const activity = this.activityFor(nextId);
    row.activityId = nextId;
    row.typeId = activity?.typeId ?? null;
    row.typeName = row.typeId == null ? '' : (activity?.type?.trim() || 'Type');
    if (activity && !row.description.trim()) {
      row.description = (activity.description ?? '').trim();
    }
    if (!row.usageOwned) {
      if (!row.usageEdited.serialNo) {
        row.serialNo = (activity?.serialNo ?? '').trim();
      }
      if (!row.usageEdited.tsn) {
        row.tsn = (activity?.tsn ?? '').trim();
      }
      if (!row.usageEdited.tso) {
        row.tso = (activity?.tso ?? '').trim();
      }
      if (!row.usageEdited.csn) {
        row.csn = (activity?.csn ?? '').trim();
      }
      if (!row.usageEdited.cso) {
        row.cso = (activity?.cso ?? '').trim();
      }
    }
    this.refreshRowView(row);
  }

  private matchRowActivity(dsnNo: string, partNo: string, categoryId: number | null): number | null {
    if (this.quotationTypeId == null) {
      return matchQuotationScope(dsnNo, partNo, this.activities, this.labels, null, '', categoryId).activityId;
    }
    return matchIndexedQuotationScope(this.catalogFor(this.quotationTypeId), dsnNo, partNo, this.labels, '', categoryId).activityId;
  }

  private rememberCurrencies() {
    if (!this.currencyMarks) {
      return;
    }
    this.currencyMarks.clear();
    for (const currency of this.currencies ?? []) {
      this.currencyMarks.set(currency.id, currency.symbol || currency.code || '$');
    }
  }

  private markFor(currencyId: number | null): string {
    if (currencyId == null || !this.currencyMarks) {
      return '$';
    }
    return this.currencyMarks.get(currencyId) || '$';
  }

  private resetPaint() {
    this.paintLimit = this.paintChunk;
    this.partEditorKey = '';
    this.lookupEditorKey = '';
    this.paintedKey = '';
    if (this.paintFrame) {
      cancelAnimationFrame(this.paintFrame);
      this.paintFrame = 0;
    }
    this.schedulePaint();
  }

  private schedulePaint() {
    if (this.paintFrame || this.paintLimit >= this.rows.length) {
      this.scheduleDescriptionFit();
      return;
    }
    this.paintFrame = requestAnimationFrame(() => {
      this.paintFrame = 0;
      if (this.paintLimit < this.rows.length) {
        this.paintLimit = Math.min(this.rows.length, this.paintLimit + this.paintChunk);
        this.schedulePaint();
      }
      this.scheduleDescriptionFit();
    });
  }

  private refitDescriptions() {
    const fields = this.quoteSheet?.nativeElement.querySelectorAll<HTMLTextAreaElement>('textarea.line-description');
    fields?.forEach((field) => {
      delete field.dataset['fitted'];
    });
    this.scheduleDescriptionFit();
  }

  private scheduleDescriptionFit() {
    if (this.descriptionFitFrame) {
      return;
    }
    this.descriptionFitFrame = requestAnimationFrame(() => {
      this.descriptionFitFrame = 0;
      const fields = this.quoteSheet?.nativeElement.querySelectorAll<HTMLTextAreaElement>('textarea.line-description');
      if (!fields?.length) {
        return;
      }
      let budget = 8;
      for (const field of fields) {
        if (field.dataset['fitted'] === '1') {
          continue;
        }
        const value = field.value ?? '';
        field.dataset['fitted'] = '1';
        if (!value.trim()) {
          field.style.removeProperty('height');
          continue;
        }
        this.fitDescription(field);
        budget--;
        if (budget === 0) {
          this.scheduleDescriptionFit();
          return;
        }
      }
    });
  }

  private refreshRowView(row: QuoteRow | null | undefined) {
    if (!row) {
      return;
    }
    const description = row.description ?? '';
    const partNo = row.partNo ?? '';
    const dsnNo = row.dsnNo ?? '';
    const unitPrice = row.unitPrice ?? '';
    const totalPrice = row.totalPrice ?? '';
    const quantity = row.quantity ?? '';
    const leadTime = row.leadTime ?? '';
    row.description = description;
    row.partNo = partNo;
    row.dsnNo = dsnNo;
    row.unitPrice = unitPrice;
    row.totalPrice = totalPrice;
    row.quantity = quantity;
    row.leadTime = leadTime;
    row.descriptionRows = descriptionRowCount(description);
    row.combinedPart = splitAlternativePartNumbers(partNo).length > 1;
    const priced = !!unitPrice.trim() || !!totalPrice.trim();
    row.dsnInvalid = priced && this.requiresDsn && !dsnNo.trim();
    row.partInvalid = priced && (!partNo.trim() || row.combinedPart);
    row.qtyInvalid = priced && !isWholeQuantity(quantity, true);
    row.leadInvalid = leadTimeInvalid(leadTime);
    row.priceInvalid = false;
    if (priced && (unitPrice.trim() || totalPrice.trim())) {
      if (unitPrice.trim() && this.money(unitPrice) == null) {
        row.priceInvalid = true;
      } else if (totalPrice.trim() && this.money(totalPrice) == null) {
        row.priceInvalid = true;
      }
    }
    row.currencyMark = this.markFor(row.currencyId ?? null);
    const note = this.moqNote(row);
    row.moqText = note?.text ?? '';
    row.moqShort = !!note?.short;
  }

  get activityTypeOptions(): { id: number; name: string }[] {
    const names = new Map<number, string>();
    for (const row of this.rows) {
      if (row.typeId != null && !names.has(row.typeId)) {
        names.set(row.typeId, row.typeName || 'Type');
      }
    }
    return [...names.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  private recalculate(row: QuoteRow) {
    const quantity = this.effectiveQuantity(row);
    if (row.unitExplicit && !row.totalExplicit) {
      const unit = this.money(row.unitPrice);
      row.totalPrice = unit == null ? '' : this.formatMoney(unit * quantity);
      return;
    }
    if (row.totalExplicit && !row.unitExplicit) {
      const total = this.money(row.totalPrice);
      row.unitPrice = total == null ? '' : this.formatMoney(total / quantity);
    }
  }

  private isPriced(row: QuoteRow): boolean {
    return !!row.unitPrice.trim() || !!row.totalPrice.trim();
  }

  private activityQuantity(activity: Activity): string {
    if (activity.quantity == null || !Number.isFinite(Number(activity.quantity)) || Number(activity.quantity) <= 0) {
      return '1';
    }
    const rounded = Math.round(Number(activity.quantity));
    return String(rounded < 1 ? 1 : rounded);
  }

  private sameText(left: string | null | undefined, right: string | null | undefined): boolean {
    const value = (left ?? '').trim().toLowerCase();
    return !!value && value === (right ?? '').trim().toLowerCase();
  }

  private partListedOnProject(partNo: string | null | undefined): boolean {
    const part = (partNo ?? '').trim();
    return !!part && this.activities.some((activity) => this.sameActivityPart(part, activity));
  }

  private catalogSelection(activity: Activity | undefined, partNo: string): { partId: number | null; pickedPartNo: string | null } {
    const id = activity?.partId ?? null;
    const main = (activity?.mainPartNo || activity?.partNo || '').trim();
    const part = partNo.trim();
    if (id != null && id > 0 && main && part && main.toLowerCase() === part.toLowerCase()) {
      return { partId: id, pickedPartNo: main };
    }
    return { partId: null, pickedPartNo: null };
  }

  private sameActivityPart(partNo: string | null | undefined, activity: Activity): boolean {
    const part = (partNo ?? '').trim().toLowerCase();
    if (!part) {
      return false;
    }
    return [activity.partNo, activity.mainPartNo ?? '', ...(activity.alternativePartNos ?? [])]
      .some((value) => (value ?? '').trim().toLowerCase() === part);
  }

  private dsnKey(dsnNo: string | null | undefined): { numeric: number; text: string } {
    const text = (dsnNo ?? '').trim().toLowerCase();
    if (/^\d+$/.test(text)) {
      return { numeric: Number(text), text };
    }
    return { numeric: Number.MAX_SAFE_INTEGER, text };
  }

  private quantity(row: QuoteRow): number {
    return this.validQuantity(row.quantity) ? Number(row.quantity) : 1;
  }

  moqNote(row: QuoteRow): { text: string; short: boolean } | null {
    const requested = Number(row.quantity);
    const minimum = Number(row.minimumQty);
    const shown = quotationQuantity(
      Number.isInteger(requested) ? requested : null,
      row.minimumQty.trim() && Number.isInteger(minimum) && minimum > 0 ? minimum : null,
    );
    return shown.note ? { text: `MOQ ${shown.value}`, short: shown.short } : null;
  }

  private effectiveQuantity(row: QuoteRow): number {
    const minimum = Number(row.minimumQty);
    const requested = Number(row.quantity);
    return pricedQuantity(
      Number.isInteger(requested) && requested > 0 ? requested : null,
      row.minimumQty.trim() && Number.isInteger(minimum) && minimum > 0 ? minimum : null,
      1,
    );
  }

  private validQuantity(value: string): boolean {
    return isWholeQuantity(value, true);
  }

  validOptionalQuantity(value: string): boolean {
    return !value.trim() || this.validQuantity(value);
  }

  private optionalQuantity(value: string): number | null {
    return value.trim() && this.validQuantity(value) ? Number(value) : null;
  }

  private formatMoney(value: number): string {
    return String(Math.round(value * 10000) / 10000);
  }

  private money(value: string): number | null {
    const text = value.trim().replace(/^\$/, '');
    if (!text || /[a-z]/i.test(text)) {
      return null;
    }
    const parsed = Number(text);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function descriptionRowCount(value: string): number {
  const text = value ?? '';
  if (!text.includes('\n')) {
    return 1;
  }
  return Math.min(Math.max(text.split('\n').length, 1), 8);
}
