/**
 * Caractérisation de applyInitialTransactionImpact (clone serveur).
 * Exécuté par npm test. Valeurs attendues dérivées du comportement documenté
 * de src/utils/financialImpact.js (parité verrouillée par TC-081 côté front).
 *
 * Impact (pending = 'Non Terminées') :
 *   Dépôt/Crédit → stock -= montant ; Retrait → stock += montant.
 * Impact (validé = 'Validée') :
 *   Dépôt → stock -= m, liquidité += m ; Retrait → liquidité -= m, stock += m ;
 *   Crédit → interdit.
 */

import assert from 'node:assert/strict'
import { applyInitialTransactionImpact } from './src/settlements/financialUtils.js'

const base = () => ({ Orange: { stock: 1000, liquidite: 500 } })

// ── Pending Dépôt → stock -= montant ─────────────────────────────────────────
{
  const r = applyInitialTransactionImpact(base(), { type: 'Dépôt', statut: 'Non Terminées', montant: 300, reseau: 'Orange' })
  assert.equal(r.Orange.stock, 700)
  assert.equal(r.Orange.liquidite, 500)
}

// ── Pending Crédit → stock -= montant ────────────────────────────────────────
{
  const r = applyInitialTransactionImpact(base(), { type: 'Crédit', statut: 'Non Terminées', montant: 200, reseau: 'Orange' })
  assert.equal(r.Orange.stock, 800)
}

// ── Pending Retrait → stock += montant ───────────────────────────────────────
{
  const r = applyInitialTransactionImpact(base(), { type: 'Retrait', statut: 'Non Terminées', montant: 400, reseau: 'Orange' })
  assert.equal(r.Orange.stock, 1400)
}

// ── Validé Dépôt → stock -= m, liquidité += m ────────────────────────────────
{
  const r = applyInitialTransactionImpact(base(), { type: 'Dépôt', statut: 'Validée', montant: 100, reseau: 'Orange' })
  assert.equal(r.Orange.stock, 900)
  assert.equal(r.Orange.liquidite, 600)
}

// ── Validé Retrait → liquidité -= m, stock += m ──────────────────────────────
{
  const r = applyInitialTransactionImpact(base(), { type: 'Retrait', statut: 'Validée', montant: 100, reseau: 'Orange' })
  assert.equal(r.Orange.stock, 1100)
  assert.equal(r.Orange.liquidite, 400)
}

// ── Validé Crédit → interdit ─────────────────────────────────────────────────
{
  assert.throws(() => applyInitialTransactionImpact(base(), { type: 'Crédit', statut: 'Validée', montant: 100, reseau: 'Orange' }), /credit/i)
}

// ── Montant invalide → erreur ────────────────────────────────────────────────
{
  assert.throws(() => applyInitialTransactionImpact(base(), { type: 'Dépôt', statut: 'Non Terminées', montant: 0, reseau: 'Orange' }))
  assert.throws(() => applyInitialTransactionImpact(base(), { type: 'Dépôt', statut: 'Non Terminées', montant: 1.5, reseau: 'Orange' }))
}

console.log('Financial initial impact OK — parité pending/validé caractérisée.')
