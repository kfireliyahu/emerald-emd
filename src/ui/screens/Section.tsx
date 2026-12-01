import { Outlet } from 'react-router-dom'

import { ViewTabs } from '@/ui/components/ViewTabs.tsx'

/**
 * A section, which is only its routing (D-130): the sidebar draws the links once,
 * from `src/ui/nav.ts`, so what is left of each section is the outlet. Every
 * bookmarked hash still lands where it did (D-031): `/plan`, `/wealth` and
 * `/settings` redirect to their first child, and `/insights` is a redirect (D-157).
 * The one thing it draws is the tab strip, only where the path it is on has one.
 */
export function Section() {
  return (
    <div className="flex h-full flex-col">
      <ViewTabs />
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  )
}
