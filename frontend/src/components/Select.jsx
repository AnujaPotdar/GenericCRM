import { Children, Fragment, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './Select.css';

function getText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getText).join('');
  if (isValidElement(node)) return getText(node.props.children);
  return '';
}

function readOptions(children) {
  const options = [];
  const visit = (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      Children.forEach(child.props.children, visit);
      return;
    }
    if (child.type !== 'option') return;
    const label = child.props.children;
    options.push({
      value: String(child.props.value ?? getText(label)),
      label,
      searchText: getText(label).trim(),
      disabled: Boolean(child.props.disabled),
    });
  };
  Children.forEach(children, visit);
  return options;
}

function makeChangeEvent(value, selectedOptions, name, trigger) {
  const target = { value, selectedOptions, name };
  return { target, currentTarget: trigger, type: 'change' };
}

export default function Select({
  children,
  value,
  defaultValue,
  onChange,
  multiple = false,
  required = false,
  disabled = false,
  searchable,
  loading = false,
  placeholder,
  clearable,
  name,
  className = '',
  id,
  onBlur,
  onFocus,
  'aria-describedby': describedBy,
  ...triggerProps
}) {
  const generatedId = useId();
  const controlId = id || `crm-select-${generatedId}`;
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const closingTimerRef = useRef(null);
  const [uncontrolledValue, setUncontrolledValue] = useState(
    defaultValue ?? (multiple ? [] : '')
  );
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState(null);
  const [invalid, setInvalid] = useState(false);
  const rawValue = value === undefined ? uncontrolledValue : value;
  const selectedValues = multiple
    ? (Array.isArray(rawValue) ? rawValue.map(String) : [])
    : rawValue === undefined || rawValue === null ? '' : String(rawValue);
  const options = useMemo(() => readOptions(children), [children]);
  const placeholderOption = options.find((option) => option.value === '');
  const placeholderText = placeholder || placeholderOption?.searchText || 'Select an option';
  const searchableOptions = options.filter((option) => option.value !== '');
  const showSearch = searchable ?? searchableOptions.length >= 8;
  const filteredOptions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return normalizedQuery
      ? options.filter((option) => option.searchText.toLocaleLowerCase().includes(normalizedQuery))
      : options;
  }, [options, query]);
  const selected = multiple
    ? options.filter((option) => selectedValues.includes(option.value))
    : options.find((option) => option.value === selectedValues);
  const canClear = (clearable ?? (multiple || Boolean(placeholderOption)))
    && !required
    && (multiple ? selectedValues.length > 0 : selectedValues !== '');
  const activeOption = filteredOptions[activeIndex];

  function getEnabledIndex(start, direction) {
    if (!filteredOptions.length) return -1;
    let index = start;
    for (let count = 0; count < filteredOptions.length; count += 1) {
      if (index < 0) index = filteredOptions.length - 1;
      if (index >= filteredOptions.length) index = 0;
      if (!filteredOptions[index].disabled) return index;
      index += direction;
    }
    return -1;
  }

  function updatePosition() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 220), Math.max(0, viewportWidth - 16));
    const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
    const spaceBelow = viewportHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placeAbove = spaceBelow < 260 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(320, (placeAbove ? spaceAbove : spaceBelow) - 12));
    setPosition({
      left,
      width,
      top: placeAbove ? Math.max(8, rect.top - Math.min(320, maxHeight) - 8) : rect.bottom + 6,
      maxHeight,
      placement: placeAbove ? 'top' : 'bottom',
    });
  }

  function openMenu() {
    if (disabled) return;
    window.clearTimeout(closingTimerRef.current);
    setClosing(false);
    setQuery('');
    setActiveIndex(getEnabledIndex(
      multiple
        ? 0
        : Math.max(0, filteredOptions.findIndex((option) => option.value === selectedValues)),
      1
    ));
    setOpen(true);
  }

  function closeMenu(restoreFocus = false) {
    setOpen(false);
    setClosing(true);
    setQuery('');
    window.clearTimeout(closingTimerRef.current);
    closingTimerRef.current = window.setTimeout(() => setClosing(false), 120);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function emitChange(nextValue) {
    const selectedIds = multiple ? nextValue : [nextValue];
    const selectedEntries = selectedIds
      .map((selectedValue) => options.find((option) => option.value === String(selectedValue)))
      .filter(Boolean)
      .map((option) => ({ value: option.value }));
    if (value === undefined) setUncontrolledValue(nextValue);
    setInvalid(false);
    onChange?.(makeChangeEvent(nextValue, selectedEntries, name, triggerRef.current));
  }

  function handleInvalid(event) {
    event.preventDefault();
    setInvalid(true);
    triggerRef.current?.focus();
  }

  function chooseOption(option) {
    if (!option || option.disabled) return;
    if (multiple) {
      const current = selectedValues;
      const next = current.includes(option.value)
        ? current.filter((item) => item !== option.value)
        : [...current, option.value];
      emitChange(next);
      return;
    }
    emitChange(option.value);
    closeMenu(true);
  }

  function clearSelection() {
    emitChange(multiple ? [] : '');
    if (!multiple) closeMenu(true);
  }

  function getAdjacentFocusable(backwards) {
    const focusable = Array.from(document.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'
    )).filter((element) => (
      !element.closest('.crm-select__native-wrap, .crm-select__menu, [aria-hidden="true"]')
      && element.getClientRects().length > 0
    ));
    const currentIndex = focusable.indexOf(triggerRef.current);
    return currentIndex < 0 ? null : focusable[currentIndex + (backwards ? -1 : 1)] || null;
  }

  function notifyBlur(relatedTarget) {
    const selectedIds = multiple ? selectedValues : [selectedValues];
    const selectedEntries = selectedIds
      .map((selectedValue) => options.find((option) => option.value === String(selectedValue)))
      .filter(Boolean)
      .map((option) => ({ value: option.value }));
    onBlur?.({
      target: { value: selectedValues, selectedOptions: selectedEntries, name },
      currentTarget: triggerRef.current,
      relatedTarget,
      type: 'blur',
    });
  }

  function handleTriggerBlur(event) {
    if (menuRef.current?.contains(event.relatedTarget)) return;
    onBlur?.(event);
  }

  function handleMenuBlur(event) {
    if (menuRef.current?.contains(event.target)
      && !menuRef.current?.contains(event.relatedTarget)
      && !rootRef.current?.contains(event.relatedTarget)) {
      notifyBlur(event.relatedTarget);
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        closeMenu(true);
      }
      return;
    }
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openMenu();
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => getEnabledIndex(current + direction, direction));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const index = event.key === 'Home' ? 0 : filteredOptions.length - 1;
      setActiveIndex(getEnabledIndex(index, event.key === 'Home' ? 1 : -1));
    } else if (event.key === 'Enter' && activeOption) {
      event.preventDefault();
      chooseOption(activeOption);
    } else if (event.key === 'Tab') {
      const next = getAdjacentFocusable(event.shiftKey);
      if (next) {
        event.preventDefault();
        closeMenu();
        next.focus();
        return;
      }
      closeMenu();
    }
  }

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();
    if (showSearch) requestAnimationFrame(() => searchRef.current?.focus());
    const onOutsidePointer = (event) => {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) {
        closeMenu();
      }
    };
    document.addEventListener('pointerdown', onOutsidePointer, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, showSearch]);

  useEffect(() => () => window.clearTimeout(closingTimerRef.current), []);

  useEffect(() => {
    if (open) {
      const selectedIndex = multiple
        ? 0
        : filteredOptions.findIndex((option) => option.value === selectedValues);
      setActiveIndex(getEnabledIndex(Math.max(0, selectedIndex), 1));
    }
  }, [query]);

  const menu = (open || closing) && position && typeof document !== 'undefined'
    ? createPortal(
      <div
        className={`crm-select__menu${closing ? ' is-closing' : ''}`}
        aria-hidden={closing || undefined}
        inert={closing || undefined}
        ref={menuRef}
        data-placement={position.placement}
        onBlur={handleMenuBlur}
        style={{
          left: position.left,
          top: position.top,
          width: position.width,
          maxHeight: position.maxHeight,
        }}
        onKeyDown={handleKeyDown}
      >
        {showSearch && (
          <div className="crm-select__search-wrap">
            <input
              ref={searchRef}
              className="crm-select__search"
              type="search"
              value={query}
              placeholder="Search options"
              aria-label="Search options"
              aria-controls={filteredOptions.length && !loading ? `${controlId}-listbox` : undefined}
              aria-activedescendant={activeOption && !loading ? `${controlId}-option-${activeIndex}` : undefined}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>
        )}
        {loading ? (
          <div className="crm-select__message" role="status"><span className="crm-select__spinner" />Loading options…</div>
        ) : filteredOptions.length ? (
          <div
            className="crm-select__options"
            id={`${controlId}-listbox`}
            role="listbox"
            aria-labelledby={controlId}
            aria-multiselectable={multiple || undefined}
          >
            {filteredOptions.map((option, index) => {
              const isSelected = multiple
                ? selectedValues.includes(option.value)
                : selectedValues === option.value;
              return (
                <div
                  id={`${controlId}-option-${index}`}
                  key={`${option.value}-${index}`}
                  className={`crm-select__option${index === activeIndex ? ' is-active' : ''}${isSelected ? ' is-selected' : ''}${option.disabled ? ' is-disabled' : ''}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  onMouseEnter={() => !option.disabled && setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => chooseOption(option)}
                >
                  {multiple && <span className="crm-select__checkbox" aria-hidden="true" />}
                  <span className="crm-select__option-label">{option.label}</span>
                  {!multiple && isSelected && <span className="crm-select__check" aria-hidden="true" />}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="crm-select__message" role="status">
            {query ? 'No results found' : 'No options available'}
          </div>
        )}
        {canClear && !loading && (
          <div className="crm-select__footer">
            <button type="button" className="crm-select__clear" onClick={clearSelection}>Clear selection</button>
          </div>
        )}
      </div>,
      document.body
    )
    : null;

  const chips = multiple
    ? selected.map((option) => (
      <span className="crm-select__chip" key={option.value}>{option.label}</span>
    ))
    : null;

  return (
    <div className={`crm-select ${className}`.trim()} ref={rootRef}>
      <button
        {...triggerProps}
        id={controlId}
        ref={triggerRef}
        type="button"
        className={`crm-select__trigger${disabled ? ' is-disabled' : ''}${multiple ? ' is-multiple' : ''}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open && !loading && filteredOptions.length ? `${controlId}-listbox` : undefined}
        aria-activedescendant={open && !showSearch && activeOption ? `${controlId}-option-${activeIndex}` : undefined}
        aria-valuetext={multiple ? selected.map((option) => option.searchText).join(', ') || placeholderText : selected?.searchText || placeholderText}
        aria-required={required || undefined}
        aria-disabled={disabled || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={[describedBy, invalid ? `${controlId}-error` : ''].filter(Boolean).join(' ') || undefined}
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        onBlur={handleTriggerBlur}
        onFocus={onFocus}
      >
        {multiple ? (
          <span className="crm-select__value-list">
            {chips.length ? chips : <span className="crm-select__placeholder">{placeholderText}</span>}
          </span>
        ) : (
          <span className={!selected ? 'crm-select__placeholder' : 'crm-select__value'}>
            {selected?.label || placeholderText}
          </span>
        )}
        <span className="crm-select__chevron" aria-hidden="true" />
      </button>
      <div className="crm-select__native-wrap" aria-hidden="true" inert>
        <select
          className="crm-select__native"
          role="presentation"
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          form={triggerProps.form}
          required={required}
          disabled={disabled}
          multiple={multiple}
          value={selectedValues}
          onChange={() => {}}
          onInvalid={handleInvalid}
        >
          {options.map((option, index) => (
            <option key={`${option.value}-${index}`} value={option.value} disabled={option.disabled}>
              {option.searchText}
            </option>
          ))}
        </select>
      </div>
      {invalid && (
        <span className="crm-select__validation" id={`${controlId}-error`} role="alert">
          {multiple ? 'Choose at least one option.' : 'Choose an option.'}
        </span>
      )}
      {menu}
    </div>
  );
}
