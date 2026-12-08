import { Component, inject, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MaterialModule } from '../../app/material-module';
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
export class QuotationItemDetailsDialog implements OnInit {
  private dialogRef = inject(MatDialogRef<QuotationItemDetailsDialog, QuotationItemDetails | false>);
  private api = inject(ProjectApiService);
  data = inject<QuotationItemDetails>(MAT_DIALOG_DATA);
  @ViewChild(TagChipsComponent) private tagField?: TagChipsComponent;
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
  additionalInfo = this.data.additionalInfo ?? '';
  readonly readOnly = !!this.data.readOnly;
  error = '';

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
      tags: serializeTags(this.tagField?.commit() ?? this.tagChips),
      additionalInfo: this.additionalInfo.trim(),
      ...(this.showLineTerms && this.currencyId !== this.initialCurrencyId ? { currencyId: this.currencyId } : {}),
    });
  }
}
