"use client";

import { useEffect, useRef, useState } from "react";

interface Option {
  value: string;
  label: string;
  code: string;
  color: string;
}

interface Props {
  value: string[];
  options: Option[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
}

export default function MultiSelectMenu({ value, options, onChange, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = options.filter(option => value.includes(option.value));

  useEffect(() => {
    if (!open) return;
    wrapperRef.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    function closeOutside(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function openMenu() {
    const bounds = triggerRef.current?.getBoundingClientRect();
    const height = options.length * 56 + 12;
    setAbove(Boolean(bounds && window.innerHeight - bounds.bottom < height && bounds.top > height));
    setOpen(true);
  }

  return (
    <div ref={wrapperRef} className={`select-menu select-multiple ${open && !disabled ? "is-open" : ""} ${above ? "opens-above" : ""}`}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
          triggerRef.current?.focus();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!open) openMenu();
          else {
            const inputs = Array.from(wrapperRef.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? []);
            const index = inputs.findIndex(input => input === document.activeElement);
            inputs[(index + (event.key === "ArrowDown" ? 1 : -1) + inputs.length) % inputs.length]?.focus();
          }
        }
      }}>
      <button ref={triggerRef} type="button" className="select-trigger" aria-labelledby="target-language-label" aria-expanded={open && !disabled}
        aria-controls="practice-language-options" disabled={disabled || !options.length} onClick={() => open ? setOpen(false) : openMenu()}>
        {selected[0] && <span className={`language-symbol ${selected[0].color}`} aria-hidden="true">{selected[0].code}</span>}
        <span className="select-value">{selected.length > 1 ? `${selected.length} languages` : selected[0]?.label ?? (options.length ? "Choose languages" : "N/A — add a target language")}</span>
        <svg className="select-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
      </button>
      {open && !disabled && <div id="practice-language-options" className="select-options" role="group" aria-labelledby="target-language-label">
        {options.map(option => <label key={option.value} className="select-option">
          <span className={`language-symbol ${option.color}`} aria-hidden="true">{option.code}</span>
          <span className="select-option-copy"><strong>{option.label}</strong><small>Saved target language</small></span>
          <input type="checkbox" aria-label={option.label} checked={value.includes(option.value)}
            onChange={event => onChange(event.target.checked ? [...value, option.value] : value.filter(language => language !== option.value))} />
        </label>)}
      </div>}
    </div>
  );
}
