export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getUpcomingDates(count = 10): { iso: string; dayName: string; dayNum: string; monthShort: string; isToday: boolean }[] {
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
