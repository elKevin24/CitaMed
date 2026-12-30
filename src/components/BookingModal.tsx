import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Calendar,
  Clock,
  ExternalLink,
  LogIn,
  MessageCircle,
  Phone,
  Repeat,
  Stethoscope,
  X,
} from 'lucide-react';
import { ApiConflictError } from '../api';
import type { BookingChannel, ClinicSettings, RecurrenceType, SlotConflict, Specialty } from '../types';
import {
  buildOccurrencePreviewDates,
  formatLongDate,
  formatShortDate,
} from '../utils/schedule';
import { buildClinicWhatsAppRequestUrl } from '../utils/whatsapp';

interface BookingModalProps {
  mode: 'patient' | 'reception';
  specialty: Specialty;
  date: string;
  time: string;
  user: User | null;
  clinicSettings: ClinicSettings;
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
    bookingChannel: BookingChannel;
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
  clinicSettings,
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
  const [bookingChannel, setBookingChannel] = useState<BookingChannel>(isReception ? 'llamada' : 'web');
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

  const clinicWhatsAppUrl = useMemo(
    () => buildClinicWhatsAppRequestUrl(clinicSettings, { specialty, date, time }),
    [clinicSettings, specialty, date, time]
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
    if (isReception && trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('El correo ingresado no es válido (puedes dejarlo vacío si el paciente llamó por teléfono).');
      return;
    }
    if (isReception && !trimmedEmail && trimmedPhone.length < 6) {
      setError('Ingresa al menos un teléfono o correo del paciente para poder confirmarle la cita.');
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
        bookingChannel: isReception ? bookingChannel : 'web',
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
      <div className="modal" style={{ maxWidth: 550 }}>
        <div className="modal-header">
          <h3 id="booking-modal-title">
            {isReception ? 'Agendar cita desde Recepción' : 'Solicitar cita médica'}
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

            {!isReception && (clinicWhatsAppUrl || clinicSettings.clinicPhone) && (
              <div className="direct-contact-box">
                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  ¿Prefieres pedir este horario directamente con recepción?
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                  {clinicWhatsAppUrl && (
                    <a
                      href={clinicWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-whatsapp btn-sm"
                    >
                      <MessageCircle size={14} />
                      Solicitar por WhatsApp
                    </a>
                  )}
                  {clinicSettings.clinicPhone && (
                    <a
                      href={`tel:${clinicSettings.clinicPhone.replace(/[^\d+]/g, '')}`}
                      className="btn btn-secondary btn-sm tabular"
                    >
                      <Phone size={14} />
                      Llamar: {clinicSettings.clinicPhone}
                    </a>
                  )}
                </div>
              </div>
            )}

            {!isReception && (
              <div className="alert alert-info" style={{ marginBottom: 0 }}>
                <div>
                  Tu solicitud quedará registrada como <strong>Pendiente</strong> para que la asistente o el médico te envíen la confirmación
                  {!user ? ' (al enviar iniciarás sesión con Google).' : '.'}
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

            {isReception && (
              <div className="field-group">
                <span className="field-label">Canal de solicitud</span>
                <div className="admin-status-bar">
                  {(
                    [
                      { value: 'llamada', label: 'Llamada telefónica' },
                      { value: 'whatsapp', label: 'WhatsApp' },
                      { value: 'presencial', label: 'Presencial' },
                    ] as { value: BookingChannel; label: string }[]
                  ).map((ch) => (
                    <button
                      key={ch.value}
                      type="button"
                      className={`btn btn-sm ${bookingChannel === ch.value ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setBookingChannel(ch.value)}
                    >
                      {ch.label}
                    </button>
                  ))}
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
                  placeholder={user || isReception ? 'Ej. Doña Rosa Méndez' : 'Opcional (se tomará de Google)'}
                  maxLength={100}
                  required={Boolean(user || isReception)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="patient-phone" className="field-label">
                  Teléfono / WhatsApp {isReception ? '' : <span className="field-hint">(recomendado)</span>}
                </label>
                <input
                  id="patient-phone"
                  type="tel"
                  className="input"
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="Ej. +502 5555-1234"
                  maxLength={30}
                  required={isReception && !patientEmail.trim()}
                />
              </div>
            </div>

            {isReception && (
              <div className="field-group">
                <label htmlFor="patient-email" className="field-label">
                  Correo electrónico del paciente <span className="field-hint">(opcional — déjalo vacío si llamó por teléfono)</span>
                </label>
                <input
                  id="patient-email"
                  type="email"
                  className="input"
                  value={patientEmail}
                  onChange={(e) => setPatientEmail(e.target.value)}
                  placeholder="paciente@gmail.com (opcional)"
                  maxLength={160}
                />
                <span className="field-hint">
                  Si el paciente tiene correo, podrá ver su cita en línea y recibir invitación de Google Calendar. Si no usa correo, podrás enviarle confirmación por WhatsApp o llamada.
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
                placeholder="Ej. Control de presión, consulta general, seguimiento mensual..."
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
                  placeholder="Ej. Viene acompañado de su hija, traer exámenes..."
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
                ? 'Guardando...'
                : isReception
                ? recurrence === 'unica'
                  ? 'Agendar cita confirmada'
                  : `Agendar ${occurrences} citas confirmadas`
                : user
                ? recurrence === 'unica'
                  ? 'Enviar solicitud de cita'
                  : `Solicitar ${occurrences} citas`
                : 'Iniciar sesión y solicitar cita'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
