import { Component, ElementRef, QueryList, ViewChild, ViewChildren, inject } from '@angular/core';
import { FormsModule, NgModel } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { forkJoin, Observable, of, switchMap, tap } from 'rxjs';
import { MaterialModule } from '../../app/material-module';
import { DocumentManagerComponent, syncDocumentDrafts } from '../document-manager/document-manager';
import { DriveUploadCardComponent } from '../drive-upload-card/drive-upload-card';
import { blockEnterSubmit } from '../../core/block-enter-submit';
import { closeOnEscape } from '../../core/close-on-escape';
import { SheetCellFocusDirective } from '../sheet-cell-focus';
import { whileBusy } from '../../core/while-busy';
import { Activity, ActivityImportIssue, ActivityLabel, ActivityType, Currency, ProjectApiService, QuotationItemInput, Supplier } from '../../core/services/project-api.service';
import { categoryIdFromName, matchQuotationScope, projectActivityTypeIds, quotationTypesForProject, scopeLabelsForType } from '../quotation-map';
import { projectQuotationPartLink, standaloneQuotationPartLink } from '../quotation-part-link';
import { splitAlternativePartNumbers } from '../part-numbers';
import { duplicateSupplierReferenceMessage, hasDuplicateSupplierReference } from '../../suppliers/supplier-reference';
import { leadTimeDays, leadTimeInvalid, leadTimeText, LeadTimeDaysDirective } from '../lead-time';
import { WholeQuantityDirective, isWholeQuantity } from '../whole-quantity';
import { quotationQuantity, pricedQuantity } from '../quotation-terms';
import { QuotationItemDetailsDialog } from '../add-quotation-dialog/quotation-item-details-dialog';
import { QuotationDateFieldComponent } from '../quotation-date-field/quotation-date-field';
import { LookupComboboxComponent } from '../lookup-combobox/lookup-combobox';
import { LookupValue, canonicalCondition, canonicalUnit } from '../quotation-lookups';
import { formatMoney } from '../money-format';
import { formatTags } from '../quotation-tags';
import { QuotationChargeRow, QuotationChargesComponent, quotationChargeTotal, readQuotationCharges } from '../quotation-charges/quotation-charges';

interface ImportLine {
  row: number;
  dsnNo: string;
  partNo: string;
  description: string;
  condition: string;
  activityTypeId: number | null;
  unit: string;
  leadTime: string;
  minimumQty: string;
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
  usageEdited: boolean;
  unitPrice: string;
  quantity: string;
  totalPrice: string;
  currencyId: number | null;
  currencyExplicit: boolean;
  unitExplicit: boolean;
  totalExplicit: boolean;
  activityId: number | null;
  label: string;
  categoryId: number | null;
  categoryName: string;
  categorySource: string;
  categoryManual: boolean;
  categoryError: string;
  priceWarning: boolean;
}

interface QuoteMapping {
  [key: string]: string;
  dsnNoColumn: string;
  partNoColumn: string;
  descriptionColumn: string;
  conditionColumn: string;
  activityTypeColumn: string;
  unitColumn: string;
  leadTimeColumn: string;
  minimumQtyColumn: string;
  serialNoColumn: string;
  tsnColumn: string;
  tsoColumn: string;
  csnColumn: string;
  csoColumn: string;
  remarksColumn: string;
  arcColumn: string;
  locationColumn: string;
  labelColumn: string;
  categoryColumn: string;
  tagsColumn: string;
  additionalInfoColumn: string;
  quotedDateColumn: string;
  validUntilColumn: string;
  unitPriceColumn: string;
  quantityColumn: string;
  totalPriceColumn: string;
  currencyColumn: string;
  defaultDsnNo: string;
  defaultPartNo: string;
  defaultLabel: string;
  defaultCategory: string;
  defaultDescription: string;
  defaultCondition: string;
  defaultActivityType: string;
  defaultUnit: string;
  defaultLeadTime: string;
  defaultMinimumQty: string;
  defaultQuotedDate: string;
  defaultValidUntil: string;
  defaultUnitPrice: string;
  defaultQuantity: string;
  defaultTotalPrice: string;
}

type CheckState = 'idle' | 'checking' | 'passed' | 'failed';

@Component({
  selector: 'app-import-quotation-dialog',
  standalone: true,
  imports: [FormsModule, MaterialModule, DriveUploadCardComponent, QuotationDateFieldComponent, LookupComboboxComponent, QuotationChargesComponent, SheetCellFocusDirective, DocumentManagerComponent, LeadTimeDaysDirective, WholeQuantityDirective],
  templateUrl: './import-quotation-dialog.html',
  styleUrl: './import-quotation-dialog.css',
})
export class ImportQuotationDialogComponent {
  @ViewChild('supplierInput') private supplierInput?: ElementRef<HTMLInputElement>;
  @ViewChild('library') private library?: DocumentManagerComponent;
  @ViewChild('supplierField') private supplierField?: NgModel;
  @ViewChildren(QuotationDateFieldComponent) private dateFields?: QueryList<QuotationDateFieldComponent>;

  private api = inject(ProjectApiService);
  private dialog = inject(MatDialog);
  private dialogRef = inject(MatDialogRef<ImportQuotationDialogComponent, boolean>);
  private data = inject<{ projectId?: number | null; activities?: Activity[] }>(MAT_DIALOG_DATA);

