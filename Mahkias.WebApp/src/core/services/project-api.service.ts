import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable, shareReplay, tap } from 'rxjs';
import { environment } from '../../environments/environment';

export interface Project {
  id: number;
  name: string;
  reference: string;
  description: string;
  deadline?: string | null;
  fiscalYear?: number | null;
  createdAt?: string | null;
  modifiedAt?: string | null;
  activities?: Activity[];
}

export interface ProjectPage {
  items: Project[];
  totalCount: number;
}

export interface DashboardTrackItem {
  id: number;
  dataset: 'quotations' | 'purchase-orders';
  status: string;
  code: string;
  supplierId: number;
  supplierName: string;
  supplierReference?: string | null;
  projectId: number;
  projectName?: string | null;
  projectReference?: string | null;
  itemCount: number;
  baseTotalAmount: number;
  updatedAt?: string | null;
  createdAt?: string | null;
  validUntil?: string | null;
}

export interface DashboardPage {
  projectTotal: number;
  activeProjectCount: number;
  supplierTotal: number;
  quotationCount: number;
  quotedValue: number;
  openPurchaseOrderCount: number;
  totalCount: number;
  items: DashboardTrackItem[];
}

export interface ProjectDocument {
  documentId: number;
  projectId: number;
  fileName: string;
  fileType: string;
  googleDriveFileId: string;
  webViewLink: string;
  uploadedAt?: string | null;
  assetId?: string;
  fileSize?: number;
  sortOrder?: number;
  isOriginal?: boolean;
}

export interface QuotationDocument {
  documentId: number;
  quotationId: number;
  fileName: string;
  fileType: string;
  googleDriveFileId: string;
  webViewLink: string;
  uploadedAt?: string | null;
  assetId?: string;
  fileSize?: number;
  sortOrder?: number;
  isOriginal?: boolean;
}

export interface Activity {
  id: number;
  projectId: number;
  partNo: string;
  partId?: number | null;
  mainPartNo?: string | null;
  alternativePartNos?: string[];
  budget: number | null;
  description: string | null;
  dsnNo: string | null;
  quantity: number | null;
  unit?: string | null;
  condition?: string | null;
  serialNo?: string | null;
  tsn?: string | null;
  tso?: string | null;
  csn?: string | null;
  cso?: string | null;
  typeId: number | null;
  type: string | null;
  createdAt?: string | null;
  modifiedAt?: string | null;
  activityGroupId?: number | null;
  activityGroupName?: string | null;
  quoteReceived?: number;
  deliveryProgress?: number;
}

export interface ActivityGroup {
  id: number;
  projectId: number;
  name: string;
  description?: string | null;
  typeId?: number | null;
  budget?: number | null;
  createdAt?: string | null;
  modifiedAt?: string | null;
}

export interface ActivityLabel {
  id: number;
  projectId: number;
  name: string;
  typeId: number;
  isCategory?: boolean;
  createdAt?: string | null;
  activityIds: number[];
  activityGroupIds: number[];
}

export interface ActivityType {
  id: number;
  name: string;
  slug: string;
}

export interface CreateProjectRequest {
  name: string;
  reference: string;
  description: string;
  deadline?: string | null;
  fiscalYear?: number | null;
}

export interface PartSuggestion {
  partId: number;
  partNo: string;
  description?: string | null;
}

export interface PartDescriptionRecord {
  id: number;
  description: string;
}

export interface PartRecord {
  id: number;
  partNo: string;
  createdAt?: string | null;
  descriptions: PartDescriptionRecord[];
}

export interface PartWrite {
  partNo: string;
  descriptions: { id?: number | null; description: string }[];
}

export interface PartAlternate {
  id: number;
  partId: number;
  partNo: string;
  descriptions: PartDescriptionRecord[];
}

export interface PartAlternateWrite {
  partNo: string;
  description?: string | null;
  partId?: number | null;
}

export interface PartQuotationLine {
  quotationItemId: number;
  quotationId: number;
  code: string;
  supplierId: number;
  supplierName: string;
  supplierReference?: string | null;
  partNo: string;
  quantity: number;
  unit?: string | null;
  condition?: string | null;
  unitPrice?: number | null;
  totalPrice?: number | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  quotedDate?: string | null;
  validUntil?: string | null;
  match: string;
  projects: { id: number; label: string }[];
}

export interface CreateActivityRequest {
  partNo: string;
  partId?: number | null;
  linkPart?: boolean;
  budget: number | null;
  description: string;
  dsnNo: string;
  quantity: number | null;
  typeId: number | null;
  label?: string | null;
  unit?: string | null;
  condition?: string | null;
  serialNo?: string | null;
  tsn?: string | null;
  tso?: string | null;
  csn?: string | null;
  cso?: string | null;
}

export interface ExcelColumn {
  letter: string;
  header: string | null;
}

export interface ActivityExcelMapping {
  columns: ExcelColumn[];
  rowCount: number;
  suggested: {
    dsnNo?: string;
    partNo?: string;
    description?: string;
    type?: string;
    quantity?: string;
    budget?: string;
    label?: string;
    unit?: string;
    condition?: string;
    serialNo?: string;
    tsn?: string;
    tso?: string;
    csn?: string;
    cso?: string;
  };
}

export interface ActivityImportIssue {
  row: number;
  field: string;
  message: string;
}

export interface ActivityImportValidation {
  valid: boolean;
  ready: number;
  rowCount: number;
  errorCount: number;
  message?: string;
  errors: ActivityImportIssue[];
}

export interface Supplier {
  id: number;
  name: string;
  reference?: string | null;
  createdAt?: string | null;
  modifiedAt?: string | null;
  quotationCount?: number;
}

export interface SupplierQuotationProject {
  id: number;
  reference?: string | null;
  name: string;
}

export interface SupplierQuotation {
  id: number;
  code: string;
  supplierReference?: string | null;
  projectNames?: string | null;
  projectId?: number | null;
  projects?: SupplierQuotationProject[];
  itemCount: number;
  createdAt?: string | null;
  quotedDate?: string | null;
  validUntil?: string | null;
  versionNumber?: number | null;
  isLatest?: boolean | null;
}

