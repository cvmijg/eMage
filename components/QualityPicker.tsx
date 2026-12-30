import React from 'react';
import { Quality } from '../types';

interface QualityPickerProps {
  value: Quality;
  onChange: (quality: Quality) => void;
  /** About how many pictures are still free today, for each quality. */
  left: Record<Quality, number>;
  disabled?: boolean;
}

const NAMES: Record<Quality, string> = { fast: 'Fast', best: 'Best, Full HD' };

const QualityPicker: React.FC<QualityPickerProps> = ({ value, onChange, left, disabled }) => (
  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Quality">
    {(Object.keys(NAMES) as Quality[]).map((q) => (
      <button
        key={q}
        onClick={() => onChange(q)}
        disabled={disabled}
        aria-pressed={value === q}
        className={`px-3 py-2 text-sm rounded-lg border transition-all ${
          value === q
            ? 'bg-indigo-600 border-indigo-500 text-white'
            : 'bg-gray-800 border-gray-700 text-gray-400 hover:bg-gray-750'
        }`}
      >
        {NAMES[q]}
        <span className="block text-xs opacity-80">about {left[q]} free today</span>
      </button>
    ))}
  </div>
);

export default QualityPicker;
