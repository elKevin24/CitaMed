import { buildAddToCalendarTemplateUrl } from '../services/googleCalendar';
import type { Appointment, ClinicSettings, Specialty } from '../types';
import { formatLongDate } from './schedule';

export function buildGoogleMapsUrl(address?: string): string | null {
  const clean = (address || '').trim();
  if (!clean) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`;
}

export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 8) return `502${digits}`;
  return digits;
}

export function buildClinicWhatsAppRequestUrl(
  settings: ClinicSettings,
  target: {
    specialty: Specialty;
    date: string;
    time: string;
    requestId?: string;
    patientName?: string;
    modality?: 'presencial' | 'videoconsulta';
  }
): string | null {
  const digits = normalizeWhatsAppDigits(settings.whatsappPhone);
  if (!digits) return null;
  const clinic = settings.clinicName || 'CitaMed';
  const refLine = target.requestId ? `\n• Referencia: #${target.requestId.slice(0, 8)}` : '';
  const nameLine = target.patientName ? `\n• Paciente: ${target.patientName}` : '';
  const modalityLine =
    target.modality === 'videoconsulta' ? '\n• Modalidad: Videoconsulta (Google Meet)' : '';
  const intro = target.requestId
    ? `Hola ${clinic}, acabo de registrar una solicitud en la página web y me gustaría confirmarla:`
    : `Hola ${clinic}, vi disponible este horario en la agenda y me gustaría solicitar una cita:`;
  const text = `${intro}${refLine}${nameLine}\n• Especialidad: ${target.specialty.name} (${target.specialty.doctorName})\n• Fecha: ${formatLongDate(target.date)}\n• Hora: ${target.time}${modalityLine}\n\n¿Me podrían confirmar disponibilidad?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildPatientWhatsAppConfirmationUrl(
  appointment: Appointment,
  settings: ClinicSettings,
  durationMinutes = 30
): string | null {
  const digits = normalizeWhatsAppDigits(appointment.patientPhone);
  if (!digits) return null;
  const clinic = settings.clinicName || 'CitaMed';
  const seriesLine =
    appointment.occurrenceTotal && appointment.occurrenceTotal > 1
      ? `\n• Serie: ${appointment.occurrenceIndex}/${appointment.occurrenceTotal} (${appointment.recurrence})`
      : '';
  const mapsUrl = buildGoogleMapsUrl(settings.address);
  const locationLine =
    appointment.modality === 'videoconsulta'
      ? `\n• Modalidad: Videoconsulta (Google Meet)${appointment.meetUrl ? `\n• Enlace Meet: ${appointment.meetUrl}` : ''}`
      : settings.address
        ? `\n• Dirección: ${settings.address}${mapsUrl ? `\n• Cómo llegar: ${mapsUrl}` : ''}`
        : '';
  const notesLine = appointment.adminNotes ? `\n• Indicaciones: ${appointment.adminNotes}` : '';
  const calendarUrl = buildAddToCalendarTemplateUrl(appointment, durationMinutes, settings.address);

  const text = `Hola ${appointment.patientName}, confirmamos tu cita en ${clinic}:\n• Especialidad: ${appointment.specialtyName}\n• Médico: ${appointment.doctorName}\n• Fecha: ${formatLongDate(appointment.date)}\n• Hora: ${appointment.time}${seriesLine}${locationLine}${notesLine}\n\nGuardar en tu Google Calendar:\n${calendarUrl}\n\nSi necesitas reprogramar, avísanos por este medio.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildPatientEmailConfirmationUrl(
  appointment: Appointment,
  settings: ClinicSettings,
  durationMinutes = 30
): string | null {
  const email = (appointment.patientEmail || '').trim();
  if (!email || !email.includes('@')) return null;
  const clinic = settings.clinicName || 'CitaMed';
  const calendarUrl = buildAddToCalendarTemplateUrl(appointment, durationMinutes, settings.address);
  const mapsUrl = buildGoogleMapsUrl(settings.address);
  const addressLine =
    appointment.modality === 'videoconsulta'
      ? `\nModalidad: Videoconsulta (Google Meet)${appointment.meetUrl ? `\nEnlace Meet: ${appointment.meetUrl}` : ''}`
      : settings.address
        ? `\nDirección: ${settings.address}${mapsUrl ? `\nCómo llegar (Google Maps): ${mapsUrl}` : ''}`
        : '';
  const notesLine = appointment.adminNotes ? `\nIndicaciones: ${appointment.adminNotes}` : '';
  const phoneLine = settings.clinicPhone ? `\nTeléfono del consultorio: ${settings.clinicPhone}` : '';
  const subject = `Confirmación de cita · ${appointment.specialtyName} (${appointment.date} ${appointment.time})`;
  const body = `Hola ${appointment.patientName},\n\nConfirmamos tu cita médica en ${clinic}:\n\nEspecialidad: ${appointment.specialtyName}\nMédico: ${appointment.doctorName}\nFecha: ${formatLongDate(appointment.date)}\nHora: ${appointment.time} (${durationMinutes} min)${addressLine}${notesLine}${phoneLine}\n\nAgregar a tu Google Calendar con un clic:\n${calendarUrl}\n\nSi necesitas reprogramar o cancelar, por favor respóndenos por este medio.`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildEmergencyClosureWhatsAppUrl(
  appointment: Appointment,
  settings: ClinicSettings,
  reasonLabel: string
): string | null {
  const digits = normalizeWhatsAppDigits(appointment.patientPhone);
  if (!digits) return null;
  const clinic = settings.clinicName || 'CitaMed';
  const text = `Hola ${appointment.patientName}, te escribimos de ${clinic}. Lamentamos informarte que tu cita de ${appointment.specialtyName} (${appointment.doctorName}) del ${formatLongDate(appointment.date)} a las ${appointment.time} debe reprogramarse (${reasonLabel}).\n\nPor favor indícanos qué nuevo horario te conviene para reubicarte de inmediato.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildDoctorApprovalWhatsAppUrl(
  clinicSettings: ClinicSettings,
  summary: string,
  doctorPhone?: string
): string | null {
  const digits = normalizeWhatsAppDigits(doctorPhone || clinicSettings.whatsappPhone);
  if (!digits) return null;
  const text = `Hola Doctor(a), hay una solicitud pendiente de aprobación en ${clinicSettings.clinicName || 'CitaMed'}:\n${summary}\n\nIngresa a Gestión → Equipo y Aprobaciones para revisarla.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildPrescriptionWhatsAppUrl(
  patientPhone: string,
  patientName: string,
  doctorName: string,
  specialtyName: string,
  settings: ClinicSettings,
  items: { medicationName: string; dose: string; frequency: string; duration: string; instructions: string }[],
  patientInstructions?: string,
  nextFollowUpDate?: string
): string | null {
  const digits = normalizeWhatsAppDigits(patientPhone);
  if (!digits) return null;
  const clinic = settings.clinicName || 'CitaMed';
  const medLines = items
    .filter((i) => i.medicationName.trim())
    .map(
      (i, idx) =>
        `${idx + 1}. ${i.medicationName}${i.dose ? ` (${i.dose})` : ''} — ${[i.frequency, i.duration]
          .filter(Boolean)
          .join(' · ')}${i.instructions ? `\n   ${i.instructions}` : ''}`
    )
    .join('\n');
  const notesLine = patientInstructions?.trim() ? `\n\nIndicaciones:\n${patientInstructions.trim()}` : '';
  const followUpLine = nextFollowUpDate ? `\n\nPróximo control sugerido: ${formatLongDate(nextFollowUpDate)}` : '';
  const text = `Hola ${patientName}, te compartimos tu receta e indicaciones de ${clinic} (${doctorName} · ${specialtyName}):\n\n${
    medLines || 'Sin medicamentos indicados.'
  }${notesLine}${followUpLine}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