export interface SupplierDetail extends Supplier {
  projectCount: number;
  quotations: SupplierQuotation[];
}

export interface TagType {
  id: number;
  name: string;
}

export interface LookupValue {
  id: number;
  name: string;
  code: string;
  isDefault?: boolean;
}

export interface Currency {
  id: number;
  code: string;
  name: string;
  symbol: string;
  isDefault: boolean;
}

export interface QuotationListItem {
  id: number;
  supplierId: number;
  supplierName: string;
  code: string;
  supplierReference?: string | null;
  createdAt?: string | null;
  modifiedAt?: string | null;
  quotedDate?: string | null;
  validUntil?: string | null;
  remarks?: string | null;
  quotationTypeId?: number | null;
  activityLabelId?: number | null;
  quotationType?: string | null;
  versionNumber?: number | null;
  isLatest?: boolean | null;
  rootQuotationId?: number | null;
  totalVersions?: number | null;
  itemCount: number;
  totalPrice: number;
  currencyId?: number | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  exchangeRate?: number | null;
  baseTotalAmount?: number | null;
  projectIds?: number[];
  projectLabel?: string | null;
}

export interface ProjectHistoryEntry {
  id: number;
  source: 'Project' | 'PurchaseOrder' | string;
  action: string;
  summary: string;
  actorName?: string | null;
  actorEmail?: string | null;
  createdAt: string;
  purchaseOrderId?: number | null;
  purchaseOrderCode?: string | null;
}

export interface QuotationLine {
  id: number;
  dsnNo?: string | null;
  partNo?: string | null;
  partId?: number | null;
  isAlternativePart?: boolean;
  description?: string | null;
  condition?: string | null;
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
  unit?: string | null;
  leadTime?: number | null;
  minimumQty?: number | null;
  unitPrice?: number | null;
  quantity: number;
  totalPrice?: number | null;
  activityId?: number | null;
  mappedActivity?: string | null;
  currencyId?: number | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  exchangeRate?: number | null;
  baseUnitPrice?: number | null;
  baseTotalPrice?: number | null;
  activityTypeId?: number | null;
  activityType?: string | null;
  activityLabelId?: number | null;
}

export interface QuotationCharge {
  id: number;
  name: string;
  basis?: string | null;
  amount?: number | null;
  rate?: number | null;
  baseAmount: number;
  sortOrder: number;
}

export interface QuotationChargeInput {
  name: string;
  amount: number;
}

export interface QuotationVersionSummary {
  id: number;
  code: string;
  versionNumber: number;
  isLatest: boolean;
  quotedDate?: string | null;
}

export interface QuotationDetail extends QuotationListItem {
  items: QuotationLine[];
  charges?: QuotationCharge[];
}

export interface PartPriceHistory {
  id: number;
  quotationId: number;
  quotationReference: string;
  supplierName: string;
  supplierQuotationRef?: string | null;
  partNo?: string | null;
  partDescription?: string | null;
  serialNo?: string | null;
  tsn?: string | null;
  tso?: string | null;
  csn?: string | null;
  cso?: string | null;
  condition?: string | null;
  unit?: string | null;
  leadTime?: number | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  projectLabel?: string | null;
  projectIds?: number[];
  alternative?: boolean;
  unitPrice?: number | null;
  quantity?: number | null;
  totalPrice?: number | null;
  quotedDate?: string | null;
  validUntil?: string | null;
  createdAt?: string | null;
}

export interface ActivityQuotationLink {
  activityId: number;
  supplierId?: number;
  itemId?: number;
  quotationId: number;
  quotationRef: string;
  supplierName: string;
  supplierQuotationRef?: string | null;
  partNo?: string | null;
  description?: string | null;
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
  condition?: string | null;
  unit?: string | null;
  leadTime?: number | null;
  minimumQty?: number | null;
  quotedDate?: string | null;
  validUntil?: string | null;
  versionNumber?: number | null;
  isLatest?: boolean | null;
  quantity?: number | null;
  alternativePart?: boolean;
  unitPrice?: number | null;
  totalPrice?: number | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  baseUnitPrice?: number | null;
  baseTotalPrice?: number | null;
  lowest?: boolean;
  recordedAt?: string | null;
}

export interface QuotationItemInput {
  dsnNo: string;
  partNo: string;
  description: string;
  condition?: string | null;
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
  unit?: string | null;
  leadTime?: number | null;
  minimumQty?: number | null;
  unitPrice: number | null;
  quantity: number;
  totalPrice: number | null;
  activityId?: number | null;
  partId?: number | null;
  linkPart?: boolean;
  activityGroupId?: number | null;
  currencyId?: number | null;
  currencyExplicit?: boolean;
  activityTypeId?: number | null;
  activityLabelId?: number | null;
  row?: number;
  priceWarning?: boolean;
}

export interface QuotationMapCandidate {
  kind: 'activity' | 'group';
  id: number;
  label: string;
}

export interface QuotationMapChoice {
  row: number;
  dsnNo?: string | null;
  partNo?: string | null;
  description?: string | null;
  unitPrice?: number | null;
  quantity?: number | null;
  totalPrice?: number | null;
  priceWarning?: boolean;
  candidates: QuotationMapCandidate[];
  target?: string;
}

export interface QuotationExcelMapping {
  columns: ExcelColumn[];
  rowCount: number;
  suggested: {
    dsnNo?: string;
    partNo?: string;
    description?: string;
    condition?: string;
    activityType?: string;
    unit?: string;
    leadTime?: string;
    minimumQty?: string;
    serialNo?: string;
    tsn?: string;
    tso?: string;
    csn?: string;
    cso?: string;
    remarks?: string;
    arc?: string;
    tags?: string;
    additionalInfo?: string;
    location?: string;
    label?: string;
    category?: string;
    quotedDate?: string;
    validUntil?: string;
    unitPrice?: string;
    quantity?: string;
    totalPrice?: string;
    currency?: string;
    supplierReference?: string;
  };
}

export interface QuotationImportValidation {
  valid: boolean;
  ready: number;
  rowCount: number;
  errorCount: number;
  message?: string;
  errors: ActivityImportIssue[];
  items: QuotationItemInput[];
  choices?: QuotationMapChoice[];
  supplierReference?: string | null;
  quotedDate?: string | null;
  validUntil?: string | null;
}

