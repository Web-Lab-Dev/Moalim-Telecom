/**
 * TC-094 — Rendu des statistiques du tableau de bord boutique.
 *
 * Caractérisation du composant livré au lot 2. Test écrit APRÈS le composant,
 * et il faut le dire : la logique d'agrégation, elle, a bien été écrite en
 * test-d'abord (tc-093). Ce fichier couvre ce que tc-093 ne peut pas voir —
 * le câblage : la période par défaut, le basculement de période, la ventilation
 * affichée et l'état vide.
 *
 * Ce test avait été déclaré impossible à écrire : jsdom n'était pas cassé, il
 * était lent à froid (769 fichiers analysés par l'antivirus, 55,7 s) et
 * dépassait le budget de démarrage de worker de Vitest (60 s, codé en dur).
 *
 * Exécution : npx vitest run --config vitest.config.js tests/unit/tc-094-*.test.jsx
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, within, cleanup, fireEvent } from '@testing-library/react'
import TransactionStats from '../../src/components/dashboard/TransactionStats'

// Dates au format français attendu par parsefrenchDate : 'JJ/MM/AAAA HH:mm'.
const ddmmyyyy = (d) =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`

const AUJOURDHUI = ddmmyyyy(new Date())
const ILYA_DIX_JOURS = ddmmyyyy(new Date(Date.now() - 10 * 24 * 3600 * 1000))

const transaction = (over = {}) => ({
  id: Math.random().toString(36).slice(2),
  date: `${AUJOURDHUI} 10:00`,
  montant: 1000,
  type: 'Dépôt',
  statut: 'Validée',
  reseau: 'Orange',
  client: { nom: 'Ouédraogo', prenom: 'Ali' },
  ...over,
})

beforeEach(() => {
  // La période est mémorisée par poste : on repart neuf à chaque test.
  window.localStorage.clear()
})
afterEach(cleanup)

// « Dépôts » est à la fois un titre de carte et un en-tête de colonne : on cible
// la carte par son titre, jamais par son texte nu.
const carte = (titre) => screen.getByRole('heading', { name: titre }).closest('div')
// Les milliers français sont séparés par une espace insécable, qui n'est pas
// l'espace ordinaire. On compare donc sur les chiffres seuls.
const chiffresDe = (element) => element.textContent.replace(/\s/g, '')

describe('TC-094 — statistiques affichées', () => {
  it('ouvre sur la journée et affiche dépôts et retraits séparément', () => {
    render(
      <TransactionStats
        transactions={[
          transaction({ type: 'Dépôt', montant: 50000 }),
          transaction({ type: 'Dépôt', montant: 25000 }),
          transaction({ type: 'Retrait', montant: 10000 }),
        ]}
      />,
    )

    expect(screen.getByTestId('periode-jour')).toHaveAttribute('aria-pressed', 'true')
    // 75 000 déposés en 2 opérations, 10 000 retirés en 1, 85 000 au total.
    expect(chiffresDe(carte('Dépôts'))).toContain('75000')
    expect(carte('Dépôts')).toHaveTextContent('2 opérations')
    expect(chiffresDe(carte('Retraits'))).toContain('10000')
    expect(carte('Retraits')).toHaveTextContent('1 opération')
    expect(chiffresDe(carte('Volume total'))).toContain('85000')
  })

  it('ventile par réseau, en nombre et en montant', () => {
    render(
      <TransactionStats
        transactions={[
          transaction({ reseau: 'Moov', type: 'Retrait', montant: 20000 }),
          transaction({ reseau: 'Moov', type: 'Retrait', montant: 5000 }),
        ]}
      />,
    )

    const ligneMoov = screen.getByRole('row', { name: /Moov/ })
    const cellules = within(ligneMoov).getAllByRole('cell')
    // Dépôts 0 · montant 0 · Retraits 2 · montant 25 000 · total 25 000
    expect(cellules[2]).toHaveTextContent('2')
    expect(chiffresDe(cellules[3])).toContain('25000')
  })

  it('un réseau sans opération reste visible à zéro', () => {
    render(<TransactionStats transactions={[transaction({ reseau: 'Orange' })]} />)
    const ligneTelecel = screen.getByRole('row', { name: /Telecel/ })
    expect(ligneTelecel).toBeInTheDocument()
    expect(within(ligneTelecel).getAllByRole('cell')[0]).toHaveTextContent('0')
  })

  it('élargir au mois fait entrer une opération plus ancienne', () => {
    render(
      <TransactionStats
        transactions={[
          transaction({ montant: 1000 }),
          transaction({ date: `${ILYA_DIX_JOURS} 10:00`, montant: 777000 }),
        ]}
      />,
    )

    // Sur la journée, l'opération d'il y a dix jours est hors période.
    expect(chiffresDe(carte('Volume total'))).toContain('1000')

    fireEvent.click(screen.getByTestId('periode-mois'))

    expect(screen.getByTestId('periode-mois')).toHaveAttribute('aria-pressed', 'true')
    expect(chiffresDe(carte('Volume total'))).toContain('778000')
  })

  it('la période choisie fait apparaître les deux bornes de date', () => {
    render(<TransactionStats transactions={[transaction()]} />)

    expect(screen.queryByLabelText('Du')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('periode-personnalise'))

    expect(screen.getByLabelText('Du')).toBeInTheDocument()
    expect(screen.getByLabelText('au')).toBeInTheDocument()
  })

  it('sans opération, invite à agir plutôt que de laisser un tableau muet', () => {
    render(<TransactionStats transactions={[]} />)
    expect(screen.getByText(/Aucune opération sur cette période/)).toBeInTheDocument()
  })
})
