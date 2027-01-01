import type { Appointment } from '../types';
import { fetchWorkspaceApi } from './googleAuth';

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

interface CalendarEventResponse {
  id: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: { entryPointType?: string; uri?: string }[];
  };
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
  const prefix = appointment.modality === 'videoconsulta' ? 'Videoconsulta' : 'Consulta';
  return shortReason
    ? `${prefix}: ${appointment.patientName} — ${shortReason}`
    : `${prefix}: ${appointment.patientName} · ${appointment.specialtyName}`;
}

function buildEventBody(
  appointment: Appointment,
  durationMinutes: number,
  extraAttendeeEmails: string[] = [],
  options: { location?: string; createMeet?: boolean } = {}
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
  const modalityLine =
    appointment.modality === 'videoconsulta' ? '\nModalidad: Videoconsulta (Google Meet)' : '\nModalidad: Presencial';
  const recurrence = buildRRule(appointment);
  const cleanLocation = options.location?.trim();

  return {
    summary: buildCalendarEventTitle(appointment),
    ...(cleanLocation && appointment.modality !== 'videoconsulta' ? { location: cleanLocation } : {}),
    description: `Especialidad: ${appointment.specialtyName}\nMédico: ${appointment.doctorName}\nPaciente: ${appointment.patientName}${
      appointment.patientPhone ? `\nTeléfono: ${appointment.patientPhone}` : ''
    }${appointment.patientEmail ? `\nCorreo: ${appointment.patientEmail}` : ''}${modalityLine}\nMotivo: ${appointment.reason}${seriesText}${
      appointment.adminNotes ? `\nNotas: ${appointment.adminNotes}` : ''
    }${cleanLocation && appointment.modality !== 'videoconsulta' ? `\nDirección: ${cleanLocation}` : ''}\n\nAgendado con CitaMed`,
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
    ...(options.createMeet
      ? {
          conferenceData: {
            createRequest: {
              requestId: `citamed-${appointment.id || Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
        }
      : {}),
    reminders: {
      useDefault: true,
    },
  };
}

function extractMeetUrl(res: CalendarEventResponse): string | undefined {
  if (res.hangoutLink) return res.hangoutLink;
  const videoEntry = res.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video' && e.uri);
  return videoEntry?.uri;
}

export async function createGoogleCalendarEvent(
  appointment: Appointment,
  durationMinutes = 30,
  extraAttendeeEmails: string[] = [],
  location?: string
): Promise<CalendarEventResponse> {
  const isVideo = appointment.modality === 'videoconsulta';
  const body = buildEventBody(appointment, durationMinutes, extraAttendeeEmails, {
    location,
    createMeet: isVideo,
  });
  const query = isVideo ? 'sendUpdates=all&conferenceDataVersion=1' : 'sendUpdates=all';
  const created = await fetchWorkspaceApi<CalendarEventResponse>(`${CALENDAR_BASE}?${query}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  const meetUrl = extractMeetUrl(created);
  return { ...created, hangoutLink: meetUrl || created.hangoutLink };
}

export async function updateGoogleCalendarEvent(
  eventId: string,
  appointment: Appointment,
  durationMinutes = 30,
  extraAttendeeEmails: string[] = [],
  location?: string
): Promise<CalendarEventResponse> {
  const body = buildEventBody(appointment, durationMinutes, extraAttendeeEmails, { location });
  const updated = await fetchWorkspaceApi<CalendarEventResponse>(
    `${CALENDAR_BASE}/${encodeURIComponent(eventId)}?sendUpdates=all`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );
  const meetUrl = extractMeetUrl(updated);
  return { ...updated, hangoutLink: meetUrl || updated.hangoutLink };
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
  durationMinutes = 30,
  location?: string
): string {
  const startCompact = `${appointment.date.replace(/-/g, '')}T${appointment.time.replace(':', '')}00`;
  const endCompact = `${appointment.date.replace(/-/g, '')}T${computeEndTime(
    appointment.time,
    durationMinutes
  ).replace(':', '')}00`;
  const meetLine = appointment.meetUrl ? `\nEnlace Google Meet: ${appointment.meetUrl}` : '';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Cita con ${appointment.doctorName} (${appointment.specialtyName})`,
    dates: `${startCompact}/${endCompact}`,
    details: `Paciente: ${appointment.patientName}\nMotivo: ${appointment.reason}${meetLine}\nConsultorio CitaMed`,
    ctz: getLocalTimeZone(),
  });
  if (location?.trim() && appointment.modality !== 'videoconsulta') {
    params.set('location', location.trim());
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
