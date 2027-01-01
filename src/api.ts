import { auth } from './firebase';
import type {
  AccessRequest,
  AccessRequestType,
  Appointment,
  AppointmentModality,
  AppointmentStatus,
  BookingChannel,
  ClinicalEncounter,
  ClinicSettings,
  EncounterStatus,
  ExamOrder,
  InventoryCategory,
  InventoryItem,
  InventoryMovement,
  InventoryMovementType,
  InventoryUnit,
  PatientRecord,
  PatientSuggestion,
  PrescriptionItem,
  RecurrenceType,
  SlotConflict,
  Specialty,
  SpecialtyContact,
  StaffMember,
  StaffRole,
  UserProfile,
  VitalsData,
} from './types';

export class ApiConflictError extends Error {
  conflicts: SlotConflict[];
  constructor(message: string, conflicts: SlotConflict[] = []) {
    super(message);
    this.name = 'ApiConflictError';
    this.conflicts = conflicts;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión con Google para realizar esta acción.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function parseResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string'
        ? data.error
        : 'No se pudo completar la operación. Intenta nuevamente.';
    if (res.status === 409) {
      throw new ApiConflictError(message, Array.isArray(data?.conflicts) ? data.conflicts : []);
    }
    throw new Error(message);
  }
  return data as T;
}

export async function fetchCurrentUserProfile(): Promise<UserProfile> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/me', { headers });
  return parseResponse<UserProfile>(res);
}

export async function bootstrapSpecialties(): Promise<void> {
  const res = await fetch('/api/bootstrap', { method: 'POST' });
  await parseResponse<{ ok: boolean }>(res);
}

