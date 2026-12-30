import { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GripVertical,
  Lock,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Repeat,
  Save,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { Appointment, AppointmentStatus, SlotAvailability, Specialty } from '../types';
import {
  addDaysIso,
  buildSlotId,
  formatLongDate,
  generateTimeSlots,
  getRecurrenceLabel,
  getStatusLabel,
  getTodayIso,
  getWeekDays,
} from '../utils/schedule';

interface DragDropCalendarProps {
  specialties: Specialty[];
  selectedDate: string;
  onSelectedDateChange: (nextDate: string) => void;
  calendarMode: 'day' | 'week';
  onCalendarModeChange: (mode: 'day' | 'week') => void;
  selectedSpecialtyId: string;
  onSelectedSpecialtyIdChange: (id: string) => void;
  appointments: Appointment[];
  slotMap: Map<string, SlotAvailability>;
  calendarConnected: boolean;
  onDropReschedule: (
    appointment: Appointment,
    target: { date: string; time: string; specialtyId: string }
  ) => Promise<void>;
  onQuickBookSlot: (target: { specialty: Specialty; date: string; time: string }) => void;
  onOpenRescheduleModal: (appointment: Appointment) => void;
  onUpdateAppointment: (
    appointmentId: string,
    payload: { status?: AppointmentStatus; adminNotes?: string }
  ) => Promise<void>;
  onRequestCalendarSync: (appointment: Appointment) => void;
  onRequestCalendarDelete: (appointment: Appointment) => void;
}

export function DragDropCalendar({
  specialties,
  selectedDate,
  onSelectedDateChange,
  calendarMode,
  onCalendarModeChange,
  selectedSpecialtyId,
  onSelectedSpecialtyIdChange,
  appointments,
  slotMap,
  calendarConnected,
  onDropReschedule,
  onQuickBookSlot,
  onOpenRescheduleModal,
  onUpdateAppointment,
  onRequestCalendarSync,
  onRequestCalendarDelete,
}: DragDropCalendarProps) {
  const [draggingAppt, setDraggingAppt] = useState<Appointment | null>(null);
  const [hoverCellKey, setHoverCellKey] = useState<string | null>(null);
  const [movingApptId, setMovingApptId] = useState<string | null>(null);
  const [detailApptId, setDetailApptId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<string>('');
  const [savingDetail, setSavingDetail] = useState(false);

  const selectedSpecialty = useMemo(
    () => specialties.find((s) => s.id === selectedSpecialtyId) || specialties[0] || null,
    [specialties, selectedSpecialtyId]
  );

  const weekDays = useMemo(() => getWeekDays(selectedDate, 6), [selectedDate]);

  const activeAppointmentsBySlot = useMemo(() => {
    const map = new Map<string, Appointment>();
    for (const appt of appointments) {
      if (appt.status === 'cancelada') continue;
      map.set(appt.slotId, appt);
    }
    return map;
  }, [appointments]);

  const allDayTimes = useMemo(() => {
    if (calendarMode === 'week' && selectedSpecialty) {
      return generateTimeSlots(
        selectedSpecialty.startHour,
        selectedSpecialty.endHour,
        selectedSpecialty.durationMinutes
      );
    }
    // Union of all specialty hours for day view
    return generateTimeSlots(8, 17, 30);
  }, [calendarMode, selectedSpecialty]);

  const detailAppt = useMemo(
    () => appointments.find((a) => a.id === detailApptId) || null,
    [appointments, detailApptId]
  );

  function openDetail(appt: Appointment) {
    setDetailApptId(appt.id);
    setNotesDraft(appt.adminNotes || '');
  }

  function isSlotValidForSpecialty(spec: Specialty, time: string): boolean {
    const valid = generateTimeSlots(spec.startHour, spec.endHour, spec.durationMinutes);
    return valid.includes(time);
  }

  async function handleCellDrop(target: { specialty: Specialty; date: string; time: string }) {
    setHoverCellKey(null);
    if (!draggingAppt) return;
    const appt = draggingAppt;
    setDraggingAppt(null);

    const targetSlotId = buildSlotId(target.specialty.id, target.date, target.time);
    if (targetSlotId === appt.slotId) return;
    if (slotMap.has(targetSlotId) || activeAppointmentsBySlot.has(targetSlotId)) return;

    setMovingApptId(appt.id);
    try {
      await onDropReschedule(appt, {
        date: target.date,
        time: target.time,
        specialtyId: target.specialty.id,
      });
    } finally {
      setMovingApptId(null);
    }
  }

  function renderCell(spec: Specialty, dateIso: string, time: string) {
    const cellKey = `${spec.id}|${dateIso}|${time}`;
    const slotId = buildSlotId(spec.id, dateIso, time);
    const inHours = isSlotValidForSpecialty(spec, time);

    if (!inHours) {
      return (
        <div key={cellKey} className="cal-cell cal-cell-closed">
          <span className="cal-closed-label">Fuera de horario</span>
        </div>
      );
    }

    const appt = activeAppointmentsBySlot.get(slotId);
    const slotEntry = slotMap.get(slotId);
    const isBlocked = slotEntry?.status === 'blocked' && !appt;
    const isOccupied = Boolean(appt || slotEntry);
    const isDragTarget = hoverCellKey === cellKey;
    const canDropHere =
      Boolean(draggingAppt) &&
      !isOccupied &&
      draggingAppt?.slotId !== slotId;

    return (
      <div
        key={cellKey}
        className={`cal-cell ${isDragTarget && canDropHere ? 'cal-cell-drop-ok' : ''} ${
          isDragTarget && draggingAppt && !canDropHere ? 'cal-cell-drop-blocked' : ''
        } ${isBlocked ? 'cal-cell-blocked' : ''}`}
        onDragOver={(e) => {
          if (!draggingAppt) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = canDropHere ? 'move' : 'none';
          if (hoverCellKey !== cellKey) setHoverCellKey(cellKey);
        }}
        onDragLeave={() => {
          if (hoverCellKey === cellKey) setHoverCellKey(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          void handleCellDrop({ specialty: spec, date: dateIso, time });
        }}
      >
        {appt ? (
          <div
            draggable={appt.status !== 'completada' && movingApptId !== appt.id}
            onDragStart={(e) => {
              if (appt.status === 'completada') return;
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', appt.id);
              setDraggingAppt(appt);
            }}
            onDragEnd={() => {
              setDraggingAppt(null);
              setHoverCellKey(null);
            }}
            onClick={() => openDetail(appt)}
            className={`cal-appt-card cal-appt-${appt.status} ${
              draggingAppt?.id === appt.id ? 'cal-appt-dragging' : ''
            }`}
            title="Arrastra a otro horario para reagendar o haz clic para ver detalles"
          >
            <div className="cal-appt-top">
              <span className="cal-appt-grip" aria-hidden="true">
                <GripVertical size={13} />
              </span>
              <span className="cal-appt-name">{appt.patientName}</span>
              {appt.googleCalendarEventId && (
                <CalendarCheck2 size={13} className="cal-sync-icon" aria-label="Sincronizado en Google Calendar" />
              )}
            </div>
            <div className="cal-appt-meta">
              <span>{getStatusLabel(appt.status)}</span>
              {appt.occurrenceTotal && appt.occurrenceTotal > 1 && (
                <span className="cal-appt-repeat">
                  <Repeat size={10} /> {appt.occurrenceIndex}/{appt.occurrenceTotal}
                </span>
              )}
            </div>
            {appt.rescheduledFrom && (
              <div className="cal-appt-moved">Movida de {appt.rescheduledFrom.split(' ')[1]}</div>
            )}
          </div>
        ) : isBlocked ? (
          <div className="cal-blocked-pill">
            <Lock size={12} />
            <span>{slotEntry?.blockLabel || 'Bloqueado'}</span>
          </div>
        ) : slotEntry?.status === 'booked' ? (
          <div className="cal-booked-fallback">
            <Clock size={12} />
            <span>Ocupado</span>
          </div>
        ) : (
          <button
            type="button"
            className="cal-empty-btn"
            onClick={() => onQuickBookSlot({ specialty: spec, date: dateIso, time })}
          >
            {isDragTarget && canDropHere ? (
              <span className="cal-drop-hint">Soltar aquí ({time})</span>
            ) : (
              <span className="cal-plus-hint">
                <Plus size={13} /> Agendar
              </span>
            )}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <div className="cal-toolbar">
        <div className="cal-toolbar-left">
          <div className="nav-tabs" style={{ padding: '0.2rem' }}>
            <button
              id="cal-mode-day"
              type="button"
              className={`nav-tab ${calendarMode === 'day' ? 'active' : ''}`}
              onClick={() => onCalendarModeChange('day')}
            >
              Vista Día
            </button>
            <button
              id="cal-mode-week"
              type="button"
              className={`nav-tab ${calendarMode === 'week' ? 'active' : ''}`}
              onClick={() => onCalendarModeChange('week')}
            >
              Vista Semana
            </button>
          </div>

          <div className="cal-date-nav">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectedDateChange(addDaysIso(selectedDate, calendarMode === 'week' ? -7 : -1))}
              aria-label="Anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectedDateChange(getTodayIso())}
            >
              Hoy
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectedDateChange(addDaysIso(selectedDate, calendarMode === 'week' ? 7 : 1))}
              aria-label="Siguiente"
            >
              <ChevronRight size={16} />
            </button>
            <input
              type="date"
              className="input"
              style={{ width: 'auto', padding: '0.38rem 0.65rem', fontSize: '0.84rem' }}
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) onSelectedDateChange(e.target.value);
              }}
            />
          </div>
        </div>

        <div className="cal-toolbar-right">
          {calendarMode === 'week' && (
            <select
              id="cal-week-specialty"
              className="select"
              style={{ width: 'auto', minWidth: 210, padding: '0.42rem 0.7rem', fontSize: '0.85rem' }}
              value={selectedSpecialty?.id || ''}
              onChange={(e) => onSelectedSpecialtyIdChange(e.target.value)}
            >
              {specialties.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.doctorName}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="cal-instructions">
        <GripVertical size={15} color="var(--brand)" />
        <span>
          <strong>Drag &amp; Drop activo:</strong> arrastra cualquier cita de una hora a otra (ej. de <strong>11:00</strong> a <strong>09:00</strong> o <strong>12:00</strong>) para reagendar al instante, o haz clic en un espacio libre para agendar por teléfono.
        </span>
      </div>

      <div className="cal-scroll-wrap">
        {calendarMode === 'day' ? (
          <div
            className="cal-grid"
            style={{
              gridTemplateColumns: `72px repeat(${Math.max(1, specialties.length)}, minmax(175px, 1fr))`,
            }}
          >
            <div className="cal-corner tabular">Hora</div>
            {specialties.map((spec) => (
              <div key={spec.id} className="cal-col-header">
                <div className="cal-col-title">{spec.name}</div>
                <div className="cal-col-sub">{spec.doctorName}</div>
              </div>
            ))}

            {allDayTimes.map((time) => (
              <div key={time} className="cal-row-contents">
                <div className="cal-time-cell tabular">{time}</div>
                {specialties.map((spec) => renderCell(spec, selectedDate, time))}
              </div>
            ))}
          </div>
        ) : selectedSpecialty ? (
          <div
            className="cal-grid"
            style={{
              gridTemplateColumns: `72px repeat(${weekDays.length}, minmax(150px, 1fr))`,
            }}
          >
            <div className="cal-corner tabular">Hora</div>
            {weekDays.map((day) => (
              <div
                key={day.iso}
                className={`cal-col-header ${day.isToday ? 'cal-col-today' : ''}`}
              >
                <div className="cal-col-title" style={{ textTransform: 'capitalize' }}>
                  {day.weekdayShort} {day.dayNum}
                </div>
                <div className="cal-col-sub" style={{ textTransform: 'capitalize' }}>
                  {day.isToday ? 'Hoy' : day.monthShort}
                </div>
              </div>
            ))}

            {allDayTimes.map((time) => (
              <div key={time} className="cal-row-contents">
                <div className="cal-time-cell tabular">{time}</div>
                {weekDays.map((day) => renderCell(selectedSpecialty, day.iso, time))}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {detailAppt && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cal-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingDetail) setDetailApptId(null);
          }}
        >
          <div className="modal" style={{ maxWidth: 530 }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3 id="cal-detail-title">{detailAppt.patientName}</h3>
                <span className={`badge badge-${detailAppt.status}`}>{getStatusLabel(detailAppt.status)}</span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDetailApptId(null)}
                aria-label="Cerrar detalle"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div className="booking-summary">
                <div className="booking-summary-title">
                  {detailAppt.specialtyName} · {detailAppt.doctorName}
                </div>
                <div className="booking-summary-meta tabular">
                  <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                  {formatLongDate(detailAppt.date)} · {detailAppt.time}
                </div>
                {detailAppt.occurrenceTotal && detailAppt.occurrenceTotal > 1 && (
                  <div className="booking-summary-meta">
                    <Repeat size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                    Serie {getRecurrenceLabel(detailAppt.recurrence)} (sesión {detailAppt.occurrenceIndex} de {detailAppt.occurrenceTotal})
                  </div>
                )}
                {detailAppt.rescheduledFrom && (
                  <div className="booking-summary-meta">
                    Reagendada desde: {detailAppt.rescheduledFrom}
                  </div>
                )}
              </div>

              <div className="appointment-details">
                <span className="appointment-detail-item">
                  <UserIcon size={14} />
                  {detailAppt.patientName}
                </span>
                <span className="appointment-detail-item">
                  <Mail size={14} />
                  {detailAppt.patientEmail}
                </span>
                {detailAppt.patientPhone && (
                  <span className="appointment-detail-item tabular">
                    <Phone size={14} />
                    {detailAppt.patientPhone}
                  </span>
                )}
              </div>

              <p className="appointment-reason" style={{ margin: 0 }}>
                <strong>Motivo:</strong> {detailAppt.reason}
              </p>

              <div className="field-group">
                <label htmlFor="detail-notes" className="field-label">
                  Notas clínicas o de recepción
                </label>
                <div className="admin-notes-box" style={{ marginTop: 0 }}>
                  <input
                    id="detail-notes"
                    type="text"
                    className="input"
                    value={notesDraft}
                    maxLength={300}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Indicaciones o seguimiento..."
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={savingDetail}
                    onClick={async () => {
                      setSavingDetail(true);
                      try {
                        await onUpdateAppointment(detailAppt.id, { adminNotes: notesDraft });
                      } finally {
                        setSavingDetail(false);
                      }
                    }}
                  >
                    <Save size={14} />
                    Guardar
                  </button>
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">Estado de la consulta</span>
                <div className="admin-status-bar">
                  {(['pendiente', 'confirmada', 'en_consulta', 'completada', 'cancelada'] as AppointmentStatus[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={savingDetail || detailAppt.status === st}
                        className={`btn btn-sm ${
                          detailAppt.status === st
                            ? 'btn-primary'
                            : st === 'cancelada'
                            ? 'btn-danger-soft'
                            : 'btn-secondary'
                        }`}
                        onClick={async () => {
                          setSavingDetail(true);
                          try {
                            await onUpdateAppointment(detailAppt.id, { status: st });
                            if (st === 'cancelada') setDetailApptId(null);
                          } finally {
                            setSavingDetail(false);
                          }
                        }}
                      >
                        {st === 'confirmada' && <CheckCircle2 size={13} />}
                        {st === 'cancelada' && <Ban size={13} />}
                        {getStatusLabel(st)}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">Google Calendar</span>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onRequestCalendarSync(detailAppt)}
                  >
                    <CalendarCheck2 size={14} />
                    {detailAppt.googleCalendarEventId
                      ? 'Actualizar evento en Google Calendar'
                      : 'Crear evento e invitar paciente'}
                  </button>
                  {detailAppt.googleCalendarEventId && (
                    <button
                      type="button"
                      className="btn btn-danger-soft btn-sm"
                      onClick={() => onRequestCalendarDelete(detailAppt)}
                    >
                      <Trash2 size={14} />
                      Quitar de Calendar
                    </button>
                  )}
                  {!calendarConnected && (
                    <span className="field-hint">
                      Al confirmar te pedirá autorizar Google Calendar una vez.
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              {detailAppt.status !== 'completada' && detailAppt.status !== 'cancelada' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const target = detailAppt;
                    setDetailApptId(null);
                    onOpenRescheduleModal(target);
                  }}
                >
                  <RefreshCw size={15} />
                  Reagendar fecha / hora
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => setDetailApptId(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
