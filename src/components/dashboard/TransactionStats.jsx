import { useTransactionStats } from '../../hooks/useTransactionStats'
import { PERIODS } from '../../utils/transactionStats'
import { NETWORK_CONFIG } from '../../constants/networkConfig'
import { formatCurrency } from '../../utils/formatCurrency'
import DashboardCard from '../ui/DashboardCard'

/**
 * TransactionStats — nombre et montant des opérations, par type et par réseau.
 *
 * Remplace le comptage de clients : un gérant ouvre son tableau de bord pour
 * savoir combien d'argent est passé, pas combien de fiches existent.
 *
 * Période quotidienne par défaut, élargissable à la semaine, au mois, ou à une
 * fenêtre choisie. Le choix est mémorisé par poste.
 */

const TYPE_DEPOT   = 'Dépôt'
const TYPE_RETRAIT = 'Retrait'
const TYPE_CREDIT  = 'Crédit'

const dateDuJour = () => new Date().toISOString().slice(0, 10)

function formatBornes({ from, to }) {
  const jour = (d) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  return from.toDateString() === to.toDateString() ? jour(from) : `${jour(from)} — ${jour(to)}`
}

/** Carte « nombre + montant » d'un type d'opération. */
function TypeCard({ title, colorName, bucket, part }) {
  return (
    <DashboardCard colorName={colorName} height="auto" hover className="min-h-[120px]">
      <h3 className="text-sm font-medium text-gray-600">{title}</h3>
      <p className="mt-2 text-3xl font-bold text-gray-900 tabular-nums">
        {formatCurrency(bucket.amount)}
      </p>
      <p className="mt-1 text-xs text-gray-600 tabular-nums">
        {bucket.count} opération{bucket.count > 1 ? 's' : ''}
        {part !== null && <span className="text-gray-500"> · {part}&nbsp;% du volume</span>}
      </p>
    </DashboardCard>
  )
}

function TransactionStats({ transactions }) {
  const { period, setPeriod, customRange, setCustomRange, range, stats } =
    useTransactionStats(transactions)

  const depot   = stats.byType[TYPE_DEPOT]   ?? { count: 0, amount: 0 }
  const retrait = stats.byType[TYPE_RETRAIT] ?? { count: 0, amount: 0 }
  const credit  = stats.byType[TYPE_CREDIT]
  const totalMontant = stats.total.amount

  const part = (montant) =>
    totalMontant > 0 ? ((montant / totalMontant) * 100).toFixed(0) : null

  return (
    <section className="mb-8" aria-labelledby="stats-titre">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="stats-titre" className="text-lg font-semibold text-gray-800">
            Dépôts et retraits
          </h2>
          <p className="text-xs text-gray-500 tabular-nums">{formatBornes(range)}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Période" className="inline-flex rounded-lg bg-gray-100 p-1">
            {PERIODS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400 ${
                  period === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}
                data-testid={`periode-${value}`}
              >
                {label}
              </button>
            ))}
          </div>

          {period === 'personnalise' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-medium text-gray-600" htmlFor="stats-du">Du</label>
              <input
                id="stats-du"
                type="date"
                max={dateDuJour()}
                value={customRange.from}
                onChange={(e) => setCustomRange(r => ({ ...r, from: e.target.value }))}
                className="rounded-lg border border-gray-200 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400"
              />
              <label className="text-xs font-medium text-gray-600" htmlFor="stats-au">au</label>
              <input
                id="stats-au"
                type="date"
                max={dateDuJour()}
                value={customRange.to}
                onChange={(e) => setCustomRange(r => ({ ...r, to: e.target.value }))}
                className="rounded-lg border border-gray-200 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-green-400"
              />
            </div>
          )}
        </div>
      </div>

      {/* Dépôts, retraits, et le volume total pour les situer */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <TypeCard title="Dépôts" colorName="green" bucket={depot} part={part(depot.amount)} />
        <TypeCard title="Retraits" colorName="blue" bucket={retrait} part={part(retrait.amount)} />
        <TypeCard title="Volume total" colorName="gray" bucket={stats.total} part={null} />
      </div>

      {/* Le crédit existe dans le profil : sans lui, les totaux ne se recollent pas. */}
      {credit && credit.count > 0 && (
        <p className="mt-2 text-xs text-gray-500 tabular-nums">
          Dont {credit.count} crédit{credit.count > 1 ? 's' : ''} pour {formatCurrency(credit.amount)},
          réglés séparément.
        </p>
      )}

      {/* Ventilation par réseau */}
      <div className="mt-6 overflow-x-auto rounded-xl border border-gray-100 bg-white shadow-sm">
        <table className="w-full text-sm">
          <caption className="sr-only">
            Nombre et montant des dépôts et des retraits par réseau, sur la période choisie
          </caption>
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-600">
              <th scope="col" className="px-4 py-2.5">Réseau</th>
              <th scope="col" className="px-4 py-2.5 text-right">Dépôts</th>
              <th scope="col" className="px-4 py-2.5 text-right">Montant déposé</th>
              <th scope="col" className="px-4 py-2.5 text-right">Retraits</th>
              <th scope="col" className="px-4 py-2.5 text-right">Montant retiré</th>
              <th scope="col" className="px-4 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {stats.byNetwork.map(({ network, total, byType }) => {
              const d = byType[TYPE_DEPOT]   ?? { count: 0, amount: 0 }
              const r = byType[TYPE_RETRAIT] ?? { count: 0, amount: 0 }
              const vide = total.count === 0
              return (
                <tr key={network} className="border-b border-gray-100 last:border-0">
                  <th scope="row" className="px-4 py-2.5 text-left font-medium text-gray-900">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: NETWORK_CONFIG[network]?.color }}
                        aria-hidden="true"
                      />
                      {NETWORK_CONFIG[network]?.name ?? network}
                    </span>
                  </th>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${vide ? 'text-gray-400' : 'text-gray-700'}`}>{d.count}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${vide ? 'text-gray-400' : 'text-gray-700'}`}>{formatCurrency(d.amount)}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${vide ? 'text-gray-400' : 'text-gray-700'}`}>{r.count}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${vide ? 'text-gray-400' : 'text-gray-700'}`}>{formatCurrency(r.amount)}</td>
                  <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${vide ? 'text-gray-400' : 'text-gray-900'}`}>{formatCurrency(total.amount)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {stats.total.count === 0 && (
        <p className="mt-3 text-sm text-gray-500">
          Aucune opération sur cette période. Élargissez la période, ou saisissez une transaction.
        </p>
      )}
    </section>
  )
}

export default TransactionStats
