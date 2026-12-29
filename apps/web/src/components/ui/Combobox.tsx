import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePortalList } from '../../lib/ui/use-portal-list.ts'
import styles from './Combobox.module.css'

export type ComboboxOption = { value: string; label: string }

/**
 * The console's combobox (matchday-form-ux.md §2): a real text field with a suggestion list drawn
 * by the page. Focus opens the list, typing narrows it through the parent's options, arrows walk
 * it and Enter picks — while free text that matches no option stays in the field, so a brand-new
 * value is always allowed.
 */
export function Combobox({
  label,
  ariaLabel,
  value,
  onChange,
  options,
  placeholder,
  emptyText = 'No matches',
  disabled = false,
  onOpenChange,
}: {
  /** The visible field name, drawn like the console `Select`'s label. */
  label?: string
  /** The accessible name when no visible label is drawn. */
  ariaLabel?: string
  value: string
  onChange: (value: string) => void
  options: ComboboxOption[]
  placeholder?: string
  /** Stands in while no option matches. */
  emptyText?: string
  /** Refuses editing and dims the control. */
  disabled?: boolean
  /** Reports every open/close transition, so the parent can drive the suggestion query. */
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const fieldRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const openRef = useRef(false)
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange
  const id = useId()
  const labelId = `${id}-label`
  const listId = `${id}-list`
  const name = label ?? ariaLabel ?? ''

  const listStyle = usePortalList(open, fieldRef)
  const activeIndex = options.length === 0 ? -1 : Math.min(active, options.length - 1)

  const setOpenState = useCallback((next: boolean) => {
    if (openRef.current === next) return
    openRef.current = next
    setOpen(next)
    onOpenChangeRef.current?.(next)
  }, [])

  const openList = () => {
    const index = options.findIndex((option) => option.value === value)
    setActive(Math.max(0, index))
    setOpenState(true)
  }

  const close = (focusField: boolean) => {
    setOpenState(false)
    if (focusField) inputRef.current?.focus()
  }

  const pick = (option: ComboboxOption) => {
    onChange(option.value)
    close(true)
  }

  // a click anywhere outside the field closes the list
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (!fieldRef.current?.contains(target) && !listRef.current?.contains(target)) {
        setOpenState(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, setOpenState])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        openList()
      }
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        if (options.length > 0) setActive((current) => Math.min(options.length - 1, current + 1))
        return
      case 'ArrowUp':
        event.preventDefault()
        setActive((current) => Math.max(0, current - 1))
        return
      case 'Home':
        event.preventDefault()
        setActive(0)
        return
      case 'End':
        event.preventDefault()
        setActive(options.length - 1)
        return
      case 'Enter':
        event.preventDefault()
        if (activeIndex >= 0 && options[activeIndex]) pick(options[activeIndex])
        return
      case 'Escape':
        event.preventDefault()
        close(true)
        return
      case 'Tab':
        close(false)
        return
    }
  }

  return (
    <div ref={fieldRef} className={styles.field}>
      {label === undefined ? null : (
        <span className={styles.label} id={labelId}>
          {label}
        </span>
      )}
      <div className={styles.controlRow}>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={
            open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined
          }
          aria-autocomplete="list"
          aria-labelledby={label === undefined ? undefined : labelId}
          aria-label={label === undefined ? name : undefined}
          onFocus={() => {
            if (!open) openList()
          }}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            onChange(event.currentTarget.value)
            if (!open) openList()
            else setActive(0)
          }}
        />
      </div>
      {open && listStyle
        ? createPortal(
            <ul
              id={listId}
              ref={listRef}
              className={styles.list}
              style={listStyle}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA combobox pattern puts the listbox role on the popup; the field drives the keyboard through aria-activedescendant
              role="listbox"
              aria-label={name}
            >
              {options.length === 0 ? (
                <li className={styles.empty} role="presentation">
                  {emptyText}
                </li>
              ) : (
                options.map((option, index) => (
                  // biome-ignore lint/a11y/useFocusableInteractive: the field owns focus via aria-activedescendant; the options are not tab stops
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the field drives the keyboard; the options are click targets
                  <li
                    key={option.value}
                    id={`${id}-option-${index}`}
                    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA combobox pattern puts the option role on each item
                    role="option"
                    aria-selected={option.value === value}
                    data-active={String(index === activeIndex)}
                    className={index === activeIndex ? styles.optionActive : styles.option}
                    onClick={() => pick(option)}
                    onMouseEnter={() => setActive(index)}
                  >
                    {option.label}
                  </li>
                ))
              )}
            </ul>,
            document.body,
          )
        : null}
    </div>
  )
}
