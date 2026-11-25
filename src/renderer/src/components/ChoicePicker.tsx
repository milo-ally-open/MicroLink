import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface ChoicePickerOption {
  value: string;
  name: string;
  description?: string;
}

interface Props {
  id: string;
  value: string;
  options: ChoicePickerOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function ChoicePicker({ id, value, options, onChange, disabled = false }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>();
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selected = options[selectedIndex];
  const menuId = `${id}-options`;

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const maxHeight = Math.max(140, Math.min(300, window.innerHeight - 32));
      const width = Math.min(Math.max(rect.width, 220), window.innerWidth - 24, 520);
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
      const estimatedHeight = Math.min(options.length * 48 + 12, maxHeight);
      const showAbove = rect.bottom + estimatedHeight + 10 > window.innerHeight && rect.top > estimatedHeight + 10;
      setMenuStyle({ position: "fixed", top: showAbove ? rect.top - estimatedHeight - 8 : rect.bottom + 8, left, width, maxHeight });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, options.length]);

  useLayoutEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus({ preventScroll: true });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open, selectedIndex]);

  const moveTo = (index: number) => {
    const next = (index + options.length) % options.length;
    setActiveIndex(next);
    optionRefs.current[next]?.focus();
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(selectedIndex);
      setOpen(true);
    }
  };

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") { event.preventDefault(); moveTo(index + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); moveTo(index - 1); }
    else if (event.key === "Home") { event.preventDefault(); moveTo(0); }
    else if (event.key === "End") { event.preventDefault(); moveTo(options.length - 1); }
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
    else if (event.key === "Tab") setOpen(false);
  };

  if (!selected) return null;
  return (
    <div className="choice-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        id={id}
        className={`model-picker-trigger choice-picker-trigger ${open ? "is-open" : ""}`}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => { if (!open) setActiveIndex(selectedIndex); setOpen((current) => !current); }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="model-picker-trigger-copy"><b>{selected.name}</b></span>
        <ChevronDown size={15} className="model-picker-chevron" />
      </button>
      {open && menuStyle ? createPortal(<div className="model-picker-menu choice-picker-menu" ref={menuRef} id={menuId} role="listbox" aria-labelledby={id} style={menuStyle}>
        {options.map((option, index) => <button
          key={`${option.value}:${index}`}
          ref={(element) => { optionRefs.current[index] = element; }}
          className={`model-picker-option ${index === activeIndex ? "is-active" : ""} ${option.value === value ? "is-selected" : ""}`}
          type="button"
          role="option"
          aria-selected={option.value === value}
          tabIndex={index === activeIndex ? 0 : -1}
          onPointerEnter={() => setActiveIndex(index)}
          onKeyDown={(event) => handleOptionKeyDown(event, index)}
          onClick={() => { onChange(option.value); setOpen(false); triggerRef.current?.focus(); }}
        >
          <span className="model-picker-option-copy"><b>{option.name}</b>{option.description && <small>{option.description}</small>}</span>
          {option.value === value && <Check size={14} className="model-picker-check" />}
        </button>)}
      </div>, rootRef.current?.closest(".modal-backdrop") ?? document.body) : null}
    </div>
  );
}
