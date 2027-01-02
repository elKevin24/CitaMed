import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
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
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Repeat,
  Save,
  Trash2,
  User as UserIcon,
  Video,
  X,
} from 'lucide-react';
import type { Appointment, AppointmentStatus, ClinicSettings, SlotAvailability, Specialty } from '../types';
import {
  addDaysIso,
  buildSlotId,
  formatLongDate,
  generateTimeSlots,
  getRecurrenceLabel,
  getStatusLabel,
  getTodayIso,
  getWeekDays,
  isPastSlot,
} from '../utils/schedule';
import {
  buildPatientEmailConfirmationUrl,
  buildPatientWhatsAppConfirmationUrl,
} from '../utils/whatsapp';

interface DragDropCalendarProps {
  isStaff: boolean;
  clinicSettings: ClinicSettings;
  specialties: Specialty[];
  loadingSpecialties?: boolean;
  specialtiesError?: string | null;
  selectedDate: string;
  onSelectedDateChange: (nextDate: string) => void;
  calendarMode: 'day' | 'week';
  onCalendarModeChange: (mode: 'day' | 'week') => void;
  selectedSpecialtyId: string;
  onSelectedSpecialtyIdChange: (id: string) => void;
  appointments: Appointment[];
  slotMap: Map<string, SlotAvailability>;
  loadingSlots?: boolean;
  calendarConnected: boolean;
  onDropReschedule: (
    appointment: Appointment,
    target: { date: string; time: string; specialtyId: string }
  ) => Promise<void>;
  onQuickBookSlot: (target: { specialty: Specialty; date: string; time: string }) => void;
  onOpenRescheduleModal: (appointment: Appointment) => void;
  onOpenCloseDay?: () => void;
  onOpenClinicalChart?: (appointment: Appointment) => void;
  onUpdateAppointment?: (
    appointmentId: string,
    payload: { status?: AppointmentStatus; adminNotes?: string }
  ) => Promise<void>;
  onRequestCalendarSync?: (appointment: Appointment) => void;
  onRequestCalendarDelete?: (appointment: Appointment) => void;
}