  supplierQuotationRef = '';
  supplierQuery = '';
  supplierId: number | null = null;
  suppliers: Supplier[] = [];
  supplierOpen = false;
  creatingSupplier = false;
  currencies: Currency[] = [];
  units: LookupValue[] = [];
  conditions: LookupValue[] = [];
  activityTypes: ActivityType[] = [];
  currencyId: number | null = null;
  newSupplierName = '';
  newSupplierReference = '';
  referenceError = '';
  submitted = false;
  lines: ImportLine[] = [];
  file: File | null = null;
  spreadsheetIsOriginal = true;
  originalFile: File | null = null;
  originalDragging = false;
  isVerifyStep = false;
  previewQuery = '';
  readonly documentAccept = '.pdf,.doc,.docx,.xls,.xlsx,.xlsm,.csv,.png,.jpg,.jpeg,.gif,.webp,.bmp,.tif,.tiff';
  columns: { letter: string; header: string | null }[] = [];
  mapping: QuoteMapping = this.blankMapping();
  checkState: CheckState = 'idle';
  reading = false;
  importErrors: ActivityImportIssue[] = [];
  isImporting = false;
  lineSubmitted = false;
  quotedDate = '';
  validUntil = '';
  remarks = '';
  private readonly linkedTypeIds = projectActivityTypeIds(this.data.activities ?? []);
  quotationTypeId: number | null = this.startingQuotationType();
  private labels: ActivityLabel[] = [];
  charges: QuotationChargeRow[] = [];
  error = '';
  private checkToken = 0;
  private mappingToken = 0;