export async function createPublicAppointmentRequest(payload: {
  specialtyId: string;
  date: string;
  time: string;
  patientName: string;
  patientPhone: string;
  patientEmail?: string;
  reason: string;
  modality?: AppointmentModality;
  recurrence?: RecurrenceType;
  occurrences?: number;
}): Promise<{
  request: {
    id: string;
    specialtyName: string;
    doctorName: string;
    date: string;
    time: string;
    status: string;
    modality?: AppointmentModality;
    occurrenceTotal: number;
  };
}> {
  const res = await fetch('/api/public/appointments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function createAppointment(payload: {
  specialtyId: string;
  date: string;
  time: string;
  patientName: string;
  patientEmail?: string;
  patientPhone: string;
  reason: string;
  adminNotes?: string;
  bookingChannel?: BookingChannel;
  modality?: AppointmentModality;
  recurrence?: RecurrenceType;
  occurrences?: number;
  skipConflicts?: boolean;
}): Promise<{
  appointment: Appointment;
  appointments: Appointment[];
  skippedConflicts: SlotConflict[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/appointments', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function searchPatients(queryText: string): Promise<PatientSuggestion[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/patients?q=${encodeURIComponent(queryText)}`, { headers });
  const data = await parseResponse<{ patients: PatientSuggestion[] }>(res);
  return data.patients;
}

export async function rescheduleAppointment(
  appointmentId: string,
  payload: {
    date: string;
    time: string;
    specialtyId?: string;
    scope?: 'single' | 'series';
  }
): Promise<{
  appointment: Appointment;
  appointments: Appointment[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function saveCalendarEventLink(
  appointmentId: string,
  googleCalendarEventId: string,
  applyToSeries = false,
  meetUrl?: string
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/calendar-link`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      googleCalendarEventId,
      applyToSeries,
      ...(meetUrl ? { meetUrl } : {}),
    }),
  });
  await parseResponse<{ ok: boolean }>(res);
}

export async function adminUpdateAppointment(
  appointmentId: string,
  payload: { status?: AppointmentStatus; adminNotes?: string }
): Promise<Appointment> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/appointments/${encodeURIComponent(appointmentId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ appointment: Appointment }>(res);
  return data.appointment;
}

export async function closeDayForEmergency(payload: {
  specialtyId: string;
  date: string;
  range: 'all' | 'morning' | 'afternoon';
  action: 'reschedule' | 'cancel';
  blockLabel: string;
}): Promise<{
  ok: boolean;
  blockedSlots: number;
  action: 'reschedule' | 'cancel';
  blockLabel: string;
  affected: Appointment[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/close-day', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminBlockSlots(payload: {
  specialtyId: string;
  date: string;
  times: string[];
  blockLabel?: string;
}): Promise<{ blockedCount: number; skippedBooked: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/blocks', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminUnblockSlot(slotId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/blocks/${encodeURIComponent(slotId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseResponse<{ ok: boolean }>(res);
}

export async function fetchSpecialtyContacts(): Promise<Record<string, SpecialtyContact>> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/specialty-contacts', { headers });
  const data = await parseResponse<{ contacts: Record<string, SpecialtyContact> }>(res);
  return data.contacts || {};
}

export async function createSpecialty(payload: {
  name: string;
  doctorName: string;
  doctorEmail?: string;
  doctorPhone?: string;
  description?: string;
  startHour: number;
  endHour: number;
  durationMinutes: number;
}): Promise<Specialty> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/specialties', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ specialty: Specialty }>(res);
  return data.specialty;
}

export async function updateSpecialty(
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
): Promise<{ specialty: Specialty; contact?: SpecialtyContact; warning: string | null }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/specialties/${encodeURIComponent(specialtyId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function listStaffMembers(): Promise<StaffMember[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/staff', { headers });
  const data = await parseResponse<{ staff: StaffMember[] }>(res);
  return data.staff;
}

export async function saveStaffMember(payload: {
  email: string;
  name: string;
  role: StaffRole;
  specialtyIds: string[];
  canApproveClinicChanges?: boolean;
}): Promise<StaffMember> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/staff', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ member: StaffMember }>(res);
  return data.member;
}

export async function removeStaffMember(
  email: string,
  unlinkSpecialtyId?: string
): Promise<{ removedCompletely: boolean }> {
  const headers = await getAuthHeaders();
  const qs = unlinkSpecialtyId ? `?specialtyId=${encodeURIComponent(unlinkSpecialtyId)}` : '';
  const res = await fetch(`/api/admin/staff/${encodeURIComponent(email)}${qs}`, {
    method: 'DELETE',
    headers,
  });
  return parseResponse(res);
}

export async function listAccessRequests(): Promise<AccessRequest[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/team/requests', { headers });
  const data = await parseResponse<{ requests: AccessRequest[] }>(res);
  return data.requests;
}

export async function submitAccessRequest(payload: {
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
}): Promise<AccessRequest> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/team/requests', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ request: AccessRequest }>(res);
  return data.request;
}

export async function decideAccessRequest(
  requestId: string,
  decision: 'approve' | 'reject'
): Promise<AccessRequest> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/team/requests/${encodeURIComponent(requestId)}/decision`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ decision }),
  });
  const data = await parseResponse<{ request: AccessRequest }>(res);
  return data.request;
}

export async function updateClinicSettings(payload: {
  clinicName: string;
  clinicPhone: string;
  whatsappPhone: string;
  address: string;
}): Promise<ClinicSettings> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ settings: ClinicSettings }>(res);
  return data.settings;
}

// ============================================================
// CitaMed v4: Clinical Charts & Inventory Kardex API
// ============================================================

export async function listClinicalPatients(params?: {
  specialtyId?: string;
  q?: string;
}): Promise<PatientRecord[]> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (params?.specialtyId) qs.set('specialtyId', params.specialtyId);
  if (params?.q) qs.set('q', params.q);
  const res = await fetch(`/api/clinical/patients?${qs.toString()}`, { headers });
  const data = await parseResponse<{ patients: PatientRecord[] }>(res);
  return data.patients;
}

export async function createClinicalPatient(payload: {
  specialtyId: string;
  fullName: string;
  phone?: string;
  email?: string;
  documentId?: string;
  birthDate?: string;
  sex?: 'F' | 'M' | 'otro' | '';
  address?: string;
  emergencyContact?: string;
  allergies?: string;
  chronicConditions?: string;
  currentMedications?: string;
}): Promise<PatientRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/clinical/patients', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ patient: PatientRecord }>(res);
  return data.patient;
}

