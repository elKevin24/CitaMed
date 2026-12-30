import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  List,
  Lock,
  Mail,
  MessageCircle,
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
import type {
  Appointment,
  AppointmentStatus,
  ClinicSettings,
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
import { buildPatientWhatsAppConfirmationUrl } from '../utils/whatsapp';

interface AdminPanelProps {
  isAdmin: boolean;
  clinicSettings: ClinicSettings;
  onSaveClinicSettings: (payload: {
    clinicName: string;
    clinicPhone: string;
    whatsappPhone: string;
    address: string;
  }) => Promise<void>;
  specialties: Specialty[];
  appointments: Appointment[];
  loadingAppointments: boolean;
  adminDateFilter: string;
  onAdminDateFilterChange: (nextDate: string) => void;
  selectedDate: string;
  onSelectedDateChange: (nextDate: string) => void;
  slotMap: Map<string, SlotAvailability>;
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

function getChannelLabel(channel?: string): string {
  switch (channel) {
    case 'llamada':
      return 'Llamada';
    case 'whatsapp':
      return 'WhatsApp';
    case 'presencial':
      return 'Presencial';
    default:
      return 'Web';
  }
}

export function AdminPanel({
  isAdmin,
  clinicSettings,
  onSaveClinicSettings,
  specialties,
  appointments,
  loadingAppointments,
  adminDateFilter,
  onAdminDateFilterChange,
  selectedDate,
  onSelectedDateChange,
  slotMap,
  onOpenRescheduleModal,
  onUpdateAppointment,
  onBlockSlots,
  onUnblockSlot,
  onRequestCalendarSync,
  staffMembers,
  loadingStaff,
  onLoadStaff,
  onAddStaff,
  onRemoveStaff,
}: AdminPanelProps) {
  const [subTab, setSubTab] = useState<'lista' | 'disponibilidad' | 'equipo' | 'consultorio'>('lista');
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

  const [clinicName, setClinicName] = useState(clinicSettings.clinicName);
  const [clinicPhone, setClinicPhone] = useState(clinicSettings.clinicPhone);
  const [whatsappPhone, setWhatsappPhone] = useState(clinicSettings.whatsappPhone);
  const [address, setAddress] = useState(clinicSettings.address);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setClinicName(clinicSettings.clinicName);
    setClinicPhone(clinicSettings.clinicPhone);
    setWhatsappPhone(clinicSettings.whatsappPhone);
    setAddress(clinicSettings.address);
  }, [clinicSettings]);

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

  async function handleSaveSettingsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await onSaveClinicSettings({
        clinicName: clinicName.trim() || 'Consultorio CitaMed',
        clinicPhone: clinicPhone.trim(),
        whatsappPhone: whatsappPhone.trim(),
        address: address.trim(),
      });
    } finally {
      setSavingSettings(false);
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
          <>
            <button
              id="admin-tab-staff"
              type="button"
              className={`btn ${subTab === 'equipo' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSubTab('equipo')}
            >
              <Users size={16} />
              Equipo y secretarias
            </button>
            <button
              id="admin-tab-clinic"
              type="button"
              className={`btn ${subTab === 'consultorio' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setSubTab('consultorio')}
            >
              <Building2 size={16} />
              Contacto y WhatsApp
            </button>
          </>
        )}
      </div>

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
                const waUrl = buildPatientWhatsAppConfirmationUrl(appt, clinicSettings);
                return (
                  <article key={appt.id} className="appointment-row">
                    <div className="appointment-main">
                      <div className="appointment-top">
                        <span className="appointment-specialty">
                          {appt.specialtyName} · {appt.date} {appt.time}
                        </span>
                        <span className={`badge badge-${appt.status}`}>{getStatusLabel(appt.status)}</span>
                        <span className="badge badge-channel">{getChannelLabel(appt.bookingChannel)}</span>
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
                        {appt.patientPhone && (
                          <span className="appointment-detail-item tabular">
                            <Phone size={14} />
                            {appt.patientPhone}
                          </span>
                        )}
                        {appt.patientEmail ? (
                          <span className="appointment-detail-item">
                            <Mail size={14} />
                            {appt.patientEmail}
                          </span>
                        ) : (
                          <span className="field-hint">Sin correo (agendada por teléfono/presencial)</span>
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
                        {waUrl && appt.status !== 'cancelada' && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-whatsapp btn-sm"
                          >
                            <MessageCircle size={14} />
                            WhatsApp
                          </a>
                        )}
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
            Los correos registrados aquí podrán ingresar con su cuenta de Google y operar la <strong>Agenda</strong> completa para agendar citas por llamada telefónica, aprobar solicitudes, mover citas con Drag &amp; Drop y enviar confirmaciones por WhatsApp o Google Calendar.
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

      {subTab === 'consultorio' && isAdmin && (
        <div className="card">
          <div className="section-label">
            <Building2 size={15} />
            Datos públicos del consultorio y WhatsApp de recepción
          </div>
          <p style={{ margin: '0 0 1rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Esta información aparece en la vista pública para que los pacientes (incluyendo adultos mayores) puedan llamar por teléfono o solicitar un horario libre por WhatsApp, y se incluye automáticamente en los mensajes de confirmación.
          </p>

          <form onSubmit={handleSaveSettingsSubmit} style={{ display: 'grid', gap: '0.9rem', maxWidth: 640 }}>
            <div className="field-group">
              <label htmlFor="clinic-name" className="field-label">
                Nombre del consultorio
              </label>
              <input
                id="clinic-name"
                type="text"
                className="input"
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                maxLength={100}
                placeholder="Ej. Clínica Médica CitaMed"
                required
              />
            </div>

            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="clinic-phone" className="field-label">
                  Teléfono para llamadas
                </label>
                <input
                  id="clinic-phone"
                  type="tel"
                  className="input"
                  value={clinicPhone}
                  onChange={(e) => setClinicPhone(e.target.value)}
                  maxLength={30}
                  placeholder="Ej. +502 2222-3333"
                />
              </div>

              <div className="field-group">
                <label htmlFor="clinic-whatsapp" className="field-label">
                  WhatsApp de recepción
                </label>
                <input
                  id="clinic-whatsapp"
                  type="tel"
                  className="input"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  maxLength={30}
                  placeholder="Ej. +502 5555-1234"
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="clinic-address" className="field-label">
                Dirección o referencia <span className="field-hint">(opcional)</span>
              </label>
              <input
                id="clinic-address"
                type="text"
                className="input"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                maxLength={180}
                placeholder="Ej. Edificio Médico Zona 10, Oficina 402"
              />
            </div>

            <div>
              <button id="save-clinic-settings-btn" type="submit" className="btn btn-primary" disabled={savingSettings}>
                <Save size={15} />
                {savingSettings ? 'Guardando...' : 'Guardar configuración'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
