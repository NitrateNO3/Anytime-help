import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, type LucideIcon } from 'lucide-react';

export type RoleOption<T extends string> = { key: T; label: string; hint: string; icon: LucideIcon };

type Props<T extends string> = {
  label: string;
  placeholder: string;
  options: RoleOption<T>[];
  value: T | null;
  onChange: (key: T) => void;
  disabled?: boolean;
};

// "Login as" dropdown of the login page (styles in pages/Login.css).
// Keyboard: arrows / Home / End move, Enter or Space picks, Escape closes.
export default function RoleSelect<T extends string>({ label, placeholder, options, value, onChange, disabled }: Props<T>) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.find((o) => o.key === value);
  const Icon = selected?.icon;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const show = () => {
    setCursor(Math.max(0, options.findIndex((o) => o.key === value)));
    setOpen(true);
  };

  const pick = (key: T) => {
    setOpen(false);
    onChange(key);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') { setOpen(false); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(e.key)) return;
    if (e.key === 'Escape' && !open) return;
    e.preventDefault();
    if (e.key === 'Escape') setOpen(false);
    else if (!open) show();
    else if (e.key === 'ArrowDown') setCursor((c) => Math.min(options.length - 1, c + 1));
    else if (e.key === 'ArrowUp') setCursor((c) => Math.max(0, c - 1));
    else if (e.key === 'Home') setCursor(0);
    else if (e.key === 'End') setCursor(options.length - 1);
    else pick(options[cursor].key);
  };

  return (
    <div className="input-group role-select" ref={root}>
      <label id={`${id}-label`} htmlFor={`${id}-button`}>{label}</label>
      <button
        type="button"
        id={`${id}-button`}
        className={`role-trigger ${open ? 'open' : ''}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-activedescendant={open ? `${id}-${options[cursor].key}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        {Icon && <Icon size={18} className="role-trigger-icon" />}
        <span id={`${id}-value`} className={selected ? 'role-value' : 'role-value empty'}>{selected?.label || placeholder}</span>
        <ChevronDown size={18} className="role-chevron" />
      </button>

      {open && (
        <ul className="role-list" id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`}>
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${id}-${o.key}`}
              role="option"
              aria-selected={o.key === value}
              className={`role-option ${i === cursor ? 'cursor' : ''}`}
              onPointerEnter={() => setCursor(i)}
              onClick={() => pick(o.key)}
            >
              <span className="role-option-icon"><o.icon size={18} /></span>
              <span className="role-option-text"><b>{o.label}</b><small>{o.hint}</small></span>
              {o.key === value && <Check size={18} className="role-check" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
