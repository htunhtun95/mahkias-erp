import { MatDialogRef } from '@angular/material/dialog';

interface DialogPaneSource {
  id: string;
  _ref?: { overlayRef?: { overlayElement?: HTMLElement } };
}

interface EscapeCloser {
  close: () => void;
  pane: () => HTMLElement | null;
}

const closers: EscapeCloser[] = [];
let listening = false;

function dialogPane(dialogRef: MatDialogRef<unknown>): HTMLElement | null {
  const source = dialogRef as unknown as DialogPaneSource;
  return source._ref?.overlayRef?.overlayElement ?? (source.id ? document.getElementById(source.id) : null);
}

function installEscapeListener(): void {
  if (listening || typeof document === 'undefined') {
    return;
  }
  listening = true;
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.repeat) {
      return;
    }
    const closer = closers[closers.length - 1];
    if (!closer) {
      return;
    }
    const panes = document.querySelectorAll('.cdk-overlay-pane').length;
    setTimeout(() => {
      const open = [...document.querySelectorAll('.cdk-overlay-pane')];
      if (open.length < panes) {
        return;
      }
      const top = open[open.length - 1];
      const pane = closer.pane();
      if (!top || !pane || top !== pane) {
        return;
      }
      closer.close();
    });
  }, true);
}

/** Closes the top dialog on Escape. A nested overlay, such as a date picker or menu, keeps the dialog open. */
export function closeOnEscape<T>(dialogRef: MatDialogRef<T>, close: () => void): void {
  installEscapeListener();
  const entry: EscapeCloser = { close, pane: () => dialogPane(dialogRef) };
  closers.push(entry);
  dialogRef.afterClosed().subscribe(() => {
    const index = closers.lastIndexOf(entry);
    if (index >= 0) {
      closers.splice(index, 1);
    }
  });
}
