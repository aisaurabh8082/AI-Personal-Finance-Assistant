const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit',
});

export function currentMonth(now = new Date()) {
  const parts = formatter.formatToParts(now);
  return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value;
}

export function currentDate(now = new Date()) {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
}

// Always shift from day one in UTC, including across leap days and year boundaries.
export function monthStart(month: string, offset = 0) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date;
}

export function monthWindow(month: string) {
  const months = Array.from({ length: 6 }, (_, i) => monthStart(month, i - 5).toISOString().slice(0, 7));
  return {
    months,
    start: monthStart(month),
    end: monthStart(month, 1),
    // PostgreSQL dates have no year zero.
    historyStart: monthStart(months[0]! < '0001-01' ? '0001-01' : months[0]!),
  };
}
