import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Calendar,
  CalendarPlus,
  Clock,
  ExternalLink,
  LogIn,
  RefreshCw,
  Repeat,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import { buildAddToCalendarTemplateUrl } from '../services/googleCalendar';
import type { Appointment } from '../types';
import { formatLongDate, getRecurrenceLabel, getStatusLabel } from '../utils/schedule';

interface PatientAppointmentsProps {
  user: User | null;
  appointments: Appointment[];
  loading: boolean;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
  onSignIn: () => Promise<User | null>;
  onCancelAppointment: (appointmentId: string, scope: 'single' | 'series') => Promise<void>;
  onOpenReschedule: (appointment: Appointment) => void;
  onGoToSchedule: () => void;
}

export function PatientAppointments({
  user,
  appointments,
  loading,
  authError,
  showOpenInBrowser,
  standaloneUrl,
  onSignIn,
  onCancelAppointment,
  onOpenReschedule,
  onGoToSchedule,
}: PatientAppointmentsProps) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <Calendar size={24} />
        </div>
        <h3>Accede a tus citas médicas</h3>
        <p>
          Inicia sesión con tu cuenta de Google para revisar tus próximas citas, reagendar un horario, consultar notas del médico o cancelar una reserva.
        </p>
        {authError && (
          <div className="alert alert-error" role="alert" style={{ maxWidth: 460, marginTop: '0.5rem' }}>
            <div>{authError}</div>
          </div>
        )}
        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '0.5rem' }}>
          <button id="patient-signin-btn" type="button" className="btn btn-primary" onClick={() => void onSignIn()}>
            <LogIn size={16} />
            Iniciar sesión con Google
          </button>
          {showOpenInBrowser && (
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              <ExternalLink size={15} />
              Abrir en navegador para iniciar sesión
            </a>
          )}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="card">
        <div className="section-label">Cargando tu historial de citas...</div>
        <div className="skeleton-grid">
          <div className="skeleton-box" />
          <div className="skeleton-box" />
          <div className="skeleton-box" />
        </div>
      </div>
    );
  }

  const upcoming = appointments.filter(
    (a) => a.status === 'pendiente' || a.status === 'confirmada' || a.status === 'en_consulta'
  );
  const history = appointments.filter((a) => a.status === 'completada' || a.status === 'cancelada');

  async function handleConfirmCancel(id: string, scope: 'single' | 'series') {
    setBusyId(id);
    try {
      await onCancelAppointment(id, scope);
      setConfirmingId(null);
    } finally {
      setBusyId(null);
    }
  }

  if (appointments.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <Stethoscope size={24} />
        </div>
        <h3>Aún no tienes citas registradas</h3>
        <p>Explora los horarios disponibles por especialidad y reserva tu próxima consulta única o recurrente.</p>
        <button type="button" className="btn btn-primary" onClick={onGoToSchedule} style={{ marginTop: '0.5rem' }}>
          Ver horarios disponibles
        </button>
      </div>
    );
  }

  const renderCard = (appt: Appointment) => {
    const canModify = appt.status === 'pendiente' || appt.status === 'confirmada';
    const isRecurring = Boolean(appt.seriesId && (appt.occurrenceTotal || 1) > 1);
    const isConfirming = confirmingId === appt.id;
    const isBusy = busyId === appt.id;

    return (
      <article key={appt.id} className="appointment-row">
        <div className="appointment-main">
          <div className="appointment-top">
            <span className="appointment-specialty">{appt.specialtyName}</span>
            <span className={`badge badge-${appt.status}`}>{getStatusLabel(appt.status)}</span>
            {isRecurring && (
              <span className="badge badge-series">
                <Repeat size={11} />
                {getRecurrenceLabel(appt.recurrence)} · {appt.occurrenceIndex}/{appt.occurrenceTotal}
              </span>
            )}
            {appt.rescheduledFrom && (
              <span className="field-hint">Reagendada desde {appt.rescheduledFrom}</span>
            )}
          </div>
          <div className="appointment-details tabular">
            <span className="appointment-detail-item">
              <Stethoscope size={14} />
              {appt.doctorName}
            </span>
            <span className="appointment-detail-item" style={{ textTransform: 'capitalize' }}>
              <Calendar size={14} />
              {formatLongDate(appt.date)}
            </span>
            <span className="appointment-detail-item">
              <Clock size={14} />
              {appt.time}
            </span>
          </div>
          <p className="appointment-reason">
            <strong>Motivo:</strong> {appt.reason}
          </p>
          {appt.adminNotes && (
            <p className="appointment-notes">
              <strong>Indicaciones del consultorio:</strong> {appt.adminNotes}
            </p>
          )}
        </div>

        <div className="appointment-actions">
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {canModify && (
              <>
                <a
                  href={buildAddToCalendarTemplateUrl(appt)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <CalendarPlus size={14} />
                  Google Calendar
                </a>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onOpenReschedule(appt)}
                  disabled={isBusy}
                >
                  <RefreshCw size={14} />
                  Reagendar
                </button>
              </>
            )}
            {canModify && !isConfirming && (
              <button
                type="button"
                className="btn btn-danger-soft btn-sm"
                onClick={() => setConfirmingId(appt.id)}
                disabled={isBusy}
              >
                <XCircle size={14} />
                Cancelar
              </button>
            )}
          </div>

          {canModify && isConfirming && (
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmingId(null)}
                disabled={isBusy}
              >
                Mantener
              </button>
              <button
                type="button"
                className="btn btn-danger-soft btn-sm"
                onClick={() => void handleConfirmCancel(appt.id, 'single')}
                disabled={isBusy}
              >
                {isBusy ? 'Cancelando...' : 'Solo esta cita'}
              </button>
              {isRecurring && (
                <button
                  type="button"
                  className="btn btn-danger-soft btn-sm"
                  onClick={() => void handleConfirmCancel(appt.id, 'series')}
                  disabled={isBusy}
                >
                  Toda la serie futura
                </button>
              )}
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <section>
        <div className="section-label">Próximas citas ({upcoming.length})</div>
        {upcoming.length === 0 ? (
          <div className="card" style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            No tienes citas activas pendientes o confirmadas.
          </div>
        ) : (
          <div className="appointments-stack">{upcoming.map(renderCard)}</div>
        )}
      </section>

      {history.length > 0 && (
        <section>
          <div className="section-label">Historial ({history.length})</div>
          <div className="appointments-stack">{history.map(renderCard)}</div>
        </section>
      )}
    </div>
  );
}
