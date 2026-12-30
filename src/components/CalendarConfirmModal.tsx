import { Calendar, Mail, X } from 'lucide-react';

export interface PendingCalendarAction {
  kind: 'create' | 'update' | 'delete';
  title: string;
  actionLabel: string;
  dateTimeSummary: string;
  attendees: string[];
  affectedCount: number;
  onExecute: () => Promise<void>;
}

interface CalendarConfirmModalProps {
  action: PendingCalendarAction;
  busy: boolean;
  error: string | null;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export function CalendarConfirmModal({
  action,
  busy,
  error,
  onConfirm,
  onCancel,
}: CalendarConfirmModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="modal">
        <div className="modal-header">
          <h3 id="calendar-confirm-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Calendar size={18} color="var(--brand)" />
            Confirmar cambio en Google Calendar
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cerrar confirmación"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="booking-summary">
            <div className="booking-summary-title">{action.actionLabel}</div>
            <div className="booking-summary-meta">
              <strong>Evento:</strong> {action.title}
            </div>
            <div className="booking-summary-meta tabular">
              <strong>Horario:</strong> {action.dateTimeSummary}
            </div>
            <div className="booking-summary-meta">
              <strong>Elementos afectados:</strong> {action.affectedCount}{' '}
              {action.affectedCount === 1 ? 'evento de calendario' : 'eventos de calendario'}
            </div>
          </div>

          <div className="field-group">
            <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <Mail size={14} />
              Involucrados que recibirán la invitación / notificación:
            </span>
            <div className="attendees-list">
              {action.attendees.map((email) => (
                <span key={email} className="attendee-chip">
                  {email}
                </span>
              ))}
            </div>
          </div>

          {error && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
              <div>{error}</div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
          <button
            id="confirm-calendar-sync-btn"
            type="button"
            className={`btn ${action.kind === 'delete' ? 'btn-danger-soft' : 'btn-primary'}`}
            onClick={() => void onConfirm()}
            disabled={busy}
          >
            {busy ? 'Sincronizando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}