export interface PurchaseOrderListItem {
  id: number;
  supplierId: number;
  supplierName: string;
  code: string;
  poDate?: string | null;
  shipToAddress?: string | null;
  itemCount: number;
  currencyId: number;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  exchangeRate: number;
  subTotal: number;
  baseSubTotal: number;
  total: number;
  baseTotalAmount: number;
  statusId: number;
  statusCode?: string | null;
  statusName?: string | null;
}

export interface PurchaseOrderLine {
  id: number;
  activityId?: number | null;
  quotationId?: number | null;
  quotationCode?: string | null;
  dsnNo?: string | null;
  partNo?: string | null;
  description?: string | null;
  condition?: string | null;
  unit?: string | null;
  leadTime?: number | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  currencyId?: number | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
}

export interface PurchaseOrderTraceLine {
  purchaseOrderId: number;
  code: string;
  poDate?: string | null;
  supplierName: string;
  lineId: number;
  activityId?: number | null;
  quotationId?: number | null;
  quotationCode?: string | null;
  dsnNo?: string | null;
  partNo?: string | null;
  description?: string | null;
  condition?: string | null;
  unit?: string | null;
  leadTime?: number | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  statusCode?: string | null;
  statusName?: string | null;
}

export interface PurchaseOrderHistoryEntry {
  id: number;
  action: string;
  summary: string;
  statusCode?: string | null;
  statusName?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  userId?: number | null;
  createdAt?: string | null;
}

export interface PurchaseOrderDetail extends PurchaseOrderListItem {
  items: PurchaseOrderLine[];
  charges: QuotationCharge[];
  history: PurchaseOrderHistoryEntry[];
}

export interface PurchaseOrderItemInput {
  activityId?: number | null;
  quotationId?: number | null;
  dsnNo?: string | null;
  partNo?: string | null;
  description?: string | null;
  condition?: string | null;
  unit?: string | null;
  leadTime?: number | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  currencyId?: number | null;
}

export interface PurchaseOrderWrite {
  code?: string | null;
  supplierId: number;
  poDate?: string | null;
  shipToAddress?: string | null;
  currencyId?: number | null;
  status?: string | null;
  projectIds: number[];
  items: PurchaseOrderItemInput[];
  charges?: QuotationChargeInput[];
}

export interface PurchaseOrderDocument {
  documentId: number;
  purchaseOrderId: number;
  fileName: string;
  fileType: string;
  webViewLink: string;
  uploadedAt?: string | null;
  assetId?: string;
  fileSize?: number;
  sortOrder?: number;
  isOriginal?: boolean;
}

export interface PurchaseOrderExcelMappingInput {
  dsnNoColumn?: string;
  partNoColumn?: string;
  descriptionColumn?: string;
  conditionColumn?: string;
  unitColumn?: string;
  leadTimeColumn?: string;
  currencyColumn?: string;
  quantityColumn?: string;
  unitPriceColumn?: string;
  totalPriceColumn?: string;
  defaultDsnNo?: string;
  defaultPartNo?: string;
  defaultDescription?: string;
  defaultCondition?: string;
  defaultUnit?: string;
  defaultLeadTime?: string;
  defaultQuantity?: string;
  defaultUnitPrice?: string;
  defaultTotalPrice?: string;
}

export interface PurchaseOrderExcelValidation {
  valid: boolean;
  ready: number;
  rowCount: number;
  errorCount: number;
  errors: ActivityImportIssue[];
  items: PurchaseOrderItemInput[];
}

export interface ActivityExcelUpload {
  dsnNoColumn: string;
  partNoColumn: string;
  descriptionColumn: string;
  typeColumn: string;
  quantityColumn: string;
  budgetColumn: string;
  labelColumn: string;
  unitColumn: string;
  conditionColumn: string;
  serialNoColumn: string;
  tsnColumn: string;
  tsoColumn: string;
  csnColumn: string;
  csoColumn: string;
  defaultDsnNo: string;
  defaultPartNo: string;
  defaultTypeId: number | null;
  defaultQuantity: number | null;
  defaultBudget: number | null;
  defaultUnit: string;
  defaultCondition: string;
}

@Injectable({ providedIn: 'root' })
export class ProjectApiService {
  private readonly baseUrl = `${environment.apiUrl}/api`;
  private readonly reads = new Map<string, Observable<unknown>>();

  constructor(private http: HttpClient) {}

  forgetProject(projectId: number) {
    const prefix = `${projectId}:`;
    for (const key of this.reads.keys()) {
      if (key.startsWith(prefix)) {
        this.reads.delete(key);
      }
    }
  }

  private cached<T>(key: string, source: () => Observable<T>): Observable<T> {
    const existing = this.reads.get(key) as Observable<T> | undefined;
    if (existing) {
      return existing;
    }
    const shared = new Observable<T>((subscriber) => source().subscribe({
      next: (value) => subscriber.next(value),
      error: (error) => {
        this.reads.delete(key);
        subscriber.error(error);
      },
      complete: () => subscriber.complete(),
    })).pipe(shareReplay({ bufferSize: 1, refCount: false }));
    this.reads.set(key, shared);
    return shared;
  }

  private forget(key: string) {
    this.reads.delete(key);
  }

  list(search?: string, sortBy = 'createdAt', sortDirection: 'asc' | 'desc' = 'desc', pageNumber = 1, pageSize = 50) {
    const params: Record<string, string> = {
      sortBy,
      sortDirection,
      pageNumber: String(pageNumber),
      pageSize: String(pageSize),
    };
    if (search?.trim()) {
      params['search'] = search.trim();
    }
    return this.http.get<ProjectPage>(`${this.baseUrl}/projects`, { params });
  }

  dashboard(dataset: string, status: string, from: string, to: string, pageNumber: number, pageSize: number) {
    const params: Record<string, string> = {
      dataset,
      pageNumber: String(pageNumber),
      pageSize: String(pageSize),
    };
    if (status && status !== 'all') {
      params['status'] = status;
    }
    if (from) {
      params['from'] = from;
    }
    if (to) {
      params['to'] = to;
    }
    return this.http.get<DashboardPage>(`${this.baseUrl}/dashboard`, { params });
  }

