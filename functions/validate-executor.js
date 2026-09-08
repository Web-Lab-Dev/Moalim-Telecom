/**
 * Caractérisation des helpers PURS de l'exécuteur SMS (matching, dette, payloads).
 * L'intégration Firestore (executeDecision) n'est pas testée ici (émulateur requis).
 */

import assert from 'node:assert/strict'
import {
  agentFieldForNetwork,
  draftRemaining,
  outstandingDebts,
  buildTransactionPayload,
  buildClientPayload,
  buildSettlementData,
} from './src/sms/executor.js'

// ── §1 agentFieldForNetwork — champ Numéro agent par réseau ──────────────────
{
  assert.equal(agentFieldForNetwork('Orange'), 'orange')
  assert.equal(agentFieldForNetwork('Moov'), 'moov')
}

// ── §2 draftRemaining — reste dû d'un draft ──────────────────────────────────
{
  assert.equal(draftRemaining({ montant: 1000 }), 1000, 'draft neuf : reste = montant')
  assert.equal(draftRemaining({ montant: 1000, paidAmount: 300 }), 700)
  assert.equal(draftRemaining({ remainingAmount: 250 }), 250, 'remainingAmount prioritaire')
  assert.equal(draftRemaining({ originalAmount: 1000, paidAmount: 400, refundedAmount: 100 }), 700)
}

// ── §3 outstandingDebts — Crédits non soldés uniquement, shape normalisée ────
{
  const drafts = [
    { id: 'd1', type: 'Crédit', montant: 1000, reseau: 'Moov' },
    { id: 'd2', type: 'Crédit', montant: 500, paidAmount: 500, reseau: 'Orange' }, // soldé → exclu
    { id: 'd3', type: 'Retrait', montant: 800, reseau: 'Orange' },                 // pas un crédit → exclu
    { id: 'd4', type: 'credit', remainingAmount: 200, reseau: 'Orange' },          // casse/accent tolérés
  ]
  const debts = outstandingDebts(drafts)
  assert.equal(debts.length, 2)
  assert.deepEqual(debts[0], { draftId: 'd1', remainingAmount: 1000, network: 'Moov' })
  assert.deepEqual(debts[1], { draftId: 'd4', remainingAmount: 200, network: 'Orange' })
}

// ── §4 buildTransactionPayload — draft SMS (pending, tagué source) ───────────
{
  const p = buildTransactionPayload({ operationType: 'Retrait', amount: 450000, network: 'Orange', reference: 'PP1', clientId: 'c1' })
  assert.equal(p.type, 'Retrait')
  assert.equal(p.montant, 450000)
  assert.equal(p.clientId, 'c1')
  assert.equal(p.reseau, 'Orange')
  assert.equal(p.statut, 'Non Terminées', 'créée en attente (comme une saisie manuelle)')
  assert.equal(p.source, 'sms-gateway')
  assert.equal(p.smsReference, 'PP1')
}

// ── §5 buildClientPayload — nouveau client depuis le SMS ─────────────────────
{
  const c = buildClientPayload(
    { counterpartyName: 'ANSV CONGO', counterpartyNumber: '56046432', network: 'Orange' },
    { storeId: 's1', storeName: 'Boutique Pilote' },
  )
  assert.equal(c.nom, 'ANSV CONGO')
  assert.equal(c.orange, '56046432', 'numéro rangé dans le champ du réseau')
  assert.equal(c.registeredStoreId, 's1')
  assert.equal(c.registeredStoreName, 'Boutique Pilote')
  assert.equal(c.source, 'sms-gateway')
}

// ── §6 buildSettlementData — payload pour addTransactionPaymentHandler ───────
{
  const s = buildSettlementData({ draftId: 'd1', amount: 100000, paymentMethod: 'Orange Money', reference: 'PP9' })
  assert.equal(s.draftId, 'd1')
  assert.equal(s.amount, 100000)
  assert.equal(s.paymentMethod, 'Orange Money')
  assert.equal(s.idempotencyKey, 'PP9', 'idempotence = référence unique du SMS')
}

console.log('SMS executor (pur) OK — matching, dette, payloads caractérisés.')
