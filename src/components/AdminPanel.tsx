import { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  Mail,
  Phone,
  Save,
  ShieldCheck,
  Unlock,
  User as UserIcon,
} from 'lucide-react';
import type { Appointment, AppointmentStatus, SlotAvailability, Specialty } from '../types';
import { buildSlotId, formatLongDate, generateTimeSlots, getTodayIso } from '../utils/schedule';

interface AdminPanelProps {
  specialties: Specialty[];
  appointments: Appointment[];
  loadingAppointments: boolean;
  adminDateFilter: string;
  onAdminDateFilterChange: (nextDate: string) => void;
  selectedDate: string;
  onSelectedDateChange: (nextDate: string) => void;
  slotMap: Map<string, SlotAvailability>;
  onUpdateAppointment: (
    appointmentId: string,
    payload: { status?: AppointmentStatus; adminNotes?: string }
  ) => Promise<void>;
  onBlockSlots: (payload: {
    specialtyId: string;
    date: string;
    times: string[];
    blockLabel?: string;
  }) => Promise<void>;
  onUnblockSlot: (slotId: string) => Promise<void>;
}

const STATUS_OPTIONS: { value: 'todas' | AppointmentStatus; label: string }[] = [
  { value: 'todas', label: 'Todas' },
  { value: 'pendiente', label: 'Pendientes' },
  { value: 'confirmada', label: 'Confirmadas' },
  { value: 'completada', label: 'Completadas' },
  { value: 'cancelada', label: 'Canceladas' },
];

