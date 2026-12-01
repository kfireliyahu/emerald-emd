/**
 * Management-fee benchmarks per fund type — the regulatory ceiling and the usual negotiated rate.
 * Shipped data, overridable in the document (D-066): `feeBenchmark` is given its references, so
 * `@/domain/funds.ts` never imports this. Stale the day the regulator moves, so each row has
 * `asOf` and `source`, shown on screen. A reference point only: the app ranks and recommends no fund.
 */

import { localDate } from '@/core/time.ts'
import type { FeeReference } from '@/domain/model/funds.ts'

/**
 * Basis points throughout: 105 is 1.05%, 600 is 6%.
 *
 * The two caps per row are the two fees an Israeli fund may charge — one annual
 * slice of the accumulated balance, one slice of each deposit — and a fund
 * charging the ceiling on both is charging very much more than one charging the
 * ceiling on either.
 */
export const DEFAULT_FEE_REFERENCES: readonly FeeReference[] = [
  {
    fundType: 'PENSION',
    capOnAccumulationBasisPoints: 50,
    capOnDepositBasisPoints: 600,
    typicalOnAccumulationBasisPoints: 20,
    typicalOnDepositBasisPoints: 150,
    asOf: localDate(2026, 1, 1),
    source: 'רשות שוק ההון — ceiling; typical is what the default-fund tenders advertise',
  },
  {
    fundType: 'STUDY_FUND',
    capOnAccumulationBasisPoints: 105,
    capOnDepositBasisPoints: 400,
    typicalOnAccumulationBasisPoints: 60,
    typicalOnDepositBasisPoints: 0,
    asOf: localDate(2026, 1, 1),
    source: 'רשות שוק ההון — ceiling; a deposit fee on a study fund is uncommon',
  },
  {
    fundType: 'PROVIDENT',
    capOnAccumulationBasisPoints: 105,
    capOnDepositBasisPoints: 400,
    typicalOnAccumulationBasisPoints: 60,
    typicalOnDepositBasisPoints: 0,
    asOf: localDate(2026, 1, 1),
    source: 'רשות שוק ההון — ceiling',
  },
  {
    fundType: 'MANAGERS_INSURANCE',
    capOnAccumulationBasisPoints: 105,
    capOnDepositBasisPoints: 400,
    typicalOnAccumulationBasisPoints: 80,
    typicalOnDepositBasisPoints: 200,
    asOf: localDate(2026, 1, 1),
    source: 'רשות שוק ההון — ceiling for policies sold from 2013',
  },
  {
    fundType: 'PROVIDENT_FOR_INVESTMENT',
    capOnAccumulationBasisPoints: 105,
    capOnDepositBasisPoints: 400,
    typicalOnAccumulationBasisPoints: 70,
    typicalOnDepositBasisPoints: 0,
    asOf: localDate(2026, 1, 1),
    source: 'רשות שוק ההון — ceiling',
  },
]
