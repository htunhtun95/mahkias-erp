import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-quotation-version',
  standalone: true,
  template: `
    <span class="version-mark">
      <span class="version-badge">v{{ version }}</span>
      @if (showState) {
        <span class="version-state" [class.latest]="latest" [class.older]="!latest">{{ latest ? 'Latest' : 'Superseded' }}</span>
      }
    </span>
  `,
  styles: `
    .version-mark {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 8px;
      vertical-align: middle;
    }

    .version-badge,
    .version-state {
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 6px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.02em;
      line-height: 18px;
      white-space: nowrap;
    }

    .version-badge {
      background: #e8f0fe;
      color: #1967d2;
    }

    .version-state.latest {
      background: #e6f4ea;
      color: #137333;
    }

    .version-state.older {
      background: #f1f3f4;
      color: #5f6368;
    }
  `,
})
export class QuotationVersionComponent {
  @Input() versionNumber: number | null | undefined = 1;
  @Input() isLatest: boolean | null | undefined = true;
  @Input() showState = true;

  get version(): number {
    return this.versionNumber && this.versionNumber > 0 ? this.versionNumber : 1;
  }

  get latest(): boolean {
    return this.isLatest !== false;
  }
}
