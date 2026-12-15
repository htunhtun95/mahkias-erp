import { AfterViewInit, Component, ElementRef, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MaterialModule } from '../../app/material-module';
import { closeOnEscape } from '../../core/close-on-escape';
import { ProjectApiService } from '../../core/services/project-api.service';
import { MarkdownViewComponent } from '../markdown-view/markdown-view';
import { parseTags, serializeTags } from '../quotation-tags';
import { TagChipsComponent } from '../tag-chips/tag-chips';

export interface QuotationCurrencyOption {
  id: number;
  code: string;
}

export interface QuotationItemDetails {
  dsnNo: string;
  partNo: string;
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
  currencyId?: number | null;
  currencies?: QuotationCurrencyOption[];
  readOnly?: boolean;
}

@Component({
  selector: 'app-quotation-item-details-dialog',
  standalone: true,
  imports: [FormsModule, MaterialModule, MarkdownViewComponent, TagChipsComponent],
  templateUrl: './quotation-item-details-dialog.html',
  styleUrl: './quotation-item-details-dialog.css',
})
export class QuotationItemDetailsDialog implements OnInit, AfterViewInit, OnDestroy {
  private dialogRef = inject(MatDialogRef<QuotationItemDetailsDialog, QuotationItemDetails | false>);
  private api = inject(ProjectApiService);
  data = inject<QuotationItemDetails>(MAT_DIALOG_DATA);
  @ViewChild(TagChipsComponent) private tagField?: TagChipsComponent;
  @ViewChild('remarksBox') private remarksBox?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('additionalBox') private additionalBox?: ElementRef<HTMLTextAreaElement>;
  private textFrame = 0;
  private readonly textMinHeight = 88;
  tagOptions: string[] = [];
  tagChips = parseTags(this.data.tags);

  minimumQty = this.data.minimumQty ?? '';
  currencyId = this.data.currencyId ?? null;
  private readonly initialCurrencyId = this.currencyId;
  serialNo = this.data.serialNo ?? '';
  tsn = this.data.tsn ?? '';
  tso = this.data.tso ?? '';
  csn = this.data.csn ?? '';
  cso = this.data.cso ?? '';
  remarks = this.data.remarks ?? '';
  arc = this.data.arc ?? '';
  location = this.data.location ?? '';
  additionalInfo = this.data.additionalInfo ?? '';
  readonly readOnly = !!this.data.readOnly;
  error = '';

  constructor() {
    closeOnEscape(this.dialogRef, () => this.cancel());
  }

  ngAfterViewInit() {
    this.resizeTextAreas();
    this.textFrame = requestAnimationFrame(() => this.resizeTextAreas());
  }

  ngOnDestroy() {
    cancelAnimationFrame(this.textFrame);
  }

  ngOnInit() {
    this.api.tagTypes().subscribe({
      next: (types) => {
        this.tagOptions = (types ?? []).map((type) => type.name?.trim() ?? '').filter((name) => !!name);
      },
      error: () => {
        this.tagOptions = [];
      },
    });
  }

  get showLineTerms(): boolean {
    return this.data.currencies != null;
  }

  get heading(): string {
    const dsn = this.data.dsnNo.trim();
    const part = this.data.partNo.trim();
    if (dsn && part) {
      return `DSN ${dsn} · ${part}`;
    }
    return dsn ? `DSN ${dsn}` : part || 'Quotation item';
  }

  resizeTextAreas() {
    this.resizeTextArea(this.remarksBox?.nativeElement);
    this.resizeTextArea(this.additionalBox?.nativeElement);
  }

  private resizeTextArea(field?: HTMLTextAreaElement) {
    if (!field) {
      return;
    }
    field.style.height = 'auto';
    field.style.overflowY = 'hidden';
    const needed = Math.max(field.scrollHeight, this.textMinHeight);
    field.style.height = `${needed}px`;
    if (field.scrollHeight > field.clientHeight) {
      field.style.height = `${field.scrollHeight}px`;
    }
  }

  cancel() {
    this.dialogRef.close(false);
  }

  confirm() {
    const minimumQty = this.minimumQty.trim();
    if (minimumQty) {
      const parsed = Number(minimumQty);
      if (!Number.isInteger(parsed) || parsed < 1) {
        this.error = 'MOQ must be a whole number, or left blank.';
        return;
      }
    }
    this.dialogRef.close({
      dsnNo: this.data.dsnNo,
      partNo: this.data.partNo,
      minimumQty,
      serialNo: this.serialNo.trim(),
      tsn: this.tsn.trim(),
      tso: this.tso.trim(),
      csn: this.csn.trim(),
      cso: this.cso.trim(),
      remarks: this.remarks.trim(),
      arc: this.arc.trim(),
      location: this.location.trim(),
      tags: serializeTags(this.tagField?.commit() ?? this.tagChips),
      additionalInfo: this.additionalInfo.trim(),
      ...(this.showLineTerms && this.currencyId !== this.initialCurrencyId ? { currencyId: this.currencyId } : {}),
    });
  }
}
