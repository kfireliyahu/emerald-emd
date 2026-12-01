import { type Dispatch, type SetStateAction } from 'react'
import type { Database } from 'sql.js'
import { toISODate } from '@/core/time.ts'
import { errorText } from '@/core/errorText.ts'
import { adoptFormat } from '@/data/repositories/formatRepository.ts'
import { applyRuleSet, type RuleSetPlan } from '@/data/repositories/formatRuleRepository.ts'
import { setDocumentCurrency } from '@/data/repositories/unitRepository.ts'
import { write } from '@/domain/format/artefact.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { Format } from '@/domain/format/format.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { SidePanel } from '@/ui/components/SidePanel.tsx'
import { ApplyRulesPlan } from '@/ui/formats/ApplyRulesPlan.tsx'
import { ChartForm, ViewForm, type ChartMaking, type ViewMaking } from '@/ui/formats/MakeBlock.tsx'
import { ShapePanel } from '@/ui/formats/ShapePanel.tsx'
import { type Shaped, type SheetData, type Shaping } from '@/ui/formats/sheetData.ts'
import { today } from '@/ui/today.ts'

/**
 * **Beside the rows, never under them** (M64 U13, D-625, after D-617): the
 * shape being changed — a column, the claims, the order — the view or chart
 * being made from the +, and what applying a rule set would change. One panel,
 * replaced rather than stacked; the sheet stays where it was, and the column
 * being shaped stays in sight beside it. Moved out of screens/FormatRows.tsx
 * (M67 U18).
 */
export function FormatRowsPanel({
  db,
  declaration,
  data,
  mutate,
  shaping,
  shaped,
  onShaping,
  onShapeSaved,
  making,
  onMaking,
  applying,
  onApplying,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly data: SheetData
  readonly mutate: (work: (database: Database) => void) => void
  readonly shaping: Shaping | undefined
  readonly shaped: Shaped | undefined
  readonly onShaping: Dispatch<SetStateAction<Shaping | undefined>>
  /** Saving a shape lets go of what named its old columns: the order, the foot. */
  readonly onShapeSaved: () => void
  readonly making: ViewMaking | ChartMaking | undefined
  readonly onMaking: Dispatch<SetStateAction<ViewMaking | ChartMaking | undefined>>
  readonly applying: RuleSetPlan | undefined
  readonly onApplying: (plan: RuleSetPlan | undefined) => void
}) {
  const t = useT()

  /** A view or a chart made from the +: its own write, and no block (M55 U3). */
  const placeMade = (work: (database: Database) => void): string | undefined => {
    try {
      mutate(work)
    } catch (error) {
      return errorText(error)
    }
    onMaking(undefined)
    return undefined
  }

  if (shaping !== undefined && shaped !== undefined) {
    return (
      <SidePanel
        title={<Phrase text={t('formats.table.shapePanel')} parts={{ title: <Bidi>{declaration.title}</Bidi> }} />}
        onClose={() => onShaping(undefined)}
      >
          <ShapePanel
            docked
          draft={shaping.draft}
          focus={shaping.focus}
          origin={shaping.origin}
          others={data.declarations.filter((each) => each.name !== declaration.name)}
          units={data.units}
          currency={{
            code: data.currency,
            onChange: (code) => mutate((database) => void setDocumentCurrency(database, code)),
          }}
          entries={data.entries}
          problems={shaped.problems}
          plan={shaped.plan}
          changed={shaped.changed}
          followed={shaped.followed}
          order={shaped.order}
          onShape={(next) => onShaping((was) => (was === undefined ? was : { ...was, ...next }))}
          onCancel={() => onShaping(undefined)}
          // The one export a screen has had since the walk carried it (D-219).
          onCopy={() => {
            void navigator.clipboard?.writeText(write(Format.of(shaped.next)))
          }}
          onSave={() => {
            const { next, renames } = shaped
            onShaping(undefined)
            // A column the order or a foot draft names may be gone or renamed.
            onShapeSaved()
            mutate((database) => {
              adoptFormat(database, next, Date.now(), renames)
            })
          }}
        />
      </SidePanel>
    )
  }
  if (making !== undefined) {
    return (
      <SidePanel
        title={t(making.what === 'view' ? 'formats.table.viewPanel' : 'formats.table.chartPanel')}
        onClose={() => onMaking(undefined)}
      >
        {making.what === 'view' ? (
          <ViewForm
            db={db}
            formats={[declaration]}
            declarations={data.declarations}
            blocks={[]}
            document={false}
            dashboard={declaration.name}
            day={toISODate(today())}
            making={making}
            onMaking={onMaking}
            onPlace={placeMade}
            place={false}
          />
        ) : (
          <ChartForm
            db={db}
            formats={[declaration]}
            declarations={data.declarations}
            blocks={[]}
            document={false}
            dashboard={declaration.name}
            making={making}
            onMaking={onMaking}
            onPlace={placeMade}
            place={false}
          />
        )}
      </SidePanel>
    )
  }
  if (applying !== undefined) {
    return (
      <SidePanel
        title={t('formats.table.applyPanel', { name: applying.set.name })}
        onClose={() => onApplying(undefined)}
      >
        <ApplyRulesPlan
          plan={applying}
          onCancel={() => onApplying(undefined)}
          onApply={() => {
            const { set, target } = applying
            onApplying(undefined)
            mutate((database) => {
              applyRuleSet(database, declaration, set, target)
            })
          }}
        />
      </SidePanel>
    )
  }
  return null
}