export function DragDropCalendar({
  isStaff,
  clinicSettings,
  specialties,
  loadingSpecialties = false,
  specialtiesError = null,
  selectedDate,
  onSelectedDateChange,
  calendarMode,
  onCalendarModeChange,
  selectedSpecialtyId,
  onSelectedSpecialtyIdChange,
  appointments,
  slotMap,
  loadingSlots = false,
  calendarConnected,
  onDropReschedule,
  onQuickBookSlot,
  onOpenRescheduleModal,
  onOpenCloseDay,
  onOpenClinicalChart,
  onUpdateAppointment,
  onRequestCalendarSync,
  onRequestCalendarDelete,
}: DragDropCalendarProps) {
  const [draggingAppt, setDraggingAppt] = useState<Appointment | null>(null);
  const draggingApptRef = useRef<Appointment | null>(null);
  const [pickingMoveAppt, setPickingMoveAppt] = useState<Appointment | null>(null);
  const [hoverCellKey, setHoverCellKey] = useState<string | null>(null);
  const [touchGhost, setTouchGhost] = useState<{ x: number; y: number; label: string } | null>(null);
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
    if (specialties.length === 1) {
      const s = specialties[0];
      return generateTimeSlots(s.startHour, s.endHour, s.durationMinutes);
    }
    return generateTimeSlots(8, 17, 30);
  }, [calendarMode, selectedSpecialty, specialties]);

  const detailAppt = useMemo(
    () => appointments.find((a) => a.id === detailApptId) || null,
    [appointments, detailApptId]
  );

  const activeMoveAppt = draggingAppt || pickingMoveAppt;

  function openDetail(appt: Appointment) {
    if (pickingMoveAppt || !isStaff) return;
    setDetailApptId(appt.id);
    setNotesDraft(appt.adminNotes || '');
  }

  function isSlotValidForSpecialty(spec: Specialty, time: string): boolean {
    const valid = generateTimeSlots(spec.startHour, spec.endHour, spec.durationMinutes);
    return valid.includes(time);
  }

  function canDragAppointment(appt: Appointment): boolean {
    if (!isStaff) return false;
    return appt.status !== 'completada' && appt.status !== 'cancelada';
  }

  function canDropOnTarget(appt: Appointment | null, dateIso: string, time: string, slotId: string, isOccupied: boolean): boolean {
    if (!appt || !isStaff || isOccupied || appt.slotId === slotId) return false;
    if (isPastSlot(dateIso, time)) return false;
    return true;
  }

  async function executeMove(
    appt: Appointment,
    target: { specialtyId: string; date: string; time: string }
  ) {
    const targetSlotId = buildSlotId(target.specialtyId, target.date, target.time);
    if (targetSlotId === appt.slotId || isPastSlot(target.date, target.time)) return;
    if (slotMap.has(targetSlotId) || activeAppointmentsBySlot.has(targetSlotId)) return;

    setMovingApptId(appt.id);
    try {
      await onDropReschedule(appt, {
        date: target.date,
        time: target.time,
        specialtyId: target.specialtyId,
      });
    } finally {
      setMovingApptId(null);
    }
  }

  const executeMoveRef = useRef(executeMove);
  executeMoveRef.current = executeMove;

  async function handleCellDrop(
    target: { specialty: Specialty; date: string; time: string },
    droppedId?: string
  ) {
    setHoverCellKey(null);
    const appt =
      draggingApptRef.current ||
      draggingAppt ||
      (droppedId ? appointments.find((a) => a.id === droppedId) || null : null);
    draggingApptRef.current = null;
    setDraggingAppt(null);
    setPickingMoveAppt(null);
    if (!appt) return;
    await executeMove(appt, { specialtyId: target.specialty.id, date: target.date, time: target.time });
  }

  const isTouchDragging = Boolean(touchGhost);
  useEffect(() => {
    if (!isTouchDragging) return undefined;
    function handlePointerMove(e: PointerEvent) {
      setTouchGhost((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const cellEl = el?.closest('[data-cal-cell]') as HTMLElement | null;
      setHoverCellKey(cellEl?.getAttribute('data-cal-cell') || null);
    }
    function handlePointerUp(e: PointerEvent) {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const cellEl = el?.closest('[data-cal-cell]') as HTMLElement | null;
      const cellKey = cellEl?.getAttribute('data-cal-cell') || null;
      const appt = draggingApptRef.current;
      setTouchGhost(null);
      setHoverCellKey(null);
      draggingApptRef.current = null;
      setDraggingAppt(null);
      if (appt && cellKey) {
        const [specialtyId, date, time] = cellKey.split('|');
        if (specialtyId && date && time) {
          void executeMoveRef.current(appt, { specialtyId, date, time });
        }
      }
    }
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isTouchDragging]);

  function renderCell(spec: Specialty, dateIso: string, time: string) {
    const cellKey = `${spec.id}|${dateIso}|${time}`;
    const slotId = buildSlotId(spec.id, dateIso, time);
    if (!isSlotValidForSpecialty(spec, time)) {
      return (
        <div key={cellKey} className="cal-cell cal-cell-closed">
          <span className="cal-closed-label">Fuera de horario</span>
        </div>
      );
    }

    const appt = isStaff ? activeAppointmentsBySlot.get(slotId) : undefined;
    const slotEntry = slotMap.get(slotId);
    const isBlocked = slotEntry?.status === 'blocked' && !appt;
    const isOccupied = Boolean(appt || slotEntry);
    const isPast = isPastSlot(dateIso, time);
    const isDragTarget = hoverCellKey === cellKey;
    const canDropHere = canDropOnTarget(activeMoveAppt, dateIso, time, slotId, isOccupied);

    return (
      <div
        key={cellKey}
        data-cal-cell={cellKey}
        className={`cal-cell ${
          isDragTarget && canDropHere
            ? 'cal-cell-drop-ok'
            : pickingMoveAppt && canDropHere
            ? 'cal-cell-pick-available'
            : ''
        } ${isDragTarget && activeMoveAppt && !canDropHere ? 'cal-cell-drop-blocked' : ''} ${
          isBlocked ? 'cal-cell-blocked' : ''
        }`}
        onDragEnter={(e) => {
          if (!draggingApptRef.current) return;
          e.preventDefault();
          setHoverCellKey(cellKey);
        }}
        onDragOver={(e) => {
          if (!draggingApptRef.current) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = canDropHere ? 'move' : 'none';
          if (hoverCellKey !== cellKey) setHoverCellKey(cellKey);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          if (hoverCellKey === cellKey) setHoverCellKey(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          void handleCellDrop({ specialty: spec, date: dateIso, time }, e.dataTransfer.getData('text/plain'));
        }}
      >
        {appt ? (
          <div
            draggable={canDragAppointment(appt) && movingApptId !== appt.id}
            onDragStart={(e) => {
              if (!canDragAppointment(appt)) return e.preventDefault();
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', appt.id);
              draggingApptRef.current = appt;
              setDraggingAppt(appt);
              setPickingMoveAppt(null);
            }}
            onDragEnd={() => {
              draggingApptRef.current = null;
              setDraggingAppt(null);
              setHoverCellKey(null);
            }}
            onClick={() => openDetail(appt)}
            className={`cal-appt-card cal-appt-${appt.status} ${
              appt.needsReschedule ? 'cal-appt-needs-reschedule' : ''
            } ${draggingAppt?.id === appt.id || pickingMoveAppt?.id === appt.id ? 'cal-appt-dragging' : ''}`}
          >
            <div className="cal-appt-top">
              {canDragAppointment(appt) && (
                <span
                  className="cal-appt-grip"
                  aria-hidden="true"
                  onPointerDown={(e) => {
                    if (e.pointerType !== 'touch') return;
                    e.stopPropagation();
                    draggingApptRef.current = appt;
                    setDraggingAppt(appt);
                    setTouchGhost({ x: e.clientX, y: e.clientY, label: `${appt.patientName} (${appt.time})` });
                  }}
                >
                  <GripVertical size={14} />
                </span>
              )}
              <span className="cal-appt-name">
                {movingApptId === appt.id ? 'Moviendo...' : appt.patientName}
              </span>
              {appt.googleCalendarEventId && (
                <CalendarCheck2 size={13} className="cal-sync-icon" aria-label="En Google Calendar" />
              )}
              {canDragAppointment(appt) && (
                <button
                  type="button"
                  className="cal-move-icon-btn"
                  title="Mover a otro horario"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPickingMoveAppt((prev) => (prev?.id === appt.id ? null : appt));
                  }}
                >
                  <ArrowRightLeft size={12} />
                </button>
              )}
            </div>
            <div className="cal-appt-meta">
              <span>{appt.needsReschedule ? 'Reprogramar' : getStatusLabel(appt.status)}</span>
              {appt.occurrenceTotal && appt.occurrenceTotal > 1 && (
                <span className="cal-appt-repeat">
                  <Repeat size={10} /> {appt.occurrenceIndex}/{appt.occurrenceTotal}
                </span>
              )}
            </div>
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
        ) : isPast ? (
          <div className="cal-cell-closed" style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
            <span className="cal-closed-label">Pasado</span>
          </div>
        ) : (
          <button
            type="button"
            className="cal-empty-btn"
            onClick={() => {
              if (pickingMoveAppt) {
                if (!canDropHere) return;
                const toMove = pickingMoveAppt;
                setPickingMoveAppt(null);
                void executeMove(toMove, { specialtyId: spec.id, date: dateIso, time });
              } else {
                onQuickBookSlot({ specialty: spec, date: dateIso, time });
              }
            }}
          >
            {isDragTarget && canDropHere ? (
              <span className="cal-drop-hint">Soltar aquí ({time})</span>
            ) : pickingMoveAppt && canDropHere ? (
              <span className="cal-drop-hint">Mover aquí ({time})</span>
            ) : (
              <span className="cal-plus-hint">
                <Plus size={13} /> {isStaff ? 'Agendar' : 'Solicitar'}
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
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSelectedDateChange(getTodayIso())}>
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
              id="calendar-date-picker"
              type="date"
              aria-label="Seleccionar fecha"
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
          {calendarMode === 'week' && specialties.length > 1 && (
            <select
              id="cal-week-specialty"
              className="select"
              style={{ width: 'auto', minWidth: 215, padding: '0.42rem 0.7rem', fontSize: '0.85rem' }}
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
          {isStaff && onOpenCloseDay && (
            <button
              id="open-close-day-btn"
              type="button"
              className="btn btn-danger-soft btn-sm"
              onClick={onOpenCloseDay}
            >
              <AlertTriangle size={14} />
              Cerrar día por imprevisto
            </button>
          )}
        </div>
      </div>

      {activeMoveAppt ? (
        <div className="alert alert-info" style={{ alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ArrowRightLeft size={16} />
            <span>
              Moviendo cita de <strong>{activeMoveAppt.patientName}</strong> ({activeMoveAppt.time}) — haz clic o suelta en un bloque libre.
            </span>
          </div>
          {pickingMoveAppt && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPickingMoveAppt(null)}>
              Cancelar movimiento
            </button>
          )}
        </div>
      ) : (
        <div className="cal-instructions">
          <GripVertical size={15} color="var(--brand)" />
          <span>
            {isStaff ? (
              <>
                <strong>Drag &amp; Drop activo:</strong> haz clic en un espacio libre para agendar por llamada/WhatsApp, o arrastra una cita para reagendar al instante.
              </>
            ) : (
              <>
                <strong>Disponibilidad en tiempo real:</strong> toca cualquier bloque libre para solicitar tu cita (sin crear cuenta) o pedirla por WhatsApp / llamada.
              </>
            )}
          </span>
        </div>
      )}

      {loadingSpecialties || (loadingSlots && specialties.length === 0) ? (
        <div className="skeleton-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="skeleton-box" />
          ))}
        </div>
      ) : specialtiesError ? (
        <div className="empty-state" style={{ borderStyle: 'solid' }}>
          <AlertTriangle size={24} color="#b45309" style={{ marginBottom: '0.4rem' }} />
          <h3>No se pudo cargar la disponibilidad</h3>
          <p>{specialtiesError}</p>
        </div>
      ) : specialties.length === 0 ? (
        <div className="empty-state" style={{ borderStyle: 'solid' }}>
          <h3>Sin doctores configurados para mostrar</h3>
          <p>Aún no hay médicos o especialidades disponibles en esta vista. Verifica tu conexión o recarga la página.</p>
        </div>
      ) : (
        <div className="cal-scroll-wrap">
          {calendarMode === 'day' ? (
            <div
              className={`cal-grid ${draggingAppt ? 'cal-grid-dragging' : ''}`}
              style={{ gridTemplateColumns: `72px repeat(${specialties.length}, minmax(175px, 1fr))` }}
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
              className={`cal-grid ${draggingAppt ? 'cal-grid-dragging' : ''}`}
              style={{ gridTemplateColumns: `72px repeat(${weekDays.length}, minmax(150px, 1fr))` }}
            >
              <div className="cal-corner tabular">Hora</div>
              {weekDays.map((day) => (
                <div key={day.iso} className={`cal-col-header ${day.isToday ? 'cal-col-today' : ''}`}>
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
      )}

      {touchGhost && (
        <div className="cal-touch-ghost" style={{ left: `${touchGhost.x}px`, top: `${touchGhost.y}px` }}>
          <GripVertical size={13} />
          <span>{touchGhost.label}</span>
        </div>
      )}

      {detailAppt && isStaff && onUpdateAppointment && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingDetail) setDetailApptId(null);
          }}
        >
          <div className="modal" style={{ maxWidth: 540 }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3>{detailAppt.patientName}</h3>
                <span className={`badge badge-${detailAppt.status}`}>{getStatusLabel(detailAppt.status)}</span>
                {detailAppt.needsReschedule && <span className="badge badge-reschedule">Por reprogramar</span>}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetailApptId(null)} aria-label="Cerrar detalle de cita">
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
                    Serie {getRecurrenceLabel(detailAppt.recurrence)} ({detailAppt.occurrenceIndex}/{detailAppt.occurrenceTotal})
                  </div>
                )}
                {detailAppt.modality === 'videoconsulta' && (
                  <div className="booking-summary-meta" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                    <Video size={13} color="#0f766e" />
                    <span>Videoconsulta (Google Meet)</span>
                    {detailAppt.meetUrl && (
                      <a
                        href={detailAppt.meetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-primary btn-sm"
                        style={{ padding: '0.18rem 0.5rem', fontSize: '0.75rem' }}
                      >
                        Unirse a Meet
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="appointment-details">
                <span className="appointment-detail-item">
                  <UserIcon size={14} /> {detailAppt.patientName}
                </span>
                {detailAppt.patientPhone && (
                  <span className="appointment-detail-item tabular">
                    <Phone size={14} /> {detailAppt.patientPhone}
                  </span>
                )}
                {detailAppt.patientEmail ? (
                  <span className="appointment-detail-item">
                    <Mail size={14} /> {detailAppt.patientEmail}
                  </span>
                ) : (
                  <span className="field-hint">Sin correo (agendada por llamada/presencial)</span>
                )}
              </div>

              <p className="appointment-reason" style={{ margin: 0 }}>
                <strong>Motivo:</strong> {detailAppt.reason}
              </p>

              <div className="field-group">
                <label htmlFor="detail-notes" className="field-label">
                  Notas compartidas (médico y secretarias)
                </label>
                <div className="admin-notes-box" style={{ marginTop: 0 }}>
                  <input
                    id="detail-notes"
                    type="text"
                    className="input"
                    value={notesDraft}
                    maxLength={400}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Seguimiento, indicaciones, observaciones..."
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
                    <Save size={14} /> Guardar
                  </button>
                </div>
                {detailAppt.notesUpdatedBy && (
                  <span className="field-hint">
                    Última edición: {detailAppt.notesUpdatedBy}
                    {detailAppt.notesUpdatedAt ? ` · ${new Date(detailAppt.notesUpdatedAt).toLocaleString('es-GT')}` : ''}
                  </span>
                )}
              </div>

              <div className="field-group">
                <span className="field-label">Estado</span>
                <div className="admin-status-bar">
                  {(['pendiente', 'confirmada', 'en_consulta', 'completada', 'cancelada'] as AppointmentStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={savingDetail || detailAppt.status === st}
                      className={`btn btn-sm ${
                        detailAppt.status === st ? 'btn-primary' : st === 'cancelada' ? 'btn-danger-soft' : 'btn-secondary'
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
                  ))}
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">Confirmación y Google Calendar</span>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {buildPatientWhatsAppConfirmationUrl(
                    detailAppt,
                    clinicSettings,
                    specialties.find((s) => s.id === detailAppt.specialtyId)?.durationMinutes || 30
                  ) && (
                    <a
                      href={buildPatientWhatsAppConfirmationUrl(
                        detailAppt,
                        clinicSettings,
                        specialties.find((s) => s.id === detailAppt.specialtyId)?.durationMinutes || 30
                      )!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-whatsapp btn-sm"
                    >
                      <MessageCircle size={14} /> WhatsApp + enlace Calendar
                    </a>
                  )}
                  {buildPatientEmailConfirmationUrl(
                    detailAppt,
                    clinicSettings,
                    specialties.find((s) => s.id === detailAppt.specialtyId)?.durationMinutes || 30
                  ) && (
                    <a
                      href={buildPatientEmailConfirmationUrl(
                        detailAppt,
                        clinicSettings,
                        specialties.find((s) => s.id === detailAppt.specialtyId)?.durationMinutes || 30
                      )!}
                      className="btn btn-secondary btn-sm"
                    >
                      <Mail size={14} /> Enviar por correo
                    </a>
                  )}
                  {onRequestCalendarSync && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRequestCalendarSync(detailAppt)}>
                      <CalendarCheck2 size={14} />
                      {detailAppt.googleCalendarEventId ? 'Actualizar en Calendar' : 'Invitar por Google Calendar'}
                    </button>
                  )}
                  {detailAppt.googleCalendarEventId && onRequestCalendarDelete && (
                    <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => onRequestCalendarDelete(detailAppt)}>
                      <Trash2 size={14} /> Quitar de Calendar
                    </button>
                  )}
                  {!calendarConnected && onRequestCalendarSync && (
                    <span className="field-hint">Al confirmar te pedirá autorizar Google Calendar una vez.</span>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-footer">
              {onOpenClinicalChart && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    const target = detailAppt;
                    setDetailApptId(null);
                    onOpenClinicalChart(target);
                  }}
                >
                  Abrir ficha / triaje
                </button>
              )}
              {canDragAppointment(detailAppt) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const target = detailAppt;
                    setDetailApptId(null);
                    onOpenRescheduleModal(target);
                  }}
                >
                  <RefreshCw size={15} /> Reagendar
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
