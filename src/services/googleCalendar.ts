import type { Appointment } from '../types';
import { fetchWorkspaceApi } from './googleAuth';

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

interface CalendarEventResponse {
  id: string;
  htmlLink?: string;
}

function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Guatemala';
  } catch {
    return 'America/Guatemala';
  }
}

function computeEndTime(time: string, durationMinutes: number): string {
  const [hh, mm] = time.split(':').map(Number);
  const total = hh * 60 + mm + durationMinutes;
  const endH = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const endM = String(total % 60).padStart(2, '0');
  return `${endH}:${endM}`;
}

function buildRRule(appointment: Appointment): string[] | undefined {
  const total = appointment.occurrenceTotal || 1;
  if (total <= 1 || !appointment.recurrence || appointment.recurrence === 'unica') {
    return undefined;
  }
  if (appointment.recurrence === 'semanal') {
    return [`RRULE:FREQ=WEEKLY;COUNT=${total}`];
  }
  if (appointment.recurrence === 'quincenal') {
    return [`RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=${total}`];
  }
  if (appointment.recurrence === 'mensual') {
    return [`RRULE:FREQ=MONTHLY;COUNT=${total}`];
  }
  return undefined;
}

export function buildCalendarEventTitle(appointment: Appointment): string {
  const cleanReason = (appointment.reason || '').replace(/\s+/g, ' ').trim();
  const shortReason =
    cleanReason.length > 42 ? `${cleanReason.slice(0, 39).trimEnd()}…` : cleanReason;
  return shortReason
    ? `Consulta: ${appointment.patientName} — ${shortReason}`
    : `Consulta: ${appointment.patientName} · ${appointment.specialtyName}`;
}

function buildEventBody(
  appointment: Appointment,
  durationMinutes: number,
  extraAttendeeEmails: string[] = []
) {
  const timeZone = getLocalTimeZone();
  const endTime = computeEndTime(appointment.time, durationMinutes);
  const uniqueEmails = new Set<string>();
  if (appointment.patientEmail) uniqueEmails.add(appointment.patientEmail.toLowerCase());
  for (const email of extraAttendeeEmails) {
    if (email && email.includes('@')) uniqueEmails.add(email.toLowerCase());
  }

  const attendees = [...uniqueEmails].map((email) => ({ email }));
  const seriesText =
    appointment.occurrenceTotal && appointment.occurrenceTotal > 1
      ? `\nSerie: ${appointment.occurrenceTotal} sesiones (${appointment.recurrence})`
      : '';
  const recurrence = buildRRule(appointment);

  return {
    summary: buildCalendarEventTitle(appointment),
    description: `Especialidad: ${appointment.specialtyName}\nMédico: ${appointment.doctorName}\nPaciente: ${appointment.patientName}${
      appointment.patientPhone ? `\nTeléfono: ${appointment.patientPhone}` : ''
    }${appointment.patientEmail ? `\nCorreo: ${appointment.patientEmail}` : ''}\nMotivo: ${appointment.reason}${seriesText}${
      appointment.adminNotes ? `\nNotas: ${appointment.adminNotes}` : ''
    }\n\nAgendado con CitaMed`,
    start: {
      dateTime: `${appointment.date}T${appointment.time}:00`,
      timeZone,
    },
    end: {
      dateTime: `${appointment.date}T${endTime}:00`,
      timeZone,
    },
    ...(recurrence ? { recurrence } : {}),
    ...(attendees.length > 0 ? { attendees } : {}),
    reminders: {
      useDefault: true,
    },
  };
}

export async function createGoogleCalendarEvent(
  appointment: Appointment,
  durationMinutes = 30,
  extraAttendeeEmails: string[] = []
): Promise<CalendarEventResponse> {
  const body = buildEventBody(appointment, durationMinutes, extraAttendeeEmails);
  return fetchWorkspaceApi<CalendarEventResponse>(`${CALENDAR_BASE}?sendUpdates=all`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateGoogleCalendarEvent(
  eventId: string,
  appointment: Appointment,
  durationMinutes = 30,
  extraAttendeeEmails: string[] = []
): Promise<CalendarEventResponse> {
  const body = buildEventBody(appointment, durationMinutes, extraAttendeeEmails);
  return fetchWorkspaceApi<CalendarEventResponse>(
    `${CALENDAR_BASE}/${encodeURIComponent(eventId)}?sendUpdates=all`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );
}

export async function deleteGoogleCalendarEvent(eventId: string): Promise<void> {
  await fetchWorkspaceApi<void>(
    `${CALENDAR_BASE}/${encodeURIComponent(eventId)}?sendUpdates=all`,
    {
      method: 'DELETE',
    }
  );
}

export function buildAddToCalendarTemplateUrl(
  appointment: Appointment,
  durationMinutes = 30
): string {
  const startCompact = `${appointment.date.replace(/-/g, '')}T${appointment.time.replace(':', '')}00`;
  const endCompact = `${appointment.date.replace(/-/g, '')}T${computeEndTime(
    appointment.time,
    durationMinutes
  ).replace(':', '')}00`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Cita con ${appointment.doctorName} (${appointment.specialtyName})`,
    dates: `${startCompact}/${endCompact}`,
    details: `Paciente: ${appointment.patientName}\nMotivo: ${appointment.reason}\nConsultorio CitaMed`,
    ctz: getLocalTimeZone(),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
