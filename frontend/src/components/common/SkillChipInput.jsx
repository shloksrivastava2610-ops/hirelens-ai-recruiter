import { useState } from 'react';
import { X } from 'lucide-react';

export default function SkillChipInput({
  id,
  label,
  required = false,
  values = [],
  onChange,
  placeholder = 'Type a skill and press Enter...',
  suggestions = [],
  helperText,
  tone = 'blue',
}) {
  const [draft, setDraft] = useState('');

  const addSkills = (raw) => {
    const parts = String(raw)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    const existingLower = new Set(values.map((v) => v.toLowerCase()));
    const next = [...values];
    for (const part of parts) {
      if (!existingLower.has(part.toLowerCase())) {
        existingLower.add(part.toLowerCase());
        next.push(part);
      }
    }
    onChange(next);
    setDraft('');
  };

  const removeSkill = (target) => {
    onChange(values.filter((v) => v !== target));
  };

  const chipClass =
    tone === 'blue'
      ? 'bg-[#EAF2FF] text-[#173B72] ring-1 ring-[#BFDBFE]'
      : 'bg-slate-100 text-[#172B4D] ring-1 ring-[#E2E8F0]';

  const unusedSuggestions = suggestions.filter(
    (s) => !values.some((v) => v.toLowerCase() === s.toLowerCase())
  );

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-[#172B4D]">
        {label} {required ? <span className="text-[#DC4C4C]">*</span> : null}
      </label>

      <div className="mt-1.5 flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/15">
        {values.map((skill) => (
          <span
            key={skill}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${chipClass}`}
          >
            {skill}
            <button
              type="button"
              onClick={() => removeSkill(skill)}
              aria-label={`Remove ${skill}`}
              className="rounded-sm opacity-70 hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addSkills(draft);
            } else if (e.key === 'Backspace' && !draft && values.length > 0) {
              removeSkill(values[values.length - 1]);
            }
          }}
          onBlur={() => {
            if (draft.trim()) addSkills(draft);
          }}
          placeholder={values.length === 0 ? placeholder : 'Add more...'}
          className="min-w-[140px] flex-1 bg-transparent py-1 text-sm text-[#172B4D] placeholder-[#94A3B8] focus:outline-none"
        />
      </div>

      {helperText ? <p className="mt-1 text-xs text-[#64748B]">{helperText}</p> : null}

      {unusedSuggestions.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#64748B]">Quick add:</span>
          {unusedSuggestions.slice(0, 8).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => addSkills(s)}
              className="rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] text-[#64748B] transition hover:border-[#2563EB]/40 hover:bg-[#EAF2FF] hover:text-[#2563EB]"
            >
              + {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