  readonly fields = [
    { key: 'dsnNoColumn', def: 'defaultDsnNo', label: 'DSN No', required: (this.data.projectId ?? 0) > 0 },
    { key: 'partNoColumn', def: 'defaultPartNo', label: 'Part No', required: true },
    { key: 'descriptionColumn', def: 'defaultDescription', label: 'Description', required: false },
    { key: 'leadTimeColumn', def: 'defaultLeadTime', label: 'Lead Time (days)', required: false },
    { key: 'currencyColumn', def: '', label: 'Currency', required: false },
    { key: 'quantityColumn', def: 'defaultQuantity', label: 'Quantity', required: false },
    { key: 'minimumQtyColumn', def: 'defaultMinimumQty', label: 'MOQ', required: false },
    { key: 'unitColumn', def: 'defaultUnit', label: 'Unit', required: false },
    { key: 'conditionColumn', def: 'defaultCondition', label: 'Condition', required: false },
    { key: 'activityTypeColumn', def: 'defaultActivityType', label: 'Activity type', required: false },
    { key: 'labelColumn', def: 'defaultLabel', label: 'Label', required: false },
    { key: 'categoryColumn', def: 'defaultCategory', label: 'Category', required: false },
    { key: 'unitPriceColumn', def: 'defaultUnitPrice', label: 'Unit Price', required: false },
    { key: 'totalPriceColumn', def: 'defaultTotalPrice', label: 'Total Price', required: false },
    { key: 'serialNoColumn', def: '', label: 'SerialNo', required: false },
    { key: 'tsnColumn', def: '', label: 'TSN', required: false },
    { key: 'tsoColumn', def: '', label: 'TSO', required: false },
    { key: 'csnColumn', def: '', label: 'CSN', required: false },
    { key: 'csoColumn', def: '', label: 'CSO', required: false },
    { key: 'remarksColumn', def: '', label: 'Remarks', required: false },
    { key: 'arcColumn', def: '', label: 'ARC', required: false },
    { key: 'locationColumn', def: '', label: 'Location', required: false },
    { key: 'tagsColumn', def: '', label: 'Tags', required: false },
    { key: 'additionalInfoColumn', def: '', label: 'Additional info', required: false },
  ];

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
        this.mapping.defaultUnit = canonicalUnit(this.mapping.defaultUnit || 'EA', this.units) || 'EA';
      },
    });
    this.api.conditions().subscribe({
      next: (conditions) => {
        this.conditions = conditions ?? [];
        this.mapping.defaultCondition = canonicalCondition(this.mapping.defaultCondition || 'NE', this.conditions) || 'NE';
      },
    });
    this.api.activityTypes().subscribe({
      next: (types) => {
        this.activityTypes = types ?? [];
        this.ensureQuotationType();
      },
    });
    if ((this.data.projectId ?? 0) > 0) {
      this.api.activityLabels(this.data.projectId!).subscribe({
        next: (labels) => {
          this.labels = labels ?? [];
          this.syncCategoryDefault();
          this.reresolveCategories();
          this.relinkLines();
        },
      });
    }
    this.api.currencies().subscribe({
      next: (currencies) => {
        this.currencies = currencies;
        const base = currencies.find((currency) => currency.isDefault) ?? currencies.find((currency) => currency.code === 'USD');
        this.currencyId = base?.id ?? this.currencyId;
        for (const line of this.lines) {
          if (!line.currencyExplicit && line.currencyId == null) {
            line.currencyId = this.currencyId;
          }
        }
      },
    });
  }

  get activities(): Activity[] {
    return this.data.activities ?? [];
  }

  get scopeLabels(): ActivityLabel[] {
    return scopeLabelsForType(this.labels, this.quotationTypeId);
  }

  get quotationTypeChoices(): ActivityType[] {
    return quotationTypesForProject(this.activityTypes, this.linkedTypeIds, this.hasProject);
  }

  onQuotationType(typeId: number | null) {
    this.quotationTypeId = typeId;
    this.syncCategoryDefault();
    this.reresolveCategories();
    this.relinkLines();
  }

  get quotationTypeMissing(): boolean {
    return this.quotationTypeId == null;
  }

  get categoryDefaultIsText(): boolean {
    return this.scopeLabels.length === 0;
  }

  get categoryDefaultChoice(): string {
    const name = this.mapping.defaultCategory.trim().toLowerCase();
    return this.scopeLabels.find((label) => label.name.trim().toLowerCase() === name)?.name ?? '';
  }

  onCategoryDefault(value: string) {
    this.mapping.defaultCategory = value;
    this.dirtyMapping();
    this.noteMap('defaultCategory');
  }

  onCategoryDefaultText(value: string) {
    this.mapping.defaultCategory = value;
    this.dirtyMapping();
  }

  onCategory(line: ImportLine, id: number | null) {
    const categoryId = id == null ? null : Number(id);
    line.categoryManual = true;
    line.categoryError = '';
    if (categoryId === -1) {
      this.linkLine(line);
      return;
    }
    line.categoryId = categoryId != null && categoryId > 0 ? categoryId : null;
    line.categoryName = '';
    this.linkLine(line);
  }

  categoryValue(line: ImportLine): number | null {
    if (line.categoryId != null && line.categoryId > 0) {
      return line.categoryId;
    }
    return line.categoryName.trim() ? -1 : null;
  }

  onDsn(line: ImportLine) {
    this.linkLine(line);
  }

  onLabel(line: ImportLine) {
    this.linkLine(line);
  }

  onDefaultImportCurrency(value: number | null) {
    const next = value == null ? null : Number(value);
    this.currencyId = Number.isFinite(next) ? next : null;
    for (const line of this.lines) {
      if (!line.currencyExplicit) {
        line.currencyId = this.currencyId;
      }
    }
  }

  onLineCurrency(line: ImportLine) {
    line.currencyExplicit = true;
  }

  currencyMark(currencyId: number | null): string {
    const currency = this.currencies.find((item) => item.id === currencyId);
    return currency?.symbol || currency?.code || '$';
  }

  get chargeSymbol(): string {
    return this.currencyMark(this.currencyId);
  }

  get currencyCode(): string {
    return this.currencies.find((currency) => currency.id === this.currencyId)?.code || 'USD';
  }

  get subtotal(): number {
    return roundMoney(this.lines.reduce((sum, line) => sum + (this.money(line.totalPrice) ?? 0), 0));
  }

  get chargesAmount(): number {
    return roundMoney(quotationChargeTotal(this.charges));
  }

  get grandTotal(): number {
    return roundMoney(this.subtotal + this.chargesAmount);
  }

  summaryMoney(value: number): string {
    return formatMoney(value, this.chargeSymbol, this.currencyCode);
  }

  get conditionNames(): string[] {
    return this.conditions.map((condition) => condition.name);
  }

  get unitNames(): string[] {
    return this.units.map((unit) => unit.name);
  }

  normalizeUnit(line: ImportLine) {
    line.unit = canonicalUnit(line.unit, this.units);
  }

  normalizeCondition(line: ImportLine) {
    line.condition = canonicalCondition(line.condition, this.conditions);
  }

  mappingNoted = false;
  private seen = new Set<string>();

  touchLine(line: ImportLine, field: string) {
    this.seen.add(`${line.row}:${field}`);
  }

  lineSeen(line: ImportLine, field: string): boolean {
    return this.seen.has(`${line.row}:${field}`);
  }

  noteMap(key: string) {
    if (key === 'dsnNoColumn' || key === 'partNoColumn' || key === 'defaultDsnNo' || key === 'defaultPartNo') {
      this.mappingNoted = true;
    }
  }

  get supplierMissing(): boolean {
    return this.creatingSupplier ? !this.newSupplierName.trim() : !this.supplierId;
  }

  get canStartImport(): boolean {
    if (this.isImporting || this.checkState !== 'passed' || this.quotationTypeMissing || this.supplierMissing || this.datesInvalid || !!this.dateOrderError) {
      return false;
    }
    if (!this.lines.some((line) => this.isPriced(line))) {
      return false;
    }
    if (this.lines.some((line) => this.isPriced(line) && (this.lineInvalid(line, 'dsn') || this.lineInvalid(line, 'part') || this.lineInvalid(line, 'qty') || this.lineInvalid(line, 'moq') || this.lineInvalid(line, 'price') || this.lineInvalid(line, 'lead') || this.lineInvalid(line, 'label')))) {
      return false;
    }
    return !readQuotationCharges(this.charges).error;
  }

  lineInvalid(line: ImportLine, field: 'dsn' | 'part' | 'price' | 'qty' | 'moq' | 'lead' | 'label'): boolean {
    if (field === 'label') {
      return this.isPriced(line) && !!line.categoryError;
    }
    if (field === 'lead') {
      return leadTimeInvalid(line.leadTime);
    }
    if (!this.isPriced(line)) {
      return false;
    }
    if (field === 'dsn') {
      const dsn = line.dsnNo.trim();
      return dsn.length > 100 || ((this.data.projectId ?? 0) > 0 && !dsn);
    }
    if (field === 'part') {
      const part = line.partNo.trim();
      return !part || part.length > 100 || splitAlternativePartNumbers(part).length > 1;
    }
    if (field === 'qty') {
      return !this.validQuantity(line.quantity);
    }
    if (field === 'moq') {
      return !!line.minimumQty.trim() && !this.validQuantity(line.minimumQty);
    }
    if (line.unitPrice.trim() && this.money(line.unitPrice) == null) {
      return true;
    }
    return !!line.totalPrice.trim() && this.money(line.totalPrice) == null;
  }

  onPart(line: ImportLine) {
    this.linkLine(line);
  }

  onUnit(line: ImportLine) {
    line.unitExplicit = !!line.unitPrice.trim();
    line.priceWarning = line.unitExplicit && line.totalExplicit;
    if (!line.unitExplicit && !line.totalExplicit) {
      line.totalPrice = '';
      return;
    }
    this.recalculate(line);
  }

  onTotal(line: ImportLine) {
    line.totalExplicit = !!line.totalPrice.trim();
    line.priceWarning = line.unitExplicit && line.totalExplicit;
    if (!line.totalExplicit && !line.unitExplicit) {
      line.unitPrice = '';
      return;
    }
    this.recalculate(line);
  }

  onQuantity(line: ImportLine) {
    this.recalculate(line);
  }

  onMinimum(line: ImportLine) {
    this.recalculate(line);
  }

  moqNote(line: ImportLine): { text: string; short: boolean } | null {
    const requested = Number(line.quantity);
    const minimum = Number(line.minimumQty);
    const shown = quotationQuantity(
      Number.isInteger(requested) ? requested : null,
      line.minimumQty.trim() && Number.isInteger(minimum) && minimum > 0 ? minimum : null,
    );
    return shown.note ? { text: `MOQ ${shown.value}`, short: shown.short } : null;
  }

  openDetails(line: ImportLine) {
    if (this.busy) {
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
        dsnNo: line.dsnNo,
        partNo: line.partNo,
        minimumQty: line.minimumQty,
        serialNo: line.serialNo,
        tsn: line.tsn,
        tso: line.tso,
        csn: line.csn,
        cso: line.cso,
        remarks: line.remarks,
        arc: line.arc,
        location: line.location,
        tags: line.tags,
        additionalInfo: line.additionalInfo,
      },
    }).afterClosed().subscribe((result) => {
      if (!result) {
        return;
      }
      line.minimumQty = result.minimumQty;
      line.serialNo = result.serialNo;
      line.tsn = result.tsn;
      line.tso = result.tso;
      line.csn = result.csn;
      line.cso = result.cso;
      line.remarks = result.remarks;
      line.arc = result.arc;
      line.location = result.location;
      line.tags = result.tags;
      line.additionalInfo = result.additionalInfo;
      line.usageEdited = true;
      this.onMinimum(line);
    });
  }

  onQuantityBlur(line: ImportLine) {
    if (!line.quantity.trim()) {
      line.quantity = '1';
    }
    this.recalculate(line);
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

  get hasProject(): boolean {
    return (this.data.projectId ?? 0) > 0;
  }

  get dsnMissing(): boolean {
    if (!this.hasProject) {
      return false;
    }
    return !this.mapping.dsnNoColumn.trim() && !this.mapping.defaultDsnNo.trim();
  }

  get partMissing(): boolean {
    return !this.mapping.partNoColumn.trim() && !this.mapping.defaultPartNo.trim();
  }

  get requiredMissing(): boolean {
    return this.dsnMissing || this.partMissing;
  }

  get choicesReady(): boolean {
    return this.lines.some((line) => this.isPriced(line));
  }

  get canCheck(): boolean {
    return !!this.file && this.columns.length > 0 && !this.quotationTypeMissing && !this.requiredMissing && !this.supplierMissing && !this.datesInvalid && !this.dateOrderError && this.checkState !== 'checking' && !this.isImporting;
  }

  get busy(): boolean {
    return this.checkState === 'checking' || this.isImporting;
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
    if (this.busy) {
      return;
    }
    this.creatingSupplier = true;
    this.newSupplierName = this.supplierQuery.trim();
    this.newSupplierReference = '';
    this.supplierId = null;
    this.supplierOpen = false;
  }

  cancelNewSupplier() {
    if (this.busy) {
      return;
    }
    this.creatingSupplier = false;
    this.newSupplierName = '';
    this.newSupplierReference = '';
    this.supplierQuery = '';
    this.supplierId = null;
    this.supplierOpen = false;
  }

  clearSupplier(field?: NgModel) {
    if (this.busy) {
      return;
    }
    this.creatingSupplier = false;
    this.newSupplierName = '';
    this.newSupplierReference = '';
    this.supplierQuery = '';
    this.supplierId = null;
    this.supplierOpen = true;
    setTimeout(() => {
      (field ?? this.supplierField)?.control.markAsDirty();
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

  onSpreadsheet(file: File | null) {
    if (file === this.file) {
      return;
    }
    this.file = file;
    const token = ++this.mappingToken;
    this.resetCheck();
    this.columns = [];
    this.mapping = this.blankMapping();
    this.error = '';
    this.reading = false;
    if (!file) {
      return;
    }
    this.reading = true;
    this.api.quotationExcelMapping(this.data.projectId, file).subscribe({
      next: (mapping) => {
        if (token !== this.mappingToken || this.file !== file) {
          return;
        }
        this.reading = false;
        this.columns = mapping.columns;
        this.mapping = {
          ...this.blankMapping(),
          dsnNoColumn: mapping.suggested.dsnNo ?? '',
          partNoColumn: mapping.suggested.partNo ?? '',
          descriptionColumn: mapping.suggested.description ?? '',
          conditionColumn: mapping.suggested.condition ?? '',
          activityTypeColumn: mapping.suggested.activityType ?? '',
          unitColumn: mapping.suggested.unit ?? '',
          leadTimeColumn: mapping.suggested.leadTime ?? '',
          minimumQtyColumn: mapping.suggested.minimumQty ?? '',
          serialNoColumn: mapping.suggested.serialNo ?? '',
          tsnColumn: mapping.suggested.tsn ?? '',
          tsoColumn: mapping.suggested.tso ?? '',
          csnColumn: mapping.suggested.csn ?? '',
          csoColumn: mapping.suggested.cso ?? '',
          remarksColumn: mapping.suggested.remarks ?? '',
          arcColumn: mapping.suggested.arc ?? '',
          locationColumn: mapping.suggested.location ?? '',
          labelColumn: mapping.suggested.label ?? '',
          categoryColumn: mapping.suggested.category ?? '',
          tagsColumn: mapping.suggested.tags ?? '',
          additionalInfoColumn: mapping.suggested.additionalInfo ?? '',
          unitPriceColumn: mapping.suggested.unitPrice ?? '',
          quantityColumn: mapping.suggested.quantity ?? '',
          totalPriceColumn: mapping.suggested.totalPrice ?? '',
          currencyColumn: mapping.suggested.currency ?? '',
        };
      },
      error: () => {
        if (token !== this.mappingToken) {
          return;
        }
        this.reading = false;
        this.error = 'The spreadsheet could not be read.';
      },
    });
  }

  onOriginalFile(event: Event) {
    const input = event.target as HTMLInputElement;
    this.originalFile = input.files?.[0] ?? null;
    input.value = '';
  }

  onOriginalDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!this.busy) {
      this.originalDragging = true;
    }
  }

  onOriginalDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as HTMLElement).contains(next)) {
      return;
    }
    this.originalDragging = false;
  }

  onOriginalDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.originalDragging = false;
    if (this.busy) {
      return;
    }
    const file = Array.from(event.dataTransfer?.files ?? []).find((item) => this.originalAccepted(item));
    if (file) {
      this.originalFile = file;
    }
  }

  private originalAccepted(file: File) {
    const name = file.name.toLowerCase();
    return this.documentAccept
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.startsWith('.'))
      .some((extension) => name.endsWith(extension));
  }

  clearOriginal() {
    if (!this.busy) {
      this.originalFile = null;
    }
  }

  dirtyMapping() {
    this.invalidatePreview();
  }

  showMapping() {
    if (this.isImporting) {
      return;
    }
    this.isVerifyStep = false;
  }

  fieldInvalid(fieldKey: string): boolean {
    if (!this.columns.length) {
      return false;
    }
    if (fieldKey === 'dsnNoColumn') {
      return this.dsnMissing;
    }
    if (fieldKey === 'partNoColumn') {
      return this.partMissing;
    }
    return false;
  }

  checkData() {
    if (!this.file || !this.columns.length || this.checkState === 'checking' || this.isImporting) {
      return;
    }
    this.submitted = true;
    this.error = '';
    const datesInvalid = this.revealInvalidDates();
    if (this.quotationTypeMissing) {
      this.error = 'Quotation type is required.';
      return;
    }
    if (!this.supplierReady() || this.requiredMissing) {
      return;
    }
    if (datesInvalid || this.dateOrderError) {
      return;
    }
    const token = ++this.checkToken;
    this.checkState = 'checking';
    this.importErrors = [];
    this.lines = [];
    this.error = '';
    this.dialogRef.disableClose = true;
    this.api.quotationExcelValidate(this.data.projectId, this.file, {
      ...this.mapping,
      quotedDateColumn: '',
      validUntilColumn: '',
      defaultQuotedDate: this.quotedDate,
      defaultValidUntil: this.validUntil,
      currencyId: this.currencyId,
    }).subscribe({
      next: (result) => {
        if (token !== this.checkToken) {
          return;
        }
        this.dialogRef.disableClose = true;
        if (!result.valid) {
          this.checkState = 'failed';
          this.importErrors = result.errors ?? [];
          return;
        }
        const items = result.items ?? [];
        const choices = result.choices ?? [];
        if (items.length === 0 && choices.length === 0) {
          this.checkState = 'failed';
          this.error = 'No quotation items were found in the spreadsheet.';
          return;
        }
        this.lines = [...items, ...choices].map((item, index) => this.toLine(item, index + 1));
        this.checkState = 'passed';
        this.isVerifyStep = true;
      },
      error: (error: HttpErrorResponse) => {
        if (token !== this.checkToken) {
          return;
        }
        this.dialogRef.disableClose = true;
        this.checkState = 'failed';
        this.importErrors = error.error?.errors ?? [];
        this.error = error.error?.message || 'The spreadsheet could not be checked.';
      },
    });
  }

  startImport() {
    const items = this.lineItems();
    if (this.isImporting || this.checkState !== 'passed' || items.length === 0) {
      if (this.checkState === 'passed' && items.length === 0) {
        this.lineSubmitted = true;
        this.error = 'Enter a unit price or total price for at least one row.';
      }
      return;
    }
    this.lineSubmitted = true;
    this.submitted = true;
    this.error = '';
    if (this.quotationTypeMissing) {
      this.error = 'Quotation type is required.';
      return;
    }
    if (this.revealInvalidDates() || this.dateOrderError) {
      return;
    }
    if (this.lines.some((line) => this.isPriced(line) && splitAlternativePartNumbers(line.partNo).length > 1)) {
      this.error = 'Enter one part number. Alternate parts are not used on quotations.';
      return;
    }
    if (this.lines.some((line) => this.isPriced(line) && line.dsnNo.trim().length > 100)) {
      this.error = 'DSN number must be 100 characters or fewer.';
      return;
    }
    if (this.lines.some((line) => this.isPriced(line) && line.partNo.trim().length > 100)) {
      this.error = 'Part number must be 100 characters or fewer.';
      return;
    }
    const categoryError = this.lines.find((line) => this.isPriced(line) && line.categoryError)?.categoryError;
    if (categoryError) {
      this.error = categoryError;
      return;
    }
    if (this.lines.some((line) => this.isPriced(line) && (this.lineInvalid(line, 'dsn') || this.lineInvalid(line, 'part') || this.lineInvalid(line, 'qty') || this.lineInvalid(line, 'moq') || this.lineInvalid(line, 'price')))) {
      this.error = this.hasProject
        ? 'DSN number, part number, and quantity are required. Check the highlighted rows.'
        : 'Part number and quantity are required. Check the highlighted rows.';
      return;
    }
    if (this.lines.some((line) => this.isPriced(line) && leadTimeInvalid(line.leadTime))) {
      this.error = 'Lead time must be a whole number of days, or left blank.';
      return;
    }
    if (!this.supplierReady()) {
      this.isVerifyStep = false;
      return;
    }
    const charges = readQuotationCharges(this.charges);
    if (charges.error) {
      this.error = charges.error;
      return;
    }
    this.dialogRef.disableClose = true;
    this.withSupplier()
      .pipe(
        switchMap(() => this.ensureCategories()),
        switchMap(() => {
          this.relinkLines();
          const payload = {
            supplierId: this.supplierId!,
            supplierReference: this.supplierQuotationRef.trim(),
            currencyId: this.currencyId,
            quotedDate: this.quotedDate || null,
            validUntil: this.validUntil || null,
            remarks: this.remarks.trim(),
            quotationTypeId: this.quotationTypeId,
            activityLabelId: null,
            items: this.lineItems(),
            charges: charges.charges,
          };
          return this.hasProject
            ? this.api.importQuotation(this.data.projectId!, payload, this.storedFile())
            : this.api.createQuotation({ ...payload, projectIds: [] });
        }),
        switchMap((saved) => {
          const id = saved?.id;
          const drafts = this.library?.capture() ?? [];
          if (!this.hasProject || !id || !drafts.some((draft) => draft.pendingFile && !draft.removed)) {
            return of(saved);
          }
          return syncDocumentDrafts(this.api, 'quotation', this.data.projectId!, id, drafts, true, 100);
        }),
        whileBusy((busy) => (this.isImporting = busy)),
      )
      .subscribe({
        next: () => {
          this.dialogRef.close(true);
        },
        error: (error: HttpErrorResponse) => {
          this.dialogRef.disableClose = true;
          if (this.creatingSupplier) {
            this.referenceError = error.error?.message || 'The supplier could not be created.';
            this.error = this.referenceError;
            return;
          }
          const issues = (error.error?.errors as ActivityImportIssue[] | undefined) ?? [];
          if (issues.length) {
            this.isVerifyStep = false;
            this.checkState = 'failed';
            this.importErrors = issues;
            this.lines = [];
            this.error = issues.map((issue) => `Row ${issue.row}: [${issue.field}] ${issue.message}`).join(' ');
            return;
          }
          const body = error.error;
          this.error = (typeof body === 'string' ? body : body?.message) || 'The quotation could not be imported.';
        },
      });
  }

  cancel() {
    if (this.busy || this.reading) {
      return;
    }
    this.dialogRef.close(false);
  }

  private get datesInvalid(): boolean {
    return this.dateFields?.some((field) => field.invalid) ?? false;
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

  onOriginalChoice(checked: boolean) {
    this.spreadsheetIsOriginal = checked;
    if (checked) {
      this.originalFile = null;
    }
  }

  resetCheck() {
    this.invalidatePreview();
  }

  private invalidatePreview() {
    this.checkToken++;
    this.checkState = 'idle';
    this.importErrors = [];
    this.lines = [];
    this.previewQuery = '';
    this.isVerifyStep = false;
    this.lineSubmitted = false;
    this.dialogRef.disableClose = true;
  }

  get filteredLines(): ImportLine[] {
    const query = this.previewQuery.trim().toLowerCase();
    return this.lines.filter((line) => !query || this.lineSearchText(line).includes(query));
  }

  private lineSearchText(line: ImportLine): string {
    const currency = this.currencies.find((item) => item.id === line.currencyId);
    const activityType = this.activityTypes.find((type) => type.id === line.activityTypeId)?.name;
    return [line.dsnNo, line.partNo, line.description, line.condition, activityType, line.unit, line.leadTime, line.location, line.quantity, line.unitPrice, line.totalPrice, currency?.code, currency?.symbol, formatTags(line.tags)]
      .filter((value) => !!value)
      .join(' ')
      .toLowerCase();
  }

  private toLine(source: {
    row?: number;
    dsnNo?: string | null;
    partNo?: string | null;
    description?: string | null;
    condition?: string | null;
    activityTypeId?: number | null;
    unit?: string | null;
    leadTime?: number | null;
    minimumQty?: number | null;
    serialNo?: string | null;
    tsn?: string | null;
    tso?: string | null;
    csn?: string | null;
    cso?: string | null;
    remarks?: string | null;
    arc?: string | null;
    location?: string | null;
    tags?: string | null;
    additionalInfo?: string | null;
    unitPrice?: number | null;
    quantity?: number | null;
    totalPrice?: number | null;
    priceWarning?: boolean;
    unitExplicit?: boolean;
    totalExplicit?: boolean;
    activityId?: number | null;
    label?: string | null;
    category?: string | null;
    currencyId?: number | null;
    currencyExplicit?: boolean;
  }, fallbackRow: number): ImportLine {
    const unitText = source.unitPrice == null ? '' : String(source.unitPrice);
    const totalText = source.totalPrice == null ? '' : String(source.totalPrice);
    const line: ImportLine = {
      row: source.row ?? fallbackRow,
      dsnNo: source.dsnNo ?? '',
      partNo: source.partNo ?? '',
      description: source.description ?? '',
      condition: canonicalCondition(source.condition ?? '', this.conditions),
      activityTypeId: source.activityTypeId ?? null,
      unit: canonicalUnit(source.unit ?? '', this.units),
      leadTime: leadTimeText(source.leadTime),
      minimumQty: source.minimumQty ? String(source.minimumQty) : '',
      serialNo: source.serialNo ?? '',
      tsn: source.tsn ?? '',
      tso: source.tso ?? '',
      csn: source.csn ?? '',
      cso: source.cso ?? '',
      remarks: source.remarks ?? '',
      arc: source.arc ?? '',
      location: source.location ?? '',
      tags: source.tags ?? '',
      additionalInfo: source.additionalInfo ?? '',
      usageEdited: false,
      unitPrice: unitText,
      quantity: String(source.quantity ?? 1),
      totalPrice: totalText,
      unitExplicit: source.unitExplicit ?? !!unitText,
      totalExplicit: source.totalExplicit ?? !!totalText,
      activityId: null,
      label: source.label ?? '',
      categoryId: null,
      categoryName: '',
      categorySource: '',
      categoryManual: false,
      categoryError: '',
      priceWarning: !!source.priceWarning,
      currencyId: source.currencyId ?? this.currencyId,
      currencyExplicit: !!source.currencyExplicit,
    };
    this.applyCategory(line, (source.category ?? '').trim());
    this.applyScope(line);
    return line;
  }

  linkLine(line: ImportLine) {
    this.applyScope(line);
  }

  private relinkLines() {
    for (const line of this.lines) {
      this.applyScope(line);
    }
  }

  private startingQuotationType(): number | null {
    return this.linkedTypeIds.length ? this.linkedTypeIds[0] : null;
  }

  private ensureQuotationType() {
    const choices = this.quotationTypeChoices;
    if (!choices.length) {
      return;
    }
    if (this.quotationTypeId != null && choices.some((type) => type.id === this.quotationTypeId)) {
      return;
    }
    this.onQuotationType(choices[0].id);
  }

  private syncCategoryDefault() {
    const name = this.mapping.defaultCategory.trim();
    if (!name) {
      return;
    }
    const match = this.scopeLabels.find((label) => label.name.trim().toLowerCase() === name.toLowerCase());
    if (match) {
      this.mapping.defaultCategory = match.name;
      return;
    }
    if (this.scopeLabels.length) {
      this.mapping.defaultCategory = '';
    }
  }

  private applyCategory(line: ImportLine, text: string) {
    const resolvedText = text || this.mapping.defaultCategory.trim();
    line.categorySource = resolvedText;
    line.categoryManual = false;
    this.resolveCategory(line, resolvedText);
  }

  private reresolveCategories() {
    for (const line of this.lines) {
      if (line.categoryManual) {
        if (line.categoryId != null && !this.scopeLabels.some((label) => label.id === line.categoryId)) {
          line.categoryId = null;
        }
        continue;
      }
      this.resolveCategory(line, line.categorySource);
    }
  }

  private resolveCategory(line: ImportLine, text: string) {
    const resolved = categoryIdFromName(text, this.labels, this.quotationTypeId, this.hasProject);
    line.categoryId = resolved.id;
    line.categoryName = resolved.pendingName;
    line.categoryError = resolved.error ?? '';
  }

  private ensureCategories(): Observable<void> {
    if (!this.hasProject || this.quotationTypeId == null) {
      return of(undefined);
    }
    const names = [...new Set(this.lines
      .filter((line) => this.isPriced(line) && line.categoryId == null && line.categoryName.trim() && !line.categoryError)
      .map((line) => line.categoryName.trim()))];
    if (!names.length) {
      return of(undefined);
    }
    return forkJoin(names.map((name) => this.api.createActivityLabel(this.data.projectId!, name, this.quotationTypeId!, true))).pipe(
      tap((created) => {
        for (const label of created) {
          if (!this.labels.some((item) => item.id === label.id)) {
            this.labels = [...this.labels, {
              ...label,
              activityIds: label.activityIds ?? [],
              activityGroupIds: label.activityGroupIds ?? [],
            }];
          }
          const key = (label.name ?? '').trim().toLowerCase();
          for (const line of this.lines) {
            if (line.categoryId == null && line.categoryName.trim().toLowerCase() === key) {
              line.categoryId = label.id;
              line.categoryName = '';
            }
          }
        }
        this.relinkLines();
      }),
      switchMap(() => of(undefined)),
    );
  }

  private applyScope(line: ImportLine) {
    const typeId = this.quotationTypeId ?? line.activityTypeId;
    const match = matchQuotationScope(line.dsnNo, line.partNo, this.activities, this.labels, typeId, '', line.categoryId);
    line.activityId = match.activityId;
    if (line.activityTypeId == null) {
      line.activityTypeId = this.activities.find((activity) => activity.id === line.activityId)?.typeId ?? null;
    }
  }

  private recalculate(line: ImportLine) {
    const quantity = this.effectiveQuantity(line);
    if (line.unitExplicit && !line.totalExplicit) {
      const unit = this.money(line.unitPrice);
      line.totalPrice = unit == null ? '' : this.formatMoney(unit * quantity);
      return;
    }
    if (line.totalExplicit && !line.unitExplicit) {
      const total = this.money(line.totalPrice);
      line.unitPrice = total == null ? '' : this.formatMoney(total / quantity);
    }
  }

  private storedFile(): File | null {
    return this.spreadsheetIsOriginal ? this.file : this.originalFile;
  }

  private lineItems(): QuotationItemInput[] {
    return this.lines.filter((line) => this.isPriced(line)).map((line) => {
      if (!line.quantity.trim()) {
        line.quantity = '1';
      }
      this.recalculate(line);
      const catalogPartId = this.catalogPartId(line.activityId, line.partNo);
      const partLink = this.hasProject
        ? projectQuotationPartLink({
          dsnNo: line.dsnNo,
          partNo: line.partNo,
          partId: catalogPartId,
          pickedPartNo: catalogPartId == null ? null : line.partNo,
          activityId: line.activityId,
        }, {
          activities: this.activities,
          labels: this.labels,
          typeId: this.quotationTypeId ?? line.activityTypeId,
          scopeLabelId: line.categoryId,
          listedOnProject: false,
        })
        : standaloneQuotationPartLink({
          partNo: line.partNo,
          partId: null,
        });
      return {
        dsnNo: line.dsnNo.trim(),
        partNo: line.partNo.trim(),
        description: line.description.trim(),
        condition: line.condition.trim(),
        activityTypeId: line.activityTypeId,
        serialNo: this.optionalText(line.serialNo),
        tsn: this.optionalText(line.tsn),
        tso: this.optionalText(line.tso),
        csn: this.optionalText(line.csn),
        cso: this.optionalText(line.cso),
        remarks: this.optionalText(line.remarks),
        arc: this.optionalText(line.arc),
        location: this.optionalText(line.location),
        tags: this.optionalText(line.tags),
        additionalInfo: this.optionalText(line.additionalInfo),
        unit: line.unit.trim(),
        leadTime: leadTimeDays(line.leadTime),
        minimumQty: this.optionalQuantity(line.minimumQty),
        unitPrice: this.money(line.unitPrice),
        quantity: this.quantity(line),
        totalPrice: this.money(line.totalPrice),
        activityId: line.activityId,
        activityLabelId: line.categoryId,
        partId: partLink.partId,
        linkPart: partLink.linkPart,
        activityGroupId: null,
        currencyId: line.currencyId ?? this.currencyId,
      };
    });
  }

  private catalogPartId(activityId: number | null, partNo: string): number | null {
    const activity = activityId == null ? undefined : this.activities.find((item) => item.id === activityId);
    const id = activity?.partId ?? null;
    const main = (activity?.mainPartNo || activity?.partNo || '').trim();
    const part = partNo.trim();
    if (id != null && id > 0 && main && part && main.toLowerCase() === part.toLowerCase()) {
      return id;
    }
    return null;
  }

  private isPriced(line: ImportLine): boolean {
    return !!line.unitPrice.trim() || !!line.totalPrice.trim();
  }

  private quantity(line: ImportLine): number {
    const parsed = Number(line.quantity);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
  }

  private effectiveQuantity(line: ImportLine): number {
    const minimum = Number(line.minimumQty);
    const requested = Number(line.quantity);
    return pricedQuantity(
      Number.isInteger(requested) && requested > 0 ? requested : null,
      line.minimumQty.trim() && Number.isInteger(minimum) && minimum > 0 ? minimum : null,
      1,
    );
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

  get dateOrderError(): string {
    if (this.quotedDate && this.validUntil && this.validUntil < this.quotedDate) {
      return 'Valid until cannot be earlier than the quoted date.';
    }
    return '';
  }

  private validQuantity(value: string): boolean {
    return isWholeQuantity(value, true);
  }

  private optionalText(value: string): string | null {
    const text = value.trim();
    return text || null;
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

  private blankMapping(): QuoteMapping {
    return {
      dsnNoColumn: '',
      partNoColumn: '',
      descriptionColumn: '',
      conditionColumn: '',
      activityTypeColumn: '',
      unitColumn: '',
      leadTimeColumn: '',
      minimumQtyColumn: '',
      serialNoColumn: '',
      tsnColumn: '',
      tsoColumn: '',
      csnColumn: '',
      csoColumn: '',
      remarksColumn: '',
      arcColumn: '',
      locationColumn: '',
      labelColumn: '',
      categoryColumn: '',
      tagsColumn: '',
      additionalInfoColumn: '',
      quotedDateColumn: '',
      validUntilColumn: '',
      unitPriceColumn: '',
      quantityColumn: '',
      totalPriceColumn: '',
      currencyColumn: '',
      defaultDsnNo: '',
      defaultPartNo: '',
      defaultLabel: '',
      defaultCategory: '',
      defaultDescription: '',
      defaultCondition: 'NE',
      defaultActivityType: '',
      defaultUnit: 'EA',
      defaultLeadTime: '',
      defaultMinimumQty: '',
      defaultQuotedDate: '',
      defaultValidUntil: '',
      defaultUnitPrice: '',
      defaultQuantity: '1',
      defaultTotalPrice: '',
    };
  }
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}
