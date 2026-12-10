import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { Component, ElementRef, EventEmitter, Input, OnDestroy, Output, TemplateRef, ViewChild, ViewContainerRef, inject } from '@angular/core';
import { normalizeTagList } from '../quotation-tags';

@Component({
  selector: 'app-tag-chips',
  standalone: true,
  template: `
    <div class="tag-box" [class.inline]="appearance === 'inline'" [class.disabled]="disabled" #origin>
      @for (tag of tags; track tag; let index = $index) {
        <span class="chip">
          <span>{{ tag }}</span>
          @if (!disabled) {
            <button type="button" aria-label="Remove {{ tag }}" (click)="remove(index)">×</button>
          }
        </span>
      }
      @if (!disabled) {
        <input
          #input
          [value]="draft"
          aria-label="Add tag"
          role="combobox"
          autocomplete="off"
          placeholder="Add a tag"
          [attr.aria-expanded]="open"
          [attr.aria-controls]="menuId"
          (input)="onInput($any($event.target).value)"
          (focus)="onFocus()"
          (blur)="onBlur()"
          (keydown)="onKey($event)"
        />
      }
    </div>
    <ng-template #menu>
      <div class="tag-menu" role="listbox" [id]="menuId">
        @for (option of matches; track option; let index = $index) {
          <button
            type="button"
            role="option"
            [class.active]="index === activeIndex"
            (mouseenter)="activeIndex = index"
            (mousedown)="$event.preventDefault()"
            (click)="choose(option)"
          >{{ option }}</button>
        }
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .tag-box {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      box-sizing: border-box;
      min-height: 36px;
      padding: 4px 8px;
      border: 1px solid #dadce0;
      border-radius: 8px;
      background: #fff;
    }
    .tag-box:hover { border-color: var(--field-border-hover); }
    .tag-box:focus-within {
      border-color: var(--field-focus);
      box-shadow: var(--field-focus-ring);
    }
    .tag-box.disabled { background: #f8f9fa; }
    .tag-box.inline {
      min-height: 0;
      padding: 0;
      border: 0;
      background: transparent;
      box-shadow: none;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      max-width: 100%;
      gap: 4px;
      min-height: 24px;
      padding: 0 8px;
      border-radius: 12px;
      background: #e8f0fe;
      color: #174ea6;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
    .chip button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: #174ea6;
      font: inherit;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }
    .chip button:hover { background: #d2e3fc; }
    input {
      flex: 1 1 120px;
      min-width: 80px;
      height: 26px;
      margin: 0;
      padding: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: #202124;
      font: inherit;
      font-size: 14px;
    }
    .tag-menu {
      max-height: 240px;
      overflow: auto;
      padding: 4px 0;
      border: 1px solid #dadce0;
      border-radius: 8px;
      background: #fff;
      box-shadow: 0 4px 16px rgba(32, 33, 36, 0.16);
    }
    .tag-menu button {
      display: block;
      width: 100%;
      padding: 8px 12px;
      border: 0;
      background: transparent;
      color: #202124;
      font: inherit;
      font-size: 13px;
      text-align: left;
      cursor: pointer;
    }
    .tag-menu button.active,
    .tag-menu button:hover { background: #e8f0fe; }
  `,
})
export class TagChipsComponent implements OnDestroy {
  @Input() tags: string[] = [];
  @Input() options: string[] = [];
  @Input() disabled = false;
  @Input() appearance: 'field' | 'inline' = 'field';
  @Output() tagsChange = new EventEmitter<string[]>();

  @ViewChild('origin') private origin?: ElementRef<HTMLElement>;
  @ViewChild('input') private input?: ElementRef<HTMLInputElement>;
  @ViewChild('menu') private menu?: TemplateRef<unknown>;

  draft = '';
  matches: string[] = [];
  activeIndex = 0;
  open = false;
  readonly menuId = `tags-${Math.random().toString(36).slice(2, 9)}`;

  private overlay = inject(Overlay);
  private viewContainerRef = inject(ViewContainerRef);
  private overlayRef: OverlayRef | null = null;
  private outsideListener: ((event: Event) => void) | null = null;
  private focused = false;
  private placeFrame = 0;

  ngOnDestroy() {
    cancelAnimationFrame(this.placeFrame);
    this.close();
  }

  commit(): string[] {
    if (this.draft.trim()) {
      this.add(this.draft);
    }
    return this.tags;
  }

