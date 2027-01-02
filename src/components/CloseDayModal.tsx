import { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  MessageCircle,
  X,
} from 'lucide-react';
import type { Appointment, ClinicSettings, Specialty } from '../types';
import { formatLongDate, getTodayIso } from '../utils/schedule';
import { buildEmergencyClosureWhatsAppUrl } from '../utils/whatsapp';

interface CloseDayModalProps {
  specialties: Specialty[];
  defaultSpecialtyId: string;
  defaultDate: string;
  clinicSettings: ClinicSettings;
  onClose: () => void;
  onExecute: (payload: {
    specialtyId: string;
    date: string;
    range: 'all' | 'morning' | 'afternoon';
    action: 'reschedule' | 'cancel';
    blockLabel: string;
  }) => Promise<{ affected: Appointment[]; blockLabel: string; action: 'reschedule' | 'cancel'; blockedSlots: number }>;
  onRequestCalendarDelete: (appointment: Appointment) => void;
}

export function CloseDayModal({
  specialties,
  defaultSpecialtyId,
  defaultDate,
  clinicSettings,
  onClose,
  onExecute,
  onRequestCalendarDelete,
}: CloseDayModalProps) {
  const [specialtyId, setSpecialtyId] = useState(defaultSpecialtyId || specialties[0]?.id || '');
  const [date, setDate] = useState(defaultDate || getTodayIso());
  const [range, setRange] = useState<'all' | 'morning' | 'afternoon'>('all');
  const [action, setAction] = useState<'reschedule' | 'cancel'>('reschedule');
  const [blockLabel, setBlockLabel] = useState('Agenda cerrada por fuerza mayor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    affected: Appointment[];
    blockLabel: string;
    action: 'reschedule' | 'cancel';
    blockedSlots: number;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await onExecute({
        specialtyId,
        date,
        range,
        action,
        blockLabel: blockLabel.trim() || 'Agenda cerrada por fuerza mayor',
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cerrar el día.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-day-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h3 id="close-day-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={18} color="#b45309" />
            {result ? 'Día cerrado — Notificar afectados' : 'Cerrar día por imprevisto'}
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy} aria-label="Cerrar ventana">
            <X size={18} />
          </button>
        </div>

        {!result ? (
          <form onSubmit={handleSubmit}>
            <div className="modal-body">
              <div className="alert alert-info" style={{ marginBottom: 0 }}>
                <div>
                  Esta acción bloquea los horarios libres del médico para que no entren nuevas solicitudes y gestiona las citas ya agendadas ese día. La etiqueta pública <strong>no expone motivos personales</strong> del doctor.
                </div>
              </div>

              {error && (
                <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                  <div>{error}</div>
                </div>
              )}

              <div className="form-row-2">
                <div className="field-group">
                  <label htmlFor="close-day-spec" className="field-label">
                    Médico / Especialidad
                  </label>
                  <select
                    id="close-day-spec"
                    className="select"
                    value={specialtyId}
                    onChange={(e) => setSpecialtyId(e.target.value)}
                  >
                    {specialties.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.doctorName} ({s.name})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="close-day-date" className="field-label">
                    Fecha
                  </label>
                  <input
                    id="close-day-date"
                    type="date"
                    className="input"
                    min={getTodayIso()}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">Jornada a cerrar</span>
                <div className="admin-status-bar">
                  {[
                    { value: 'all', label: 'Todo el día' },
                    { value: 'morning', label: 'Solo mañana' },
                    { value: 'afternoon', label: 'Solo tarde' },
                  ].map((r) => (
                    <button
                      key={r.value}
                      type="button"
                      className={`btn btn-sm ${range === r.value ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setRange(r.value as 'all' | 'morning' | 'afternoon')}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">¿Qué hacer con las citas ya agendadas ese día?</span>
                <div className="admin-status-bar">
                  <button
                    type="button"
                    className={`btn btn-sm ${action === 'reschedule' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setAction('reschedule')}
                  >
                    <Calendar size={14} />
                    Mover a "Por reprogramar" (Recomendado)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${action === 'cancel' ? 'btn-danger-soft' : 'btn-secondary'}`}
                    onClick={() => setAction('cancel')}
                  >
                    <Ban size={14} />
                    Cancelar todas
                  </button>
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="close-day-label" className="field-label">
                  Etiqueta pública del bloqueo
                </label>
                <input
                  id="close-day-label"
                  type="text"
                  className="input"
                  value={blockLabel}
                  onChange={(e) => setBlockLabel(e.target.value)}
                  maxLength={80}
                  placeholder="Ej. Agenda cerrada por fuerza mayor"
                  required
                />
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
                Cancelar
              </button>
              <button id="confirm-close-day-btn" type="submit" className="btn btn-danger-soft" disabled={busy}>
                {busy ? 'Cerrando agenda...' : 'Confirmar cierre'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="modal-body">
              <div className="alert alert-success" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <CheckCircle2 size={17} />
                  <span>
                    Se bloquearon <strong>{result.blockedSlots}</strong> bloques del {formatLongDate(date)}.{' '}
                    {result.affected.length === 0
                      ? 'No había citas afectadas.'
                      : `${result.affected.length} cita(s) fueron marcadas como ${
                          result.action === 'cancel' ? 'canceladas' : 'por reprogramar'
                        }.`}
                  </span>
                </div>
              </div>

              {result.affected.length > 0 && (
                <div className="appointments-stack">
                  {result.affected.map((appt) => {
                    const waUrl = buildEmergencyClosureWhatsAppUrl(appt, clinicSettings, result.blockLabel);
                    return (
                      <div key={appt.id} className="pending-item">
                        <div className="pending-item-info">
                          <strong>
                            {appt.time} · {appt.patientName}
                          </strong>
                          <span className="field-hint">
                            {appt.patientPhone || appt.patientEmail || 'Sin teléfono ni correo'}
                          </span>
                        </div>
                        <div className="pending-item-actions">
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-whatsapp btn-sm"
                            >
                              <MessageCircle size={14} />
                              Avisar por WhatsApp
                            </a>
                          )}
                          {appt.googleCalendarEventId && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => onRequestCalendarDelete(appt)}
                            >
                              <CalendarCheck2 size={14} />
                              Cancelar en GCal
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Listo
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
