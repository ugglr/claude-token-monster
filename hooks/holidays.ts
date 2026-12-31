import type { Outfit } from './paint'

// The special days it dresses up for, the same for everyone, by the person's own local date.

// Lunar New Year's Day, from the Hong Kong Observatory's calendar tables. Written out
// because Intl's Chinese calendar gives another day on some machines (2027, 2030).
const LUNAR_NEW_YEAR = [
  '2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03', '2031-01-23', '2032-02-11', '2033-01-31',
  '2034-02-19', '2035-02-08', '2036-01-28', '2037-02-15', '2038-02-04', '2039-01-24', '2040-02-12',
]

// The same days every year, as [month, day].
const YEARLY: Record<Exclude<Outfit, 'lunarNewYear'>, [number, number][]> = {
  newYear: [[12, 31], [1, 1]],
  halloween: [[10, 31]],
  christmas: [[12, 24], [12, 25], [12, 26]],
}

const DAY = 86_400_000

// What it wears on the local day of `when`, or null on an ordinary one.
export const outfitOn = (when: Date): Outfit | null => {
  const [year, month, day] = [when.getFullYear(), when.getMonth() + 1, when.getDate()]
  // Whole days apart, counted in UTC so a clock change cannot shift them.
  const today = Date.UTC(year, month - 1, day)

  // From the eve to the third day.
  if (LUNAR_NEW_YEAR.some(first => today >= Date.parse(first) - DAY && today <= Date.parse(first) + 2 * DAY)) return 'lunarNewYear'

  for (const [outfit, days] of Object.entries(YEARLY)) {
    if (days.some(([m, d]) => m === month && d === day)) return outfit as Outfit
  }

  return null
}
