// SPDX-License-Identifier: Apache-2.0
import { Input, Label } from '@permitzip/bim-ui'
const rounded = (value: number) => String(Number(value.toFixed(6)))

/** A focus/blur round trip must not round a surveyed coordinate or a tangent bearing. */
export function Measure({ title, value, commit, reject, compact, disabled }: {
  title: string, value: number, compact?: boolean, disabled?: boolean, commit: (next: number) => void, reject: (reason: string) => void
}) {
  const display = rounded(value)
  const input = <Input key={value} className={compact ? 'h-8 min-w-0 px-1.5 text-xs tabular-nums' : 'h-8 px-2 text-xs tabular-nums'}
      aria-label={title} title={title} disabled={disabled} inputMode="decimal" defaultValue={display}
      onFocus={e => {
        e.currentTarget.value = String(value)
        e.currentTarget.select()
      }}
      onKeyDown={e => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') e.currentTarget.value = String(value)
        e.currentTarget.blur()
      }}
      onBlur={e => {
        const text = e.currentTarget.value.trim()
        e.currentTarget.value = display
        if (!text || !Number.isFinite(Number(text))) reject('Enter a number for ' + title + '.')
        else if (Number(text) !== value) commit(Number(text))
      }} />
  return compact ? input : <Label className="flex min-w-0 flex-col gap-1 text-xs font-normal text-(--mutiny-muted)">{title}{input}</Label>
}
