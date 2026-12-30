import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Calendar, Clock, ExternalLink, LogIn, Stethoscope, XCircle } from 'lucide-react';
import type { Appointment } from '../types';
import { formatLongDate } from '../utils/schedule';

interface PatientAppointmentsProps {
  user: User | null;
  appointments: Appointment[];
  loading: boolean;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
  onSignIn: () => Promise<User | null>;
  onCancelAppointment: (appointmentId: string) => Promise<void>;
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
          Inicia sesión con tu cuenta de Google para revisar tus próximas citas, consultar notas del médico o cancelar una reserva en segundos.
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
        <div className="section-label">Cargando tu historial clínico de citas...</div>
        <div className="skeleton-grid">
          <div className="skeleton-box" />
          <div className="skeleton-box" />
          <div className="skeleton-box" />
        </div>
      </div>
    );
  }

  const upcoming = appointments.filter((a) => a.status === 'pendiente' || a.status === 'confirmada');
  const history = appointments.filter((a) => a.status === 'completada' || a.status === 'cancelada');

  async function handleConfirmCancel(id: string) {
    setBusyId(id);
    try {
      await onCancelAppointment(id);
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
        <p>Explora los horarios disponibles por especialidad y reserva tu próxima consulta en línea.</p>
        <button type="button" className="btn btn-primary" onClick={onGoToSchedule} style={{ marginTop: '0.5rem' }}>
          Ver horarios disponibles
        </button>
      </div>
    );
  }

  const renderCard = (appt: Appointment) => {
    const canCancel = appt.status === 'pendiente' || appt.status === 'confirmada';
    const isConfirming = confirmingId === appt.id;
    const isBusy = busyId === appt.id;

    return (
      <article key={appt.id} className="appointment-row">
        <div className="appointment-main">
          <div className="appointment-top">
            <span className="appointment-specialty">{appt.specialtyName}</span>
            <span className={`badge badge-${appt.status}`}>{appt.status}</span>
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
          {canCancel && !isConfirming && (
            <button
              type="button"
              className="btn btn-danger-soft btn-sm"
              onClick={() => setConfirmingId(appt.id)}
              disabled={isBusy}
            >
              <XCircle size={15} />
              Cancelar cita
            </button>
          )}
          {canCancel && isConfirming && (
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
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
                onClick={() => void handleConfirmCancel(appt.id)}
                disabled={isBusy}
              >
                {isBusy ? 'Cancelando...' : 'Confirmar cancelación'}
              </button>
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
