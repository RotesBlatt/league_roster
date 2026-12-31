import type { Role } from '@lol/shared'
import { ROLES } from '@lol/shared'
import { Group, Select } from '@mantine/core'
import { ROLE_LABELS } from '../../lib/labels.ts'
import { roleIcon } from '../../lib/ui/role-icons.ts'
import { AssetIcon } from './AssetIcon.tsx'

const roleOptions = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))
const emptyOption = { value: 'none', label: '–' }

/**
 * The role picker: Mantine's accessible `Select` with each position's League glyph beside the
 * label. `renderOption` is Mantine's seam for custom option rows — the `data` items only carry a
 * string label — so the dropdown keeps its keyboard navigation and the glyph stays decorative.
 *
 * `compact` is the table-cell form: no visible label or description, an empty `–` option for a
 * player without a position, and the name carried by `ariaLabel`.
 */
export function RoleSelect({
  value,
  onChange,
  ariaLabel,
  compact = false,
  disabled = false,
}: {
  value: Role | null
  onChange: (role: Role | null) => void
  /** The accessible name when no visible label is drawn. */
  ariaLabel?: string
  compact?: boolean
  disabled?: boolean
}) {
  const selected = value ? roleIcon(value) : undefined
  const iconSize = compact ? 16 : 18

  return (
    <Select
      label={compact ? undefined : 'Role'}
      description={compact ? undefined : 'The position you want to play, not a permission'}
      aria-label={compact ? ariaLabel : undefined}
      size={compact ? 'xs' : undefined}
      data={compact ? [emptyOption, ...roleOptions] : roleOptions}
      value={compact ? (value ?? 'none') : value}
      onChange={(next) => onChange(next === 'none' ? null : (next as Role | null))}
      allowDeselect={false}
      disabled={disabled}
      leftSection={selected ? <AssetIcon src={selected.src} size={iconSize} /> : undefined}
      leftSectionPointerEvents="none"
      renderOption={({ option }) => {
        const art = roleIcon(option.value)
        return (
          <Group gap={8} wrap="nowrap">
            {art ? <AssetIcon src={art.src} size={iconSize} /> : null}
            <span>{option.label}</span>
          </Group>
        )
      }}
    />
  )
}
