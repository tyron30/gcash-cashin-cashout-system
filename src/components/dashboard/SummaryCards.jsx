import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Coins,
  Info,
  Receipt,
} from 'lucide-react'
import { formatSignedPeso, formatPeso } from '../../utils/currency'
import { WORDS } from '../../utils/words'
import StatCard from './StatCard'

const countLabel = (count) =>
  `${count} ${count === 1 ? 'transaction' : 'transactions'}`

export default function SummaryCards({ totals, isToday, hideFees = false }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <StatCard
          label={WORDS.totalCashIn}
          value={formatPeso(totals.cashInTotal)}
          helper={countLabel(totals.cashInCount)}
          icon={ArrowDownLeft}
          tone="green"
        />
        <StatCard
          label={WORDS.totalCashOut}
          value={formatPeso(totals.cashOutTotal)}
          helper={countLabel(totals.cashOutCount)}
          icon={ArrowUpRight}
          tone="blue"
        />
      </div>

      <div
        className={`grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 ${hideFees ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}
      >
        <StatCard
          label={WORDS.totalHandled}
          value={formatPeso(totals.volume)}
          helper={WORDS.totalHandledHelp}
          icon={Banknote}
        />
        <StatCard
          label={WORDS.cashDifference}
          value={formatSignedPeso(totals.netMovement)}
          helper={WORDS.cashDifferenceHelp}
          icon={ArrowLeftRight}
          tone="amber"
        />
        {!hideFees && (
          <StatCard
            label={WORDS.feesEarned}
            value={formatPeso(totals.feeTotal)}
            helper={WORDS.feesEarnedHelp}
            icon={Coins}
            tone="green"
          />
        )}
        <StatCard
          label={isToday ? WORDS.transactionsToday : WORDS.transactions}
          value={totals.validCount}
          helper={
            totals.voidedCount > 0
              ? `${totals.voidedCount} cancelled (not counted)`
              : 'None cancelled'
          }
          icon={Receipt}
        />
      </div>

      <div className="flex items-start gap-2 rounded-xl bg-slate-100 px-3 py-2.5 text-sm text-slate-700">
        <Info className="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden="true" />
        <p>
          <span className="font-semibold">{WORDS.totalHandled}</span> is all the money that went through GCash. It is{' '}
          <span className="font-semibold">not</span> your income.{' '}
          <span className="font-semibold">{WORDS.feesEarned}</span> is your income from fees, before your costs.{' '}
          <span className="font-semibold">{WORDS.cashDifference}</span> is not the cash in your drawer. Count your
          drawer at the end of the day.
        </p>
      </div>
    </div>
  )
}
