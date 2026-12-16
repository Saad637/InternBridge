import { AGREEMENT_FIELDS } from '../config/documents.js';

const MODES = { onsite: 'On site', remote: 'Remote', hybrid: 'Hybrid' };

function show(field, value) {
  if (field.date) return new Date(value).toLocaleDateString();
  if (field.name === 'mode') return MODES[value] ?? value;
  return String(value);
}

// The internship agreement as individual read-only fields (for supervisors and incharges).
// Unknown keys from older records are listed after the known ones, so nothing is hidden.
export default function AgreementFields({ form }) {
  if (!form) return null;
  const known = new Set(AGREEMENT_FIELDS.map((f) => f.name));
  const fields = [
    ...AGREEMENT_FIELDS.filter((f) => form[f.name] !== undefined && form[f.name] !== ''),
    ...Object.keys(form)
      .filter((k) => !known.has(k))
      .map((k) => ({ name: k, label: k })),
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {fields.map((f) => (
        <div key={f.name} className={f.name === 'companyAddress' ? 'sm:col-span-2' : ''}>
          <dt className="text-xs text-muted">{f.label}</dt>
          <dd className="text-slate-100">{show(f, form[f.name])}</dd>
        </div>
      ))}
    </dl>
  );
}
