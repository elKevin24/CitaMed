export type AppointmentStatus = 'pendiente' | 'confirmada' | 'en_consulta' | 'completada' | 'cancelada';

export type RecurrenceType = 'unica' | 'semanal' | 'quincenal' | 'mensual';

export type BookingChannel = 'web' | 'llamada' | 'whatsapp' | 'presencial';

export type StaffRole = 'recepcion' | 'medico';

export type UserRole = 'admin' | StaffRole | 'unauthorized' | 'public';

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
  doctorEmail?: string;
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
  role: StaffRole;
  specialtyIds: string[];
  canApproveClinicChanges: boolean;
  active: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt?: string;
}

export type AccessRequestType = 'add_staff' | 'remove_staff' | 'add_doctor' | 'update_specialty';

export interface AccessRequest {
  id: string;
  type: AccessRequestType;
  status: 'pendiente' | 'aprobada' | 'rechazada';
  requestedByEmail: string;
  requestedByName: string;
  requestedByRole: 'recepcion' | 'medico' | 'admin';
  targetEmail: string;
  targetName: string;
  targetRole: StaffRole;
  targetSpecialtyIds: string[];
  specialtyPayload?: {
    id: string;
    name: string;
    doctorName: string;
    doctorEmail?: string;
    description?: string;
    startHour: number;
    endHour: number;
    durationMinutes: number;
  } | null;
  reason: string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface PatientSuggestion {
  patientName: string;
  patientPhone: string;
  patientEmail: string;
  lastVisitDate: string;
  lastSpecialtyName: string;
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
  needsReschedule?: boolean;
  closureReason?: string;
  adminNotes?: string;
  notesUpdatedBy?: string;
  notesUpdatedAt?: string;
  bookedByRole?: 'paciente' | 'recepcion' | 'medico';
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

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  isAdmin: boolean;
  isStaff: boolean;
  role: UserRole;
  specialtyIds: string[];
  canApproveClinicChanges: boolean;
}
