import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MaterialModule } from '../../app/material-module';
import { closeOnEscape } from '../../core/close-on-escape';

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [MaterialModule],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.css',
})
export class ConfirmDialog {
  private dialogRef = inject(MatDialogRef<ConfirmDialog>);
  data = inject<{
    title: string;
    message: string;
    confirmLabel: string;
    allowConfirm?: boolean;
    cancelLabel?: string;
  }>(MAT_DIALOG_DATA);

  constructor() {
    closeOnEscape(this.dialogRef, () => this.cancel());
  }

  cancel() {
    this.dialogRef.close(false);
  }

  confirm() {
    this.dialogRef.close(true);
  }
}