export async function updateClinicalPatient(
  patientId: string,
  payload: Partial<{
    fullName: string;
    phone: string;
    email: string;
    documentId: string;
    birthDate: string;
    sex: 'F' | 'M' | 'otro' | '';
    address: string;
    emergencyContact: string;
    allergies: string;
    chronicConditions: string;
    currentMedications: string;
  }>
): Promise<PatientRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/clinical/patients/${encodeURIComponent(patientId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ patient: PatientRecord }>(res);
  return data.patient;
}

export async function loadPatientHistory(patientId: string): Promise<{
  patient: PatientRecord;
  encounters: ClinicalEncounter[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/clinical/patients/${encodeURIComponent(patientId)}/history`, { headers });
  return parseResponse(res);
}

export async function createClinicalEncounter(payload: {
  patientId: string;
  appointmentId?: string;
  date?: string;
  status?: EncounterStatus;
  vitals?: VitalsData | null;
  nursingNotes?: string;
  prescriptions?: PrescriptionItem[];
  exams?: ExamOrder[];
  patientInstructions?: string;
  nextFollowUpDate?: string;
  nextFollowUpNotes?: string;
  privateNote?: {
    clinicalEvolution: string;
    diagnosis: string;
    privateDoctorNotes: string;
  };
}): Promise<ClinicalEncounter> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/clinical/encounters', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ encounter: ClinicalEncounter }>(res);
  return data.encounter;
}

export async function updateClinicalEncounter(
  encounterId: string,
  payload: Partial<{
    status: EncounterStatus;
    vitals: VitalsData | null;
    nursingNotes: string;
    prescriptions: PrescriptionItem[];
    exams: ExamOrder[];
    patientInstructions: string;
    nextFollowUpDate: string;
    nextFollowUpNotes: string;
    privateNote: {
      clinicalEvolution: string;
      diagnosis: string;
      privateDoctorNotes: string;
    };
  }>
): Promise<ClinicalEncounter> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/clinical/encounters/${encodeURIComponent(encounterId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ encounter: ClinicalEncounter }>(res);
  return data.encounter;
}

export async function listInventoryItems(scope?: string): Promise<InventoryItem[]> {
  const headers = await getAuthHeaders();
  const qs = scope ? `?scope=${encodeURIComponent(scope)}` : '';
  const res = await fetch(`/api/inventory/items${qs}`, { headers });
  const data = await parseResponse<{ items: InventoryItem[] }>(res);
  return data.items;
}

export async function createInventoryItem(payload: {
  scope: string;
  name: string;
  category: InventoryCategory;
  sku?: string;
  unit: InventoryUnit;
  currentStock: number;
  minStock: number;
  activeBatch?: string;
  nextExpirationDate?: string;
}): Promise<InventoryItem> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/inventory/items', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ item: InventoryItem }>(res);
  return data.item;
}

export async function updateInventoryItem(
  itemId: string,
  payload: Partial<{
    name: string;
    category: InventoryCategory;
    sku: string;
    unit: InventoryUnit;
    minStock: number;
    active: boolean;
  }>
): Promise<InventoryItem> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/inventory/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ item: InventoryItem }>(res);
  return data.item;
}

export async function listInventoryMovements(itemId?: string): Promise<InventoryMovement[]> {
  const headers = await getAuthHeaders();
  const qs = itemId ? `?itemId=${encodeURIComponent(itemId)}` : '';
  const res = await fetch(`/api/inventory/movements${qs}`, { headers });
  const data = await parseResponse<{ movements: InventoryMovement[] }>(res);
  return data.movements;
}

export async function createInventoryMovement(payload: {
  itemId: string;
  type: Exclude<InventoryMovementType, 'anulacion'>;
  quantity: number;
  direction?: 'in' | 'out';
  reason: string;
  batchNumber?: string;
  expirationDate?: string;
  encounterId?: string;
  prescriptionItemId?: string;
  appointmentId?: string;
  patientName?: string;
  idempotencyKey?: string;
}): Promise<{ duplicate: boolean; item: InventoryItem | null; movement: InventoryMovement | null }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/inventory/movements', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function reverseInventoryMovement(
  movementId: string,
  reason: string
): Promise<{ item: InventoryItem; reversal: InventoryMovement }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/inventory/movements/${encodeURIComponent(movementId)}/reverse`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ reason }),
  });
  return parseResponse(res);
}
