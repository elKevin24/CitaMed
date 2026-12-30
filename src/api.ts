import { auth } from './firebase';
import type { Appointment, AppointmentStatus } from './types';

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
    throw new Error(message);
  }
  return data as T;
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
  patientPhone: string;
  reason: string;
}): Promise<Appointment> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/appointments', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ appointment: Appointment }>(res);
  return data.appointment;
}

export async function cancelAppointment(appointmentId: string): Promise<Appointment> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/cancel`, {
    method: 'PATCH',
    headers,
  });
  const data = await parseResponse<{ appointment: Appointment }>(res);
  return data.appointment;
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
  return parseResponse<{ blockedCount: number; skippedBooked: number }>(res);
}

export async function adminUnblockSlot(slotId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/admin/blocks/${encodeURIComponent(slotId)}`, {
    method: 'DELETE',
    headers,
  });
  await parseResponse<{ ok: boolean }>(res);
}
