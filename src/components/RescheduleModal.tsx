import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { ArrowRight, Calendar, Clock, Repeat, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Appointment, SlotAvailability, Specialty } from '../types';
import {
  buildSlotId,
  formatLongDate,
  generateTimeSlots,
  getTodayIso,
} from '../utils/schedule';

interface RescheduleModalProps {
  appointment: Appointment;
  specialties: Specialty[];
  canChangeSpecialty: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    date: string;
    time: string;
    specialtyId: string;
    scope: 'single' | 'series';
  }) => Promise<void>;
}

export function RescheduleModal({
  appointment,
  specialties,
  canChangeSpecialty,
  onClose,
  onConfirm,
}: RescheduleModalProps) {
  const [specialtyId, setSpecialtyId] = useState(appointment.specialtyId);
  const [date, setDate] = useState(appointment.date);
  const [time, setTime] = useState(appointment.time);
  const [scope, setScope] = useState<'single' | 'series'>('single');
  const [daySlotsMap, setDaySlotsMap] = useState<Map<string, SlotAvailability>>(new Map());
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedSpecialty = useMemo(
    () => specialties.find((s) => s.id === specialtyId) || specialties[0] || null,
    [specialties, specialtyId]
  );

  const validTimes = useMemo(() => {
    if (!selectedSpecialty) return [];
    return generateTimeSlots(
      selectedSpecialty.startHour,
      selectedSpecialty.endHour,
      selectedSpecialty.durationMinutes
    );
  }, [selectedSpecialty]);

  useEffect(() => {
    let active = true;
    setLoadingSlots(true);
    const q = query(collection(db, 'slotAvailability'), where('date', '==', date), limit(100));
    getDocs(q)
      .then((snap) => {
        if (!active) return;
        const map = new Map<string, SlotAvailability>();
        for (const docSnap of snap.docs) {
          map.set(docSnap.id, {
            id: docSnap.id,
            ...(docSnap.data() as Omit<SlotAvailability, 'id'>),
          });
        }
        setDaySlotsMap(map);
        setLoadingSlots(false);
      })
      .catch((err) => {
        handleFirestoreError(err, OperationType.LIST, 'slotAvailability');
        if (active) setLoadingSlots(false);
      });
    return () => {
      active = false;
    };
  }, [date]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selectedSpecialty) return;
    setSubmitting(true);
    try {
      await onConfirm({
        date,
        time,
        specialtyId: selectedSpecialty.id,
        scope,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible reagendar la cita.');
    } finally {
      setSubmitting(false);
    }
  }

  const isRecurring = Boolean(appointment.seriesId && (appointment.occurrenceTotal || 1) > 1);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <h3 id="reschedule-modal-title">Reagendar cita</h3>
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
              <div className="booking-summary-title">
                {appointment.patientName} · {appointment.specialtyName}
              </div>
              <div className="booking-summary-meta tabular">
                <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                Actual: {formatLongDate(appointment.date)} · {appointment.time}
              </div>
              {(date !== appointment.date || time !== appointment.time || specialtyId !== appointment.specialtyId) && (
                <div className="booking-summary-meta tabular" style={{ color: 'var(--brand)', fontWeight: 700 }}>
                  <ArrowRight size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                  Nuevo horario: {formatLongDate(date)} · {time}
                </div>
              )}
            </div>

            {error && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                <div>{error}</div>
              </div>
            )}

            <div className="form-row-2">
              {canChangeSpecialty && (
                <div className="field-group">
                  <label htmlFor="reschedule-specialty" className="field-label">
                    Especialidad
                  </label>
                  <select
                    id="reschedule-specialty"
                    className="select"
                    value={specialtyId}
                    onChange={(e) => setSpecialtyId(e.target.value)}
                  >
                    {specialties.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.doctorName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field-group">
                <label htmlFor="reschedule-date" className="field-label">
                  Nueva fecha
                </label>
                <input
                  id="reschedule-date"
                  type="date"
                  className="input"
                  min={getTodayIso()}
                  value={date}
                  onChange={(e) => {
                    if (e.target.value) setDate(e.target.value);
                  }}
                />
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">
                <Clock size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                Selecciona la nueva hora disponible (ej. 09:00 o 12:00)
              </span>
              {loadingSlots ? (
                <div className="skeleton-grid">
                  <div className="skeleton-box" style={{ height: 42 }} />
                  <div className="skeleton-box" style={{ height: 42 }} />
                  <div className="skeleton-box" style={{ height: 42 }} />
                </div>
              ) : (
                <div className="compact-slots-grid tabular">
                  {validTimes.map((t) => {
                    const slotId = buildSlotId(specialtyId, date, t);
                    const existing = daySlotsMap.get(slotId);
                    const isCurrentSlot = slotId === appointment.slotId;
                    const disabled = Boolean(existing && !isCurrentSlot);
                    const selected = time === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={disabled}
                        className={`compact-slot-btn ${selected ? 'selected' : ''} ${
                          disabled ? 'taken' : ''
                        }`}
                        onClick={() => setTime(t)}
                      >
                        <span>{t}</span>
                        <small>
                          {isCurrentSlot ? 'Actual' : disabled ? (existing?.status === 'blocked' ? 'Bloq.' : 'Ocup.') : 'Libre'}
                        </small>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {isRecurring && (
              <div className="field-group">
                <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Repeat size={14} />
                  Cita parte de una serie recurrente ({appointment.occurrenceIndex}/{appointment.occurrenceTotal})
                </span>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${scope === 'single' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setScope('single')}
                  >
                    Mover solo esta cita
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${scope === 'series' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setScope('series')}
                  >
                    Mover esta y las sesiones futuras
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button id="confirm-reschedule-btn" type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Reagendando...' : 'Guardar nuevo horario'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
