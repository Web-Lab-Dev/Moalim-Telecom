/**
 * Validation des parsers de SMS par réseau (extraction déterministe, sans IA).
 * Exécuté par : npm test --prefix functions (après validate-sms.js).
 * Fixtures = vrais SMS Orange Money BF fournis (dépôt reçu / retrait transféré).
 */

import assert from 'node:assert/strict'
import { parseOrange } from './src/sms/parsers/orange.js'
import { parseSms } from './src/sms/parsers/index.js'

// Fixtures réels (Orange Money BF)
const SMS_DEPOT = 'Vous avez recu 450,000.00 FCFA du 56046432,ANSV CONGO MOCTAR SCMST. Le solde de votre compte est de 7607000.0 FCFA Trans ID: PP260818.1153.71305158. Telechargez la nouvelle application Maxit ici http://onelink'
const SMS_RETRAIT = 'Cher client, vous avez transfere 400,000.00 FCFA au numero 66193064, ANSV KANAZOE OUSSENI ETS HOUBTAPHADINE ET FRERES. Votre solde est de 7157000.0 FCFA. ID Trans: PP260818.1139.60731223. Pour toute reclamation contactez par appel le 127 ou whatsapp 07000121. Orange Money BF'

// ── §1 Dépôt (réception) ─────────────────────────────────────────────────────
{
  const r = parseOrange(SMS_DEPOT)
  assert.equal(r.matched, true, 'dépôt reconnu')
  assert.equal(r.network, 'Orange')
  assert.equal(r.direction, 'received')
  assert.equal(r.amount, 450000, 'montant entier FCFA (décimales ignorées)')
  assert.equal(r.counterpartyNumber, '56046432')
  assert.equal(r.counterpartyName, 'ANSV CONGO MOCTAR SCMST')
  assert.equal(r.newBalance, 7607000)
  assert.equal(r.reference, 'PP260818.1153.71305158')
}

// ── §2 Retrait (transfert) ───────────────────────────────────────────────────
{
  const r = parseOrange(SMS_RETRAIT)
  assert.equal(r.matched, true, 'retrait reconnu')
  assert.equal(r.network, 'Orange')
  assert.equal(r.direction, 'sent')
  assert.equal(r.amount, 400000)
  assert.equal(r.counterpartyNumber, '66193064')
  assert.equal(r.counterpartyName, 'ANSV KANAZOE OUSSENI ETS HOUBTAPHADINE ET FRERES')
  assert.equal(r.newBalance, 7157000)
  assert.equal(r.reference, 'PP260818.1139.60731223')
}

// ── §3 Non-reconnaissance : un SMS hors format → matched:false (jamais d'invention) ─
{
  assert.equal(parseOrange('Bonjour, ceci est un message quelconque.').matched, false)
  assert.equal(parseOrange('').matched, false)
  assert.equal(parseOrange('Vous avez recu de l argent').matched, false, 'partiel sans montant/réf → refus')
}

// ── §4 Robustesse : la référence ne doit jamais capturer le point final de phrase ─
{
  assert.equal(parseOrange(SMS_DEPOT).reference.endsWith('.'), false)
  assert.equal(parseOrange(SMS_RETRAIT).reference.endsWith('.'), false)
}

// ── §5 Registre parseSms — dispatch multi-réseaux ────────────────────────────
{
  // Sans réseau précisé : essaie tous les parsers connus.
  const d = parseSms(SMS_DEPOT)
  assert.equal(d.matched, true)
  assert.equal(d.network, 'Orange')
  assert.equal(d.reference, 'PP260818.1153.71305158')

  // Réseau précisé.
  assert.equal(parseSms(SMS_RETRAIT, { network: 'Orange' }).direction, 'sent')

  // Aucun format reconnu → matched:false (jamais d'invention).
  assert.equal(parseSms('message hors format').matched, false)
  assert.equal(parseSms(SMS_DEPOT, { network: 'ReseauInconnu' }).matched, true, 'réseau inconnu → repli sur tous les parsers')
}

console.log('SMS parsers validation OK — Orange (dépôt + retrait) + registre opérationnels.')
