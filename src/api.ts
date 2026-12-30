import { auth } from './firebase';
import type {
  AccessRequest,
  AccessRequestType,
  Appointment,
  AppointmentStatus,
  BookingChannel,
  ClinicSettings,
  PatientSuggestion,
  RecurrenceType,
  SlotConflict,
  Specialty,
  StaffMember,
  StaffRole,
  UserProfile,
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
  applyToSeries = false
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/calendar-link`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ googleCalendarEventId, applyToSeries }),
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

export async function createSpecialty(payload: {
  name: string;
  doctorName: string;
  doctorEmail?: string;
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
    description: string;
    startHour: number;
    endHour: number;
    durationMinutes: number;
  }>
): Promise<{ specialty: Specialty; warning: string | null }> {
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
