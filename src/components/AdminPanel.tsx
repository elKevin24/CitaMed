import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  List,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Repeat,
  Save,
  Stethoscope,
  Unlock,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { downloadRowsAsCsv, exportRowsAsGoogleSheet } from '../services/googleDrive';
import type {
  AccessRequest,
  AccessRequestType,
  Appointment,
  AppointmentStatus,
  ClinicSettings,
  SlotAvailability,
  Specialty,
  SpecialtyContact,
  StaffMember,
  StaffRole,
  UserProfile,
} from '../types';
import {
  buildSlotId,
  formatLongDate,
  generateTimeSlots,
  getRecurrenceLabel,
  getStatusLabel,
  getTodayIso,
} from '../utils/schedule';
import {
  buildPatientEmailConfirmationUrl,
  buildPatientWhatsAppConfirmationUrl,
} from '../utils/whatsapp';
import { TeamApprovalsPanel } from './TeamApprovalsPanel';

interface AdminPanelProps {
  profile: UserProfile;
  clinicSettings: ClinicSettings;
  onSaveClinicSettings: (payload: {
    clinicName: string;
    clinicPhone: string;
    whatsappPhone: string;
    address: string;
  }) => Promise<void>;
  specialties: Specialty[];
  specialtyContacts: Record<string, SpecialtyContact>;
  visibleSpecialties: Specialty[];
  appointments: Appointment[];
  loadingAppointments: boolean;
  adminDateFilter: string;
  onAdminDateFilterChange: (nextDate: string) => void;
  selectedDate: string;
  onSelectedDateChange: (nextDate: string) => void;
  slotMap: Map<string, SlotAvailability>;
  onOpenRescheduleModal: (appointment: Appointment) => void;
  onOpenCloseDay: () => void;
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
  accessRequests: AccessRequest[];
  onRefreshTeam: () => Promise<void>;
  onSaveStaffDirect: (payload: {
    email: string;
    name: string;
    role: StaffRole;
    specialtyIds: string[];
    canApproveClinicChanges?: boolean;
  }) => Promise<void>;
  onRemoveStaffDirect: (email: string, unlinkSpecialtyId?: string) => Promise<void>;
  onSubmitAccessRequest: (payload: {
    type: AccessRequestType;
    targetEmail?: string;
    targetName?: string;
    targetRole?: StaffRole;
    targetSpecialtyIds?: string[];
    specialtyPayload?: {
      name: string;
      doctorName: string;
      description?: string;
      startHour: number;
      endHour: number;
      durationMinutes: number;
    };
    reason: string;
  }) => Promise<void>;
  onDecideAccessRequest: (requestId: string, decision: 'approve' | 'reject') => Promise<void>;
  onCreateSpecialty: (payload: {
    name: string;
    doctorName: string;
    doctorEmail?: string;
    doctorPhone?: string;
    description?: string;
    startHour: number;
    endHour: number;
    durationMinutes: number;
  }) => Promise<void>;
  onUpdateSpecialty: (
    specialtyId: string,
    payload: Partial<{
      doctorName: string;
      doctorEmail: string;
      doctorPhone: string;
      description: string;
      startHour: number;
      endHour: number;
      durationMinutes: number;
    }>
  ) => Promise<void>;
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
  profile,
  clinicSettings,
  onSaveClinicSettings,
  specialties,
  specialtyContacts,
  visibleSpecialties,
  appointments,
  loadingAppointments,
  adminDateFilter,
  onAdminDateFilterChange,
  selectedDate,
  onSelectedDateChange,
  slotMap,
  onOpenRescheduleModal,
  onOpenCloseDay,
  onUpdateAppointment,
  onBlockSlots,
  onUnblockSlot,
  onRequestCalendarSync,
  staffMembers,
  accessRequests,
  onRefreshTeam,
  onSaveStaffDirect,
  onRemoveStaffDirect,
  onSubmitAccessRequest,
  onDecideAccessRequest,
  onCreateSpecialty,
  onUpdateSpecialty,
}: AdminPanelProps) {
  const canManageClinic = profile.isAdmin || profile.canApproveClinicChanges;
  const isDoctor = profile.role === 'medico';
  const [subTab, setSubTab] = useState<'lista' | 'disponibilidad' | 'equipo' | 'doctores' | 'consultorio'>('lista');
  const [statusFilter, setStatusFilter] = useState<'todas' | AppointmentStatus>('todas');
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyApptId, setBusyApptId] = useState<string | null>(null);

  const [blockSpecialtyId, setBlockSpecialtyId] = useState<string>(visibleSpecialties[0]?.id || '');
  const [blockLabel, setBlockLabel] = useState('Agenda cerrada');
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  // Specialty editor state (forward-only schedule updates)
  const [newSpecName, setNewSpecName] = useState('');
  const [newSpecDoctor, setNewSpecDoctor] = useState('');
  const [newSpecEmail, setNewSpecEmail] = useState('');
  const [newSpecPhone, setNewSpecPhone] = useState('');
  const [newSpecStart, setNewSpecStart] = useState(8);
  const [newSpecEnd, setNewSpecEnd] = useState(17);
  const [newSpecDuration, setNewSpecDuration] = useState(30);
  const [creatingSpec, setCreatingSpec] = useState(false);
  const [specEdits, setSpecEdits] = useState<
    Record<string, { startHour: number; endHour: number; durationMinutes: number; doctorEmail: string; doctorPhone: string }>
  >({});

  // Clinic settings state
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
    if (!visibleSpecialties.some((s) => s.id === blockSpecialtyId) && visibleSpecialties[0]) {
      setBlockSpecialtyId(visibleSpecialties[0].id);
    }
  }, [visibleSpecialties, blockSpecialtyId]);

  useEffect(() => {
    if (subTab === 'equipo') {
      void onRefreshTeam();
    }
  }, [subTab, onRefreshTeam]);

  const activeBlockSpecialty =
    visibleSpecialties.find((s) => s.id === blockSpecialtyId) || visibleSpecialties[0] || null;

  const filteredAppointments = useMemo(
    () => appointments.filter((a) => statusFilter === 'todas' || a.status === statusFilter),
    [appointments, statusFilter]
  );

  const counts = useMemo(
    () =>
      appointments.reduce(
        (acc, item) => {
          acc.total += 1;
          acc[item.status] += 1;
          return acc;
        },
        { total: 0, pendiente: 0, confirmada: 0, en_consulta: 0, completada: 0, cancelada: 0 }
      ),
    [appointments]
  );

  const pendingReqCount = accessRequests.filter((r) => r.status === 'pendiente').length;

  const daySlots = useMemo(() => {
    if (!activeBlockSpecialty) return [];
    return generateTimeSlots(
      activeBlockSpecialty.startHour,
      activeBlockSpecialty.endHour,
      activeBlockSpecialty.durationMinutes
    );
  }, [activeBlockSpecialty]);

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
      return !slotMap.has(buildSlotId(activeBlockSpecialty.id, selectedDate, t));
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

  const [exportingAppts, setExportingAppts] = useState(false);
  const [exportMsg, setExportMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  function buildAppointmentsExportData() {
    const headers = [
      'Fecha',
      'Hora',
      'Especialidad',
      'Médico',
      'Modalidad',
      'Paciente',
      'Teléfono',
      'Correo',
      'Motivo',
      'Estado',
      'Canal',
      'Notas',
    ];
    const rows = filteredAppointments.map((a) => [
      a.date,
      a.time,
      a.specialtyName,
      a.doctorName,
      a.modality === 'videoconsulta' ? 'Videoconsulta (Meet)' : 'Presencial',
      a.patientName,
      a.patientPhone || '',
      a.patientEmail || '',
      a.reason,
      getStatusLabel(a.status),
      getChannelLabel(a.bookingChannel),
      a.adminNotes || '',
    ]);
    return { headers, rows };
  }

  async function handleExportAppointmentsSheets() {
    if (filteredAppointments.length === 0) return;
    setExportingAppts(true);
    setExportMsg(null);
    try {
      const { headers, rows } = buildAppointmentsExportData();
      const suffix = adminDateFilter || 'recientes';
      const file = await exportRowsAsGoogleSheet(`CitaMed Citas ${suffix}`, headers, rows);
      setExportMsg({ type: 'success', text: `Exportado a Google Sheets: ${file.name}` });
      window.open(file.webViewLink, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setExportMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'No se pudo exportar a Google Sheets.',
      });
    } finally {
      setExportingAppts(false);
    }
  }

  function handleExportAppointmentsCsv() {
    if (filteredAppointments.length === 0) return;
    const { headers, rows } = buildAppointmentsExportData();
    const suffix = adminDateFilter || 'recientes';
    downloadRowsAsCsv(`citamed-citas-${suffix}.csv`, headers, rows);
    setExportMsg({ type: 'success', text: 'Archivo CSV de citas descargado.' });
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
          <div className="kpi-value" style={{ color: 'var(--status-pendiente-text)' }}>{counts.pendiente}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Confirmadas</div>
          <div className="kpi-value" style={{ color: 'var(--status-confirmada-text)' }}>{counts.confirmada}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">En consulta</div>
          <div className="kpi-value" style={{ color: '#0369a1' }}>{counts.en_consulta}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Completadas</div>
          <div className="kpi-value" style={{ color: 'var(--status-completada-text)' }}>{counts.completada}</div>
        </div>
      </div>

      <div className="admin-subtabs">
        <button
          id="admin-tab-agenda"
          type="button"
          className={`btn ${subTab === 'lista' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('lista')}
        >
          <List size={16} /> Lista de citas
        </button>
        <button
          id="admin-tab-blocks"
          type="button"
          className={`btn ${subTab === 'disponibilidad' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('disponibilidad')}
        >
          <Lock size={16} /> Bloqueo de horarios
        </button>
        <button
          id="admin-tab-team"
          type="button"
          className={`btn ${subTab === 'equipo' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setSubTab('equipo')}
        >
          <Users size={16} /> Equipo y Aprobaciones
          {pendingReqCount > 0 && (
            <span className="badge badge-pendiente" style={{ padding: '0.06rem 0.42rem' }}>
              {pendingReqCount}
            </span>
          )}
        </button>
        {(canManageClinic || isDoctor) && (
          <button
            id="admin-tab-doctors"
            type="button"
            className={`btn ${subTab === 'doctores' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('doctores')}
          >
            <Stethoscope size={16} /> Doctores y horarios
          </button>
        )}
        {canManageClinic && (
          <button
            id="admin-tab-clinic"
            type="button"
            className={`btn ${subTab === 'consultorio' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('consultorio')}
          >
            <Building2 size={16} /> Contacto y WhatsApp
          </button>
        )}
      </div>

      {subTab === 'lista' && (
        <div className="card">
          <div className="admin-filters">
            <div className="field-group" style={{ minWidth: 190 }}>
              <label htmlFor="admin-date-filter" className="field-label">Filtrar por fecha</label>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <input
                  id="admin-date-filter"
                  type="date"
                  className="input"
                  value={adminDateFilter}
                  onChange={(e) => onAdminDateFilterChange(e.target.value)}
                />
                {adminDateFilter && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAdminDateFilterChange('')}>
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
            <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={exportingAppts || filteredAppointments.length === 0}
                onClick={() => void handleExportAppointmentsSheets()}
                title="Exportar citas filtradas a Google Sheets"
              >
                <FileSpreadsheet size={15} /> {exportingAppts ? 'Exportando...' : 'Sheets'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={filteredAppointments.length === 0}
                onClick={handleExportAppointmentsCsv}
                title="Descargar citas filtradas como CSV"
              >
                <Download size={15} /> CSV
              </button>
            </div>
          </div>
          {exportMsg && (
            <div
              className={`alert ${exportMsg.type === 'success' ? 'alert-success' : 'alert-error'}`}
              role="status"
              style={{ marginTop: '0.75rem', marginBottom: 0 }}
            >
              <span>{exportMsg.text}</span>
            </div>
          )}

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
                const duration = specialties.find((s) => s.id === appt.specialtyId)?.durationMinutes || 30;
                const waUrl = buildPatientWhatsAppConfirmationUrl(appt, clinicSettings, duration);
                const emailUrl = buildPatientEmailConfirmationUrl(appt, clinicSettings, duration);
                return (
                  <article key={appt.id} className="appointment-row">
                    <div className="appointment-main">
                      <div className="appointment-top">
                        <span className="appointment-specialty">
                          {appt.specialtyName} · {appt.date} {appt.time}
                        </span>
                        <span className={`badge badge-${appt.status}`}>{getStatusLabel(appt.status)}</span>
                        {appt.status === 'confirmada' && appt.patientEmail && !appt.googleCalendarEventId && (
                          <span className="badge badge-pendiente" title="Aún no se ha enviado la invitación por Google Calendar">
                            Sin GCal
                          </span>
                        )}
                        {appt.needsReschedule && <span className="badge badge-reschedule">Por reprogramar</span>}
                        <span className="badge badge-channel">{getChannelLabel(appt.bookingChannel)}</span>
                        {isRecurring && (
                          <span className="badge badge-series">
                            <Repeat size={11} />
                            {getRecurrenceLabel(appt.recurrence)} · {appt.occurrenceIndex}/{appt.occurrenceTotal}
                          </span>
                        )}
                      </div>

                      <div className="appointment-details">
                        <span className="appointment-detail-item">
                          <UserIcon size={14} /> <strong>{appt.patientName}</strong>
                        </span>
                        {appt.patientPhone && (
                          <span className="appointment-detail-item tabular">
                            <Phone size={14} /> {appt.patientPhone}
                          </span>
                        )}
                        {appt.patientEmail ? (
                          <span className="appointment-detail-item">
                            <Mail size={14} /> {appt.patientEmail}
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
                          aria-label={`Notas compartidas para ${appt.patientName}`}
                          placeholder="Notas compartidas entre médico y secretarias..."
                          value={currentNote}
                          maxLength={400}
                          onChange={(e) => setNotesDraft((prev) => ({ ...prev, [appt.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyApptId(appt.id);
                            try {
                              await onUpdateAppointment(appt.id, { adminNotes: currentNote });
                            } finally {
                              setBusyApptId(null);
                            }
                          }}
                        >
                          <Save size={14} /> Guardar nota
                        </button>
                      </div>
                      {appt.notesUpdatedBy && (
                        <span className="field-hint">
                          Última edición: {appt.notesUpdatedBy}
                          {appt.notesUpdatedAt ? ` · ${new Date(appt.notesUpdatedAt).toLocaleString('es-GT')}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="appointment-actions">
                      <div className="admin-status-bar">
                        {waUrl && appt.status !== 'cancelada' && (
                          <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                            <MessageCircle size={14} /> WhatsApp
                          </a>
                        )}
                        {emailUrl && appt.status !== 'cancelada' && (
                          <a href={emailUrl} className="btn btn-secondary btn-sm">
                            <Mail size={14} /> Correo
                          </a>
                        )}
                        {appt.status !== 'completada' && appt.status !== 'cancelada' && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenRescheduleModal(appt)}>
                            <RefreshCw size={14} /> Reagendar
                          </button>
                        )}
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRequestCalendarSync(appt)}>
                          <CalendarCheck2 size={14} /> {appt.googleCalendarEventId ? 'Actualizar GCal' : 'Enviar a GCal'}
                        </button>
                        {appt.status !== 'confirmada' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyApptId(appt.id);
                              try {
                                await onUpdateAppointment(appt.id, { status: 'confirmada' });
                              } finally {
                                setBusyApptId(null);
                              }
                            }}
                          >
                            <CheckCircle2 size={14} /> Confirmar
                          </button>
                        )}
                        {appt.status !== 'cancelada' && (
                          <button
                            type="button"
                            className="btn btn-danger-soft btn-sm"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyApptId(appt.id);
                              try {
                                await onUpdateAppointment(appt.id, { status: 'cancelada' });
                              } finally {
                                setBusyApptId(null);
                              }
                            }}
                          >
                            <Ban size={14} /> Cancelar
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
              <label htmlFor="block-specialty" className="field-label">Médico / Especialidad</label>
              <select
                id="block-specialty"
                className="select"
                value={activeBlockSpecialty?.id || ''}
                onChange={(e) => setBlockSpecialtyId(e.target.value)}
              >
                {visibleSpecialties.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.doctorName})</option>
                ))}
              </select>
            </div>
            <div className="field-group" style={{ minWidth: 165 }}>
              <label htmlFor="block-date" className="field-label">Fecha</label>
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
              <label htmlFor="block-label" className="field-label">Etiqueta pública del bloqueo</label>
              <input
                id="block-label"
                type="text"
                className="input"
                value={blockLabel}
                onChange={(e) => setBlockLabel(e.target.value)}
                maxLength={80}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
            <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
              Haz clic en un bloque <strong>libre</strong> para bloquearlo o en uno <strong>bloqueado</strong> para liberarlo.
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-danger-soft btn-sm" onClick={onOpenCloseDay}>
                <AlertTriangle size={14} /> Cerrar día por imprevisto
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={batchBusy} onClick={() => void handleBatchBlock('morning')}>
                Bloquear mañana
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={batchBusy} onClick={() => void handleBatchBlock('afternoon')}>
                Bloquear tarde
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
                    {isBusy ? 'Actualizando...' : state === 'free' ? (
                      <><Unlock size={13} /> Libre · Bloquear</>
                    ) : state === 'booked' ? (
                      <><Clock size={13} /> Cita reservada</>
                    ) : (
                      <><Lock size={13} /> {entry?.blockLabel || 'Bloqueado'} · Liberar</>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'equipo' && (
        <TeamApprovalsPanel
          profile={profile}
          specialties={specialties}
          specialtyContacts={specialtyContacts}
          staffMembers={staffMembers}
          accessRequests={accessRequests}
          clinicSettings={clinicSettings}
          onSaveStaffDirect={onSaveStaffDirect}
          onRemoveStaffDirect={onRemoveStaffDirect}
          onSubmitRequest={onSubmitAccessRequest}
          onDecideRequest={onDecideAccessRequest}
        />
      )}

      {subTab === 'doctores' && (canManageClinic || isDoctor) && (
        <div style={{ display: 'grid', gap: '1.25rem' }}>
          <div className="card">
            <div className="section-label">Horarios y contacto privado (correo GCal y WhatsApp directo del médico)</div>
            <div className="appointments-stack">
              {visibleSpecialties.map((s) => {
                const contact = specialtyContacts[s.id];
                const draft = specEdits[s.id] || {
                  startHour: s.startHour,
                  endHour: s.endHour,
                  durationMinutes: s.durationMinutes,
                  doctorEmail: contact?.doctorEmail || s.doctorEmail || '',
                  doctorPhone: contact?.doctorPhone || s.doctorPhone || '',
                };
                return (
                  <div key={s.id} className="appointment-row">
                    <div className="appointment-main">
                      <div className="appointment-top">
                        <strong>{s.doctorName}</strong>
                        <span className="badge badge-series">{s.name}</span>
                      </div>
                      <div className="form-row-2" style={{ marginTop: '0.45rem' }}>
                        <div className="field-group">
                          <label htmlFor={`doc-email-${s.id}`} className="field-label">Correo del médico (privado · para Google Calendar)</label>
                          <input
                            id={`doc-email-${s.id}`}
                            type="email"
                            className="input"
                            value={draft.doctorEmail}
                            placeholder="doctor@gmail.com"
                            onChange={(e) =>
                              setSpecEdits((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, doctorEmail: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="field-group">
                          <label htmlFor={`doc-phone-${s.id}`} className="field-label">WhatsApp del médico (privado · aprobaciones)</label>
                          <input
                            id={`doc-phone-${s.id}`}
                            type="tel"
                            className="input"
                            value={draft.doctorPhone}
                            placeholder="Ej. 5555-1234"
                            onChange={(e) =>
                              setSpecEdits((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, doctorPhone: e.target.value },
                              }))
                            }
                          />
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.45rem', maxWidth: 340 }}>
                        <div className="field-group" style={{ flex: 1 }}>
                          <label htmlFor={`doc-start-${s.id}`} className="field-label">Inicio (h)</label>
                          <input
                            id={`doc-start-${s.id}`}
                            type="number"
                            className="input"
                            min={0}
                            max={23}
                            value={draft.startHour}
                            onChange={(e) =>
                              setSpecEdits((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, startHour: Number(e.target.value) },
                              }))
                            }
                          />
                        </div>
                        <div className="field-group" style={{ flex: 1 }}>
                          <label htmlFor={`doc-end-${s.id}`} className="field-label">Fin (h)</label>
                          <input
                            id={`doc-end-${s.id}`}
                            type="number"
                            className="input"
                            min={1}
                            max={24}
                            value={draft.endHour}
                            onChange={(e) =>
                              setSpecEdits((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, endHour: Number(e.target.value) },
                              }))
                            }
                          />
                        </div>
                        <div className="field-group" style={{ flex: 1 }}>
                          <label htmlFor={`doc-dur-${s.id}`} className="field-label">Min</label>
                          <input
                            id={`doc-dur-${s.id}`}
                            type="number"
                            className="input"
                            min={10}
                            max={120}
                            value={draft.durationMinutes}
                            onChange={(e) =>
                              setSpecEdits((prev) => ({
                                ...prev,
                                [s.id]: { ...draft, durationMinutes: Number(e.target.value) },
                              }))
                            }
                          />
                        </div>
                      </div>
                    </div>
                    <div className="appointment-actions" style={{ justifyContent: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void onUpdateSpecialty(s.id, draft)}
                      >
                        <Save size={14} /> Guardar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {canManageClinic && (
            <div className="card">
              <div className="section-label">Agregar nuevo doctor / especialidad</div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCreatingSpec(true);
                  try {
                    await onCreateSpecialty({
                      name: newSpecName.trim(),
                      doctorName: newSpecDoctor.trim(),
                      doctorEmail: newSpecEmail.trim().toLowerCase(),
                      doctorPhone: newSpecPhone.trim(),
                      startHour: newSpecStart,
                      endHour: newSpecEnd,
                      durationMinutes: newSpecDuration,
                    });
                    setNewSpecName('');
                    setNewSpecDoctor('');
                    setNewSpecEmail('');
                    setNewSpecPhone('');
                  } finally {
                    setCreatingSpec(false);
                  }
                }}
                style={{ display: 'grid', gap: '0.85rem' }}
              >
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="new-spec-name" className="field-label">Especialidad</label>
                    <input id="new-spec-name" className="input" value={newSpecName} onChange={(e) => setNewSpecName(e.target.value)} placeholder="Ej. Neurología" required />
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-spec-doctor" className="field-label">Nombre del doctor</label>
                    <input id="new-spec-doctor" className="input" value={newSpecDoctor} onChange={(e) => setNewSpecDoctor(e.target.value)} placeholder="Ej. Dr. Mario Pérez" required />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="new-spec-email" className="field-label">Correo de Google del doctor (opcional)</label>
                    <input id="new-spec-email" className="input" type="email" value={newSpecEmail} onChange={(e) => setNewSpecEmail(e.target.value)} placeholder="doctor@gmail.com" />
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-spec-phone" className="field-label">WhatsApp del doctor (opcional)</label>
                    <input id="new-spec-phone" className="input" type="tel" value={newSpecPhone} onChange={(e) => setNewSpecPhone(e.target.value)} placeholder="Ej. 5555-1234" />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', maxWidth: 340 }}>
                  <div className="field-group" style={{ flex: 1 }}>
                    <label htmlFor="new-spec-start" className="field-label">Inicio</label>
                    <input id="new-spec-start" className="input" type="number" min={0} max={23} value={newSpecStart} onChange={(e) => setNewSpecStart(Number(e.target.value))} />
                  </div>
                  <div className="field-group" style={{ flex: 1 }}>
                    <label htmlFor="new-spec-end" className="field-label">Fin</label>
                    <input id="new-spec-end" className="input" type="number" min={1} max={24} value={newSpecEnd} onChange={(e) => setNewSpecEnd(Number(e.target.value))} />
                  </div>
                  <div className="field-group" style={{ flex: 1 }}>
                    <label htmlFor="new-spec-dur" className="field-label">Min</label>
                    <input id="new-spec-dur" className="input" type="number" min={10} max={120} value={newSpecDuration} onChange={(e) => setNewSpecDuration(Number(e.target.value))} />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary" disabled={creatingSpec}>
                    {creatingSpec ? 'Creando...' : 'Agregar doctor al consultorio'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {subTab === 'consultorio' && canManageClinic && (
        <div className="card">
          <div className="section-label">
            <Building2 size={15} /> Datos públicos del consultorio y WhatsApp de recepción
          </div>
          <form
            onSubmit={async (e) => {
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
            }}
            style={{ display: 'grid', gap: '0.9rem', maxWidth: 640 }}
          >
            <div className="field-group">
              <label htmlFor="clinic-name" className="field-label">Nombre del consultorio</label>
              <input id="clinic-name" type="text" className="input" value={clinicName} onChange={(e) => setClinicName(e.target.value)} required />
            </div>
            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="clinic-phone" className="field-label">Teléfono para llamadas</label>
                <input id="clinic-phone" type="tel" className="input" value={clinicPhone} onChange={(e) => setClinicPhone(e.target.value)} placeholder="+502 2222-3333" />
              </div>
              <div className="field-group">
                <label htmlFor="clinic-whatsapp" className="field-label">WhatsApp de recepción</label>
                <input id="clinic-whatsapp" type="tel" className="input" value={whatsappPhone} onChange={(e) => setWhatsappPhone(e.target.value)} placeholder="+502 5555-1234" />
              </div>
            </div>
            <div className="field-group">
              <label htmlFor="clinic-address" className="field-label">Dirección (opcional)</label>
              <input id="clinic-address" type="text" className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div>
              <button id="save-clinic-settings-btn" type="submit" className="btn btn-primary" disabled={savingSettings}>
                <Save size={15} /> {savingSettings ? 'Guardando...' : 'Guardar configuración'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
