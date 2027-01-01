import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Repeat,
  Search,
  Stethoscope,
  Video,
  X,
} from 'lucide-react';
import { ApiConflictError, searchPatients } from '../api';
import { buildAddToCalendarTemplateUrl } from '../services/googleCalendar';
import type {
  Appointment,
  AppointmentModality,
  BookingChannel,
  ClinicSettings,
  PatientSuggestion,
  RecurrenceType,
  SlotConflict,
  Specialty,
} from '../types';
import {
  buildOccurrencePreviewDates,
  formatLongDate,
  formatShortDate,
} from '../utils/schedule';
import { buildClinicWhatsAppRequestUrl, buildGoogleMapsUrl } from '../utils/whatsapp';

interface BookingModalProps {
  mode: 'public' | 'reception';
  specialty: Specialty;
  date: string;
  time: string;
  clinicSettings: ClinicSettings;
  onClose: () => void;
  onConfirm: (payload: {
    patientName: string;
    patientEmail?: string;
    patientPhone: string;
    reason: string;
    adminNotes?: string;
    bookingChannel: BookingChannel;
    modality: AppointmentModality;
    recurrence: RecurrenceType;
    occurrences: number;
    skipConflicts: boolean;
  }) => Promise<{ publicRequestId?: string } | void>;
}