  get(id: number, sortBy = 'createdAt', sortDirection: 'asc' | 'desc' = 'desc') {
    return this.http.get<Project>(`${this.baseUrl}/projects/${id}`, {
      params: { sortBy, sortDirection },
    });
  }

  projectHistory(projectId: number, includePurchaseOrders = false) {
    return this.http.get<ProjectHistoryEntry[]>(`${this.baseUrl}/projects/${projectId}/history`, {
      params: { includePurchaseOrders: String(includePurchaseOrders) },
    });
  }

  projectDocuments(projectId: number) {
    return this.http.get<ProjectDocument[]>(`${this.baseUrl}/projects/${projectId}/documents`);
  }

  uploadProjectDocument(projectId: number, file: File, isOriginal = false, sortOrder?: number) {
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('isOriginal', String(isOriginal));
    if (sortOrder != null) {
      body.append('sortOrder', String(sortOrder));
    }
    return this.http.post<ProjectDocument>(`${this.baseUrl}/projects/${projectId}/documents`, body);
  }

  removeProjectDocument(projectId: number, documentId: number) {
    return this.http.delete<void>(`${this.baseUrl}/projects/${projectId}/documents/${documentId}`);
  }

  quotationDocuments(projectId: number, quotationId: number) {
    return this.http.get<QuotationDocument[]>(`${this.baseUrl}/projects/${projectId}/quotations/${quotationId}/documents`);
  }

  uploadQuotationDocuments(projectId: number, quotationId: number, file: File, isOriginal = false, sortOrder?: number) {
    const body = new FormData();
    body.append('files', file, file.name);
    body.append('isOriginal', String(isOriginal));
    if (sortOrder != null) {
      body.append('sortOrder', String(sortOrder));
    }
    return this.http.post<QuotationDocument[]>(`${this.baseUrl}/projects/${projectId}/quotations/${quotationId}/documents`, body);
  }

  uploadOwnedDocument(kind: 'quotation' | 'purchase-order' | 'project', projectId: number, ownerId: number, file: File, isOriginal: boolean, sortOrder: number): Observable<QuotationDocument | PurchaseOrderDocument | ProjectDocument> {
    if (kind === 'project') {
      return this.uploadProjectDocument(projectId, file, isOriginal, sortOrder);
    }
    if (kind === 'quotation') {
      return this.uploadQuotationDocuments(projectId, ownerId, file, isOriginal, sortOrder).pipe(map((documents) => {
        const document = documents[0];
        if (!document) {
          throw new Error('The file was stored, but its record could not be saved.');
        }
        return document;
      }));
    }
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('isOriginal', String(isOriginal));
    body.append('sortOrder', String(sortOrder));
    return this.http.post<PurchaseOrderDocument>(`${this.baseUrl}/projects/${projectId}/purchase-orders/${ownerId}/documents`, body);
  }

  orderDocuments(
    kind: 'quotation' | 'purchase-order' | 'project',
    projectId: number,
    ownerId: number,
    body: { documents: { documentId: number; sortOrder: number }[]; originalDocumentId?: number | null },
  ) {
    const path = kind === 'project'
      ? `${this.baseUrl}/projects/${projectId}/documents/order`
      : kind === 'quotation'
        ? `${this.baseUrl}/projects/${projectId}/quotations/${ownerId}/documents/order`
        : `${this.baseUrl}/projects/${projectId}/purchase-orders/${ownerId}/documents/order`;
    return this.http.put<QuotationDocument[] | PurchaseOrderDocument[] | ProjectDocument[]>(path, body);
  }

  replaceQuotationDocument(projectId: number, quotationId: number, documentId: number, file: File) {
    const body = new FormData();
    body.append('file', file, file.name);
    return this.http.put<QuotationDocument>(`${this.baseUrl}/projects/${projectId}/quotations/${quotationId}/documents/${documentId}`, body);
  }

  removeQuotationDocument(projectId: number, quotationId: number, documentId: number) {
    return this.http.delete<void>(`${this.baseUrl}/projects/${projectId}/quotations/${quotationId}/documents/${documentId}`);
  }

  create(body: CreateProjectRequest) {
    return this.http.post<Project>(`${this.baseUrl}/projects`, body);
  }

  update(id: number, body: CreateProjectRequest) {
    return this.http.put<Project>(`${this.baseUrl}/projects/${id}`, body);
  }

