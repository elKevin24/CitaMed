import type { Appointment, ClinicSettings, Specialty } from '../types';
import { formatLongDate } from './schedule';

export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';
  // Default Guatemala country code (+502) for 8-digit local numbers if none provided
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
  settings: ClinicSettings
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

  const text = `Hola ${appointment.patientName}, confirmamos tu cita en ${clinic}:\n• Especialidad: ${appointment.specialtyName}\n• Médico: ${appointment.doctorName}\n• Fecha: ${formatLongDate(appointment.date)}\n• Hora: ${appointment.time}${seriesLine}${addressLine}${notesLine}\n\nSi necesitas reprogramar, por favor avísanos con anticipación.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
