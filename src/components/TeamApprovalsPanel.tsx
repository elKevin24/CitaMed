import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  MessageCircle,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  AccessRequest,
  AccessRequestType,
  ClinicSettings,
  Specialty,
  SpecialtyContact,
  StaffMember,
  StaffRole,
  UserProfile,
} from '../types';
import { buildDoctorApprovalWhatsAppUrl } from '../utils/whatsapp';

interface TeamApprovalsPanelProps {
  profile: UserProfile;
  specialties: Specialty[];
  specialtyContacts?: Record<string, SpecialtyContact>;
  staffMembers: StaffMember[];
  accessRequests: AccessRequest[];
  clinicSettings: ClinicSettings;
  onSaveStaffDirect: (payload: {
    email: string;
    name: string;
    role: StaffRole;
    specialtyIds: string[];
    canApproveClinicChanges?: boolean;
  }) => Promise<void>;
  onRemoveStaffDirect: (email: string, unlinkSpecialtyId?: string) => Promise<void>;
  onSubmitRequest: (payload: {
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
  onDecideRequest: (requestId: string, decision: 'approve' | 'reject') => Promise<void>;
}

const REQUEST_TYPE_LABELS: Record<AccessRequestType, string> = {
  add_staff: 'Agregar secretaria / asistente',
  remove_staff: 'Dar de baja / desvincular secretaria',
  add_doctor: 'Agregar nuevo doctor / especialidad',
  update_specialty: 'Actualizar horario de doctor',
};

export function TeamApprovalsPanel({
  profile,
  specialties,
  specialtyContacts = {},
  staffMembers,
  accessRequests,
  clinicSettings,
  onSaveStaffDirect,
  onRemoveStaffDirect,
  onSubmitRequest,
  onDecideRequest,
}: TeamApprovalsPanelProps) {
  const canManageAll = profile.isAdmin || profile.canApproveClinicChanges;
  const isDoctor = profile.role === 'medico';
  const isDirectManager = canManageAll || isDoctor;

  const assignableSpecialties = canManageAll
    ? specialties
    : specialties.filter((s) => profile.specialtyIds.includes(s.id));

  // Direct add staff form (Doctor/Director/Admin)
  const [directName, setDirectName] = useState('');
  const [directEmail, setDirectEmail] = useState('');
  const [directRole, setDirectRole] = useState<StaffRole>('recepcion');
  const [directSpecs, setDirectSpecs] = useState<string[]>(assignableSpecialties.map((s) => s.id).slice(0, 1));
  const [directIsDirector, setDirectIsDirector] = useState(false);
  const [savingDirect, setSavingDirect] = useState(false);

  // Proposal request form (Secretary/Doctor proposing critical changes)
  const [reqType, setReqType] = useState<AccessRequestType>('add_staff');
  const [reqEmail, setReqEmail] = useState('');
  const [reqName, setReqName] = useState('');
  const [reqSpecs, setReqSpecs] = useState<string[]>(assignableSpecialties.map((s) => s.id).slice(0, 1));
  const [reqSpecName, setReqSpecName] = useState('');
  const [reqStartHour, setReqStartHour] = useState(8);
  const [reqEndHour, setReqEndHour] = useState(17);
  const [reqDuration, setReqDuration] = useState(30);
  const [reqReason, setReqReason] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const pendingRequests = accessRequests.filter((r) => r.status === 'pendiente');

  function toggleSpec(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  function canUserApprove(req: AccessRequest): boolean {
    if (profile.isAdmin) return true;
    if (profile.role !== 'medico') return false;
    if (profile.canApproveClinicChanges) return true;
    if (req.type === 'add_doctor') return false;
    return req.targetSpecialtyIds.every((id) => profile.specialtyIds.includes(id));
  }

  async function handleDirectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!directEmail.trim() || !directName.trim() || directSpecs.length === 0) return;
    setSavingDirect(true);
    try {
      await onSaveStaffDirect({
        email: directEmail.trim().toLowerCase(),
        name: directName.trim(),
        role: canManageAll ? directRole : directRole === 'enfermeria' ? 'enfermeria' : 'recepcion',
        specialtyIds: directSpecs,
        canApproveClinicChanges: canManageAll && directRole === 'medico' ? directIsDirector : false,
      });
      setDirectName('');
      setDirectEmail('');
      setDirectIsDirector(false);
    } finally {
      setSavingDirect(false);
    }
  }

  async function handleRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reqReason.trim()) return;
    setSubmittingReq(true);
    try {
      await onSubmitRequest({
        type: reqType,
        targetEmail: reqEmail.trim().toLowerCase(),
        targetName: reqName.trim(),
        targetRole: reqType === 'add_doctor' ? 'medico' : 'recepcion',
        targetSpecialtyIds: reqSpecs,
        specialtyPayload:
          reqType === 'add_doctor'
            ? {
                name: reqSpecName.trim(),
                doctorName: reqName.trim(),
                startHour: reqStartHour,
                endHour: reqEndHour,
                durationMinutes: reqDuration,
              }
            : undefined,
        reason: reqReason.trim(),
      });
      setReqEmail('');
      setReqName('');
      setReqSpecName('');
      setReqReason('');
    } finally {
      setSubmittingReq(false);
    }
  }

  function specName(id: string): string {
    return specialties.find((s) => s.id === id)?.name || id;
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {/* Pending Approval Requests */}
      {pendingRequests.length > 0 && (
        <section className="pending-inbox">
          <div className="pending-inbox-header">
            <div className="pending-inbox-title">
              <ShieldCheck size={17} color="#b45309" />
              <strong>Solicitudes críticas pendientes de aprobación ({pendingRequests.length})</strong>
            </div>
            <span className="field-hint">
              Solo el médico titular afectado o el Médico Director puede aprobarlas.
            </span>
          </div>

          <div className="pending-inbox-list">
            {pendingRequests.map((req) => {
              const allowed = canUserApprove(req);
              const directDoctorPhone =
                req.targetSpecialtyIds
                  .map((id) => specialtyContacts[id]?.doctorPhone || '')
                  .find((p) => p.trim().length >= 6) || '';
              const waUrl = buildDoctorApprovalWhatsAppUrl(
                clinicSettings,
                `${REQUEST_TYPE_LABELS[req.type]}: ${req.targetName || req.targetEmail} (${req.targetSpecialtyIds.map(specName).join(', ')}). Motivo: ${req.reason}`,
                directDoctorPhone
              );
              return (
                <article key={req.id} className="pending-item">
                  <div className="pending-item-info">
                    <div className="appointment-top">
                      <strong>{REQUEST_TYPE_LABELS[req.type]}</strong>
                      <span className="badge badge-pendiente">Pendiente</span>
                    </div>
                    <div className="appointment-details" style={{ fontSize: '0.82rem' }}>
                      <span>
                        <strong>Solicita:</strong> {req.requestedByName} ({req.requestedByRole})
                      </span>
                      {req.targetEmail && (
                        <span>
                          <strong>Correo:</strong> {req.targetEmail}
                        </span>
                      )}
                      {req.targetSpecialtyIds.length > 0 && (
                        <span>
                          <strong>Práctica(s):</strong> {req.targetSpecialtyIds.map(specName).join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="field-hint">
                      <strong>Motivo:</strong> {req.reason}
                    </div>
                  </div>
                  <div className="pending-item-actions">
                    {allowed ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={decidingId === req.id}
                          onClick={async () => {
                            setDecidingId(req.id);
                            try {
                              await onDecideRequest(req.id, 'approve');
                            } finally {
                              setDecidingId(null);
                            }
                          }}
                        >
                          <CheckCircle2 size={14} />
                          Aprobar
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-soft btn-sm"
                          disabled={decidingId === req.id}
                          onClick={async () => {
                            setDecidingId(req.id);
                            try {
                              await onDecideRequest(req.id, 'reject');
                            } finally {
                              setDecidingId(null);
                            }
                          }}
                        >
                          <Ban size={14} />
                          Rechazar
                        </button>
                      </>
                    ) : waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-whatsapp btn-sm"
                      >
                        <MessageCircle size={14} />
                        Avisar al doctor por WhatsApp
                      </a>
                    ) : (
                      <span className="field-hint">Esperando aprobación del médico</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Team List */}
      <div className="card">
        <div className="section-label">Equipo autorizado ({staffMembers.length})</div>
        {staffMembers.length === 0 ? (
          <div className="empty-state" style={{ padding: '1.5rem 1rem' }}>
            <h3>Sin personal adicional registrado aún</h3>
            <p>Agrega el correo de Google de tus médicos o secretarias para habilitar su acceso aislado.</p>
          </div>
        ) : (
          <div className="appointments-stack">
            {staffMembers.map((m) => (
              <div key={m.email} className="appointment-row" style={{ alignItems: 'center' }}>
                <div className="appointment-main">
                  <div className="appointment-top">
                    <strong>{m.name}</strong>
                    <span className={`badge ${m.role === 'medico' ? 'badge-completada' : m.role === 'enfermeria' ? 'badge-series' : 'badge-confirmada'}`}>
                      {m.role === 'medico' ? 'Médico' : m.role === 'enfermeria' ? 'Enfermería' : 'Secretaria'}
                    </span>
                    {m.canApproveClinicChanges && (
                      <span className="badge badge-series">Director</span>
                    )}
                  </div>
                  <div className="appointment-details" style={{ fontSize: '0.83rem' }}>
                    <span>{m.email}</span>
                    <span>
                      <strong>Prácticas:</strong>{' '}
                      {(m.specialtyIds || []).map(specName).join(', ') || 'Sin asignar'}
                    </span>
                  </div>
                </div>
                {isDirectManager && (canManageAll || m.role !== 'medico') && m.email !== profile.email && (
                  <button
                    type="button"
                    className="btn btn-danger-soft btn-sm"
                    onClick={() =>
                      void onRemoveStaffDirect(
                        m.email,
                        !canManageAll && profile.specialtyIds.length === 1
                          ? profile.specialtyIds[0]
                          : undefined
                      )
                    }
                  >
                    <Trash2 size={14} />
                    {!canManageAll && (m.specialtyIds || []).length > 1
                      ? 'Desvincular de mi agenda'
                      : 'Revocar acceso'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Direct Add Staff (Doctor / Director / Admin) */}
      {isDirectManager && (
        <div className="card">
          <div className="section-label">
            <UserPlus size={15} />
            {canManageAll
              ? 'Agregar médico, enfermería o secretaria directamente'
              : 'Agregar secretaria o enfermería a mi agenda'}
          </div>
          <form onSubmit={handleDirectSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="direct-name" className="field-label">Nombre completo</label>
                <input
                  id="direct-name"
                  type="text"
                  className="input"
                  value={directName}
                  onChange={(e) => setDirectName(e.target.value)}
                  placeholder="Ej. Ana Pérez"
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="direct-email" className="field-label">Correo de Google</label>
                <input
                  id="direct-email"
                  type="email"
                  className="input"
                  value={directEmail}
                  onChange={(e) => setDirectEmail(e.target.value)}
                  placeholder="correo@gmail.com"
                  required
                />
              </div>
            </div>

            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="direct-role" className="field-label">Rol</label>
                <select
                  id="direct-role"
                  className="select"
                  value={directRole}
                  onChange={(e) => setDirectRole(e.target.value as StaffRole)}
                >
                  <option value="recepcion">Secretaria / Recepción</option>
                  <option value="enfermeria">Enfermería / Asistente Clínica</option>
                  {canManageAll && <option value="medico">Médico</option>}
                </select>
              </div>
              {canManageAll && directRole === 'medico' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.4rem', fontSize: '0.86rem' }}>
                  <input
                    type="checkbox"
                    checked={directIsDirector}
                    onChange={(e) => setDirectIsDirector(e.target.checked)}
                  />
                  Designar como Médico Director (aprueba nuevos doctores)
                </label>
              )}
            </div>

            <div className="field-group">
              <span className="field-label">Especialidades / médicos asignados</span>
              <div className="checkbox-grid">
                {assignableSpecialties.map((s) => (
                  <label key={s.id} className="checkbox-chip">
                    <input
                      type="checkbox"
                      checked={directSpecs.includes(s.id)}
                      onChange={() => toggleSpec(directSpecs, s.id, setDirectSpecs)}
                    />
                    <span>{s.name} ({s.doctorName})</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={savingDirect || directSpecs.length === 0}>
                <UserPlus size={15} />
                {savingDirect ? 'Guardando...' : 'Guardar en el equipo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Proposal Form (for Secretaries or non-director Doctors proposing critical changes) */}
      <div className="card">
        <div className="section-label">
          <Send size={15} />
          Proponer cambio crítico (con aprobación del médico / director)
        </div>
        <p style={{ margin: '0 0 0.85rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          Si necesitas agregar o dar de baja una secretaria, o incorporar un nuevo doctor al consultorio, envía la solicitud aquí para que quede documentada y sea aprobada en 1 clic sin llamar al desarrollador.
        </p>

        <form onSubmit={handleRequestSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
          <div className="field-group" style={{ maxWidth: 320 }}>
            <label htmlFor="req-type" className="field-label">Tipo de cambio</label>
            <select
              id="req-type"
              className="select"
              value={reqType}
              onChange={(e) => setReqType(e.target.value as AccessRequestType)}
            >
              <option value="add_staff">Agregar secretaria</option>
              <option value="remove_staff">Dar de baja / desvincular secretaria</option>
              <option value="add_doctor">Agregar nuevo doctor / especialidad</option>
            </select>
          </div>

          <div className="form-row-2">
            <div className="field-group">
              <label htmlFor="req-name" className="field-label">
                {reqType === 'add_doctor' ? 'Nombre del nuevo doctor' : 'Nombre de la secretaria'}
              </label>
              <input
                id="req-name"
                type="text"
                className="input"
                value={reqName}
                onChange={(e) => setReqName(e.target.value)}
                placeholder={reqType === 'add_doctor' ? 'Ej. Dr. Luis Torres' : 'Ej. María Gómez'}
                required
              />
            </div>
            <div className="field-group">
              <label htmlFor="req-email" className="field-label">Correo de Google</label>
              <input
                id="req-email"
                type="email"
                className="input"
                value={reqEmail}
                onChange={(e) => setReqEmail(e.target.value)}
                placeholder="correo@gmail.com"
                required={reqType !== 'add_doctor'}
              />
            </div>
          </div>

          {reqType === 'add_doctor' ? (
            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="req-spec-name" className="field-label">Especialidad</label>
                <input
                  id="req-spec-name"
                  type="text"
                  className="input"
                  value={reqSpecName}
                  onChange={(e) => setReqSpecName(e.target.value)}
                  placeholder="Ej. Odontología"
                  required
                />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <div className="field-group" style={{ flex: 1 }}>
                  <label htmlFor="req-start" className="field-label">Inicio (h)</label>
                  <input id="req-start" type="number" className="input" min={0} max={23} value={reqStartHour} onChange={(e) => setReqStartHour(Number(e.target.value))} />
                </div>
                <div className="field-group" style={{ flex: 1 }}>
                  <label htmlFor="req-end" className="field-label">Fin (h)</label>
                  <input id="req-end" type="number" className="input" min={1} max={24} value={reqEndHour} onChange={(e) => setReqEndHour(Number(e.target.value))} />
                </div>
                <div className="field-group" style={{ flex: 1 }}>
                  <label htmlFor="req-dur" className="field-label">Min</label>
                  <input id="req-dur" type="number" className="input" min={10} max={120} value={reqDuration} onChange={(e) => setReqDuration(Number(e.target.value))} />
                </div>
              </div>
            </div>
          ) : (
            <div className="field-group">
              <span className="field-label">Práctica(s) afectada(s)</span>
              <div className="checkbox-grid">
                {assignableSpecialties.map((s) => (
                  <label key={s.id} className="checkbox-chip">
                    <input
                      type="checkbox"
                      checked={reqSpecs.includes(s.id)}
                      onChange={() => toggleSpec(reqSpecs, s.id, setReqSpecs)}
                    />
                    <span>{s.name} ({s.doctorName})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="field-group">
            <label htmlFor="req-reason" className="field-label">Motivo de la solicitud</label>
            <input
              id="req-reason"
              type="text"
              className="input"
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Ej. Nueva asistente de turno vespertino / ya no labora en clínica..."
              maxLength={300}
              required
            />
          </div>

          <div>
            <button type="submit" className="btn btn-secondary" disabled={submittingReq}>
              <Send size={14} />
              {submittingReq ? 'Enviando solicitud...' : 'Enviar para aprobación del médico'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
