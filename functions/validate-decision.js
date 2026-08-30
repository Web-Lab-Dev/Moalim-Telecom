/**
 * Validation de la logique de décision (pure) de la passerelle SMS.
 * Exécuté par : npm test --prefix functions (après validate-parsers.js).
 * Mode shadow : construit une décision journalisée SANS aucune écriture financière.
 */

import assert from 'node:assert/strict'
import {
  mapDirectionToType,
  resolveGatewayMode,
  isGatewayEnabled,
  buildDecisionRecord,
  DECISION_LOG_COLLECTION,
} from './src/sms/decision.js'
import { buildProcessResult } from './src/sms/processSms.js'
import { decideSmsAction, networkToPaymentMethod } from './src/sms/decideAction.js'

const SMS_DEPOT_BODY = 'Vous avez recu 450,000.00 FCFA du 56046432,ANSV CONGO MOCTAR SCMST. Le solde de votre compte est de 7607000.0 FCFA Trans ID: PP260818.1153.71305158.'

// ── §1 mapDirectionToType (mapping validé : recu=Retrait, transfere=Dépôt) ────
{
  assert.equal(mapDirectionToType('received'), 'Retrait')
  assert.equal(mapDirectionToType('sent'), 'Dépôt')
  assert.equal(mapDirectionToType('autre'), null)
  assert.equal(mapDirectionToType(undefined), null)
}

// ── §2 resolveGatewayMode — défaut sûr = shadow ──────────────────────────────
{
  assert.equal(resolveGatewayMode({ mode: 'live' }), 'live')
  assert.equal(resolveGatewayMode({ mode: 'shadow' }), 'shadow')
  assert.equal(resolveGatewayMode({}), 'shadow', 'config sans mode → shadow')
  assert.equal(resolveGatewayMode(null), 'shadow', 'config absente → shadow')
  assert.equal(resolveGatewayMode({ mode: 'nimportequoi' }), 'shadow', 'valeur inconnue → shadow')
}

// ── §3 isGatewayEnabled — kill switch (défaut activé) ────────────────────────
{
  assert.equal(isGatewayEnabled({ enabled: false }), false)
  assert.equal(isGatewayEnabled({ enabled: true }), true)
  assert.equal(isGatewayEnabled({}), true, 'config sans champ → activé par défaut')
  assert.equal(isGatewayEnabled(null), true)
}

// ── §4 buildDecisionRecord — SMS reconnu (shadow : applied=false) ─────────────
{
  const parse = {
    matched: true, network: 'Orange', direction: 'received',
    amount: 450000, counterpartyNumber: '56046432',
    counterpartyName: 'ANSV CONGO MOCTAR SCMST', newBalance: 7607000,
    reference: 'PP260818.1153.71305158',
  }
  const rec = buildDecisionRecord(
    { smsInboxId: 'hashA', storeId: 's1', gatewayId: 'g1' },
    parse,
    { mode: 'shadow', serverTimestamp: 'TS' },
  )
  assert.equal(rec.status, 'parsed')
  assert.equal(rec.mode, 'shadow')
  assert.equal(rec.applied, false, 'shadow → aucune écriture financière')
  assert.equal(rec.smsInboxId, 'hashA')
  assert.equal(rec.storeId, 's1')
  assert.equal(rec.operationType, 'Retrait', 'received → Retrait')
  assert.equal(rec.amount, 450000)
  assert.equal(rec.reference, 'PP260818.1153.71305158')
  assert.equal(rec.counterpartyNumber, '56046432')
  assert.equal(rec.createdAt, 'TS')
}

// ── §5 buildDecisionRecord — SMS non reconnu → unparsed, jamais d'invention ───
{
  const rec = buildDecisionRecord(
    { smsInboxId: 'hashB', storeId: 's1', gatewayId: 'g1' },
    { matched: false },
    { mode: 'shadow', serverTimestamp: 'TS' },
  )
  assert.equal(rec.status, 'unparsed')
  assert.equal(rec.applied, false)
  assert.equal(rec.smsInboxId, 'hashB')
  assert.equal(rec.operationType, undefined, 'pas de type inventé si non reconnu')
}

// ── §6 buildDecisionRecord — transfere → Dépôt ───────────────────────────────
{
  const parse = {
    matched: true, network: 'Orange', direction: 'sent',
    amount: 400000, counterpartyNumber: '66193064',
    counterpartyName: 'ANSV KANAZOE', newBalance: 7157000,
    reference: 'PP260818.1139.60731223',
  }
  const rec = buildDecisionRecord({ smsInboxId: 'h', storeId: 's1', gatewayId: 'g1' }, parse, { mode: 'shadow', serverTimestamp: 'TS' })
  assert.equal(rec.operationType, 'Dépôt', 'sent → Dépôt')
}