export function BookingModal({
  mode,
  specialty,
  date,
  time,
  clinicSettings,
  onClose,
  onConfirm,
}: BookingModalProps) {
  const isReception = mode === 'reception';
  const [patientName, setPatientName] = useState('');
  const [patientEmail, setPatientEmail] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [bookingChannel, setBookingChannel] = useState<BookingChannel>(isReception ? 'llamada' : 'web');
  const [modality, setModality] = useState<AppointmentModality>('presencial');
  const [reason, setReason] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceType>('unica');
  const [occurrences, setOccurrences] = useState<number>(4);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<SlotConflict[]>([]);
  const [submittedRequest, setSubmittedRequest] = useState<{
    id: string;
    patientName: string;
    patientEmail: string;
    patientPhone: string;
    reason: string;
    modality: AppointmentModality;
  } | null>(null);

  // Autocomplete for reception/doctor mode (zero duplicated data: queries scoped /appointments)
  const [suggestions, setSuggestions] = useState<PatientSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    if (!isReception) return undefined;
    const q = patientName.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void searchPatients(q)
        .then((res) => {
          setSuggestions(res);
          setShowSuggestions(res.length > 0);
        })
        .catch(() => setSuggestions([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isReception, patientName]);

  const previewDates = useMemo(
    () => buildOccurrencePreviewDates(date, recurrence, occurrences),
    [date, recurrence, occurrences]
  );

  const clinicWhatsAppUrl = useMemo(
    () => buildClinicWhatsAppRequestUrl(clinicSettings, { specialty, date, time, modality }),
    [clinicSettings, specialty, date, time, modality]
  );

  function applySuggestion(item: PatientSuggestion) {
    setPatientName(item.patientName);
    setPatientPhone(item.patientPhone || '');
    setPatientEmail(item.patientEmail || '');
    setShowSuggestions(false);
  }

  async function submitBooking(skipConflicts: boolean) {
    setError(null);
    setConflicts([]);

    const trimmedName = patientName.trim();
    const trimmedEmail = patientEmail.trim().toLowerCase();
    const trimmedPhone = patientPhone.trim();
    const trimmedReason = reason.trim();

    if (trimmedName.length < 2) {
      setError('Por favor ingresa el nombre completo del paciente.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('El correo electrónico no es válido (puedes dejarlo vacío si no se proporcionó).');
      return;
    }
    if (!trimmedEmail && trimmedPhone.length < 6) {
      setError('Ingresa tu teléfono o WhatsApp para poder enviarte la confirmación.');
      return;
    }
    if (trimmedReason.length < 3) {
      setError('Describe brevemente el motivo de la consulta.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onConfirm({
        patientName: trimmedName,
        patientEmail: trimmedEmail,
        patientPhone: trimmedPhone,
        reason: trimmedReason,
        adminNotes: isReception ? adminNotes.trim() : '',
        bookingChannel: isReception ? bookingChannel : 'web',
        modality,
        recurrence,
        occurrences: recurrence === 'unica' ? 1 : occurrences,
        skipConflicts,
      });
      if (!isReception && result && result.publicRequestId) {
        setSubmittedRequest({
          id: result.publicRequestId,
          patientName: trimmedName,
          patientEmail: trimmedEmail,
          patientPhone: trimmedPhone,
          reason: trimmedReason,
          modality,
        });
      }
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setError(err.message);
        setConflicts(err.conflicts);
      } else {
        setError(err instanceof Error ? err.message : 'No fue posible guardar la cita.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedRequest) {
    const tempAppt: Appointment = {
      id: submittedRequest.id,
      ownerId: 'public:web',
      patientName: submittedRequest.patientName,
      patientEmail: submittedRequest.patientEmail,
      patientPhone: submittedRequest.patientPhone,
      specialtyId: specialty.id,
      specialtyName: specialty.name,
      doctorName: specialty.doctorName,
      date,
      time,
      slotId: '',
      reason: submittedRequest.reason,
      modality: submittedRequest.modality,
      status: 'pendiente',
      createdAt: '',
      updatedAt: '',
    };
    const calendarUrl = buildAddToCalendarTemplateUrl(
      tempAppt,
      specialty.durationMinutes || 30,
      clinicSettings.address
    );
    const confirmWaUrl = buildClinicWhatsAppRequestUrl(clinicSettings, {
      specialty,
      date,
      time,
      requestId: submittedRequest.id,
      patientName: submittedRequest.patientName,
      modality: submittedRequest.modality,
    });
    const mapsUrl =
      submittedRequest.modality !== 'videoconsulta' ? buildGoogleMapsUrl(clinicSettings.address) : null;

    return (
      <div
        className="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-confirmed-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="modal" style={{ maxWidth: 520 }}>
          <div className="modal-header">
            <h3 id="booking-confirmed-title" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CheckCircle2 size={18} color="var(--brand)" />
              Solicitud registrada
            </h3>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar ventana">
              <X size={18} />
            </button>
          </div>
          <div className="modal-body">
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              <div>
                Tu horario quedó apartado como <strong>Pendiente</strong> (referencia{' '}
                <strong className="tabular">#{submittedRequest.id.slice(0, 8)}</strong>).{' '}
                {submittedRequest.patientEmail ? (
                  <>
                    Cuando recepción confirme tu cita, te enviaremos la invitación oficial de Google Calendar
                    {submittedRequest.modality === 'videoconsulta' ? ' con el enlace de Google Meet' : ''} a{' '}
                    <strong>{submittedRequest.patientEmail}</strong>.
                  </>
                ) : (
                  <>Recepción te enviará la confirmación por WhatsApp o llamada.</>
                )}
              </div>
            </div>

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
              <div className="booking-summary-meta">
                {submittedRequest.modality === 'videoconsulta' ? (
                  <>
                    <Video size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                    Videoconsulta por Google Meet
                  </>
                ) : (
                  <>
                    <MapPin size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                    Consulta presencial{clinicSettings.address ? ` · ${clinicSettings.address}` : ''}
                  </>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <a
                href={calendarUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm"
              >
                <CalendarPlus size={15} />
                Agregar recordatorio a Google Calendar
              </a>
              {confirmWaUrl && (
                <a
                  href={confirmWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-whatsapp btn-sm"
                >
                  <MessageCircle size={15} />
                  Avisar por WhatsApp a recepción
                </a>
              )}
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <MapPin size={15} />
                  Cómo llegar
                </a>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Listo
            </button>
          </div>
        </div>
      </div>
    );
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
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h3 id="booking-modal-title">
            {isReception ? 'Agendar cita desde el consultorio' : 'Solicitar cita médica'}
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

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitBooking(false);
          }}
        >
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
                <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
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
                      Pedir por WhatsApp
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
                  No necesitas cuenta ni iniciar sesión. Tu solicitud apartará este horario como <strong>Ocupado</strong> hasta que recepción te envíe la confirmación por WhatsApp o correo.
                </div>
              </div>
            )}

            {error && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                <div style={{ width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <AlertTriangle size={16} />
                    <span>{error}</span>
                  </div>
                  {conflicts.length > 0 && recurrence !== 'unica' && conflicts.length < previewDates.length && (
                    <div style={{ marginTop: '0.55rem' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={submitting}
                        onClick={() => void submitBooking(true)}
                      >
                        Saltar {conflicts.length} fecha(s) ocupadas y agendar las disponibles
                      </button>
                    </div>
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
              <div className="field-group" style={{ position: 'relative' }}>
                <label htmlFor="patient-name" className="field-label">
                  {isReception ? (
                    <>
                      <Search size={12} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
                      Nombre del paciente (autocompleta)
                    </>
                  ) : (
                    'Nombre completo'
                  )}
                </label>
                <input
                  id="patient-name"
                  type="text"
                  className="input"
                  value={patientName}
                  onChange={(e) => {
                    setPatientName(e.target.value);
                    if (isReception) setShowSuggestions(true);
                  }}
                  onBlur={() => window.setTimeout(() => setShowSuggestions(false), 180)}
                  placeholder="Ej. Rosa Méndez"
                  maxLength={100}
                  required
                  autoComplete="off"
                />
                {isReception && showSuggestions && suggestions.length > 0 && (
                  <div className="autocomplete-menu" role="listbox">
                    {suggestions.map((item, idx) => (
                      <button
                        key={`${item.patientName}-${item.patientPhone}-${idx}`}
                        type="button"
                        className="autocomplete-item"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applySuggestion(item);
                        }}
                      >
                        <strong>{item.patientName}</strong>
                        <span className="field-hint">
                          {[item.patientPhone, item.patientEmail].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="field-group">
                <label htmlFor="patient-phone" className="field-label">
                  Teléfono / WhatsApp
                </label>
                <input
                  id="patient-phone"
                  type="tel"
                  className="input"
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="Ej. 5555-1234"
                  maxLength={30}
                  required={!patientEmail.trim()}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="patient-email" className="field-label">
                Correo electrónico <span className="field-hint">(opcional — para recibir invitación directa en Google Calendar)</span>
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
                Si no proporcionas correo, la confirmación por WhatsApp incluirá un enlace de 1 toque para guardar la cita en tu Google Calendar.
              </span>
            </div>

            <div className="field-group">
              <span className="field-label">Modalidad de consulta</span>
              <div className="admin-status-bar">
                <button
                  type="button"
                  className={`btn btn-sm ${modality === 'presencial' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setModality('presencial')}
                >
                  <MapPin size={14} /> Presencial
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${modality === 'videoconsulta' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setModality('videoconsulta')}
                >
                  <Video size={14} /> Videoconsulta (Google Meet)
                </button>
              </div>
              {modality === 'videoconsulta' && (
                <span className="field-hint">
                  Al crear o actualizar el evento en Google Calendar se generará automáticamente el enlace de Google Meet.
                </span>
              )}
            </div>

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
                    {(isReception ? [2, 3, 4, 6, 8, 10, 12] : [2, 3, 4, 6, 8]).map((n) => (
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
                placeholder="Ej. Control mensual, consulta general, seguimiento..."
                maxLength={300}
                required
              />
            </div>

            {isReception && (
              <div className="field-group">
                <label htmlFor="reception-notes" className="field-label">
                  Notas compartidas (médico y recepción) <span className="field-hint">(opcional)</span>
                </label>
                <input
                  id="reception-notes"
                  type="text"
                  className="input"
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Ej. Traer exámenes previos, paciente adulto mayor..."
                  maxLength={400}
                />
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button id="confirm-booking-btn" type="submit" className="btn btn-primary" disabled={submitting}>
              <CheckCircle2 size={15} />
              {submitting
                ? 'Guardando...'
                : isReception
                ? recurrence === 'unica'
                  ? 'Agendar cita confirmada'
                  : `Agendar ${occurrences} citas confirmadas`
                : 'Enviar solicitud de cita'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
