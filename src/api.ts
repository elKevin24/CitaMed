import { auth } from './firebase';
import type {
  Appointment,
  AppointmentStatus,
  BookingChannel,
  ClinicSettings,
  RecurrenceType,
  SlotConflict,
  StaffMember,
  UserRole,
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

export async function fetchCurrentUserProfile(): Promise<{
  uid: string;
  email: string;
  name: string;
  isAdmin: boolean;
  isStaff: boolean;
  role: UserRole;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/me', { headers });
  return parseResponse(res);
}

export async function bootstrapSpecialties(): Promise<void> {
  const res = await fetch('/api/bootstrap', { method: 'POST' });
  await parseResponse<{ ok: boolean }>(res);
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
  onBehalfOf?: boolean;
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

export async function cancelAppointment(
  appointmentId: string,
  scope: 'single' | 'series' = 'single'
): Promise<{ appointment: Appointment; cancelledCount: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/cancel`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ scope }),
  });
  return parseResponse(res);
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

export async function listStaffMembers(): Promise<StaffMember[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/staff', { headers });
  const data = await parseResponse<{ staff: StaffMember[] }>(res);
  return data.staff;
}

export async function addStaffMember(payload: {
  email: string;
  name: string;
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

export async function removeStaffMember(email: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/staff/${encodeURIComponent(email)}`, {
    method: 'DELETE',
    headers,
  });
  await parseResponse<{ ok: boolean }>(res);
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
