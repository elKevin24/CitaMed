import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  HeartPulse,
  Lock,
  Pill,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  createClinicalEncounter,
  createClinicalPatient,
  createInventoryMovement,
  listClinicalPatients,
  listInventoryItems,
  loadPatientHistory,
  updateClinicalEncounter,
  updateClinicalPatient,
} from '../api';
import { uploadExamFileToDrive } from '../services/googleDrive';
import type {
  Appointment,
  ClinicalEncounter,
  ClinicSettings,
  EncounterStatus,
  ExamOrder,
  ExamStatus,
  InventoryItem,
  PatientRecord,
  PrescriptionItem,
  Specialty,
  UserProfile,
  VitalsData,
} from '../types';
import { getTodayIso } from '../utils/schedule';
import { PrescriptionPrintModal } from './PrescriptionPrintModal';
import { VitalsChart } from './VitalsChart';

interface ClinicalWorkspaceProps {
  profile: UserProfile;
  clinicSettings: ClinicSettings;
  visibleSpecialties: Specialty[];
  initialAppointment?: Appointment | null;
  onClearInitialAppointment?: () => void;
  onScheduleFollowUp: (specialty: Specialty, suggestedDate: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

type ChartTab = 'doc' | 'triage' | 'private' | 'rx';

function makeLocalId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function ClinicalWorkspace({
  profile,
  clinicSettings,
  visibleSpecialties,
  initialAppointment,
  onClearInitialAppointment,
  onScheduleFollowUp,
  onNotify,
}: ClinicalWorkspaceProps) {
  const [specialtyFilter, setSpecialtyFilter] = useState<string>(
    initialAppointment?.specialtyId || visibleSpecialties[0]?.id || ''
  );
  const [search, setSearch] = useState(initialAppointment?.patientName || '');
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loadingPatients, setLoadingPatients] = useState(true);
  const [patientsError, setPatientsError] = useState<string | null>(null);

  const [selectedPatient, setSelectedPatient] = useState<PatientRecord | null>(null);
  const [encounters, setEncounters] = useState<ClinicalEncounter[]>([]);
  const [activeEncounterId, setActiveEncounterId] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [chartTab, setChartTab] = useState<ChartTab>('doc');
  const [saving, setSaving] = useState(false);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [dispensingId, setDispensingId] = useState<string | null>(null);

  const [showNewPatient, setShowNewPatient] = useState(false);
  const [npFullName, setNpFullName] = useState('');
  const [npPhone, setNpPhone] = useState('');
  const [npEmail, setNpEmail] = useState('');
  const [npDocId, setNpDocId] = useState('');
  const [npBirthDate, setNpBirthDate] = useState('');
  const [npSex, setNpSex] = useState<'F' | 'M' | 'otro' | ''>('');
  const [npAddress, setNpAddress] = useState('');
  const [npEmergency, setNpEmergency] = useState('');
  const [npAllergies, setNpAllergies] = useState('');
  const [npChronic, setNpChronic] = useState('');
  const [npMeds, setNpMeds] = useState('');
  const [creatingPatient, setCreatingPatient] = useState(false);

  // Patient draft fields
  const [patDraft, setPatDraft] = useState<Partial<PatientRecord>>({});

  // Encounter draft fields
  const [encStatus, setEncStatus] = useState<EncounterStatus>('en_triaje');
  const [vitalsDraft, setVitalsDraft] = useState<VitalsData>({});
  const [nursingNotes, setNursingNotes] = useState('');
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>([]);
  const [exams, setExams] = useState<ExamOrder[]>([]);
  const [patientInstructions, setPatientInstructions] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [nextFollowUpNotes, setNextFollowUpNotes] = useState('');
  const [clinicalEvolution, setClinicalEvolution] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [privateDoctorNotes, setPrivateDoctorNotes] = useState('');

  const [showPrintModal, setShowPrintModal] = useState(false);

  const activeSpecialtyId = selectedPatient?.specialtyId || specialtyFilter || visibleSpecialties[0]?.id || '';
  const isClinical = profile.isAdmin || profile.role === 'medico' || profile.role === 'enfermeria';
  const isDoctor = profile.isAdmin || profile.role === 'medico';

  const loadPatients = useCallback(async () => {
    setLoadingPatients(true);
    setPatientsError(null);
    try {
      const list = await listClinicalPatients({
        specialtyId: specialtyFilter || undefined,
        q: search.trim() || undefined,
      });
      setPatients(list);
    } catch (err) {
      setPatientsError(err instanceof Error ? err.message : 'No se pudo cargar la lista de pacientes.');
    } finally {
      setLoadingPatients(false);
    }
  }, [specialtyFilter, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPatients();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [loadPatients]);

  // Pre-fill new patient modal if navigated from an appointment
  useEffect(() => {
    if (!initialAppointment) return;
    setSpecialtyFilter(initialAppointment.specialtyId);
    setSearch(initialAppointment.patientName);
    setNpFullName(initialAppointment.patientName);
    setNpPhone(initialAppointment.patientPhone || '');
    setNpEmail(initialAppointment.patientEmail || '');
  }, [initialAppointment]);

  // Load inventory items accessible to this practice for Rx linking / dispensing
  useEffect(() => {
    if (!activeSpecialtyId) return;
    void listInventoryItems()
      .then((list) =>
        setInventoryItems(list.filter((i) => i.scope === 'general' || i.scope === activeSpecialtyId))
      )
      .catch(() => setInventoryItems([]));
  }, [activeSpecialtyId]);

  const activeEncounter = useMemo(
    () => encounters.find((e) => e.id === activeEncounterId) || null,
    [encounters, activeEncounterId]
  );

  function hydrateEncounter(enc: ClinicalEncounter | null) {
    if (!enc) {
      setEncStatus(isDoctor ? 'en_consulta' : 'en_triaje');
      setVitalsDraft({});
      setNursingNotes('');
      setPrescriptions([]);
      setExams([]);
      setPatientInstructions('');
      setNextFollowUpDate('');
      setNextFollowUpNotes('');
      setClinicalEvolution('');
      setDiagnosis('');
      setPrivateDoctorNotes('');
      return;
    }
    setEncStatus(enc.status);
    setVitalsDraft(enc.vitals || {});
    setNursingNotes(enc.nursingNotes || '');
    setPrescriptions(Array.isArray(enc.prescriptions) ? enc.prescriptions : []);
    setExams(Array.isArray(enc.exams) ? enc.exams : []);
    setPatientInstructions(enc.patientInstructions || '');
    setNextFollowUpDate(enc.nextFollowUpDate || '');
    setNextFollowUpNotes(enc.nextFollowUpNotes || '');
    setClinicalEvolution(enc.privateNote?.clinicalEvolution || '');
    setDiagnosis(enc.privateNote?.diagnosis || '');
    setPrivateDoctorNotes(enc.privateNote?.privateDoctorNotes || '');
  }

  async function selectPatient(pat: PatientRecord) {
    setSelectedPatient(pat);
    setPatDraft(pat);
    setLoadingHistory(true);
    try {
      const data = await loadPatientHistory(pat.id);
      setSelectedPatient(data.patient);
      setPatDraft(data.patient);
      setEncounters(data.encounters);
      const first = data.encounters[0] || null;
      setActiveEncounterId(first?.id || null);
      hydrateEncounter(first);
      if (isDoctor) setChartTab('private');
      else if (isClinical) setChartTab('triage');
      else setChartTab('doc');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo cargar la ficha clínica.');
    } finally {
      setLoadingHistory(false);
    }
  }

  const sharedPhoneCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of patients) {
      if (p.normalizedPhone && p.normalizedPhone.length >= 6) {
        map.set(p.normalizedPhone, (map.get(p.normalizedPhone) || 0) + 1);
      }
    }
    return map;
  }, [patients]);

  async function handleCreatePatient(e: React.FormEvent) {
    e.preventDefault();
    if (!specialtyFilter && !visibleSpecialties[0]) return;
    setCreatingPatient(true);
    try {
      const created = await createClinicalPatient({
        specialtyId: specialtyFilter || visibleSpecialties[0].id,
        fullName: npFullName.trim(),
        phone: npPhone.trim(),
        email: npEmail.trim().toLowerCase(),
        documentId: npDocId.trim(),
        birthDate: npBirthDate,
        sex: npSex,
        address: npAddress.trim(),
        emergencyContact: npEmergency.trim(),
        allergies: isClinical ? npAllergies.trim() : undefined,
        chronicConditions: isClinical ? npChronic.trim() : undefined,
        currentMedications: isClinical ? npMeds.trim() : undefined,
      });
      setShowNewPatient(false);
      setNpFullName('');
      setNpPhone('');
      setNpEmail('');
      setNpDocId('');
      setNpBirthDate('');
      setNpSex('');
      setNpAddress('');
      setNpEmergency('');
      setNpAllergies('');
      setNpChronic('');
      setNpMeds('');
      if (onClearInitialAppointment) onClearInitialAppointment();
      onNotify('success', `Ficha creada para ${created.fullName}.`);
      await loadPatients();
      await selectPatient(created);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo crear la ficha.');
    } finally {
      setCreatingPatient(false);
    }
  }

  async function handleSavePatientDoc() {
    if (!selectedPatient) return;
    setSaving(true);
    try {
      const payload: Partial<PatientRecord> = {
        fullName: patDraft.fullName,
        phone: patDraft.phone,
        email: patDraft.email,
        documentId: patDraft.documentId,
        birthDate: patDraft.birthDate,
        sex: patDraft.sex,
        address: patDraft.address,
        emergencyContact: patDraft.emergencyContact,
      };
      if (isClinical) {
        payload.allergies = patDraft.allergies;
        payload.chronicConditions = patDraft.chronicConditions;
        payload.currentMedications = patDraft.currentMedications;
      }
      const updated = await updateClinicalPatient(selectedPatient.id, payload);
      setSelectedPatient(updated);
      setPatDraft(updated);
      onNotify('success', 'Datos del paciente guardados.');
      await loadPatients();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo guardar la ficha.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEncounter(createNew = false) {
    if (!selectedPatient) return;
    setSaving(true);
    try {
      const payload: Parameters<typeof createClinicalEncounter>[0] = {
        patientId: selectedPatient.id,
        appointmentId: initialAppointment?.id || '',
        date: getTodayIso(),
        status: encStatus,
        nextFollowUpDate,
        nextFollowUpNotes,
      };
      if (isClinical) {
        payload.vitals = vitalsDraft;
        payload.nursingNotes = nursingNotes;
        payload.prescriptions = prescriptions;
        payload.exams = exams;
        payload.patientInstructions = patientInstructions;
      }
      if (isDoctor) {
        payload.privateNote = {
          clinicalEvolution,
          diagnosis,
          privateDoctorNotes,
        };
      }

      let saved: ClinicalEncounter;
      if (createNew || !activeEncounterId) {
        saved = await createClinicalEncounter(payload);
        setEncounters((prev) => [saved, ...prev]);
        setActiveEncounterId(saved.id);
      } else {
        saved = await updateClinicalEncounter(activeEncounterId, payload);
        setEncounters((prev) => prev.map((e) => (e.id === saved.id ? saved : e)));
      }
      hydrateEncounter(saved);
      onNotify('success', createNew ? 'Nueva consulta creada.' : 'Consulta clínica guardada.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo guardar la consulta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDispenseRxItem(item: PrescriptionItem) {
    if (!selectedPatient || !activeEncounterId) {
      onNotify('error', 'Guarda la consulta primero antes de dispensar desde inventario.');
      return;
    }
    if (!item.inventoryItemId) {
      onNotify('error', 'Vincula un artículo del inventario para dispensar.');
      return;
    }
    const qty = Number(item.quantityToDispense);
    if (!Number.isFinite(qty) || qty < 1) {
      onNotify('error', 'Indica una cantidad válida mayor o igual a 1 para dispensar.');
      return;
    }
    setDispensingId(item.id);
    try {
      const res = await createInventoryMovement({
        itemId: item.inventoryItemId,
        type: 'dispensacion_receta',
        quantity: Math.floor(qty),
        reason: `Dispensado en receta (${selectedPatient.fullName})`,
        encounterId: activeEncounterId,
        prescriptionItemId: item.id,
        patientName: selectedPatient.fullName,
        idempotencyKey: `disp_${activeEncounterId}_${item.id}`,
      });
      if (res.movement) {
        const movId = res.movement.id;
        setPrescriptions((prev) =>
          prev.map((p) => (p.id === item.id ? { ...p, dispensedMovementId: movId } : p))
        );
        setEncounters((prev) =>
          prev.map((enc) =>
            enc.id === activeEncounterId
              ? {
                  ...enc,
                  prescriptions: (enc.prescriptions || []).map((p) =>
                    p.id === item.id ? { ...p, dispensedMovementId: movId } : p
                  ),
                }
              : enc
          )
        );
      }
      onNotify(
        'success',
        res.duplicate
          ? 'Esta receta ya había sido dispensada (no se descontó doble).'
          : `Se descontaron ${Math.floor(qty)} unidad(es) de inventario y se registró en Kardex.`
      );
      const inv = await listInventoryItems();
      setInventoryItems(inv.filter((i) => i.scope === 'general' || i.scope === activeSpecialtyId));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo dispensar del inventario.');
    } finally {
      setDispensingId(null);
    }
  }

  function addRxRow() {
    setPrescriptions((prev) => [
      ...prev,
      {
        id: makeLocalId(),
        inventoryItemId: '',
        medicationName: '',
        dose: '',
        frequency: '',
        duration: '',
        instructions: '',
        quantityToDispense: 1,
      },
    ]);
  }

  function addExamRow() {
    setExams((prev) => [
      ...prev,
      {
        id: makeLocalId(),
        examType: '',
        status: 'solicitado',
        instructions: '',
        resultSummary: '',
        externalUrl: '',
      },
    ]);
  }

  const activeSpecialty = visibleSpecialties.find((s) => s.id === activeSpecialtyId) || null;

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {/* Top Patient Search & Selection */}
      <div className="card">
        <div className="batch-bar" style={{ alignItems: 'flex-end', marginBottom: '0.75rem' }}>
          {visibleSpecialties.length > 1 && (
            <div className="field-group" style={{ minWidth: 200 }}>
              <label htmlFor="clin-spec" className="field-label">Práctica / Médico</label>
              <select
                id="clin-spec"
                className="select"
                value={specialtyFilter}
                onChange={(e) => {
                  setSpecialtyFilter(e.target.value);
                  setSelectedPatient(null);
                }}
              >
                {visibleSpecialties.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.doctorName})</option>
                ))}
              </select>
            </div>
          )}
          <div className="field-group" style={{ flex: 1, minWidth: 210 }}>
            <label htmlFor="clin-search" className="field-label">
              <Search size={12} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
              Buscar ficha por nombre, teléfono o DPI
            </label>
            <input
              id="clin-search"
              type="text"
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ej. Rosa Méndez o 5555-1234"
            />
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setShowNewPatient(true)}>
            <UserPlus size={15} /> Nueva ficha
          </button>
        </div>

        {patientsError && (
          <div className="alert alert-error" role="alert">
            <div>{patientsError}</div>
          </div>
        )}

        {loadingPatients ? (
          <div className="skeleton-box" />
        ) : patients.length === 0 ? (
          <div className="empty-state" style={{ padding: '1.25rem', borderStyle: 'solid' }}>
            <p style={{ margin: 0 }}>
              No se encontraron fichas para esta búsqueda. Pulsa <strong>Nueva ficha</strong> para crear un expediente sin mezclar familiares.
            </p>
          </div>
        ) : (
          <div className="checkbox-grid">
            {patients.map((p) => {
              const isSelected = selectedPatient?.id === p.id;
              const isShared = p.normalizedPhone && (sharedPhoneCount.get(p.normalizedPhone) || 0) > 1;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ justifyContent: 'flex-start', textAlign: 'left', height: 'auto', padding: '0.45rem 0.7rem' }}
                  onClick={() => void selectPatient(p)}
                >
                  <div>
                    <div style={{ fontWeight: 700 }}>{p.fullName}</div>
                    <div style={{ fontSize: '0.73rem', opacity: 0.85 }}>
                      {[p.phone, p.documentId].filter(Boolean).join(' · ') || 'Sin teléfono'}
                      {isShared ? ' (tel. familiar)' : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Patient Workspace */}
      {selectedPatient && (
        <div className="card">
          <div className="appointment-top" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{selectedPatient.fullName}</h2>
              <div className="field-hint tabular">
                {[selectedPatient.phone, selectedPatient.email, selectedPatient.documentId && `ID: ${selectedPatient.documentId}`]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setActiveEncounterId(null);
                  hydrateEncounter(null);
                  if (isDoctor) setChartTab('private');
                  else if (isClinical) setChartTab('triage');
                }}
              >
                <Plus size={14} /> Nueva atención
              </button>
              {activeEncounter && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowPrintModal(true)}>
                  <Printer size={14} /> Receta / PDF
                </button>
              )}
              {nextFollowUpDate && activeSpecialty && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onScheduleFollowUp(activeSpecialty, nextFollowUpDate)}
                >
                  <CalendarPlus size={14} /> Agendar control ({nextFollowUpDate})
                </button>
              )}
            </div>
          </div>

          {selectedPatient.allergies && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <AlertTriangle size={16} />
                <span>
                  <strong>ALERTA DE ALERGIAS:</strong> {selectedPatient.allergies}
                </span>
              </div>
            </div>
          )}

          {/* Role-scoped Tabs */}
          <div className="admin-subtabs" style={{ marginBottom: '1rem' }}>
            <button type="button" className={`btn btn-sm ${chartTab === 'doc' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setChartTab('doc')}>
              <FileText size={14} /> Documentación
            </button>
            {isClinical && (
              <button type="button" className={`btn btn-sm ${chartTab === 'triage' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setChartTab('triage')}>
                <HeartPulse size={14} /> Signos Vitales / Enfermería
              </button>
            )}
            {isDoctor && (
              <button type="button" className={`btn btn-sm ${chartTab === 'private' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setChartTab('private')}>
                <Lock size={14} /> Nota Privada Médico
              </button>
            )}
            <button type="button" className={`btn btn-sm ${chartTab === 'rx' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setChartTab('rx')}>
              <Pill size={14} /> Receta, Exámenes y Control
            </button>
          </div>

          {loadingHistory ? (
            <div className="skeleton-box" />
          ) : (
            <>
              {/* Tab 1: Patient Documentation */}
              {chartTab === 'doc' && (
                <div style={{ display: 'grid', gap: '0.85rem' }}>
                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="pat-full-name" className="field-label">Nombre completo</label>
                      <input id="pat-full-name" className="input" value={patDraft.fullName || ''} onChange={(e) => setPatDraft((p) => ({ ...p, fullName: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="pat-document-id" className="field-label">DPI / Código interno</label>
                      <input id="pat-document-id" className="input" value={patDraft.documentId || ''} onChange={(e) => setPatDraft((p) => ({ ...p, documentId: e.target.value }))} />
                    </div>
                  </div>
                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="pat-phone" className="field-label">Teléfono / WhatsApp</label>
                      <input id="pat-phone" className="input" value={patDraft.phone || ''} onChange={(e) => setPatDraft((p) => ({ ...p, phone: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="pat-email" className="field-label">Correo electrónico</label>
                      <input id="pat-email" className="input" value={patDraft.email || ''} onChange={(e) => setPatDraft((p) => ({ ...p, email: e.target.value }))} />
                    </div>
                  </div>
                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="pat-birth-date" className="field-label">Fecha de nacimiento</label>
                      <input id="pat-birth-date" type="date" className="input" value={patDraft.birthDate || ''} onChange={(e) => setPatDraft((p) => ({ ...p, birthDate: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="pat-emergency-contact" className="field-label">Contacto de emergencia</label>
                      <input id="pat-emergency-contact" className="input" value={patDraft.emergencyContact || ''} onChange={(e) => setPatDraft((p) => ({ ...p, emergencyContact: e.target.value }))} />
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="pat-address" className="field-label">Dirección</label>
                    <input id="pat-address" className="input" value={patDraft.address || ''} onChange={(e) => setPatDraft((p) => ({ ...p, address: e.target.value }))} />
                  </div>
                  {isClinical ? (
                    <>
                      <div className="field-group">
                        <label htmlFor="pat-allergies" className="field-label">Alergias (alerta visible)</label>
                        <input id="pat-allergies" className="input" value={patDraft.allergies || ''} onChange={(e) => setPatDraft((p) => ({ ...p, allergies: e.target.value }))} placeholder="Ej. Penicilina, sulfas..." />
                      </div>
                      <div className="form-row-2">
                        <div className="field-group">
                          <label htmlFor="pat-chronic" className="field-label">Antecedentes crónicos</label>
                          <textarea id="pat-chronic" className="textarea" value={patDraft.chronicConditions || ''} onChange={(e) => setPatDraft((p) => ({ ...p, chronicConditions: e.target.value }))} />
                        </div>
                        <div className="field-group">
                          <label htmlFor="pat-current-meds" className="field-label">Medicamentos actuales</label>
                          <textarea id="pat-current-meds" className="textarea" value={patDraft.currentMedications || ''} onChange={(e) => setPatDraft((p) => ({ ...p, currentMedications: e.target.value }))} />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="alert alert-info">
                      <div>Alergias, antecedentes y medicamentos actuales solo son editables por enfermería o el médico titular.</div>
                    </div>
                  )}
                  <div>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSavePatientDoc()}>
                      <Save size={15} /> {saving ? 'Guardando...' : 'Guardar documentación'}
                    </button>
                  </div>
                </div>
              )}

              {/* Tab 2: Vitals / Nursing */}
              {chartTab === 'triage' && isClinical && (
                <div style={{ display: 'grid', gap: '0.85rem' }}>
                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="enc-status" className="field-label">Estado de la atención</label>
                      <select id="enc-status" className="select" value={encStatus} onChange={(e) => setEncStatus(e.target.value as EncounterStatus)}>
                        <option value="en_triaje">En triaje (enfermería)</option>
                        <option value="en_consulta">En consulta (médico)</option>
                        <option value="finalizada">Finalizada</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor="vital-bp" className="field-label">Presión arterial (ej. 120/80)</label>
                      <input id="vital-bp" className="input" value={vitalsDraft.bloodPressure || ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, bloodPressure: e.target.value }))} placeholder="120/80" />
                    </div>
                  </div>
                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="vital-weight" className="field-label">Peso (kg)</label>
                      <input id="vital-weight" type="number" step="0.1" className="input" value={vitalsDraft.weightKg ?? ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, weightKg: e.target.value === '' ? null : Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="vital-height" className="field-label">Talla (cm)</label>
                      <input id="vital-height" type="number" step="0.1" className="input" value={vitalsDraft.heightCm ?? ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, heightCm: e.target.value === '' ? null : Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="vital-temp" className="field-label">Temperatura (°C)</label>
                      <input id="vital-temp" type="number" step="0.1" className="input" value={vitalsDraft.temperatureC ?? ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, temperatureC: e.target.value === '' ? null : Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="vital-hr" className="field-label">Frecuencia cardíaca (lpm)</label>
                      <input id="vital-hr" type="number" className="input" value={vitalsDraft.heartRateBpm ?? ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, heartRateBpm: e.target.value === '' ? null : Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="vital-spo2" className="field-label">Saturación SpO2 (%)</label>
                      <input id="vital-spo2" type="number" className="input" value={vitalsDraft.oxygenSatPct ?? ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, oxygenSatPct: e.target.value === '' ? null : Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="vital-glucose" className="field-label">Glucosa (mg/dL)</label>
                      <input id="vital-glucose" type="number" className="input" value={vitalsDraft.glucoseMgDl ?? ''} onChange={(e) => setVitalsDraft((v) => ({ ...v, glucoseMgDl: e.target.value === '' ? null : Number(e.target.value) }))} />
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="nursing-notes" className="field-label">Observaciones de enfermería / medicamentos al ingreso</label>
                    <textarea id="nursing-notes" className="textarea" value={nursingNotes} onChange={(e) => setNursingNotes(e.target.value)} placeholder="Motivo referido, medicamentos que trae el paciente..." />
                  </div>
                  <div>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSaveEncounter(!activeEncounterId)}>
                      <Save size={15} /> {saving ? 'Guardando...' : activeEncounterId ? 'Actualizar triaje' : 'Guardar nueva atención'}
                    </button>
                  </div>
                  <div style={{ marginTop: '0.5rem' }}>
                    <VitalsChart encounters={encounters} />
                  </div>
                </div>
              )}

              {/* Tab 3: Private Doctor Note */}
              {chartTab === 'private' && isDoctor && (
                <div style={{ display: 'grid', gap: '0.85rem' }}>
                  <div className="alert alert-info">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <Lock size={15} />
                      <span>Esta sección está aislada en <strong>clinicalPrivateNotes</strong>: solo tú como médico titular puedes verla o editarla.</span>
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="priv-evolution" className="field-label">Evaluación / Historia clínica</label>
                    <textarea id="priv-evolution" className="textarea" style={{ minHeight: 110 }} value={clinicalEvolution} onChange={(e) => setClinicalEvolution(e.target.value)} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="priv-diagnosis" className="field-label">Impresión diagnóstica (CIE-10 opcional)</label>
                    <input id="priv-diagnosis" className="input" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="priv-doctor-notes" className="field-label">Notas confidenciales del médico</label>
                    <textarea id="priv-doctor-notes" className="textarea" style={{ minHeight: 90 }} value={privateDoctorNotes} onChange={(e) => setPrivateDoctorNotes(e.target.value)} />
                  </div>
                  <div>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSaveEncounter(!activeEncounterId)}>
                      <Save size={15} /> {saving ? 'Guardando...' : 'Guardar nota privada'}
                    </button>
                  </div>
                </div>
              )}

              {/* Tab 4: Prescriptions, Exams & Follow-up */}
              {chartTab === 'rx' && (
                <div style={{ display: 'grid', gap: '1rem' }}>
                  <div>
                    <div className="section-label" style={{ justifyContent: 'space-between' }}>
                      <span><Pill size={14} style={{ display: 'inline', marginRight: 4 }} /> Medicamentos (Receta)</span>
                      {isClinical && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={addRxRow}>
                          <Plus size={13} /> Agregar medicamento
                        </button>
                      )}
                    </div>
                    {prescriptions.length === 0 ? (
                      <p className="field-hint">No hay medicamentos agregados aún.</p>
                    ) : (
                      <div className="appointments-stack">
                        {prescriptions.map((item, idx) => (
                          <div key={item.id} className="pending-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                            <div className="form-row-2">
                              <input
                                className="input"
                                disabled={!isClinical}
                                placeholder="Medicamento (ej. Ibuprofeno 400 mg)"
                                value={item.medicationName}
                                onChange={(e) =>
                                  setPrescriptions((prev) =>
                                    prev.map((p, i) => (i === idx ? { ...p, medicationName: e.target.value } : p))
                                  )
                                }
                              />
                              <select
                                className="select"
                                disabled={!isClinical}
                                value={item.inventoryItemId || ''}
                                onChange={(e) => {
                                  const selected = inventoryItems.find((inv) => inv.id === e.target.value);
                                  setPrescriptions((prev) =>
                                    prev.map((p, i) =>
                                      i === idx
                                        ? {
                                            ...p,
                                            inventoryItemId: e.target.value,
                                            medicationName: p.medicationName || selected?.name || '',
                                          }
                                        : p
                                    )
                                  );
                                }}
                              >
                                <option value="">No vincular a bodega (compra externa)</option>
                                {inventoryItems.map((inv) => (
                                  <option key={inv.id} value={inv.id}>
                                    {inv.name} (Stock: {inv.currentStock})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="form-row-2" style={{ marginTop: '0.45rem' }}>
                              <input className="input" disabled={!isClinical} placeholder="Dosis" value={item.dose} onChange={(e) => setPrescriptions((prev) => prev.map((p, i) => (i === idx ? { ...p, dose: e.target.value } : p)))} />
                              <input className="input" disabled={!isClinical} placeholder="Frecuencia (c/8h)" value={item.frequency} onChange={(e) => setPrescriptions((prev) => prev.map((p, i) => (i === idx ? { ...p, frequency: e.target.value } : p)))} />
                              <input className="input" disabled={!isClinical} placeholder="Duración (7 días)" value={item.duration} onChange={(e) => setPrescriptions((prev) => prev.map((p, i) => (i === idx ? { ...p, duration: e.target.value } : p)))} />
                              <input type="number" min={1} className="input" disabled={!isClinical} placeholder="Cant. a dispensar" value={item.quantityToDispense ?? 1} onChange={(e) => setPrescriptions((prev) => prev.map((p, i) => (i === idx ? { ...p, quantityToDispense: Number(e.target.value) } : p)))} />
                            </div>
                            <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                              <input className="input" style={{ flex: 1 }} disabled={!isClinical} placeholder="Instrucciones (ej. tomar con comida)" value={item.instructions} onChange={(e) => setPrescriptions((prev) => prev.map((p, i) => (i === idx ? { ...p, instructions: e.target.value } : p)))} />
                              {item.dispensedMovementId ? (
                                <span className="badge badge-confirmada">
                                  <CheckCircle2 size={12} /> Dispensado
                                </span>
                              ) : item.inventoryItemId && activeEncounterId ? (
                                <button type="button" className="btn btn-primary btn-sm" disabled={dispensingId === item.id} onClick={() => void handleDispenseRxItem(item)}>
                                  Dispensar de bodega
                                </button>
                              ) : null}
                              {isClinical && (
                                <button type="button" className="btn btn-danger-soft btn-sm" aria-label="Eliminar medicamento" onClick={() => setPrescriptions((prev) => prev.filter((_, i) => i !== idx))}>
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="section-label" style={{ justifyContent: 'space-between' }}>
                      <span><ClipboardList size={14} style={{ display: 'inline', marginRight: 4 }} /> Exámenes / Estudios</span>
                      {isClinical && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={addExamRow}>
                          <Plus size={13} /> Agregar examen
                        </button>
                      )}
                    </div>
                    {exams.length === 0 ? (
                      <p className="field-hint">Sin exámenes registrados.</p>
                    ) : (
                      <div className="appointments-stack">
                        {exams.map((ex, idx) => (
                          <div key={ex.id} className="pending-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                            <div className="form-row-2">
                              <input className="input" disabled={!isClinical} placeholder="Examen (ej. Hemograma completo)" value={ex.examType} onChange={(e) => setExams((prev) => prev.map((x, i) => (i === idx ? { ...x, examType: e.target.value } : x)))} />
                              <select className="select" disabled={!isClinical} value={ex.status} onChange={(e) => setExams((prev) => prev.map((x, i) => (i === idx ? { ...x, status: e.target.value as ExamStatus } : x)))}>
                                <option value="solicitado">Solicitado</option>
                                <option value="realizado">Realizado</option>
                                <option value="revisado">Revisado</option>
                              </select>
                            </div>
                            <div className="form-row-2" style={{ marginTop: '0.45rem' }}>
                              <input className="input" disabled={!isClinical} placeholder="Resumen de resultado" value={ex.resultSummary} onChange={(e) => setExams((prev) => prev.map((x, i) => (i === idx ? { ...x, resultSummary: e.target.value } : x)))} />
                              <input className="input" disabled={!isClinical} placeholder="Enlace externo opcional (https://...)" value={ex.externalUrl || ''} onChange={(e) => setExams((prev) => prev.map((x, i) => (i === idx ? { ...x, externalUrl: e.target.value } : x)))} />
                            </div>
                            <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                              {isClinical && (
                                <label
                                  className="btn btn-secondary btn-sm"
                                  style={{ cursor: 'pointer', marginBottom: 0 }}
                                  title="Subir archivo PDF o imagen a tu Google Drive (máx. 10 MB)"
                                >
                                  <Upload size={12} /> Subir a Drive
                                  <input
                                    type="file"
                                    accept=".pdf,image/*,.doc,.docx"
                                    style={{ display: 'none' }}
                                    onChange={async (e) => {
                                      const file = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!file) return;
                                      try {
                                        onNotify('success', `Subiendo "${file.name}" a Google Drive...`);
                                        const uploaded = await uploadExamFileToDrive(file, ex.examType || 'Examen');
                                        setExams((prev) =>
                                          prev.map((x, i) =>
                                            i === idx
                                              ? {
                                                  ...x,
                                                  externalUrl: uploaded.webViewLink,
                                                  status: x.status === 'solicitado' ? 'realizado' : x.status,
                                                }
                                              : x
                                          )
                                        );
                                        onNotify('success', `Archivo subido a Google Drive. Guarda la atención para conservar el enlace.`);
                                      } catch (err) {
                                        onNotify(
                                          'error',
                                          err instanceof Error ? err.message : 'No se pudo subir el archivo a Google Drive.'
                                        );
                                      }
                                    }}
                                  />
                                </label>
                              )}
                              {ex.externalUrl && (
                                <a href={ex.externalUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                                  <ExternalLink size={12} /> Ver resultado
                                </a>
                              )}
                              {isClinical && (
                                <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => setExams((prev) => prev.filter((_, i) => i !== idx))}>
                                  <Trash2 size={13} /> Quitar
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="field-group">
                    <label htmlFor="rx-patient-instructions" className="field-label">Indicaciones generales para el paciente</label>
                    <textarea id="rx-patient-instructions" className="textarea" disabled={!isClinical} value={patientInstructions} onChange={(e) => setPatientInstructions(e.target.value)} />
                  </div>

                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="rx-followup-date" className="field-label">Próximo control sugerido</label>
                      <input id="rx-followup-date" type="date" className="input" value={nextFollowUpDate} onChange={(e) => setNextFollowUpDate(e.target.value)} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="rx-followup-notes" className="field-label">Nota para próximo control</label>
                      <input id="rx-followup-notes" className="input" value={nextFollowUpNotes} onChange={(e) => setNextFollowUpNotes(e.target.value)} placeholder="Ej. Traer resultado de glucosa" />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSaveEncounter(!activeEncounterId)}>
                      <Save size={15} /> {saving ? 'Guardando...' : 'Guardar receta / seguimiento'}
                    </button>
                    {activeEncounter && (
                      <button type="button" className="btn btn-secondary" onClick={() => setShowPrintModal(true)}>
                        <Printer size={15} /> Vista de impresión / WhatsApp
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Encounter History Selector */}
              {encounters.length > 0 && (
                <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
                  <div className="section-label">Historial de atenciones ({encounters.length})</div>
                  <div className="checkbox-grid">
                    {encounters.map((enc) => (
                      <button
                        key={enc.id}
                        type="button"
                        className={`btn btn-sm ${activeEncounterId === enc.id ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => {
                          setActiveEncounterId(enc.id);
                          hydrateEncounter(enc);
                        }}
                      >
                        {enc.date} · {enc.status.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* New Patient Modal */}
      {showNewPatient && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && !creatingPatient && setShowNewPatient(false)}>
          <div className="modal" style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <h3>Nueva ficha de paciente</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowNewPatient(false)} aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreatePatient}>
              <div className="modal-body">
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="np-name" className="field-label">Nombre completo</label>
                    <input id="np-name" className="input" required value={npFullName} onChange={(e) => setNpFullName(e.target.value)} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="np-doc" className="field-label">DPI / Código</label>
                    <input id="np-doc" className="input" value={npDocId} onChange={(e) => setNpDocId(e.target.value)} />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="np-phone" className="field-label">Teléfono / WhatsApp</label>
                    <input id="np-phone" className="input" value={npPhone} onChange={(e) => setNpPhone(e.target.value)} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="np-email" className="field-label">Correo</label>
                    <input id="np-email" type="email" className="input" value={npEmail} onChange={(e) => setNpEmail(e.target.value)} />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="np-birth" className="field-label">Fecha nacimiento</label>
                    <input id="np-birth" type="date" className="input" value={npBirthDate} onChange={(e) => setNpBirthDate(e.target.value)} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="np-sex" className="field-label">Sexo</label>
                    <select id="np-sex" className="select" value={npSex} onChange={(e) => setNpSex(e.target.value as typeof npSex)}>
                      <option value="">No especificado</option>
                      <option value="F">Femenino</option>
                      <option value="M">Masculino</option>
                      <option value="otro">Otro</option>
                    </select>
                  </div>
                </div>
                <div className="field-group">
                  <label htmlFor="np-emerg" className="field-label">Contacto de emergencia</label>
                  <input id="np-emerg" className="input" value={npEmergency} onChange={(e) => setNpEmergency(e.target.value)} />
                </div>
                {isClinical && (
                  <>
                    <div className="field-group">
                      <label htmlFor="np-allergies" className="field-label">Alergias</label>
                      <input id="np-allergies" className="input" value={npAllergies} onChange={(e) => setNpAllergies(e.target.value)} />
                    </div>
                    <div className="form-row-2">
                      <div className="field-group">
                        <label htmlFor="np-chronic" className="field-label">Antecedentes crónicos</label>
                        <input id="np-chronic" className="input" value={npChronic} onChange={(e) => setNpChronic(e.target.value)} />
                      </div>
                      <div className="field-group">
                        <label htmlFor="np-meds" className="field-label">Medicamentos actuales</label>
                        <input id="np-meds" className="input" value={npMeds} onChange={(e) => setNpMeds(e.target.value)} />
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowNewPatient(false)} disabled={creatingPatient}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={creatingPatient}>{creatingPatient ? 'Creando...' : 'Crear ficha'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPrintModal && selectedPatient && activeEncounter && (
        <PrescriptionPrintModal
          patient={selectedPatient}
          encounter={{
            ...activeEncounter,
            prescriptions,
            exams,
            patientInstructions,
            nextFollowUpDate,
            nextFollowUpNotes,
          }}
          clinicSettings={clinicSettings}
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
}