  remove(index: number) {
    this.emit(this.tags.filter((_, item) => item !== index));
  }

  choose(option: string) {
    this.add(option);
    this.input?.nativeElement.focus();
  }

  onFocus() {
    this.focused = true;
    this.show();
  }

  onInput(value: string) {
    this.draft = value;
    this.focused = true;
    this.show();
  }

  onBlur() {
    this.focused = false;
    this.close();
  }

  onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.open) {
        this.show();
        return;
      }
      this.move(1);
      return;
    }
    if (event.key === 'ArrowUp' && this.open) {
      event.preventDefault();
      this.move(-1);
      return;
    }
    if (event.key === 'Escape' && this.open) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'Backspace' && !this.draft && this.tags.length) {
      event.preventDefault();
      this.remove(this.tags.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (this.draft.trim()) {
        this.add(this.draft);
        return;
      }
      if (this.open && this.matches.length) {
        this.add(this.matches[this.activeIndex] ?? this.matches[0]);
      }
    }
  }

  private add(value: string) {
    this.emit([...this.tags, value]);
    this.draft = '';
    if (this.input) {
      this.input.nativeElement.value = '';
    }
    this.show();
  }

  private emit(values: string[]) {
    const next = normalizeTagList(values);
    this.tags = next;
    this.tagsChange.emit(next);
  }

  private show() {
    this.matches = this.available(this.draft.trim());
    if (!this.focused || this.disabled || !this.matches.length) {
      this.close();
      return;
    }
    this.activeIndex = Math.min(this.activeIndex, this.matches.length - 1);
    if (this.activeIndex < 0) {
      this.activeIndex = 0;
    }
    if (!this.overlayRef) {
      this.openPanel();
    }
    this.open = true;
    this.schedulePlace();
  }

  private available(query: string): string[] {
    const selected = new Set(this.tags.map((tag) => tag.toLocaleLowerCase()));
    return this.options
      .map((option) => option.trim())
      .filter((option, index, all) => {
        if (!option || selected.has(option.toLocaleLowerCase())) {
          return false;
        }
        const first = all.findIndex((item) => item.toLocaleLowerCase() === option.toLocaleLowerCase());
        return first === index && (!query || option.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      });
  }

  private move(step: number) {
    if (!this.matches.length) {
      return;
    }
    this.activeIndex = (this.activeIndex + step + this.matches.length) % this.matches.length;
  }

  private anchor(): HTMLInputElement | null {
    return this.input?.nativeElement ?? null;
  }

  private schedulePlace() {
    cancelAnimationFrame(this.placeFrame);
    this.placeFrame = requestAnimationFrame(() => this.placePanel());
  }

  private placePanel() {
    const anchor = this.anchor();
    if (!anchor || !this.overlayRef) {
      return;
    }
    const width = Math.max(Math.round(anchor.getBoundingClientRect().width), 1);
    this.overlayRef.updateSize({ width });
    this.overlayRef.updatePosition();
  }

  private openPanel() {
    const anchor = this.anchor();
    if (!anchor || !this.menu || this.overlayRef) {
      return;
    }
    const width = Math.max(Math.round(anchor.getBoundingClientRect().width), 1);
    const positionStrategy = this.overlay.position()
      .flexibleConnectedTo(anchor)
      .withFlexibleDimensions(false)
      .withPush(false)
      .withViewportMargin(8)
      .withPositions([
        { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
        { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
      ]);
    this.overlayRef = this.overlay.create({
      positionStrategy,
      scrollStrategy: this.overlay.scrollStrategies.reposition(),
      hasBackdrop: false,
      width,
    });
    this.overlayRef.attach(new TemplatePortal(this.menu, this.viewContainerRef));
    const onPointer = (event: Event) => {
      const target = event.target as Node | null;
      const host = this.origin?.nativeElement;
      const pane = this.overlayRef?.overlayElement;
      if (target && (host?.contains(target) || pane?.contains(target))) {
        return;
      }
      this.focused = false;
      this.close();
    };
    this.outsideListener = onPointer;
    setTimeout(() => {
      if (this.overlayRef && this.outsideListener === onPointer) {
        document.addEventListener('mousedown', onPointer);
      }
    });
  }

  private close() {
    if (this.outsideListener) {
      document.removeEventListener('mousedown', this.outsideListener);
      this.outsideListener = null;
    }
    this.overlayRef?.dispose();
    this.overlayRef = null;
    this.open = false;
  }
}
