import type { Outfit, Season } from './paint'

// What the date brings, by the person's own local day and the same for everyone: the
// clothes of a special day, and the season.
//
// `on` is the holiday's date, MM-DD every year or YYYY-MM-DD where it moves, and `days`
// the first and last day it dresses up, counted from it. Moving dates are written out, to
// 2040, as Intl's calendars give other days on some machines. Where two meet the shorter
// one wins, so they stand shortest first: the longer has days left over.
const HOLIDAYS: { outfit: Outfit; days: [number, number]; on: string[] }[] = [
  { outfit: 'halloween', days: [0, 0], on: ['10-31'] },
  // Hong Kong Observatory.
  {
    outfit: 'midAutumn',
    days: [0, 0],
    on: [
      '2027-09-15', '2028-10-03', '2029-09-22', '2030-09-12', '2031-10-01', '2032-09-19', '2033-09-08',
      '2034-09-27', '2035-09-16', '2036-10-04', '2037-09-24', '2038-09-13', '2039-10-02', '2040-09-20',
    ],
  },
  { outfit: 'newYear', days: [-1, 0], on: ['01-01'] },
  // The spring equinox, the 20th or the 21st.
  { outfit: 'nowruz', days: [0, 1], on: ['03-20'] },
  // Midsummer Eve, the Friday from 19 to 25 June.
  {
    outfit: 'midsummer',
    days: [0, 1],
    on: [
      '2027-06-25', '2028-06-23', '2029-06-22', '2030-06-21', '2031-06-20', '2032-06-25', '2033-06-24',
      '2034-06-23', '2035-06-22', '2036-06-20', '2037-06-19', '2038-06-25', '2039-06-24', '2040-06-22',
    ],
  },
  // Lakshmi Puja in India: the dusk of the dark moon. The south keeps the day before.
  {
    outfit: 'diwali',
    days: [-1, 0],
    on: [
      '2027-10-29', '2028-10-17', '2029-11-05', '2030-10-26', '2031-11-14', '2032-11-02', '2033-10-22',
      '2034-11-10', '2035-10-30', '2036-10-18', '2037-11-07', '2038-10-27', '2039-11-15', '2040-11-04',
    ],
  },
  { outfit: 'christmas', days: [-1, 1], on: ['12-25'] },
  // Eid al-Fitr and Eid al-Adha in the Umm al-Qura calendar. Three days also cover the
  // countries that begin a day later.
  {
    outfit: 'eid',
    days: [0, 2],
    on: [
      '2027-03-09', '2028-02-26', '2029-02-14', '2030-02-04', '2031-01-24', '2032-01-14', '2033-01-03', '2033-12-23',
      '2034-12-12', '2035-12-01', '2036-11-19', '2037-11-09', '2038-10-29', '2039-10-19', '2040-10-07',
      '2027-05-16', '2028-05-05', '2029-04-24', '2030-04-13', '2031-04-02', '2032-03-22', '2033-03-12', '2034-03-01',
      '2035-02-19', '2036-02-08', '2037-01-27', '2038-01-16', '2039-01-05', '2039-12-26', '2040-12-15',
    ],
  },
  // Hong Kong Observatory. From the eve to the third day.
  {
    outfit: 'lunarNewYear',
    days: [-1, 2],
    on: [
      '2027-02-06', '2028-01-26', '2029-02-13', '2030-02-03', '2031-01-23', '2032-02-11', '2033-01-31',
      '2034-02-19', '2035-02-08', '2036-01-28', '2037-02-15', '2038-02-04', '2039-01-24', '2040-02-12',
    ],
  },
  // Hebcal. From the evening of the first candle to the evening of the eighth.
  {
    outfit: 'hanukkah',
    days: [0, 7],
    on: [
      '2027-12-24', '2028-12-12', '2029-12-01', '2030-12-20', '2031-12-09', '2032-11-27', '2033-12-16',
      '2034-12-06', '2035-12-25', '2036-12-13', '2037-12-02', '2038-12-21', '2039-12-11', '2040-11-29',
    ],
  },
]

const DAY = 86_400_000

// What it wears on the local day of `when`, or null on an ordinary one.
export const outfitOn = (when: Date): Outfit | null => {
  const year = when.getFullYear()
  // Whole days, counted in UTC so a clock change cannot shift them.
  const today = Date.UTC(year, when.getMonth(), when.getDate())
  const isOn = (date: string, [first, last]: [number, number]) => {
    const away = (today - Date.parse(date)) / DAY

    return away >= first && away <= last
  }
  // Next year's too: New Year begins on the last day of this one.
  const dates = (on: string) => (on.length === 5 ? [`${year}-${on}`, `${year + 1}-${on}`] : [on])

  return HOLIDAYS.find(({ days, on }) => on.flatMap(dates).some(date => isOn(date, days)))?.outfit ?? null
}

const SEASONS: Season[] = ['winter', 'spring', 'summer', 'autumn']

// Three months each: winter is December to February.
export const seasonOn = (when: Date): Season => SEASONS[Math.floor(((when.getMonth() + 1) % 12) / 3)]!
