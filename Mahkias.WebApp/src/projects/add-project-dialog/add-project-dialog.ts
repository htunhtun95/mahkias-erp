import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, viewChild } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MaterialModule } from '../../app/material-module';
import { blockEnterSubmit } from '../../core/block-enter-submit';
import { closeOnEscape } from '../../core/close-on-escape';
import { requiredText } from '../../core/required-text';
import { whileBusy } from '../../core/while-busy';
import { Project, ProjectApiService } from '../../core/services/project-api.service';
import { dateInputValue } from '../quotation-terms';
import { QuotationDateFieldComponent } from '../quotation-date-field/quotation-date-field';

@Component({
  selector: 'app-add-project-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule, QuotationDateFieldComponent],
  templateUrl: './add-project-dialog.html',
  styleUrl: './add-project-dialog.css',
})
export class AddProjectDialog {
  private fb = inject(FormBuilder);
  private api = inject(ProjectApiService);
  private dialogRef = inject(MatDialogRef<AddProjectDialog>);
  private data = inject<{ project?: Project } | null>(MAT_DIALOG_DATA, { optional: true });

  onFieldEnter(event: Event) {
    blockEnterSubmit(event);
  }
  isSaving = false;
  referenceError = '';
  error = '';

  private deadlineField = viewChild(QuotationDateFieldComponent);

  constructor() {
    closeOnEscape(this.dialogRef, () => this.cancel());
  }

  form = this.fb.group({
    name: [this.data?.project?.name ?? '', requiredText],
    reference: [this.data?.project?.reference ?? ''],
    fiscalYear: [this.data?.project?.fiscalYear == null ? '' : String(this.data.project.fiscalYear), fiscalYearValidator],
    description: [this.data?.project?.description ?? ''],
    deadline: [dateInputValue(this.data?.project?.deadline)],
  });

  get isEdit() {
    return !!this.data?.project;
  }

  get nameInvalid() {
    const name = this.form.controls.name;
    return name.invalid && (name.touched || name.dirty);
  }

  get fiscalYearInvalid() {
    const fiscalYear = this.form.controls.fiscalYear;
    return fiscalYear.invalid && (fiscalYear.touched || fiscalYear.dirty);
  }

  cancel() {
    if (this.isSaving) {
      return;
    }
    this.dialogRef.close(false);
  }

  save() {
    if (this.isSaving) {
      return;
    }

    this.referenceError = '';
    this.error = '';
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.deadlineField()?.invalid) {
      this.deadlineField()?.reveal();
      return;
    }

    const value = this.form.getRawValue();
    const body = {
      name: value.name?.trim() ?? '',
      reference: value.reference?.trim() ?? '',
      description: value.description?.trim() ?? '',
      deadline: value.deadline || null,
      fiscalYear: fiscalYearOrNull(value.fiscalYear),
    };
    this.dialogRef.disableClose = true;
    const request = this.isEdit
      ? this.api.update(this.data!.project!.id, body)
      : this.api.create(body);

    request.pipe(whileBusy((busy) => {
      this.isSaving = busy;
    })).subscribe({
      next: (project) => this.dialogRef.close(this.isEdit ? true : project),
      error: (err: HttpErrorResponse) => {
        this.dialogRef.disableClose = true;
        if (this.isDuplicateReference(err)) {
          this.referenceError = 'This Reference code is already in use.';
          return;
        }

        this.error = this.isEdit ? 'The project could not be updated.' : 'The project could not be created.';
      },
    });
  }

  private isDuplicateReference(err: HttpErrorResponse) {
    const message = typeof err.error === 'string' ? err.error : err.error?.message;
    return err.status === 400 && String(message ?? '').toLowerCase().includes('reference');
  }
}

function fiscalYearValidator(control: AbstractControl): ValidationErrors | null {
  return fiscalYearOrNull(control.value) == null && String(control.value ?? '').trim()
    ? { fiscalYear: true }
    : null;
}

function fiscalYearOrNull(value: unknown): number | null {
  const text = String(value ?? '').trim();
  if (!text) {
    return null;
  }
  if (!/^\d{1,4}$/.test(text)) {
    return null;
  }
  const year = Number(text);
  const twoDigit = text.length <= 2 && year >= 0 && year <= 99;
  const fourDigit = text.length === 4 && year >= 1000 && year <= 9999;
  return twoDigit || fourDigit ? year : null;
}
