import { Calendar, Clock, Stethoscope } from 'lucide-react';
import type { Specialty } from '../types';

interface DoctorDirectoryProps {
  specialties: Specialty[];
  selectedSpecialtyId: string;
  onSelectDoctor: (specialtyId: string) => void;
}

export function DoctorDirectory({
  specialties,
  selectedSpecialtyId,
  onSelectDoctor,
}: DoctorDirectoryProps) {
  if (specialties.length === 0) return null;

  return (
    <section className="doctor-directory" aria-label="Directorio de médicos y especialidades">
      <div className="section-label">
        <Stethoscope size={15} />
        Doctores y especialidades disponibles
      </div>
      <div className="specialty-grid">
        {specialties.map((spec) => {
          const isSelected = spec.id === selectedSpecialtyId;
          return (
            <button
              key={spec.id}
              id={`doctor-card-${spec.id}`}
              type="button"
              className={`specialty-card ${isSelected ? 'selected' : ''}`}
              onClick={() => onSelectDoctor(spec.id)}
            >
              <span className="specialty-title">{spec.doctorName}</span>
              <span className="specialty-doctor">{spec.name}</span>
              <span className="specialty-desc">{spec.description}</span>
              <span className="specialty-hours tabular">
                <Clock size={12} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
                {String(spec.startHour).padStart(2, '0')}:00 – {String(spec.endHour).padStart(2, '0')}:00 ·{' '}
                {spec.durationMinutes} min
              </span>
              <span className="doctor-cta">
                <Calendar size={12} />
                {isSelected ? 'Mostrando horarios' : 'Ver horarios disponibles'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
