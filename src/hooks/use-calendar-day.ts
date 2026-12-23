import { useEffect, useState } from 'react'

export function calendarDay(timeZone?: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone,
  }).formatToParts(now)
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-')
}

export function useCalendarDay(timeZone?: string) {
  const [day, setDay] = useState(() => calendarDay(timeZone))
  useEffect(() => {
    const refresh = () => setDay(calendarDay(timeZone))
    const interval = window.setInterval(refresh, 15_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', refresh)
    }
  }, [timeZone])
  return day
}