  deleteProject(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/projects/${id}`);
  }

  searchParts(query: string) {
    return this.http.get<PartSuggestion[]>(`${this.baseUrl}/parts/suggestions`, { params: { q: query } });
  }

  parts(search = '') {
    return this.http.get<PartRecord[]>(`${this.baseUrl}/parts`, { params: search.trim() ? { search } : {} });
  }

  part(id: number) {
    return this.http.get<PartRecord>(`${this.baseUrl}/parts/${id}`);
  }

  createPart(body: PartWrite) {
    return this.http.post<PartRecord>(`${this.baseUrl}/parts`, body);
  }

  updatePart(id: number, body: PartWrite) {
    return this.http.put<PartRecord>(`${this.baseUrl}/parts/${id}`, body);
  }

  deletePart(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/parts/${id}`);
  }

  partAlternates(id: number) {
    return this.http.get<PartAlternate[]>(`${this.baseUrl}/parts/${id}/alternates`);
  }

  addPartAlternate(id: number, body: PartAlternateWrite) {
    return this.http.post<PartAlternate[]>(`${this.baseUrl}/parts/${id}/alternates`, body);
  }

  updatePartAlternate(id: number, linkId: number, body: PartAlternateWrite) {
    return this.http.put<PartAlternate[]>(`${this.baseUrl}/parts/${id}/alternates/${linkId}`, body);
  }

  removePartAlternate(id: number, linkId: number) {
    return this.http.delete<void>(`${this.baseUrl}/parts/${id}/alternates/${linkId}`);
  }

  partQuotations(id: number) {
    return this.http.get<PartQuotationLine[]>(`${this.baseUrl}/parts/${id}/quotations`);
  }

  updateActivity(id: number, body: CreateActivityRequest & { projectId: number }) {
    return this.http.put<Activity>(`${this.baseUrl}/activities/${id}`, body).pipe(
      tap(() => this.forgetProject(body.projectId)),
    );
  }

  updateActivities(
    activities: Array<CreateActivityRequest & { id: number; projectId: number }>,
  ) {
    return this.http.put<{ updated: number }>(`${this.baseUrl}/activities/batch`, { activities });
  }

  deleteActivity(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/activities/${id}`);
  }

  activityGroups(projectId: number) {
    return this.cached(`${projectId}:groups`, () => this.http.get<ActivityGroup[]>(`${this.baseUrl}/projects/${projectId}/activity-groups`));
  }

  createActivityGroup(projectId: number, name: string, description: string) {
    return this.http.post<ActivityGroup>(`${this.baseUrl}/projects/${projectId}/activity-groups`, { name, description }).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  updateActivityGroup(projectId: number, id: number, name: string, description: string, typeId?: number | null, budget?: number | null) {
    return this.http.put<ActivityGroup>(`${this.baseUrl}/projects/${projectId}/activity-groups/${id}`, {
      name,
      description,
      typeId: typeId ?? null,
      budget: budget ?? null,
    }).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  deleteActivityGroup(projectId: number, id: number) {
    return this.http.delete<void>(`${this.baseUrl}/projects/${projectId}/activity-groups/${id}`).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  assignActivityGroup(projectId: number, activityId: number, activityGroupId: number | null) {
    return this.http.put<void>(`${this.baseUrl}/projects/${projectId}/activities/${activityId}/group`, { activityGroupId }).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  assignActivities(projectId: number, activityIds: number[], activityGroupId: number | null) {
    return this.http.put<{ updated: number }>(`${this.baseUrl}/projects/${projectId}/activity-groups/assign`, {
      activityIds,
      activityGroupId,
    }).pipe(tap(() => this.forgetProject(projectId)));
  }

  activityLabels(projectId: number) {
    return this.cached(`${projectId}:labels`, () => this.http.get<ActivityLabel[]>(`${this.baseUrl}/projects/${projectId}/activity-labels`));
  }

  createActivityLabel(projectId: number, name: string, typeId: number, isCategory = true) {
    return this.http.post<ActivityLabel>(`${this.baseUrl}/projects/${projectId}/activity-labels`, { name, typeId, isCategory }).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  updateActivityLabel(projectId: number, id: number, name: string, isCategory?: boolean) {
    return this.http.put<ActivityLabel>(`${this.baseUrl}/projects/${projectId}/activity-labels/${id}`, {
      name,
      isCategory: isCategory ?? null,
    }).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  deleteActivityLabel(projectId: number, id: number) {
    return this.http.delete<void>(`${this.baseUrl}/projects/${projectId}/activity-labels/${id}`).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  setActivityLabels(projectId: number, activityIds: number[], labelIds: number[]) {
    return this.http.put<{ updated: number }>(`${this.baseUrl}/projects/${projectId}/activity-labels/activities`, {
      activityIds,
      labelIds,
    }).pipe(tap(() => this.forgetProject(projectId)));
  }

  setGroupLabels(projectId: number, activityGroupIds: number[], labelIds: number[]) {
    return this.http.put<{ updated: number }>(`${this.baseUrl}/projects/${projectId}/activity-labels/groups`, {
      activityGroupIds,
      labelIds,
    }).pipe(tap(() => this.forgetProject(projectId)));
  }

  removeActivityLabel(projectId: number, activityId: number, labelId: number) {
    return this.http.delete<{ updated: number }>(`${this.baseUrl}/projects/${projectId}/activities/${activityId}/labels/${labelId}`).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  removeActivityLabels(projectId: number, activityId: number) {
    return this.http.delete<{ updated: number }>(`${this.baseUrl}/projects/${projectId}/activities/${activityId}/labels`).pipe(
      tap(() => this.forgetProject(projectId)),
    );
  }

  removeLabelMembers(projectId: number, activityIds: number[], activityGroupIds: number[], labelId: number | null) {
    return this.http.put<{ updated: number }>(`${this.baseUrl}/projects/${projectId}/activity-labels/remove`, {
      activityIds,
      activityGroupIds,
      labelId,
    }).pipe(tap(() => this.forgetProject(projectId)));
  }

  addActivity(projectId: number, body: CreateActivityRequest) {
    return this.http.post<Activity>(`${this.baseUrl}/projects/${projectId}/activities`, body);
  }

  bulkActivities(projectId: number, activities: CreateActivityRequest[]) {
    return this.http.post<{ inserted: number }>(`${this.baseUrl}/projects/${projectId}/activities/bulk`, {
      activities,
    });
  }

  excelMapping(projectId: number, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<ActivityExcelMapping>(`${this.baseUrl}/projects/${projectId}/activities/excel/mapping`, body);
  }

  excelValidate(projectId: number, file: File, mapping: ActivityExcelUpload) {
    return this.http.post<ActivityImportValidation>(
      `${this.baseUrl}/projects/${projectId}/activities/excel/validate`,
      this.excelForm(file, mapping),
    );
  }

  excelUpload(projectId: number, file: File, mapping: ActivityExcelUpload) {
    return this.http.post<{ inserted: number }>(
      `${this.baseUrl}/projects/${projectId}/activities/excel/upload`,
      this.excelForm(file, mapping),
    );
  }

  private excelForm(file: File, mapping: ActivityExcelUpload) {
    const body = new FormData();
    body.append('file', file);
    body.append('dsnNoColumn', mapping.dsnNoColumn);
    body.append('partNoColumn', mapping.partNoColumn);
    body.append('descriptionColumn', mapping.descriptionColumn);
    body.append('typeColumn', mapping.typeColumn ?? '');
    body.append('quantityColumn', mapping.quantityColumn ?? '');
    body.append('budgetColumn', mapping.budgetColumn ?? '');
    body.append('labelColumn', mapping.labelColumn ?? '');
    body.append('unitColumn', mapping.unitColumn ?? '');
    body.append('conditionColumn', mapping.conditionColumn ?? '');
    body.append('serialNoColumn', mapping.serialNoColumn ?? '');
    body.append('tsnColumn', mapping.tsnColumn ?? '');
    body.append('tsoColumn', mapping.tsoColumn ?? '');
    body.append('csnColumn', mapping.csnColumn ?? '');
    body.append('csoColumn', mapping.csoColumn ?? '');
    body.append('defaultDsnNo', mapping.defaultDsnNo ?? '');
    body.append('defaultPartNo', mapping.defaultPartNo ?? '');
    if (mapping.defaultTypeId) {
      body.append('defaultTypeId', String(mapping.defaultTypeId));
    }
    if (mapping.defaultQuantity != null) {
      body.append('defaultQuantity', String(mapping.defaultQuantity));
    }
    if (mapping.defaultBudget != null) {
      body.append('defaultBudget', String(mapping.defaultBudget));
    }
    body.append('defaultUnit', mapping.defaultUnit ?? '');
    body.append('defaultCondition', mapping.defaultCondition ?? '');
    return body;
  }

  activityTypes() {
    return this.cached('activity-types', () => this.http.get<ActivityType[]>(`${this.baseUrl}/lookup/activity-types`));
  }

  suppliers(search?: string) {
    const params: Record<string, string> = {};
    const term = search?.trim() ?? '';
    if (term) {
      params['search'] = term;
      return this.http.get<Supplier[]>(`${this.baseUrl}/suppliers`, { params });
    }
    return this.cached('suppliers', () => this.http.get<Supplier[]>(`${this.baseUrl}/suppliers`));
  }

  createSupplier(name: string, reference?: string) {
    return this.http.post<Supplier>(`${this.baseUrl}/suppliers`, { name, reference: reference ?? null }).pipe(
      tap(() => this.forget('suppliers')),
    );
  }

  supplier(id: number) {
    return this.http.get<SupplierDetail>(`${this.baseUrl}/suppliers/${id}`);
  }

  updateSupplier(id: number, name: string, reference?: string) {
    return this.http.put<SupplierDetail>(`${this.baseUrl}/suppliers/${id}`, { name, reference: reference ?? null }).pipe(
      tap(() => this.forget('suppliers')),
    );
  }

  deleteSupplier(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/suppliers/${id}`).pipe(
      tap(() => this.forget('suppliers')),
    );
  }

  quotations(projectId: number) {
    return this.cached(`${projectId}:quotations`, () => this.http.get<QuotationListItem[]>(`${this.baseUrl}/projects/${projectId}/quotations`));
  }

  allQuotations() {
    return this.http.get<QuotationListItem[]>(`${this.baseUrl}/quotations`);
  }

  currencies() {
    return this.cached('currencies', () => this.http.get<Currency[]>(`${this.baseUrl}/currencies`));
  }

  units() {
    return this.cached('units', () => this.http.get<LookupValue[]>(`${this.baseUrl}/units`));
  }

  conditions() {
    return this.cached('conditions', () => this.http.get<LookupValue[]>(`${this.baseUrl}/conditions`));
  }

  tagTypes() {
    return this.cached('tag-types', () => this.http.get<TagType[]>(`${this.baseUrl}/lookup/tag-types`));
  }

  purchaseOrderStatuses() {
    return this.cached('purchase-order-statuses', () => this.http.get<LookupValue[]>(`${this.baseUrl}/purchase-order-statuses`));
  }

  quotation(id: number) {
    return this.http.get<QuotationDetail>(`${this.baseUrl}/quotations/${id}`);
  }

  quotationVersions(id: number) {
    return this.http.get<QuotationVersionSummary[]>(`${this.baseUrl}/quotations/${id}/versions`);
  }

  quotationLinks(projectId: number) {
    return this.cached(`${projectId}:links`, () => this.http.get<ActivityQuotationLink[]>(`${this.baseUrl}/projects/${projectId}/quotation-links`));
  }

  quotationPriceHistory(partNos: string[], alternatePartNos: string[] = []) {
    const query = new URLSearchParams();
    for (const partNo of partNos) {
      const value = partNo?.trim();
      if (value) {
        query.append('partNo', value);
      }
    }
    for (const partNo of alternatePartNos) {
      const value = partNo?.trim();
      if (value) {
        query.append('alternate', value);
      }
    }
    return this.http.get<PartPriceHistory[]>(`${this.baseUrl}/quotations/prices?${query.toString()}`);
  }

  updateQuotation(id: number, body: {
    supplierId: number;
    supplierReference: string;
    projectIds: number[];
    currencyId?: number | null;
    quotedDate?: string | null;
    validUntil?: string | null;
    remarks?: string | null;
    quotationTypeId?: number | null;
    activityLabelId?: number | null;
    items: QuotationItemInput[];
    charges?: QuotationChargeInput[];
  }) {
    return this.http.put<QuotationDetail>(`${this.baseUrl}/quotations/${id}`, body);
  }

  deleteQuotation(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/quotations/${id}`);
  }

  nextQuotationCode() {
    return this.http.get<{ code: string }>(`${this.baseUrl}/quotations/next-code`);
  }

  createQuotation(body: {
    supplierId: number;
    supplierReference: string;
    projectIds: number[];
    currencyId?: number | null;
    quotedDate?: string | null;
    validUntil?: string | null;
    remarks?: string | null;
    quotationTypeId?: number | null;
    activityLabelId?: number | null;
    sourceQuotationId?: number | null;
    items: QuotationItemInput[];
    charges?: QuotationChargeInput[];
    duplicateHandling?: 'merge' | 'choose' | 'separate';
  }) {
    return this.http.post<QuotationListItem>(`${this.baseUrl}/quotations`, body);
  }

  importQuotation(
    projectId: number,
    body: {
      supplierId: number;
      supplierReference: string;
      currencyId?: number | null;
      quotedDate?: string | null;
      validUntil?: string | null;
      remarks?: string | null;
      quotationTypeId?: number | null;
      activityLabelId?: number | null;
      items: QuotationItemInput[];
      charges?: QuotationChargeInput[];
    },
    file: File | null,
  ) {
    const form = new FormData();
    form.append('supplierId', String(body.supplierId));
    form.append('supplierReference', body.supplierReference ?? '');
    if (body.currencyId != null) {
      form.append('currencyId', String(body.currencyId));
    }
    form.append('quotedDate', body.quotedDate ?? '');
    form.append('validUntil', body.validUntil ?? '');
    form.append('remarks', body.remarks ?? '');
    if (body.quotationTypeId != null) {
      form.append('quotationTypeId', String(body.quotationTypeId));
    }
    if (body.activityLabelId != null) {
      form.append('activityLabelId', String(body.activityLabelId));
    }
    form.append('items', JSON.stringify(body.items));
    form.append('charges', JSON.stringify(body.charges ?? []));
    if (file) {
      form.append('file', file, file.name);
    }
    return this.http.post<QuotationListItem>(`${this.baseUrl}/projects/${projectId}/quotations/import`, form);
  }

  saveQuotation(
    projectId: number,
    quotationId: number,
    body: {
      supplierId: number;
      supplierReference: string;
      currencyId?: number | null;
      quotedDate?: string | null;
      validUntil?: string | null;
      remarks?: string | null;
      quotationTypeId?: number | null;
      activityLabelId?: number | null;
      items: QuotationItemInput[];
      charges?: QuotationChargeInput[];
    },
    file: File,
    documentId?: number | null,
  ) {
    const form = new FormData();
    form.append('supplierId', String(body.supplierId));
    form.append('supplierReference', body.supplierReference ?? '');
    if (body.currencyId != null) {
      form.append('currencyId', String(body.currencyId));
    }
    form.append('quotedDate', body.quotedDate ?? '');
    form.append('validUntil', body.validUntil ?? '');
    form.append('remarks', body.remarks ?? '');
    if (body.quotationTypeId != null) {
      form.append('quotationTypeId', String(body.quotationTypeId));
    }
    if (body.activityLabelId != null) {
      form.append('activityLabelId', String(body.activityLabelId));
    }
    form.append('items', JSON.stringify(body.items));
    form.append('charges', JSON.stringify(body.charges ?? []));
    if (documentId) {
      form.append('documentId', String(documentId));
    }
    form.append('file', file, file.name);
    return this.http.post<QuotationDetail>(`${this.baseUrl}/projects/${projectId}/quotations/${quotationId}/save`, form);
  }

  quotationExcelMapping(projectId: number | null | undefined, file: File) {
    const body = new FormData();
    body.append('file', file);
    const url = projectId
      ? `${this.baseUrl}/projects/${projectId}/quotations/excel/mapping`
      : `${this.baseUrl}/quotations/excel/mapping`;
    return this.http.post<QuotationExcelMapping>(url, body);
  }

  quotationExcelValidate(
    projectId: number | null | undefined,
    file: File,
    mapping: {
      dsnNoColumn: string;
      partNoColumn: string;
      descriptionColumn: string;
      conditionColumn?: string;
      activityTypeColumn?: string;
      unitColumn?: string;
      leadTimeColumn?: string;
      minimumQtyColumn?: string;
      serialNoColumn?: string;
      tsnColumn?: string;
      tsoColumn?: string;
      csnColumn?: string;
      csoColumn?: string;
      remarksColumn?: string;
      arcColumn?: string;
      locationColumn?: string;
      labelColumn?: string;
      categoryColumn?: string;
      defaultCategory?: string;
      tagsColumn?: string;
      additionalInfoColumn?: string;
      quotedDateColumn?: string;
      validUntilColumn?: string;
      unitPriceColumn: string;
      quantityColumn: string;
      totalPriceColumn: string;
      defaultDsnNo: string;
      defaultPartNo: string;
      defaultLabel?: string;
      defaultDescription: string;
      defaultCondition?: string;
      defaultActivityType?: string;
      defaultUnit?: string;
      defaultLeadTime?: string;
      defaultMinimumQty?: string;
      defaultQuotedDate?: string;
      defaultValidUntil?: string;
      defaultUnitPrice: string;
      defaultQuantity: string;
      defaultTotalPrice: string;
      currencyColumn?: string;
      currencyId?: number | null;
      duplicateHandling?: string;
    },
  ) {
    const body = new FormData();
    body.append('file', file);
    body.append('dsnNoColumn', mapping.dsnNoColumn ?? '');
    body.append('partNoColumn', mapping.partNoColumn ?? '');
    body.append('descriptionColumn', mapping.descriptionColumn ?? '');
    body.append('conditionColumn', mapping.conditionColumn ?? '');
    body.append('activityTypeColumn', mapping.activityTypeColumn ?? '');
    body.append('unitColumn', mapping.unitColumn ?? '');
    body.append('leadTimeColumn', mapping.leadTimeColumn ?? '');
    body.append('minimumQtyColumn', mapping.minimumQtyColumn ?? '');
    body.append('serialNoColumn', mapping.serialNoColumn ?? '');
    body.append('tsnColumn', mapping.tsnColumn ?? '');
    body.append('tsoColumn', mapping.tsoColumn ?? '');
    body.append('csnColumn', mapping.csnColumn ?? '');
    body.append('csoColumn', mapping.csoColumn ?? '');
    body.append('remarksColumn', mapping.remarksColumn ?? '');
    body.append('arcColumn', mapping.arcColumn ?? '');
    body.append('locationColumn', mapping.locationColumn ?? '');
    body.append('labelColumn', mapping.labelColumn ?? '');
    body.append('defaultLabel', mapping.defaultLabel ?? '');
    body.append('categoryColumn', mapping.categoryColumn ?? '');
    body.append('defaultCategory', mapping.defaultCategory ?? '');
    body.append('tagsColumn', mapping.tagsColumn ?? '');
    body.append('additionalInfoColumn', mapping.additionalInfoColumn ?? '');
    body.append('quotedDateColumn', mapping.quotedDateColumn ?? '');
    body.append('validUntilColumn', mapping.validUntilColumn ?? '');
    body.append('unitPriceColumn', mapping.unitPriceColumn ?? '');
    body.append('quantityColumn', mapping.quantityColumn ?? '');
    body.append('totalPriceColumn', mapping.totalPriceColumn ?? '');
    body.append('currencyColumn', mapping.currencyColumn ?? '');
    body.append('defaultDsnNo', mapping.defaultDsnNo ?? '');
    body.append('defaultPartNo', mapping.defaultPartNo ?? '');
    body.append('defaultDescription', mapping.defaultDescription ?? '');
    body.append('defaultCondition', mapping.defaultCondition ?? '');
    body.append('defaultActivityType', mapping.defaultActivityType ?? '');
    body.append('defaultUnit', mapping.defaultUnit ?? '');
    body.append('defaultLeadTime', mapping.defaultLeadTime ?? '');
    body.append('defaultMinimumQty', mapping.defaultMinimumQty ?? '');
    body.append('defaultQuotedDate', mapping.defaultQuotedDate ?? '');
    body.append('defaultValidUntil', mapping.defaultValidUntil ?? '');
    body.append('defaultUnitPrice', mapping.defaultUnitPrice ?? '');
    body.append('defaultQuantity', mapping.defaultQuantity ?? '');
    body.append('defaultTotalPrice', mapping.defaultTotalPrice ?? '');
    if (mapping.currencyId) {
      body.append('currencyId', String(mapping.currencyId));
    }
    body.append('duplicateHandling', mapping.duplicateHandling ?? 'choose');
    const url = projectId
      ? `${this.baseUrl}/projects/${projectId}/quotations/excel/validate`
      : `${this.baseUrl}/quotations/excel/validate`;
    return this.http.post<QuotationImportValidation>(url, body);
  }

  purchaseOrders(projectId: number) {
    return this.cached(`${projectId}:orders`, () => this.http.get<PurchaseOrderListItem[]>(`${this.baseUrl}/projects/${projectId}/purchase-orders`));
  }

  purchaseOrderLines(projectId: number) {
    return this.cached(`${projectId}:po-lines`, () => this.http.get<PurchaseOrderTraceLine[]>(`${this.baseUrl}/projects/${projectId}/purchase-orders/lines`));
  }

  purchaseOrder(id: number) {
    return this.http.get<PurchaseOrderDetail>(`${this.baseUrl}/purchase-orders/${id}`);
  }

  nextPurchaseOrderCode() {
    return this.http.get<{ code: string }>(`${this.baseUrl}/purchase-orders/next-code`);
  }

  purchaseOrderDocuments(projectId: number, purchaseOrderId: number) {
    return this.http.get<PurchaseOrderDocument[]>(`${this.baseUrl}/projects/${projectId}/purchase-orders/${purchaseOrderId}/documents`);
  }

  removePurchaseOrderDocument(projectId: number, purchaseOrderId: number, documentId: number) {
    return this.http.delete<void>(`${this.baseUrl}/projects/${projectId}/purchase-orders/${purchaseOrderId}/documents/${documentId}`);
  }

  createPurchaseOrder(body: PurchaseOrderWrite) {
    return this.http.post<PurchaseOrderDetail>(`${this.baseUrl}/purchase-orders`, body);
  }

  updatePurchaseOrder(id: number, body: PurchaseOrderWrite) {
    return this.http.put<PurchaseOrderDetail>(`${this.baseUrl}/purchase-orders/${id}`, body);
  }

  deletePurchaseOrder(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/purchase-orders/${id}`);
  }

  importPurchaseOrder(projectId: number, body: PurchaseOrderWrite, file?: File | null) {
    return this.http.post<PurchaseOrderDetail>(
      `${this.baseUrl}/projects/${projectId}/purchase-orders/import`,
      purchaseOrderForm(body, file),
    );
  }

  savePurchaseOrder(projectId: number, purchaseOrderId: number, body: PurchaseOrderWrite, file: File) {
    return this.http.post<PurchaseOrderDetail>(
      `${this.baseUrl}/projects/${projectId}/purchase-orders/${purchaseOrderId}/save`,
      purchaseOrderForm(body, file),
    );
  }

  purchaseOrderExcelValidate(projectId: number, file: File, mapping: PurchaseOrderExcelMappingInput) {
    const body = new FormData();
    body.append('file', file);
    body.append('dsnNoColumn', mapping.dsnNoColumn ?? '');
    body.append('partNoColumn', mapping.partNoColumn ?? '');
    body.append('descriptionColumn', mapping.descriptionColumn ?? '');
    body.append('conditionColumn', mapping.conditionColumn ?? '');
    body.append('unitColumn', mapping.unitColumn ?? '');
    body.append('leadTimeColumn', mapping.leadTimeColumn ?? '');
    body.append('currencyColumn', mapping.currencyColumn ?? '');
    body.append('quantityColumn', mapping.quantityColumn ?? '');
    body.append('unitPriceColumn', mapping.unitPriceColumn ?? '');
    body.append('totalPriceColumn', mapping.totalPriceColumn ?? '');
    body.append('defaultDsnNo', mapping.defaultDsnNo ?? '');
    body.append('defaultPartNo', mapping.defaultPartNo ?? '');
    body.append('defaultDescription', mapping.defaultDescription ?? '');
    body.append('defaultCondition', mapping.defaultCondition ?? '');
    body.append('defaultUnit', mapping.defaultUnit ?? '');
    body.append('defaultLeadTime', mapping.defaultLeadTime ?? '');
    body.append('defaultMinimumQty', '');
    body.append('defaultQuotedDate', '');
    body.append('defaultValidUntil', '');
    body.append('defaultUnitPrice', mapping.defaultUnitPrice ?? '');
    body.append('defaultQuantity', mapping.defaultQuantity ?? '');
    body.append('defaultTotalPrice', mapping.defaultTotalPrice ?? '');
    return this.http.post<PurchaseOrderExcelValidation>(
      `${this.baseUrl}/projects/${projectId}/purchase-orders/excel/validate`,
      body,
    );
  }
}

function purchaseOrderForm(body: PurchaseOrderWrite, file?: File | null): FormData {
  const form = new FormData();
  form.append('code', body.code ?? '');
  form.append('supplierId', String(body.supplierId));
  form.append('poDate', body.poDate ?? '');
  form.append('shipToAddress', body.shipToAddress ?? '');
  form.append('status', body.status ?? '');
  if (body.currencyId != null) {
    form.append('currencyId', String(body.currencyId));
  }
  form.append('items', JSON.stringify(body.items));
  form.append('charges', JSON.stringify(body.charges ?? []));
  if (file) {
    form.append('file', file, file.name);
  }
  return form;
}