// ── §7 buildProcessResult — activé + shadow + SMS reconnu ────────────────────
{
  const r = buildProcessResult(
    'hashA',
    { storeId: 's1', gatewayId: 'g1', network: 'Orange', rawBody: SMS_DEPOT_BODY },
    { enabled: true, mode: 'shadow' },
    { serverTimestamp: 'TS' },
  )
  assert.equal(r.skip, false)
  assert.equal(r.mode, 'shadow')
  assert.equal(r.record.status, 'parsed')
  assert.equal(r.record.operationType, 'Retrait')
  assert.equal(r.record.smsInboxId, 'hashA')
  assert.equal(r.record.applied, false, 'shadow → aucune écriture financière')
}

// ── §8 buildProcessResult — kill switch (enabled:false) → skip ───────────────
{
  const r = buildProcessResult('h', { storeId: 's1', rawBody: SMS_DEPOT_BODY }, { enabled: false }, { serverTimestamp: 'TS' })
  assert.equal(r.skip, true, 'pipeline désactivé → rien')
}

// ── §9 buildProcessResult — config absente → shadow + SMS non reconnu ────────
{
  const r = buildProcessResult('h', { storeId: 's1', rawBody: 'coucou' }, null, { serverTimestamp: 'TS' })
  assert.equal(r.skip, false)
  assert.equal(r.mode, 'shadow', 'config absente → shadow')
  assert.equal(r.record.status, 'unparsed')
}

assert.equal(typeof DECISION_LOG_COLLECTION, 'string')

// ── §10 networkToPaymentMethod — réseau → méthode de règlement ───────────────
{
  assert.equal(networkToPaymentMethod('Orange'), 'Orange Money')
  assert.equal(networkToPaymentMethod('Moov'), 'Moov Money')
  assert.equal(networkToPaymentMethod('Inconnu'), null)
}

// Fabrique de résultat de parse pour les tests de décision.
const parsed = (over = {}) => ({
  matched: true, network: 'Orange', direction: 'received',
  amount: 450000, counterpartyNumber: '56046432',
  counterpartyName: 'ANSV', newBalance: 7607000, reference: 'PP1', ...over,
})

// ── §11 decideSmsAction — SMS non reconnu → à vérifier ───────────────────────
{
  const d = decideSmsAction({ matched: false }, { client: null, debts: [] })
  assert.equal(d.action, 'flag_review')
  assert.equal(d.reason, 'unparsed')
}

// ── §12 decideSmsAction — reçu, client absent → créer client + transaction ───
{
  const d = decideSmsAction(parsed(), { client: null, debts: [] })
  assert.equal(d.action, 'create_client_and_transaction')
  assert.equal(d.operationType, 'Retrait', 'received → Retrait')
  assert.equal(d.amount, 450000)
  assert.equal(d.counterpartyNumber, '56046432')
  assert.equal(d.network, 'Orange')
}

// ── §13 decideSmsAction — reçu, client sans dette → créer transaction ────────
{
  const d = decideSmsAction(parsed(), { client: { id: 'c1' }, debts: [] })
  assert.equal(d.action, 'create_transaction')
  assert.equal(d.clientId, 'c1')
  assert.equal(d.operationType, 'Retrait')
}

// ── §14 decideSmsAction — reçu, 1 dette, montant == dette → solder ───────────
{
  const d = decideSmsAction(
    parsed({ amount: 100000 }),
    { client: { id: 'c1' }, debts: [{ draftId: 'd1', remainingAmount: 100000, network: 'Moov' }] },
  )
  assert.equal(d.action, 'settle_debt', 'montant == dette → règlement')
  assert.equal(d.clientId, 'c1')
  assert.equal(d.draftId, 'd1')
  assert.equal(d.amount, 100000)
  assert.equal(d.paymentMethod, 'Orange Money', 'méthode = réseau du SMS')
}

// ── §15 decideSmsAction — reçu, 1 dette mais montant != dette → à vérifier ────
{
  const d = decideSmsAction(
    parsed({ amount: 90000 }),
    { client: { id: 'c1' }, debts: [{ draftId: 'd1', remainingAmount: 100000 }] },
  )
  assert.equal(d.action, 'flag_review')
  assert.equal(d.reason, 'ambiguous_debt')
}

// ── §16 decideSmsAction — reçu, plusieurs dettes → à vérifier ─────────────────
{
  const d = decideSmsAction(
    parsed({ amount: 100000 }),
    { client: { id: 'c1' }, debts: [{ draftId: 'd1', remainingAmount: 100000 }, { draftId: 'd2', remainingAmount: 50000 }] },
  )
  assert.equal(d.action, 'flag_review')
  assert.equal(d.reason, 'ambiguous_debt')
}

// ── §17 decideSmsAction — transféré (dépôt) → créer transaction, dette ignorée ─
{
  const d = decideSmsAction(
    parsed({ direction: 'sent' }),
    { client: { id: 'c1' }, debts: [{ draftId: 'd1', remainingAmount: 450000 }] },
  )
  assert.equal(d.action, 'create_transaction', 'sent → jamais de règlement, création directe')
  assert.equal(d.operationType, 'Dépôt')
  assert.equal(d.clientId, 'c1')
}

console.log('SMS decision validation OK — mapping, mode, kill switch, decisionRecord, processResult, decideAction opérationnels.')
