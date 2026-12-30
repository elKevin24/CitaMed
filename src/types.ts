export type AppointmentStatus = 'pendiente' | 'confirmada' | 'completada' | 'cancelada';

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
  createdAt: string;
  updatedAt: string;
}
