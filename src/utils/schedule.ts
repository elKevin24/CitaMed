import type { AppointmentStatus, RecurrenceType } from '../types';

const CLINIC_TIMEZONE = 'America/Guatemala';

export function getTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getClinicNowMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CLINIC_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hh * 60 + mm;
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function addMonthsClampedIso(baseIso: string, monthsToAdd: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const targetZeroMonth = m - 1 + monthsToAdd;
  const targetYear = y + Math.floor(targetZeroMonth / 12);
  const targetMonth = ((targetZeroMonth % 12) + 12) % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  const nm = String(targetMonth + 1).padStart(2, '0');
  const nd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${nm}-${nd}`;
}

export function buildOccurrencePreviewDates(
  startDate: string,
  recurrence: RecurrenceType,
  occurrences: number
): string[] {
  if (!startDate || recurrence === 'unica') return startDate ? [startDate] : [];
  const count = Math.max(2, Math.min(12, occurrences));
  const dates: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (i === 0) dates.push(startDate);
    else if (recurrence === 'semanal') dates.push(addDaysIso(startDate, i * 7));
    else if (recurrence === 'quincenal') dates.push(addDaysIso(startDate, i * 14));
    else if (recurrence === 'mensual') dates.push(addMonthsClampedIso(startDate, i));
  }
  return dates;
}

export function getWeekStartIso(anchorIso: string): string {
  const [y, m, d] = anchorIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  return addDaysIso(anchorIso, diffToMon);
}

export function getWeekDays(anchorIso: string, count = 6): {
  iso: string;
  weekdayShort: string;
  dayNum: string;
  monthShort: string;
  isToday: boolean;
}[] {
  const startIso = getWeekStartIso(anchorIso);
  const today = getTodayIso();
  const weekdayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });
  const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'short' });

  return Array.from({ length: count }).map((_, idx) => {
    const iso = addDaysIso(startIso, idx);
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return {
      iso,
      weekdayShort: weekdayFmt.format(dt).replace('.', ''),
      dayNum: String(d),
      monthShort: monthFmt.format(dt).replace('.', ''),
      isToday: iso === today,
    };
  });
}

export function getUpcomingDates(count = 10): {
  iso: string;
  dayName: string;
  dayNum: string;
  monthShort: string;
  isToday: boolean;
}[] {
  const today = getTodayIso();
  const result = [];
  const weekdayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });
  const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'short' });

  for (let i = 0; i < count; i += 1) {
    const iso = addDaysIso(today, i);
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    result.push({
      iso,
      dayName: weekdayFmt.format(dt).replace('.', ''),
      dayNum: String(d),
      monthShort: monthFmt.format(dt).replace('.', ''),
      isToday: i === 0,
    });
  }
  return result;
}

export function formatLongDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function formatShortDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

export function generateTimeSlots(startHour: number, endHour: number, durationMinutes: number): string[] {
  const slots: string[] = [];
  const startMin = startHour * 60;
  const endMin = endHour * 60;
  for (let m = startMin; m + durationMinutes <= endMin; m += durationMinutes) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}

export function buildSlotId(specialtyId: string, date: string, time: string): string {
  return `${specialtyId}_${date}_${time.replace(':', '')}`;
}

export function isPastDate(iso: string): boolean {
  return iso < getTodayIso();
}

export function isPastSlot(iso: string, time: string): boolean {
  const today = getTodayIso();
  if (iso < today) return true;
  if (iso > today) return false;
  const nowMin = getClinicNowMinutes();
  const [hh, mm] = time.split(':').map(Number);
  return hh * 60 + mm <= nowMin;
}

export function getStatusLabel(status: AppointmentStatus): string {
  switch (status) {
    case 'pendiente':
      return 'Pendiente';
    case 'confirmada':
      return 'Confirmada';
    case 'en_consulta':
      return 'En consulta';
    case 'completada':
      return 'Completada';
    case 'cancelada':
      return 'Cancelada';
  }
}

export function getRecurrenceLabel(recurrence?: RecurrenceType): string {
  switch (recurrence) {
    case 'semanal':
      return 'Semanal';
    case 'quincenal':
      return 'Cada 2 semanas';
    case 'mensual':
      return 'Mensual';
    default:
      return 'Cita única';
  }
}
