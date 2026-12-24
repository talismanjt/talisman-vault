import { lazy } from 'react'

export const HumanDashboard = lazy(() => import('./human-dashboard').then(module => ({ default: module.HumanDashboard })))
export const MachineDashboard = lazy(() => import('./machine-dashboard').then(module => ({ default: module.MachineDashboard })))
export { SimpleToday } from './simple-today'
