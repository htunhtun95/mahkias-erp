import { AfterViewInit, Component, ElementRef, inject, ViewChild } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MaterialModule } from '../../../../app/material-module';
import { blockEnterSubmit } from '../../../../core/block-enter-submit';
import { closeOnEscape } from '../../../../core/close-on-escape';
import { requiredText } from '../../../../core/required-text';
import { Activity, ActivityLabel, ActivityType, ProjectApiService } from '../../../../core/services/project-api.service';
import { categoryPromotionConflict, isCategoryScope } from '../../../activity-identity';

@Component({
  selector: 'app-label-editor-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule],
  templateUrl: './label-editor-dialog.html',
  styleUrl: './label-editor-dialog.css',
})
export class LabelEditorDialog implements AfterViewInit {
  private fb = inject(FormBuilder);
  private api = inject(ProjectApiService);
  private dialogRef = inject(MatDialogRef<LabelEditorDialog, boolean>);
  data = inject<{
    projectId: number;
    types: ActivityType[];
    labels: ActivityLabel[];
    activities: Activity[];
    label?: ActivityLabel | null;
  }>(MAT_DIALOG_DATA);
  @ViewChild('nameInput') nameInput?: ElementRef<HTMLInputElement>;

  isSaving = false;
  submitted = false;
  error = '';

  form = this.fb.group({
    name: [this.data.label?.name ?? '', [requiredText, (control: AbstractControl) => this.duplicateName(control)]],
    typeId: [this.data.label?.typeId ?? null, Validators.required],
    isCategory: [this.data.label ? isCategoryScope(this.data.label) : false],
  });

  constructor() {
    closeOnEscape(this.dialogRef, () => this.cancel());
    if (this.data.label) {
      this.form.controls.typeId.disable();
    }
    this.form.controls.typeId.valueChanges.subscribe(() => {
      this.form.controls.name.updateValueAndValidity({ emitEvent: false });
    });
  }

  ngAfterViewInit() {
    setTimeout(() => this.nameInput?.nativeElement.focus());
  }

  get editing() {
    return !!this.data.label;
  }

  get nameInvalid() {
    const name = this.form.controls.name;
    return name.invalid && (this.submitted || name.touched || name.dirty);
  }

  get typeInvalid() {
    const typeId = this.form.controls.typeId;
    return typeId.invalid && (this.submitted || typeId.touched || typeId.dirty);
  }

  get duplicate() {
    return this.form.controls.name.hasError('duplicate');
  }

  onFieldEnter(event: Event) {
    blockEnterSubmit(event);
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
    this.submitted = true;
    this.error = '';
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.isSaving = false;
      return;
    }

    const name = this.form.controls.name.value?.trim() ?? '';
    const isCategory = !!this.form.controls.isCategory.value;
    const typeId = Number(this.form.controls.typeId.getRawValue());
    const current = this.data.label;
    if (current && name === current.name.trim() && isCategory === isCategoryScope(current)) {
      this.isSaving = false;
      this.dialogRef.close(false);
      return;
    }

    if (current && isCategoryScope(current) !== isCategory) {
      const conflict = categoryPromotionConflict(this.data.activities ?? [], this.data.labels ?? [], current.id, isCategory);
      if (conflict) {
        this.error = conflict;
        this.isSaving = false;
        return;
      }
    }

    this.isSaving = true;
    this.dialogRef.disableClose = true;
    this.form.disable({ emitEvent: false });
    const request = current
      ? this.api.updateActivityLabel(this.data.projectId, current.id, name, isCategory)
      : this.api.createActivityLabel(this.data.projectId, name, typeId, isCategory);
    request.subscribe({
      next: () => this.dialogRef.close(true),
      error: (err: HttpErrorResponse) => {
        this.isSaving = false;
        this.dialogRef.disableClose = true;
        this.form.enable({ emitEvent: false });
        if (current) {
          this.form.controls.typeId.disable({ emitEvent: false });
        }
        const message = typeof err.error === 'string' ? err.error : err.error?.message;
        this.error = message || 'The label could not be saved.';
      },
    });
  }

  private duplicateName(control: AbstractControl): ValidationErrors | null {
    const name = String(control.value ?? '').trim().toLowerCase();
    if (!name) {
      return null;
    }
    const typeId = Number(control.parent?.get('typeId')?.value ?? this.data.label?.typeId ?? 0);
    const currentId = this.data.label?.id;
    const taken = (this.data.labels ?? []).some((label) =>
      label.id !== currentId
      && label.typeId === typeId
      && label.name.trim().toLowerCase() === name);
    return taken ? { duplicate: true } : null;
  }
}