export function AdminPanel({
  specialties,
  appointments,
  loadingAppointments,
  adminDateFilter,
  onAdminDateFilterChange,
  selectedDate,
  onSelectedDateChange,
  slotMap,
  onUpdateAppointment,
  onBlockSlots,
  onUnblockSlot,
}: AdminPanelProps) {
  const [subTab, setSubTab] = useState<'agenda' | 'disponibilidad'>('agenda');
  const [statusFilter, setStatusFilter] = useState<'todas' | AppointmentStatus>('todas');
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyApptId, setBusyApptId] = useState<string | null>(null);

  const [blockSpecialtyId, setBlockSpecialtyId] = useState<string>(specialties[0]?.id || 'medicina-general');
  const [blockLabel, setBlockLabel] = useState('Agenda cerrada');
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const activeBlockSpecialty =
    specialties.find((s) => s.id === blockSpecialtyId) || specialties[0] || null;

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (statusFilter !== 'todas' && a.status !== statusFilter) return false;
      return true;
    });
  }, [appointments, statusFilter]);

  const counts = useMemo(() => {
    return appointments.reduce(
      (acc, item) => {
        acc.total += 1;
        acc[item.status] += 1;
        return acc;
      },
      { total: 0, pendiente: 0, confirmada: 0, completada: 0, cancelada: 0 }
    );
  }, [appointments]);

  const daySlots = useMemo(() => {
    if (!activeBlockSpecialty) return [];
    return generateTimeSlots(
      activeBlockSpecialty.startHour,
      activeBlockSpecialty.endHour,
      activeBlockSpecialty.durationMinutes
    );
  }, [activeBlockSpecialty]);

  async function handleStatusChange(apptId: string, status: AppointmentStatus) {
    setBusyApptId(apptId);
    try {
      await onUpdateAppointment(apptId, { status });
    } finally {
      setBusyApptId(null);
    }
  }

  async function handleSaveNotes(appt: Appointment) {
    setBusyApptId(appt.id);
    try {
      const value = notesDraft[appt.id] ?? appt.adminNotes ?? '';
      await onUpdateAppointment(appt.id, { adminNotes: value });
    } finally {
      setBusyApptId(null);
    }
  }

  async function handleToggleSlot(time: string) {
    if (!activeBlockSpecialty) return;
    const slotId = buildSlotId(activeBlockSpecialty.id, selectedDate, time);
    const current = slotMap.get(slotId);
    if (current?.status === 'booked') return;

    setBusySlotId(slotId);
    try {
      if (current?.status === 'blocked') {
        await onUnblockSlot(slotId);
      } else {
        await onBlockSlots({
          specialtyId: activeBlockSpecialty.id,
          date: selectedDate,
          times: [time],
          blockLabel: blockLabel.trim() || 'Horario bloqueado',
        });
      }
    } finally {
      setBusySlotId(null);
    }
  }

  async function handleBatchBlock(range: 'morning' | 'afternoon' | 'all') {
    if (!activeBlockSpecialty) return;
    const targetTimes = daySlots.filter((t) => {
      const hour = Number(t.split(':')[0]);
      if (range === 'morning' && hour >= 12) return false;
      if (range === 'afternoon' && hour < 12) return false;
      const slotId = buildSlotId(activeBlockSpecialty.id, selectedDate, t);
      const existing = slotMap.get(slotId);
      return !existing;
    });
    if (targetTimes.length === 0) return;
    setBatchBusy(true);
    try {
      await onBlockSlots({
        specialtyId: activeBlockSpecialty.id,
        date: selectedDate,
        times: targetTimes,
        blockLabel: blockLabel.trim() || 'Agenda cerrada',
      });
    } finally {
      setBatchBusy(false);
    }
  }

  return (
    <div>
      <div className="kpi-row tabular">
        <div className="kpi-card">
          <div className="kpi-label">Citas visibles</div>
          <div className="kpi-value">{counts.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pendientes</div>
          <div className="kpi-value" style={{ color: 'var(--status-pendiente-text)' }}>
            {counts.pendiente}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Confirmadas</div>
          <div className="kpi-value" style={{ color: 'var(--status-confirmada-text)' }}>
            {counts.confirmada}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Completadas</div>
          <div className="kpi-value" style={{ color: 'var(--status-completada-text)' }}>
            {counts.completada}
          </div>
        </div>
      </div>

      <div className="admin-subtabs">
        <button
          id="admin-tab-agenda"
          type="button"
          className={`btn ${subTab === 'agenda' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('agenda')}
        >
          <ShieldCheck size={16} />
          Agenda de pacientes
        </button>
        <button
          id="admin-tab-blocks"
          type="button"
          className={`btn ${subTab === 'disponibilidad' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('disponibilidad')}
        >
          <Lock size={16} />
          Bloqueo de horarios
        </button>
      </div>

      {subTab === 'agenda' ? (
        <div className="card">
          <div className="admin-filters">
            <div className="field-group" style={{ minWidth: 190 }}>
              <label htmlFor="admin-date-filter" className="field-label">
                Filtrar por fecha
              </label>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <input
                  id="admin-date-filter"
                  type="date"
                  className="input"
                  value={adminDateFilter}
                  onChange={(e) => onAdminDateFilterChange(e.target.value)}
                />
                {adminDateFilter && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onAdminDateFilterChange('')}
                  >
                    Recientes
                  </button>
                )}
              </div>
            </div>

            <div className="field-group" style={{ flex: 1 }}>
              <span className="field-label">Estado de cita</span>
              <div className="admin-status-bar">
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`btn btn-sm ${statusFilter === opt.value ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setStatusFilter(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loadingAppointments ? (
            <div className="skeleton-grid">
              <div className="skeleton-box" />
              <div className="skeleton-box" />
              <div className="skeleton-box" />
            </div>
          ) : filteredAppointments.length === 0 ? (
            <div className="empty-state" style={{ borderStyle: 'solid' }}>
              <h3>Sin citas para este filtro</h3>
              <p>
                {adminDateFilter
                  ? `No hay citas registradas para ${formatLongDate(adminDateFilter)}.`
                  : 'No hay citas registradas con el estado seleccionado.'}
              </p>
            </div>
          ) : (
            <div className="appointments-stack">
              {filteredAppointments.map((appt) => {
                const isBusy = busyApptId === appt.id;
                const currentNote = notesDraft[appt.id] ?? appt.adminNotes ?? '';
                return (
                  <article key={appt.id} className="appointment-row">
                    <div className="appointment-main">
                      <div className="appointment-top">
                        <span className="appointment-specialty">
                          {appt.specialtyName} · {appt.date} {appt.time}
                        </span>
                        <span className={`badge badge-${appt.status}`}>{appt.status}</span>
                      </div>

                      <div className="appointment-details">
                        <span className="appointment-detail-item">
                          <UserIcon size={14} />
                          <strong>{appt.patientName}</strong>
                        </span>
                        <span className="appointment-detail-item">
                          <Mail size={14} />
                          {appt.patientEmail}
                        </span>
                        {appt.patientPhone && (
                          <span className="appointment-detail-item tabular">
                            <Phone size={14} />
                            {appt.patientPhone}
                          </span>
                        )}
                      </div>

                      <p className="appointment-reason">
                        <strong>Motivo:</strong> {appt.reason}
                      </p>

                      <div className="admin-notes-box">
                        <input
                          type="text"
                          className="input"
                          placeholder="Notas clínicas o indicaciones para el paciente..."
                          value={currentNote}
                          maxLength={300}
                          onChange={(e) =>
                            setNotesDraft((prev) => ({ ...prev, [appt.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() => void handleSaveNotes(appt)}
                        >
                          <Save size={14} />
                          Guardar nota
                        </button>
                      </div>
                    </div>

                    <div className="appointment-actions">
                      <div className="admin-status-bar">
                        {appt.status !== 'confirmada' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(appt.id, 'confirmada')}
                          >
                            <CheckCircle2 size={14} />
                            Confirmar
                          </button>
                        )}
                        {appt.status !== 'completada' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(appt.id, 'completada')}
                          >
                            Completar
                          </button>
                        )}
                        {appt.status !== 'pendiente' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(appt.id, 'pendiente')}
                          >
                            Pendiente
                          </button>
                        )}
                        {appt.status !== 'cancelada' && (
                          <button
                            type="button"
                            className="btn btn-danger-soft btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(appt.id, 'cancelada')}
                          >
                            <Ban size={14} />
                            Cancelar
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <div className="batch-bar">
            <div className="field-group" style={{ minWidth: 200, flex: 1 }}>
              <label htmlFor="block-specialty" className="field-label">
                Especialidad
              </label>
              <select
                id="block-specialty"
                className="select"
                value={activeBlockSpecialty?.id || ''}
                onChange={(e) => setBlockSpecialtyId(e.target.value)}
              >
                {specialties.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.doctorName})
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group" style={{ minWidth: 165 }}>
              <label htmlFor="block-date" className="field-label">
                Fecha
              </label>
              <input
                id="block-date"
                type="date"
                className="input"
                min={getTodayIso()}
                value={selectedDate}
                onChange={(e) => onSelectedDateChange(e.target.value)}
              />
            </div>

            <div className="field-group" style={{ minWidth: 200, flex: 1 }}>
              <label htmlFor="block-label" className="field-label">
                Etiqueta pública del bloqueo
              </label>
              <input
                id="block-label"
                type="text"
                className="input"
                value={blockLabel}
                onChange={(e) => setBlockLabel(e.target.value)}
                maxLength={80}
                placeholder="Ej. Receso médico, Congreso, Agenda cerrada"
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              flexWrap: 'wrap',
              marginBottom: '1rem',
            }}
          >
            <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
              Haz clic en un bloque <strong>libre</strong> para bloquearlo o en uno <strong>bloqueado</strong> para liberarlo.
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={batchBusy}
                onClick={() => void handleBatchBlock('morning')}
              >
                Bloquear mañana
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={batchBusy}
                onClick={() => void handleBatchBlock('afternoon')}
              >
                Bloquear tarde
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={batchBusy}
                onClick={() => void handleBatchBlock('all')}
              >
                Bloquear libres del día
              </button>
            </div>
          </div>

          <div className="slots-grid tabular">
            {daySlots.map((time) => {
              if (!activeBlockSpecialty) return null;
              const slotId = buildSlotId(activeBlockSpecialty.id, selectedDate, time);
              const entry = slotMap.get(slotId);
              const state = entry?.status || 'free';
              const isBusy = busySlotId === slotId;

              return (
                <button
                  key={slotId}
                  type="button"
                  disabled={state === 'booked' || isBusy}
                  className={`slot-btn ${state} ${state !== 'booked' ? 'admin-interactive' : ''}`}
                  onClick={() => void handleToggleSlot(time)}
                >
                  <span className="slot-time">{time}</span>
                  <span className="slot-status-text">
                    {isBusy ? (
                      'Actualizando...'
                    ) : state === 'free' ? (
                      <>
                        <Unlock size={13} />
                        Libre · Bloquear
                      </>
                    ) : state === 'booked' ? (
                      <>
                        <Clock size={13} />
                        Cita reservada
                      </>
                    ) : (
                      <>
                        <Lock size={13} />
                        {entry?.blockLabel || 'Bloqueado'} · Liberar
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
