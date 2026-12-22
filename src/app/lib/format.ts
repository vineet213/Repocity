const count = new Intl.NumberFormat('en');
const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' });
const month = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const clock = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });

export const formatCount = (value: number): string => count.format(value);

export const plural = (value: number, one: string, many = `${one}s`): string =>
  `${formatCount(value)} ${value === 1 ? one : many}`;

export function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'an unknown date' : day.format(date);
}

/** For a YYYY-MM-DD day. */
export const formatMonth = (isoDay: string): string => month.format(new Date(isoDay));

export const formatClock = (date: Date): string => clock.format(date);

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export const dirName = (path: string): string => {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
};
