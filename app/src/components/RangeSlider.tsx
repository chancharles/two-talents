import { Minus, Plus } from 'lucide-react';

interface RangeSliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  accentClassName?: string;
}

export function RangeSlider({
  value,
  min,
  max,
  step,
  onChange,
  ariaLabel,
  accentClassName = 'accent-emerald-500',
}: RangeSliderProps) {
  const stepStr = step.toString();
  const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;

  const stepBy = (delta: number) => {
    const next = Number(Math.min(max, Math.max(min, value + delta)).toFixed(decimals));
    onChange(next);
  };

  const atMin = value <= min + 1e-9;
  const atMax = value >= max - 1e-9;

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={atMin}
        onClick={() => stepBy(-step)}
        aria-label={`Decrease ${ariaLabel}`}
        className="w-6 h-6 shrink-0 flex items-center justify-center rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 transition cursor-pointer disabled:cursor-not-allowed"
      >
        <Minus className="w-3 h-3" />
      </button>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`flex-1 min-w-0 cursor-pointer ${accentClassName}`}
      />
      <button
        type="button"
        disabled={atMax}
        onClick={() => stepBy(step)}
        aria-label={`Increase ${ariaLabel}`}
        className="w-6 h-6 shrink-0 flex items-center justify-center rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 transition cursor-pointer disabled:cursor-not-allowed"
      >
        <Plus className="w-3 h-3" />
      </button>
    </div>
  );
}
