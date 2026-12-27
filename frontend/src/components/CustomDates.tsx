export interface Dates { start: string; end: string }

export function CustomDates({ dates, onChange, min, max, invalid }: {
  dates: Dates; onChange: (next: Dates) => void; min?: string; max: string; invalid?: boolean
}) {
  return <>
    <label>Start date<input type="date" min={min} max={max} aria-invalid={invalid} value={dates.start}
      onChange={e => onChange({ ...dates, start: e.target.value })} /></label>
    <label>End date<input type="date" min={min} max={max} aria-invalid={invalid} value={dates.end}
      onChange={e => onChange({ ...dates, end: e.target.value })} /></label>
  </>
}
