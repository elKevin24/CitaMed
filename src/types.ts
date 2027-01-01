export type AppointmentStatus = 'pendiente' | 'confirmada' | 'en_consulta' | 'completada' | 'cancelada';

export type RecurrenceType = 'unica' | 'semanal' | 'quincenal' | 'mensual';

export type BookingChannel = 'web' | 'llamada' | 'whatsapp' | 'presencial';

export type AppointmentModality = 'presencial' | 'videoconsulta';

export type StaffRole = 'recepcion' | 'enfermeria' | 'medico';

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
  doctorPhone?: string;
  description: string;
  durationMinutes: number;
  startHour: number;
  endHour: number;
  active: boolean;
  displayOrder: number;
}

export interface SpecialtyContact {
  doctorEmail: string;
  doctorPhone: string;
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
  requestedByRole: StaffRole | 'admin';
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
  bookedByRole?: 'paciente' | StaffRole;
  bookingChannel?: BookingChannel;
  bookedByEmail?: string;
  recurrence?: RecurrenceType;
  seriesId?: string;
  occurrenceIndex?: number;
  occurrenceTotal?: number;
  rescheduledFrom?: string;
  modality?: AppointmentModality;
  meetUrl?: string;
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

// ============================================================
// CitaMed v4: Clinical Chart, Nursing Triage & Inventory Kardex
// ============================================================

export interface PatientRecord {
  id: string;
  specialtyId: string;
  fullName: string;
  phone: string;
  normalizedPhone: string;
  email: string;
  documentId: string;
  birthDate: string;
  sex: 'F' | 'M' | 'otro' | '';
  address: string;
  emergencyContact: string;
  allergies: string;
  chronicConditions: string;
  currentMedications: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface VitalsData {
  weightKg?: number | null;
  heightCm?: number | null;
  bloodPressure?: string;
  temperatureC?: number | null;
  heartRateBpm?: number | null;
  oxygenSatPct?: number | null;
  glucoseMgDl?: number | null;
  recordedBy?: string;
  recordedAt?: string;
}

export interface PrescriptionItem {
  id: string;
  inventoryItemId?: string;
  medicationName: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
  quantityToDispense?: number | null;
  dispensedMovementId?: string;
}

export type ExamStatus = 'solicitado' | 'realizado' | 'revisado';

export interface ExamOrder {
  id: string;
  examType: string;
  status: ExamStatus;
  instructions: string;
  resultSummary: string;
  externalUrl?: string;
  updatedAt?: string;
}

export type EncounterStatus = 'en_triaje' | 'en_consulta' | 'finalizada';

export interface ClinicalPrivateNote {
  encounterId: string;
  patientId: string;
  specialtyId: string;
  clinicalEvolution: string;
  diagnosis: string;
  privateDoctorNotes: string;
  updatedByEmail: string;
  updatedAt: string;
}

export interface ClinicalEncounter {
  id: string;
  patientId: string;
  patientName: string;
  specialtyId: string;
  specialtyName: string;
  doctorName: string;
  appointmentId: string;
  date: string;
  status: EncounterStatus;
  vitals?: VitalsData | null;
  nursingNotes: string;
  prescriptions: PrescriptionItem[];
  exams: ExamOrder[];
  patientInstructions: string;
  nextFollowUpDate: string;
  nextFollowUpNotes: string;
  privateNote?: ClinicalPrivateNote | null;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export type InventoryCategory = 'medicamento' | 'insumo' | 'laboratorio' | 'otro';
export type InventoryUnit = 'unidad' | 'tableta' | 'ampolla' | 'frasco' | 'caja' | 'blister';

export interface InventoryItem {
  id: string;
  scope: string; // 'general' or specialtyId
  name: string;
  category: InventoryCategory;
  sku: string;
  unit: InventoryUnit;
  currentStock: number;
  minStock: number;
  activeBatch: string;
  nextExpirationDate: string;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

export type InventoryMovementType =
  | 'entrada'
  | 'consumo_consulta'
  | 'dispensacion_receta'
  | 'ajuste'
  | 'anulacion';

export interface InventoryMovement {
  id: string;
  itemId: string;
  itemName: string;
  scope: string;
  type: InventoryMovementType;
  quantity: number;
  delta: number;
  previousStock: number;
  newStock: number;
  batchNumber: string;
  expirationDate: string;
  encounterId: string;
  appointmentId: string;
  patientName: string;
  reason: string;
  idempotencyKey?: string;
  reversalOfMovementId?: string;
  reversedByMovementId?: string;
  createdByEmail: string;
  createdByName: string;
  createdByRole: string;
  createdAt: string;
}
