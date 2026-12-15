import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MaterialModule } from '../../app/material-module';
import { closeOnEscape } from '../../core/close-on-escape';
import { ProjectApiService, QuotationCharge, QuotationDetail, QuotationLine, QuotationVersionSummary } from '../../core/services/project-api.service';
import { formatMoney } from '../money-format';
import { leadTimeLabel } from '../lead-time';
import { quotationQuantity, quotationValidity } from '../quotation-terms';
import { MarkdownViewComponent } from '../markdown-view/markdown-view';
import { formatTags } from '../quotation-tags';
import { usageDetails } from '../usage-fields';
import { QuotationVersionComponent } from '../quotation-version/quotation-version';

export interface QuotationVersionHistoryData {
  quotationId: number;
}

@Component({
  selector: 'app-quotation-version-history-dialog',
  standalone: true,
  imports: [FormsModule, MaterialModule, MarkdownViewComponent, QuotationVersionComponent],
  templateUrl: './quotation-version-history-dialog.html',
  styleUrls: ['../project/tabs/project-quotations-tab/quotation-detail-dialog.css', './quotation-version-history-dialog.css'],
})
export class QuotationVersionHistoryDialog implements OnInit {
  readonly leadTimeLabel = leadTimeLabel;
  readonly usageDetails = usageDetails;
  readonly formatTags = formatTags;
  private api = inject(ProjectApiService);
  private dialogRef = inject(MatDialogRef<QuotationVersionHistoryDialog>);
  data = inject<QuotationVersionHistoryData>(MAT_DIALOG_DATA);

  loading = true;
  switching = false;
  error = '';
  versions: QuotationVersionSummary[] = [];
  selectedId: number | null = null;
  detail: QuotationDetail | null = null;
  private request = 0;

  ngOnInit() {
    closeOnEscape(this.dialogRef, () => this.close());
    this.api.quotationVersions(this.data.quotationId).subscribe({
      next: (versions) => {
        this.versions = [...(versions ?? [])].sort((left, right) => left.versionNumber - right.versionNumber || left.id - right.id);
        const current = this.versions.find((version) => version.id === this.data.quotationId)
          ?? this.versions.find((version) => version.isLatest !== false)
          ?? this.versions[this.versions.length - 1];
        if (!current) {
          this.loading = false;
          this.error = 'Version history could not be loaded.';
          return;
        }
        this.selectedId = current.id;
        this.loadDetail(current.id, true);
      },
      error: () => {
        this.loading = false;
        this.error = 'Version history could not be loaded.';
      },
    });
  }

  get quotation(): QuotationDetail | null {
    return this.detail;
  }

  get lines(): QuotationLine[] {
    return this.detail?.items ?? [];
  }

  get charges(): QuotationCharge[] {
    return this.detail?.charges ?? [];
  }

  get chargesTotal(): number {
    return roundMoney(this.charges.reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0));
  }

  get subtotal(): number {
    const base = this.lines.reduce((sum, line) => sum + (Number(line.baseTotalPrice) || 0), 0);
    const rate = Number(this.quotation?.exchangeRate) || 1;
    return roundMoney(base / rate);
  }

  get grandTotal(): number {
    return roundMoney(this.subtotal + this.chargesTotal);
  }

  get validityLabel(): string {
    return quotationValidity(this.quotation?.validUntil)?.label ?? '';
  }

  get validityExpired(): boolean {
    return quotationValidity(this.quotation?.validUntil)?.expired ?? false;
  }

  get latestVersion(): QuotationVersionSummary | null {
    return this.versions.find((version) => version.isLatest !== false) ?? null;
  }

  versionLabel(version: QuotationVersionSummary): string {
    const state = version.isLatest === false ? 'Superseded' : 'Latest';
    return `v${version.versionNumber} · ${version.code} · ${state}`;
  }

  selectVersion(id: number | string | null) {
    const next = Number(id);
    if (!Number.isFinite(next) || next === this.selectedId) {
      return;
    }
    this.selectedId = next;
    this.loadDetail(next, false);
  }

  money(value?: number | null, symbol?: string | null, code?: string | null): string {
    return formatMoney(value, symbol, code);
  }

  summaryMoney(value?: number | null): string {
    return formatMoney(value, this.quotation?.currencySymbol, this.quotation?.currencyCode);
  }

  when(value?: string | null): string {
    if (!value) {
      return '—';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  quantity(line: QuotationLine) {
    return quotationQuantity(line.quantity, line.minimumQty);
  }

  close() {
    if (this.loading || this.switching) {
      return;
    }
    this.dialogRef.close();
  }

  private loadDetail(id: number, initial: boolean) {
    const request = ++this.request;
    this.error = '';
    if (initial) {
      this.loading = true;
    } else {
      this.switching = true;
    }
    this.api.quotation(id).subscribe({
      next: (detail) => {
        if (request !== this.request) {
          return;
        }
        this.detail = detail;
        this.loading = false;
        this.switching = false;
      },
      error: () => {
        if (request !== this.request) {
          return;
        }
        this.loading = false;
        this.switching = false;
        this.error = 'This version could not be loaded.';
      },
    });
  }
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
