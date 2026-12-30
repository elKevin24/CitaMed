import { buildAddToCalendarTemplateUrl } from '../services/googleCalendar';
import type { Appointment, ClinicSettings, Specialty } from '../types';
import { formatLongDate } from './schedule';

export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 8) return `502${digits}`;
  return digits;
}

export function buildClinicWhatsAppRequestUrl(
  settings: ClinicSettings,
  target: { specialty: Specialty; date: string; time: string }
): string | null {
  const digits = normalizeWhatsAppDigits(settings.whatsappPhone);
  if (!digits) return null;
  const clinic = settings.clinicName || 'CitaMed';
  const text = `Hola ${clinic}, vi disponible este horario en la agenda y me gustaría solicitar una cita:\n• Especialidad: ${target.specialty.name} (${target.specialty.doctorName})\n• Fecha: ${formatLongDate(target.date)}\n• Hora: ${target.time}\n\n¿Me podrían confirmar disponibilidad?`;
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
  const addressLine = settings.address ? `\n• Dirección: ${settings.address}` : '';
  const notesLine = appointment.adminNotes ? `\n• Indicaciones: ${appointment.adminNotes}` : '';
  const calendarUrl = buildAddToCalendarTemplateUrl(appointment, durationMinutes);

  const text = `Hola ${appointment.patientName}, confirmamos tu cita en ${clinic}:\n• Especialidad: ${appointment.specialtyName}\n• Médico: ${appointment.doctorName}\n• Fecha: ${formatLongDate(appointment.date)}\n• Hora: ${appointment.time}${seriesLine}${addressLine}${notesLine}\n\nGuardar en tu Google Calendar:\n${calendarUrl}\n\nSi necesitas reprogramar, avísanos por este medio.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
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
  summary: string
): string | null {
  const digits = normalizeWhatsAppDigits(clinicSettings.whatsappPhone);
  if (!digits) return null;
  const text = `Hola Doctor(a), hay una solicitud pendiente de aprobación en ${clinicSettings.clinicName || 'CitaMed'}:\n${summary}\n\nIngresa a Gestión → Equipo y Aprobaciones para revisarla.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
