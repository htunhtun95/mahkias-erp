import { Component, EventEmitter, Input, OnChanges, Output, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MaterialModule } from '../../../../app/material-module';
import { ActivityLabel, ActivityType, Project, ProjectApiService } from '../../../../core/services/project-api.service';
import { isCategoryScope } from '../../../activity-identity';
import { ConfirmDialog } from '../../../confirm-dialog/confirm-dialog';
import { LabelEditorDialog } from './label-editor-dialog';

@Component({
  selector: 'app-project-labels-tab',
  standalone: true,
  imports: [MaterialModule],
  templateUrl: './project-labels-tab.html',
  styleUrl: './project-labels-tab.css',
})
export class ProjectLabelsTabComponent implements OnChanges {
  private api = inject(ProjectApiService);
  private dialog = inject(MatDialog);

  @Input() project: Project | null = null;
  @Input() types: ActivityType[] = [];
  @Input() active = false;
  @Output() labelsChanged = new EventEmitter<void>();

  labels: ActivityLabel[] = [];
  loading = false;
  error = '';

  ngOnChanges() {
    if (this.active) {
      this.load();
    }
  }

  get grouped(): Array<{ typeName: string; labels: ActivityLabel[] }> {
    const names = new Map(this.types.map((type) => [type.id, type.name]));
    const buckets = new Map<number, ActivityLabel[]>();
    for (const label of this.labels) {
      const list = buckets.get(label.typeId) ?? [];
      list.push(label);
      buckets.set(label.typeId, list);
    }
    return [...buckets.entries()]
      .sort((left, right) => (names.get(left[0]) ?? '').localeCompare(names.get(right[0]) ?? ''))
      .map(([typeId, labels]) => ({
        typeName: names.get(typeId) ?? 'Type',
        labels: [...labels].sort((left, right) => left.name.localeCompare(right.name) || left.id - right.id),
      }));
  }

  openCreate() {
    this.openEditor(null);
  }

  openEdit(label: ActivityLabel) {
    this.openEditor(label);
  }

  categoryText(label: ActivityLabel): string {
    return isCategoryScope(label) ? 'Yes' : 'No';
  }

  remove(label: ActivityLabel) {
    const projectId = this.project?.id;
    if (!projectId) {
      return;
    }
    const ref = this.dialog.open(ConfirmDialog, {
      disableClose: true,
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        title: 'Delete label',
        message: !isCategoryScope(label)
          ? `Delete ${label.name}? Activities stay on the project.`
          : `Delete ${label.name}? Activities stay on the project. Deleting a category label moves its activities into the shared list with unlabeled activities, and a duplicate DSN and part there will block the delete.`,
        confirmLabel: 'Delete',
      },
    });
    ref.afterClosed().subscribe((confirmed) => {
      if (!confirmed) {
        return;
      }
      this.api.deleteActivityLabel(projectId, label.id).subscribe({
        next: () => this.load(true),
        error: (err: HttpErrorResponse) => {
          this.error = this.readError(err, 'The label could not be deleted.');
        },
      });
    });
  }

  private openEditor(label: ActivityLabel | null) {
    const projectId = this.project?.id;
    if (!projectId) {
      return;
    }
    const ref = this.dialog.open(LabelEditorDialog, {
      disableClose: true,
      width: '480px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'add-project-dialog-panel',
      backdropClass: 'add-project-dialog-backdrop',
      data: {
        projectId,
        types: this.types,
        labels: this.labels,
        activities: this.project?.activities ?? [],
        label,
      },
    });
    ref.afterClosed().subscribe((saved) => {
      if (saved) {
        this.error = '';
        this.load(true);
      }
    });
  }

  private load(notify = false) {
    const projectId = this.project?.id;
    if (!projectId) {
      this.labels = [];
      return;
    }
    this.loading = true;
    this.api.activityLabels(projectId).subscribe({
      next: (labels) => {
        this.labels = labels ?? [];
        this.loading = false;
        if (notify) {
          this.labelsChanged.emit();
        }
      },
      error: () => {
        this.loading = false;
        this.error = 'Labels could not be loaded.';
      },
    });
  }

  private readError(err: HttpErrorResponse, fallback: string): string {
    const message = typeof err.error === 'string' ? err.error : err.error?.message;
    return message || fallback;
  }
}
