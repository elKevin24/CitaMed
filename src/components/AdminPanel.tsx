import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  ExternalLink,
  LayoutGrid,
  List,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  Repeat,
  Save,
  Trash2,
  Unlock,
  User as UserIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import { isGoogleClientIdConfigured } from '../services/googleAuth';
import type {
  Appointment,
  AppointmentStatus,
  SlotAvailability,
  Specialty,
  StaffMember,
} from '../types';
import {
  buildSlotId,
  formatLongDate,
  generateTimeSlots,
  getRecurrenceLabel,
  getStatusLabel,
  getTodayIso,
} from '../utils/schedule';
import { DragDropCalendar } from './DragDropCalendar';

const GCP_PROJECT_ID = 'praxis-lane-ktpdm';

interface AdminPanelProps {
  isAdmin: boolean;
  specialties: Specialty[];
  appointments: Appointment[];
  calendarAppointments: Appointment[];
  loadingAppointments: boolean;
  adminDateFilter: string;
  onAdminDateFilterChange: (nextDate: string) => void;
  selectedDate: string;
  onSelectedDateChange: (nextDate: string) => void;
  calendarMode: 'day' | 'week';
  onCalendarModeChange: (mode: 'day' | 'week') => void;
  calendarSpecialtyId: string;
  onCalendarSpecialtyIdChange: (id: string) => void;
  slotMap: Map<string, SlotAvailability>;
  calendarConnected: boolean;
  calendarAuthError: string | null;
  onConnectGoogleCalendar: () => Promise<void>;
  onDisconnectGoogleCalendar: () => void;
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
  onBlockSlots: (payload: {
    specialtyId: string;
    date: string;
    times: string[];
    blockLabel?: string;
  }) => Promise<void>;
  onUnblockSlot: (slotId: string) => Promise<void>;
  onRequestCalendarSync: (appointment: Appointment) => void;
  onRequestCalendarDelete: (appointment: Appointment) => void;
  staffMembers: StaffMember[];
  loadingStaff: boolean;
  onLoadStaff: () => Promise<void>;
  onAddStaff: (payload: { email: string; name: string }) => Promise<void>;
  onRemoveStaff: (email: string) => Promise<void>;
}

const STATUS_OPTIONS: { value: 'todas' | AppointmentStatus; label: string }[] = [
  { value: 'todas', label: 'Todas' },
  { value: 'pendiente', label: 'Pendientes' },
  { value: 'confirmada', label: 'Confirmadas' },
  { value: 'en_consulta', label: 'En consulta' },
  { value: 'completada', label: 'Completadas' },
  { value: 'cancelada', label: 'Canceladas' },
];

function GoogleGIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      width="18"
      height="18"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function AdminPanel({
  isAdmin,
  specialties,
  appointments,
  calendarAppointments,
  loadingAppointments,
  adminDateFilter,
  onAdminDateFilterChange,
  selectedDate,
  onSelectedDateChange,
  calendarMode,
  onCalendarModeChange,
  calendarSpecialtyId,
  onCalendarSpecialtyIdChange,
  slotMap,
  calendarConnected,
  calendarAuthError,
  onConnectGoogleCalendar,
  onDisconnectGoogleCalendar,
  onDropReschedule,
  onQuickBookSlot,
  onOpenRescheduleModal,
  onUpdateAppointment,
  onBlockSlots,
  onUnblockSlot,
  onRequestCalendarSync,
  onRequestCalendarDelete,
  staffMembers,
  loadingStaff,
  onLoadStaff,
  onAddStaff,
  onRemoveStaff,
}: AdminPanelProps) {
  const [subTab, setSubTab] = useState<'calendario' | 'lista' | 'disponibilidad' | 'equipo'>('calendario');
  const [statusFilter, setStatusFilter] = useState<'todas' | AppointmentStatus>('todas');
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyApptId, setBusyApptId] = useState<string | null>(null);

  const [blockSpecialtyId, setBlockSpecialtyId] = useState<string>(specialties[0]?.id || 'medicina-general');
  const [blockLabel, setBlockLabel] = useState('Agenda cerrada');
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);

  const clientIdReady = isGoogleClientIdConfigured();

  useEffect(() => {
    if (subTab === 'equipo' && isAdmin) {
      void onLoadStaff();
    }
  }, [subTab, isAdmin, onLoadStaff]);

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
      { total: 0, pendiente: 0, confirmada: 0, en_consulta: 0, completada: 0, cancelada: 0 }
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
      return !slotMap.has(slotId);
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

  async function handleAddStaffSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!staffName.trim() || !staffEmail.trim()) return;
    setStaffBusy(true);
    try {
      await onAddStaff({ name: staffName.trim(), email: staffEmail.trim().toLowerCase() });
      setStaffName('');
      setStaffEmail('');
    } finally {
      setStaffBusy(false);
    }
  }

  return (
    <div>
      {/* Google Calendar Integration Bar */}
      <div className="gcal-bar">
        <div className="gcal-bar-info">
          <div className="gcal-bar-title">
            <CalendarCheck2 size={18} color="var(--brand)" />
            <strong>Sincronización con Google Calendar</strong>
            {calendarConnected && <span className="badge badge-confirmada">Conectado</span>}
          </div>
          <p className="gcal-bar-desc">
            {calendarConnected
              ? 'Al confirmar eventos o reagendar con Drag & Drop puedes actualizar automáticamente el calendario del consultorio y notificar al paciente.'
              : 'Conecta tu cuenta de Google Calendar para enviar invitaciones a pacientes y actualizar horarios automáticamente al reagendar.'}
          </p>
        </div>
        <div className="gcal-bar-actions">
          {calendarConnected ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onDisconnectGoogleCalendar}>
              Desconectar Calendar
            </button>
          ) : (
            <button
              id="connect-gcal-btn"
              type="button"
              className="gsi-material-button"
              onClick={() => void onConnectGoogleCalendar()}
            >
              <GoogleGIcon />
              <span>Conectar Google Calendar</span>
            </button>
          )}
        </div>
      </div>

      {!clientIdReady && (
        <div className="alert alert-info" style={{ fontSize: '0.84rem' }}>
          <div>
            <strong>Configuración única para Google Calendar OAuth:</strong> agrega tu <code>VITE_GOOGLE_CLIENT_ID</code> público en <code>.env</code> y recompila. Puedes copiar tu Web Client ID en{' '}
            <a
              href={`https://console.cloud.google.com/auth/clients?project=${GCP_PROJECT_ID}&utm_source=antigravity`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--brand)', fontWeight: 700 }}
            >
              Google Auth Clients <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} />
            </a>{' '}
            y agregar usuarios de prueba en{' '}
            <a
              href={`https://console.cloud.google.com/auth/audience?project=${GCP_PROJECT_ID}&utm_source=antigravity`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--brand)', fontWeight: 700 }}
            >
              Audience <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} />
            </a>
            .
          </div>
        </div>
      )}

      {calendarAuthError && (
        <div className="alert alert-error" role="alert">
          <div>{calendarAuthError}</div>
        </div>
      )}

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
          <div className="kpi-label">En consulta</div>
          <div className="kpi-value" style={{ color: '#0369a1' }}>
            {counts.en_consulta}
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
          id="admin-tab-calendar"
          type="button"
          className={`btn ${subTab === 'calendario' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('calendario')}
        >
          <LayoutGrid size={16} />
          Calendario Drag &amp; Drop
        </button>
        <button
          id="admin-tab-agenda"
          type="button"
          className={`btn ${subTab === 'lista' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('lista')}
        >
          <List size={16} />
          Lista de citas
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
        {isAdmin && (
          <button
            id="admin-tab-staff"
            type="button"
            className={`btn ${subTab === 'equipo' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('equipo')}
          >
            <Users size={16} />
            Equipo y secretarias
          </button>
        )}
      </div>

      {subTab === 'calendario' && (
        <DragDropCalendar
          specialties={specialties}
          selectedDate={selectedDate}
          onSelectedDateChange={onSelectedDateChange}
          calendarMode={calendarMode}
          onCalendarModeChange={onCalendarModeChange}
          selectedSpecialtyId={calendarSpecialtyId}
          onSelectedSpecialtyIdChange={onCalendarSpecialtyIdChange}
          appointments={calendarAppointments}
          slotMap={slotMap}
          calendarConnected={calendarConnected}
          onDropReschedule={onDropReschedule}
          onQuickBookSlot={onQuickBookSlot}
          onOpenRescheduleModal={onOpenRescheduleModal}
          onUpdateAppointment={onUpdateAppointment}
          onRequestCalendarSync={onRequestCalendarSync}
          onRequestCalendarDelete={onRequestCalendarDelete}
        />
      )}

      {subTab === 'lista' && (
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
                const isRecurring = Boolean(appt.seriesId && (appt.occurrenceTotal || 1) > 1);
                return (
                  <article key={appt.id} className="appointment-row">
                    <div className="appointment-main">
                      <div className="appointment-top">
                        <span className="appointment-specialty">
                          {appt.specialtyName} · {appt.date} {appt.time}
                        </span>
                        <span className={`badge badge-${appt.status}`}>{getStatusLabel(appt.status)}</span>
                        {isRecurring && (
                          <span className="badge badge-series">
                            <Repeat size={11} />
                            {getRecurrenceLabel(appt.recurrence)} · {appt.occurrenceIndex}/{appt.occurrenceTotal}
                          </span>
                        )}
                        {appt.googleCalendarEventId && (
                          <span className="badge badge-confirmada">
                            <CalendarCheck2 size={11} /> En Calendar
                          </span>
                        )}
                        {appt.rescheduledFrom && (
                          <span className="field-hint">Antes: {appt.rescheduledFrom}</span>
                        )}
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
                        {appt.status !== 'completada' && appt.status !== 'cancelada' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isBusy}
                            onClick={() => onOpenRescheduleModal(appt)}
                          >
                            <RefreshCw size={14} />
                            Reagendar
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() => onRequestCalendarSync(appt)}
                        >
                          <CalendarCheck2 size={14} />
                          {appt.googleCalendarEventId ? 'Actualizar GCal' : 'Enviar a GCal'}
                        </button>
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
                        {appt.status !== 'en_consulta' && appt.status !== 'cancelada' && appt.status !== 'completada' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isBusy}
                            onClick={() => void handleStatusChange(appt.id, 'en_consulta')}
                          >
                            En consulta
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
      )}

      {subTab === 'disponibilidad' && (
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

      {subTab === 'equipo' && isAdmin && (
        <div className="card">
          <div className="section-label">
            <UserPlus size={15} />
            Autorizar secretaria / recepcionista
          </div>
          <p style={{ margin: '0 0 1rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Los correos registrados aquí podrán ingresar con su cuenta de Google al <strong>Panel de Recepción</strong> para agendar citas por teléfono, mover citas con Drag &amp; Drop, gestionar estados y bloquear horarios. Solo tú puedes agregar o quitar integrantes del equipo.
          </p>

          <form onSubmit={handleAddStaffSubmit} className="batch-bar" style={{ marginBottom: '1.25rem' }}>
            <div className="field-group" style={{ flex: 1, minWidth: 190 }}>
              <label htmlFor="staff-name" className="field-label">
                Nombre completo
              </label>
              <input
                id="staff-name"
                type="text"
                className="input"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Ej. Ana Pérez (Recepción)"
                maxLength={100}
                required
              />
            </div>

            <div className="field-group" style={{ flex: 1, minWidth: 220 }}>
              <label htmlFor="staff-email" className="field-label">
                Correo de Google autorizado
              </label>
              <input
                id="staff-email"
                type="email"
                className="input"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="recepcion@gmail.com"
                maxLength={160}
                required
              />
            </div>

            <button id="add-staff-btn" type="submit" className="btn btn-primary" disabled={staffBusy}>
              <UserPlus size={15} />
              {staffBusy ? 'Agregando...' : 'Agregar a recepción'}
            </button>
          </form>

          <div className="section-label">Integrantes autorizados ({staffMembers.length})</div>
          {loadingStaff ? (
            <div className="skeleton-grid">
              <div className="skeleton-box" />
              <div className="skeleton-box" />
            </div>
          ) : staffMembers.length === 0 ? (
            <div className="empty-state" style={{ padding: '1.75rem 1rem' }}>
              <h3>Aún no hay secretarias registradas</h3>
              <p>Agrega el correo de Google de tu asistente o recepcionista arriba para darle acceso inmediato al calendario operativo.</p>
            </div>
          ) : (
            <div className="appointments-stack">
              {staffMembers.map((member) => (
                <div key={member.email} className="appointment-row" style={{ alignItems: 'center' }}>
                  <div className="appointment-main">
                    <div className="appointment-top">
                      <span className="appointment-specialty">{member.name}</span>
                      <span className="badge badge-confirmada">Recepción</span>
                    </div>
                    <div className="appointment-details">
                      <span className="appointment-detail-item">
                        <Mail size={14} />
                        {member.email}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger-soft btn-sm"
                    onClick={() => void onRemoveStaff(member.email)}
                  >
                    <Trash2 size={14} />
                    Revocar acceso
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
