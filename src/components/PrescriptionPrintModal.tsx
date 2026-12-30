import { MessageCircle, Printer, X } from 'lucide-react';
import type { ClinicalEncounter, ClinicSettings, PatientRecord } from '../types';
import { formatLongDate } from '../utils/schedule';
import { buildPrescriptionWhatsAppUrl } from '../utils/whatsapp';

interface PrescriptionPrintModalProps {
  patient: PatientRecord;
  encounter: ClinicalEncounter;
  clinicSettings: ClinicSettings;
  onClose: () => void;
}

export function PrescriptionPrintModal({
  patient,
  encounter,
  clinicSettings,
  onClose,
}: PrescriptionPrintModalProps) {
  const waUrl = buildPrescriptionWhatsAppUrl(
    patient.phone,
    patient.fullName,
    encounter.doctorName,
    encounter.specialtyName,
    clinicSettings,
    encounter.prescriptions || [],
    encounter.patientInstructions,
    encounter.nextFollowUpDate
  );

  return (
    <div
      className="modal-backdrop print-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rx-print-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal rx-print-sheet" style={{ maxWidth: 680 }}>
        <div className="modal-header no-print">
          <h3 id="rx-print-title">Vista previa de Receta / Orden</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar receta">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body rx-printable-area">
          <div className="rx-header">
            <div>
              <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{clinicSettings.clinicName || 'Consultorio CitaMed'}</h2>
              {clinicSettings.address && <div className="field-hint">{clinicSettings.address}</div>}
              {clinicSettings.clinicPhone && <div className="field-hint tabular">Tel: {clinicSettings.clinicPhone}</div>}
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong style={{ display: 'block' }}>{encounter.doctorName}</strong>
              <span className="field-hint">{encounter.specialtyName}</span>
              <div className="field-hint tabular" style={{ marginTop: '0.2rem' }}>
                {formatLongDate(encounter.date)}
              </div>
            </div>
          </div>

          <div className="rx-patient-box">
            <div>
              <strong>Paciente:</strong> {patient.fullName}
            </div>
            {patient.documentId && (
              <div className="tabular">
                <strong>ID / DPI:</strong> {patient.documentId}
              </div>
            )}
            {patient.birthDate && (
              <div className="tabular">
                <strong>Nacimiento:</strong> {patient.birthDate}
              </div>
            )}
            {patient.allergies && (
              <div style={{ color: '#b91c1c', fontWeight: 600 }}>
                Alergias: {patient.allergies}
              </div>
            )}
          </div>

          <div className="rx-section">
            <div className="rx-section-title">Rx — Medicamentos indicados</div>
            {!encounter.prescriptions || encounter.prescriptions.length === 0 ? (
              <p className="field-hint">Sin medicamentos registrados en esta atención.</p>
            ) : (
              <ol className="rx-med-list">
                {encounter.prescriptions.map((item) => (
                  <li key={item.id}>
                    <strong>{item.medicationName}</strong>
                    {item.dose ? ` · ${item.dose}` : ''}
                    <div className="field-hint">
                      {[item.frequency, item.duration].filter(Boolean).join(' — ')}
                    </div>
                    {item.instructions && <div style={{ fontSize: '0.88rem', marginTop: '0.15rem' }}>{item.instructions}</div>}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {encounter.exams && encounter.exams.length > 0 && (
            <div className="rx-section">
              <div className="rx-section-title">Exámenes / Estudios solicitados</div>
              <ul className="rx-med-list">
                {encounter.exams.map((ex) => (
                  <li key={ex.id}>
                    <strong>{ex.examType}</strong>
                    {ex.instructions ? ` — ${ex.instructions}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {encounter.patientInstructions && (
            <div className="rx-section">
              <div className="rx-section-title">Indicaciones generales</div>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>
                {encounter.patientInstructions}
              </p>
            </div>
          )}

          {encounter.nextFollowUpDate && (
            <div className="rx-followup">
              <strong>Próximo control sugerido:</strong> {formatLongDate(encounter.nextFollowUpDate)}
              {encounter.nextFollowUpNotes ? ` · ${encounter.nextFollowUpNotes}` : ''}
            </div>
          )}

          <div className="rx-signature">
            <div className="rx-signature-line" />
            <div>{encounter.doctorName}</div>
            <div className="field-hint">Firma y sello</div>
          </div>
        </div>

        <div className="modal-footer no-print">
          {waUrl && (
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
              <MessageCircle size={15} />
              Enviar por WhatsApp
            </a>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
            <Printer size={15} />
            Imprimir / Guardar PDF
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
