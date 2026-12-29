/** A compact menu for narrowing or sorting a list. */
export default function FilterSelect<T extends string>({ label, value, options, onChange }: {
  /** For screen readers; the menu itself shows only the current option. */
  label: string;
  value: T;
  options: readonly (readonly [value: T, text: string])[];
  onChange: (next: T) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      aria-label={label}
      className="min-h-11 rounded-lg border border-border bg-surface px-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-light"
    >
      {options.map(([key, text]) => (
        <option key={key} value={key}>{text}</option>
      ))}
    </select>
  );
}
