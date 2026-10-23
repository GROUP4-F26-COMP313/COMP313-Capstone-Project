"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

type SelectOption = {
  value: string;
  label: string;
  triggerLabel?: string;
  detail?: string;
  code?: string;
  color?: string;
};

type SelectMenuProps = {
  id: string;
  labelId?: string;
  label?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  compact?: boolean;
  placeholder?: string;
  disabled?: boolean;
};

export default function SelectMenu({ id, labelId, label, value, options, onChange, compact = false, placeholder = "N/A", disabled = false }: SelectMenuProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [above, setAbove] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedIndex = Math.max(0, options.findIndex(option => option.value === value));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function openMenu(index = selectedIndex) {
    if (disabled || !options.length) return;
    const bounds = triggerRef.current?.getBoundingClientRect();
    const menuHeight = options.reduce((height, option) => height + (option.detail ? 56 : 42), 12);
    setAbove(Boolean(bounds && window.innerHeight - bounds.bottom < menuHeight && bounds.top > menuHeight));
    setActiveIndex(index);
    setOpen(true);
  }

  function choose(index: number) {
    if (!options[index]) return;
    onChange(options[index].value);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!options.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openMenu();
      else setActiveIndex(index => (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      openMenu(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) choose(activeIndex);
      else openMenu();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const match = options.findIndex(option => option.label.toLowerCase().startsWith(event.key.toLowerCase()));
      if (match !== -1) {
        event.preventDefault();
        openMenu(match);
      }
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={`select-menu ${compact ? "select-menu-compact" : ""} ${open ? "is-open" : ""} ${above ? "opens-above" : ""}`}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    >
      <button
        id={id}
        type="button"
        ref={triggerRef}
        className="select-trigger"
        role="combobox"
        disabled={disabled || !options.length}
        aria-label={label}
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
        onClick={() => { if (open) setOpen(false); else openMenu(); }}
        onKeyDown={onKeyDown}
      >
        {selected?.code && <span className={`language-symbol ${selected.color}`}>{selected.code}</span>}
        <span className="select-value">{selected?.triggerLabel ?? selected?.label ?? placeholder}</span>
        <svg className="select-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
      </button>
      {open && !disabled && (
        <ul id={`${id}-options`} className="select-options" role="listbox" aria-label={label} aria-labelledby={labelId}>
          {options.map((option, index) => (
            <li
              id={`${id}-option-${index}`}
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              className={`select-option ${activeIndex === index ? "is-active" : ""}`}
              onPointerMove={() => setActiveIndex(index)}
              onMouseDown={event => event.preventDefault()}
              onClick={() => choose(index)}
            >
              {option.code && <span className={`language-symbol ${option.color}`}>{option.code}</span>}
              <span className="select-option-copy"><strong>{option.label}</strong>{option.detail && <small>{option.detail}</small>}</span>
              <span className="select-check">{option.value === value && <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
