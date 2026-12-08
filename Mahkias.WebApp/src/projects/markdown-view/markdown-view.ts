import { Component, Input, inject, signal } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import DOMPurify from 'dompurify';
import { Marked } from 'marked';

const markdown = new Marked({ async: false, gfm: true, breaks: true });
markdown.use({
  tokenizer: {
    html() {
      return undefined;
    },
  },
});

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('rel', 'noopener noreferrer');
    node.setAttribute('target', '_blank');
  }
});

const sanitizeConfig = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'b', 'i', 'ul', 'ol', 'li', 'code', 'pre', 'a', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'del', 's'],
  ALLOWED_ATTR: ['href', 'title', 'rel', 'target'],
  ALLOW_DATA_ATTR: false,
};

@Component({
  selector: 'app-markdown',
  standalone: true,
  template: `<div class="markdown" [innerHTML]="html"></div>`,
  styles: `
    :host { display: block; min-width: 0; color: #202124; font-size: 13px; font-weight: 400; line-height: 1.4; }
    .markdown :is(p, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6) { margin: 0 0 6px; }
    .markdown :is(p, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6):last-child { margin-bottom: 0; }
    .markdown :is(h1, h2, h3, h4, h5, h6) { font-size: 13px; font-weight: 600; line-height: 1.35; }
    .markdown :is(ul, ol) { padding-left: 1.2em; }
    .markdown a { color: #1a73e8; }
    .markdown code { padding: 0 3px; border-radius: 4px; background: #f1f3f4; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.92em; }
    .markdown pre { overflow-x: auto; padding: 8px; border-radius: 6px; background: #f1f3f4; }
    .markdown pre code { padding: 0; background: transparent; }
  `,
})
export class MarkdownViewComponent {
  private sanitizer = inject(DomSanitizer);
  private source = signal('');
  html: SafeHtml = '';

  @Input() set text(value: string | null | undefined) {
    const next = value ?? '';
    if (next === this.source()) {
      return;
    }
    this.source.set(next);
    this.html = this.render(next);
  }

  private render(value: string): SafeHtml {
    const source = value.trim();
    if (!source) {
      return '';
    }
    const parsed = markdown.parse(source, { async: false });
    const clean = DOMPurify.sanitize(parsed, sanitizeConfig);
    return this.sanitizer.bypassSecurityTrustHtml(clean);
  }
}
