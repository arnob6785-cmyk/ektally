import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface ComboboxOption {
  value: string;
  label: string;
}

interface SearchableComboboxProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  allowCustom?: boolean;
  disabled?: boolean;
  emptyText?: string;
  className?: string;
}

export const SearchableCombobox: React.FC<SearchableComboboxProps> = ({
  label,
  value,
  onChange,
  options,
  placeholder = 'Select or search...',
  searchPlaceholder = 'Type to search...',
  allowCustom = false,
  disabled = false,
  emptyText = 'No matches found',
  className,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const displayLabel = selectedOption?.label || value || '';

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const trimmedQuery = query.trim();
  const hasExactMatch = filteredOptions.some(
    (opt) =>
      opt.label.toLowerCase() === trimmedQuery.toLowerCase() ||
      opt.value.toLowerCase() === trimmedQuery.toLowerCase()
  );

  const handleSelectValue = (nextVal: string) => {
    onChange(nextVal);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={cn('space-y-1.5 min-w-0 relative', className)}>
      {label && (
        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {label}
        </label>
      )}
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          aria-expanded={open}
          className={cn(
            'w-full min-w-0 px-3 py-2 text-left text-base sm:text-sm min-h-[42px] sm:min-h-0 bg-white dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-[#27272a] rounded-lg focus:outline-none focus:border-[#22c55e] focus:ring-1 focus:ring-[#22c55e] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-between gap-2 cursor-pointer'
          )}
        >
          <span
            className={cn(
              'truncate',
              !displayLabel && 'text-zinc-400 dark:text-zinc-500'
            )}
          >
            {displayLabel || placeholder}
          </span>
          <span className="flex items-center gap-1 shrink-0 text-zinc-400">
            {allowCustom && value && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Clear value"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange('');
                }}
                className="p-0.5 rounded hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-3.5 h-3.5" />
              </span>
            )}
            <ChevronDown
              className={cn(
                'w-4 h-4 transition-transform',
                open && 'rotate-180'
              )}
            />
          </span>
        </button>

        {open && (
          <div className="absolute left-0 right-0 mt-1 z-50 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#121214] shadow-xl overflow-hidden">
            <div className="p-2 border-b border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setOpen(false);
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setActiveIndex((prev) =>
                        Math.min(Math.max(0, filteredOptions.length - 1), prev + 1)
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setActiveIndex((prev) => Math.max(0, prev - 1));
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filteredOptions[activeIndex]) {
                        handleSelectValue(filteredOptions[activeIndex].value);
                      } else if (allowCustom && trimmedQuery) {
                        handleSelectValue(trimmedQuery);
                      }
                    }
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white dark:bg-[#18181b] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-[#27272a] rounded-md placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#22c55e]"
                />
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto py-1">
              {allowCustom && trimmedQuery && !hasExactMatch && (
                <button
                  type="button"
                  onClick={() => handleSelectValue(trimmedQuery)}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-emerald-700 dark:text-[#4ade80] hover:bg-emerald-50 dark:hover:bg-[#22c55e]/10 flex items-center justify-between gap-2 cursor-pointer border-b border-zinc-100 dark:border-[#27272a]"
                >
                  <span className="truncate">Use &ldquo;{trimmedQuery}&rdquo;</span>
                </button>
              )}

              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  {emptyText}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelectValue(opt.value)}
                      className={cn(
                        'w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors',
                        isSelected
                          ? 'bg-emerald-50 dark:bg-[#22c55e]/15 text-emerald-800 dark:text-[#4ade80] font-semibold'
                          : isActive
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                          : 'text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      )}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
