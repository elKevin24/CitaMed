export type AppointmentStatus = 'pendiente' | 'confirmada' | 'en_consulta' | 'completada' | 'cancelada';

export type RecurrenceType = 'unica' | 'semanal' | 'quincenal' | 'mensual';

export type BookingChannel = 'web' | 'llamada' | 'whatsapp' | 'presencial';

export type UserRole = 'admin' | 'recepcion' | 'paciente';

export interface ClinicSettings {
  clinicName: string;
  clinicPhone: string;
  whatsappPhone: string;
  address: string;
  updatedAt?: string;
}

export interface Specialty {
  id: string;
  name: string;
  doctorName: string;
  description: string;
  durationMinutes: number;
  startHour: number;
  endHour: number;
  active: boolean;
  displayOrder: number;
}

export interface StaffMember {
  id: string;
  email: string;
  name: string;
  role: 'recepcion';
  active: boolean;
  addedBy: string;
  createdAt: string;
}

export interface SlotAvailability {
  id: string;
  specialtyId: string;
  date: string;
  time: string;
  status: 'booked' | 'blocked';
  blockLabel?: string;
  updatedAt: string;
}

export interface Appointment {
  id: string;
  ownerId: string;
  patientName: string;
  patientEmail: string;
  patientPhone: string;
  specialtyId: string;
  specialtyName: string;
  doctorName: string;
  date: string;
  time: string;
  slotId: string;
  reason: string;
  status: AppointmentStatus;
  adminNotes?: string;
  bookedByRole?: 'paciente' | 'recepcion';
  bookingChannel?: BookingChannel;
  bookedByEmail?: string;
  recurrence?: RecurrenceType;
  seriesId?: string;
  occurrenceIndex?: number;
  occurrenceTotal?: number;
  rescheduledFrom?: string;
  googleCalendarEventId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SlotConflict {
  date: string;
  time: string;
  status: 'booked' | 'blocked';
}
