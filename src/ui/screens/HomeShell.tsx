import { Outlet } from 'react-router-dom'

import { ViewTabs } from '@/ui/components/ViewTabs.tsx'

/**
 * Home, and the period you are looking at it over (D-157): the year and trends
 * are the month's question over a longer window, a property of a view and not a
 * place, so one `monthlyReport` draws the headline (D-071). The strip is
 * `ViewTabs`, drawn from `nav.ts`, so the palette and the sidebar cannot disagree
 * with it.
 */
export function HomeShell() {
  return (
    <div className="flex h-full flex-col">
      <ViewTabs />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  )
}
