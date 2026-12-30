// Banks can repeat the purchase date on every installment, including refunds.
// Only the calendar placement changes. The statement date still identifies moves.
export function statementCalendarDate(event) {
  const { date, statement_period: period } = event;
  if (
    event.source !== "statement" ||
    (event.kind !== "expense" && event.kind !== "refund") ||
    !event.installment ||
    !/^20\d{2}-(0[1-9]|1[0-2])$/.test(period) ||
    !/^20\d{2}-\d{2}-\d{2}$/.test(date) ||
    date.slice(0, 7) >= period
  )
    return date;

  const ratio = /^\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*$/.exec(event.installment);
  if (!ratio || +ratio[2] < 2 || +ratio[1] < 1 || +ratio[1] > +ratio[2])
    return date;

  const end = new Date(`${period}-01T12:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const day = Math.min(Number(date.slice(8)), end.getUTCDate());
  return `${period}-${String(day).padStart(2, "0")}`;
}
