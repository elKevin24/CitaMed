import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Calendar,
  Clock,
  ExternalLink,
  LogIn,
  Repeat,
  Stethoscope,
  X,
} from 'lucide-react';
import { ApiConflictError } from '../api';
import type { RecurrenceType, SlotConflict, Specialty } from '../types';
import {
  buildOccurrencePreviewDates,
  formatLongDate,
  formatShortDate,
} from '../utils/schedule';

interface BookingModalProps {
  mode: 'patient' | 'reception';
  specialty: Specialty;
  date: string;
  time: string;
  user: User | null;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
  onSignIn: () => Promise<User | null>;
  onClose: () => void;
  onConfirm: (payload: {
    patientName: string;
    patientEmail?: string;
    patientPhone: string;
    reason: string;
    adminNotes?: string;
    onBehalfOf: boolean;
    recurrence: RecurrenceType;
    occurrences: number;
    skipConflicts: boolean;
  }) => Promise<void>;
}

export function BookingModal({
  mode,
  specialty,
  date,
  time,
  user,
  authError,
  showOpenInBrowser,
  standaloneUrl,
  onSignIn,
  onClose,
  onConfirm,
}: BookingModalProps) {
  const isReception = mode === 'reception';
  const [patientName, setPatientName] = useState(isReception ? '' : user?.displayName || '');
  const [patientEmail, setPatientEmail] = useState(isReception ? '' : user?.email || '');
  const [patientPhone, setPatientPhone] = useState('');
  const [reason, setReason] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceType>('unica');
  const [occurrences, setOccurrences] = useState<number>(4);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<SlotConflict[]>([]);

  useEffect(() => {
    if (!isReception && user?.displayName && !patientName) {
      setPatientName(user.displayName);
    }
    if (!isReception && user?.email && !patientEmail) {
      setPatientEmail(user.email);
    }
  }, [isReception, user, patientName, patientEmail]);

  const previewDates = useMemo(
    () => buildOccurrencePreviewDates(date, recurrence, occurrences),
    [date, recurrence, occurrences]
  );

  async function submitBooking(skipConflicts: boolean) {
    setError(null);
    setConflicts([]);

    const trimmedName = patientName.trim();
    const trimmedEmail = patientEmail.trim().toLowerCase();
    const trimmedPhone = patientPhone.trim();
    const trimmedReason = reason.trim();

    if ((user || isReception) && trimmedName.length < 2) {
      setError('Por favor ingresa el nombre completo del paciente.');
      return;
    }
    if (isReception && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Ingresa un correo válido del paciente (necesario para su historial e invitación de Google Calendar).');
      return;
    }
    if (trimmedReason.length < 3) {
      setError('Describe brevemente el motivo de la consulta.');
      return;
    }

    setSubmitting(true);
    try {
      let activeUser = user;
      if (!activeUser) {
        activeUser = await onSignIn();
        if (!activeUser) {
          setSubmitting(false);
          return;
        }
      }
      const finalName = trimmedName.length >= 2 ? trimmedName : activeUser.displayName || 'Paciente';
      await onConfirm({
        patientName: finalName,
        patientEmail: isReception ? trimmedEmail : activeUser.email || trimmedEmail,
        patientPhone: trimmedPhone,
        reason: trimmedReason,
        adminNotes: isReception ? adminNotes.trim() : '',
        onBehalfOf: isReception,
        recurrence,
        occurrences: recurrence === 'unica' ? 1 : occurrences,
        skipConflicts,
      });
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setError(err.message);
        setConflicts(err.conflicts);
      } else {
        setError(err instanceof Error ? err.message : 'No fue posible completar la reserva.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitBooking(false);
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: 540 }}>
        <div className="modal-header">
          <h3 id="booking-modal-title">
            {isReception ? 'Agendar cita para paciente (Recepción)' : 'Reservar cita médica'}
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar ventana"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="booking-summary">
              <div className="booking-summary-title">{specialty.name}</div>
              <div className="booking-summary-meta">
                <Stethoscope size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                {specialty.doctorName}
              </div>
              <div className="booking-summary-meta tabular">
                <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                {formatLongDate(date)} ·{' '}
                <Clock size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 3 }} />
                {time} ({specialty.durationMinutes} min)
              </div>
            </div>

            {!user && !isReception && (
              <div className="alert alert-info" style={{ marginBottom: 0 }}>
                <div>
                  <strong>Inicio de sesión requerido para confirmar:</strong> al confirmar tu reserva se abrirá Google Sign-In para vincular la cita de forma privada a tu cuenta.
                </div>
              </div>
            )}

            {(error || authError) && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                <div style={{ width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <AlertTriangle size={16} />
                    <span>{error || authError}</span>
                  </div>
                  {conflicts.length > 0 && recurrence !== 'unica' && conflicts.length < previewDates.length && (
                    <div style={{ marginTop: '0.6rem' }}>
                      <div style={{ fontSize: '0.8rem', marginBottom: '0.45rem' }}>
                        Fechas con conflicto:{' '}
                        <strong>{conflicts.map((c) => `${c.date} (${c.time})`).join(', ')}</strong>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={submitting}
                        onClick={() => void submitBooking(true)}
                      >
                        Saltar fechas ocupadas y agendar las {previewDates.length - conflicts.length} disponibles
                      </button>
                    </div>
                  )}
                  {showOpenInBrowser && (
                    <a
                      href={standaloneUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: '0.55rem' }}
                    >
                      <ExternalLink size={14} />
                      Abrir en navegador para iniciar sesión
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="patient-name" className="field-label">
                  Nombre completo del paciente
                </label>
                <input
                  id="patient-name"
                  type="text"
                  className="input"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder={user || isReception ? 'Ej. María López García' : 'Opcional (se tomará de Google)'}
                  maxLength={100}
                  required={Boolean(user || isReception)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="patient-phone" className="field-label">
                  Teléfono <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="patient-phone"
                  type="tel"
                  className="input"
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="Ej. +502 5555-1234"
                  maxLength={30}
                />
              </div>
            </div>

            {isReception && (
              <div className="field-group">
                <label htmlFor="patient-email" className="field-label">
                  Correo electrónico del paciente
                </label>
                <input
                  id="patient-email"
                  type="email"
                  className="input"
                  value={patientEmail}
                  onChange={(e) => setPatientEmail(e.target.value)}
                  placeholder="paciente@gmail.com"
                  maxLength={160}
                  required
                />
                <span className="field-hint">
                  El paciente podrá ver esta cita en su cuenta y recibir la invitación de Google Calendar.
                </span>
              </div>
            )}

            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="booking-recurrence" className="field-label">
                  <Repeat size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                  Repetición de la cita
                </label>
                <select
                  id="booking-recurrence"
                  className="select"
                  value={recurrence}
                  onChange={(e) => {
                    setRecurrence(e.target.value as RecurrenceType);
                    setConflicts([]);
                    setError(null);
                  }}
                >
                  <option value="unica">Cita única</option>
                  <option value="semanal">Cada semana (semanal)</option>
                  <option value="quincenal">Cada 2 semanas (quincenal)</option>
                  <option value="mensual">Cada mes (mensual)</option>
                </select>
              </div>

              {recurrence !== 'unica' && (
                <div className="field-group">
                  <label htmlFor="booking-occurrences" className="field-label">
                    Cantidad de sesiones
                  </label>
                  <select
                    id="booking-occurrences"
                    className="select"
                    value={occurrences}
                    onChange={(e) => setOccurrences(Number(e.target.value))}
                  >
                    {[2, 3, 4, 6, 8, 10, 12].map((n) => (
                      <option key={n} value={n}>
                        {n} sesiones
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {recurrence !== 'unica' && (
              <div className="recurrence-preview">
                <div className="field-hint" style={{ marginBottom: '0.35rem', fontWeight: 600 }}>
                  Fechas programadas ({previewDates.length} sesiones a las {time}):
                </div>
                <div className="recurrence-chips tabular">
                  {previewDates.map((d, i) => (
                    <span key={d} className="recurrence-chip">
                      #{i + 1} · {formatShortDate(d)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="field-group">
              <label htmlFor="appointment-reason" className="field-label">
                Motivo de la consulta
              </label>
              <textarea
                id="appointment-reason"
                className="textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ej. Control mensual, terapia semanal, chequeo preventivo..."
                maxLength={300}
                required
              />
              <span className="field-hint">{reason.length}/300 caracteres · Información privada entre paciente y consultorio.</span>
            </div>

            {isReception && (
              <div className="field-group">
                <label htmlFor="reception-notes" className="field-label">
                  Notas internas / indicaciones <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="reception-notes"
                  type="text"
                  className="input"
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Ej. Traer laboratorios previos, reservada por teléfono..."
                  maxLength={300}
                />
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button id="confirm-booking-btn" type="submit" className="btn btn-primary" disabled={submitting}>
              {!user && !isReception && <LogIn size={16} />}
              {submitting
                ? 'Confirmando...'
                : isReception
                ? recurrence === 'unica'
                  ? 'Registrar cita confirmada'
                  : `Registrar ${occurrences} citas`
                : user
                ? recurrence === 'unica'
                  ? 'Confirmar cita'
                  : `Confirmar ${occurrences} citas`
                : 'Iniciar sesión con Google y reservar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
