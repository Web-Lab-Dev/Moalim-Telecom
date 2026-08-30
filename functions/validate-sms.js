/**
 * Validation des modules purs de functions/src/sms (passerelle SMS — ingestion).
 * Exécuté par : npm test --prefix functions (après validate.js).
 * Aucun émulateur requis — logique pure + handler avec db injecté (faux en mémoire).
 */

import assert from 'node:assert/strict'
import { SmsGatewayError } from './src/sms/errors.js'
import {
  computeSmsHash,
  validateHttpMethod,
  validateGatewaySecret,
  validateSmsPayload,
  buildInboxDoc,
  SMS_INBOX_COLLECTION,
} from './src/sms/shared.js'
import { ingestSmsHandler, errorToHttp, shouldLogError } from './src/sms/ingestSms.js'

// ── §1 SmsGatewayError ───────────────────────────────────────────────────────
{
  const err = new SmsGatewayError('UNAUTHENTICATED', 'Secret invalide.', 401)
  assert.equal(err.code, 'UNAUTHENTICATED')
  assert.equal(err.httpStatus, 401)
  assert.equal(err.message, 'Secret invalide.')
  assert.ok(err instanceof Error)
}

// ── §2 computeSmsHash — déterministe et sensible au contenu ──────────────────
{
  const base = { storeId: 's1', sender: 'OrangeMoney', rawBody: 'Depot de 10000 FCFA', receivedAt: 1700000000000 }
  const h1 = computeSmsHash(base)
  const h2 = computeSmsHash({ ...base })
  assert.equal(h1, h2, 'même contenu → même hash')
  assert.match(h1, /^[a-f0-9]{64}$/, 'hash = sha256 hex')

  assert.notEqual(h1, computeSmsHash({ ...base, rawBody: 'Depot de 10001 FCFA' }), 'corps différent → hash différent')
  assert.notEqual(h1, computeSmsHash({ ...base, storeId: 's2' }), 'boutique différente → hash différent')
  assert.notEqual(h1, computeSmsHash({ ...base, receivedAt: 1700000000001 }), 'horodatage différent → hash différent')
}

// ── §3 validateHttpMethod ────────────────────────────────────────────────────
{
  assert.equal(validateHttpMethod('POST'), 'POST')
  assert.throws(() => validateHttpMethod('GET'), SmsGatewayError)
  assert.throws(() => validateHttpMethod('get'), SmsGatewayError)
  assert.throws(() => validateHttpMethod(undefined), SmsGatewayError)
}

// ── §4 validateGatewaySecret ─────────────────────────────────────────────────
{
  assert.equal(validateGatewaySecret('s3cr3t', 's3cr3t'), true)
  // Secret client faux/absent → 401
  assert.throws(() => validateGatewaySecret('mauvais', 's3cr3t'), SmsGatewayError)
  assert.throws(() => validateGatewaySecret('', 's3cr3t'), SmsGatewayError)
  assert.throws(() => validateGatewaySecret(undefined, 's3cr3t'), SmsGatewayError)
  // Secret serveur non configuré → erreur serveur (jamais accepter par défaut)
  assert.throws(() => validateGatewaySecret('x', ''), SmsGatewayError)
  assert.throws(() => validateGatewaySecret('x', undefined), SmsGatewayError)
  // Un secret serveur non configuré ne doit jamais renvoyer un statut d'auth (401)
  try { validateGatewaySecret('x', undefined) } catch (e) { assert.equal(e.httpStatus, 500) }
  // Un secret client faux renvoie 401
  try { validateGatewaySecret('mauvais', 's3cr3t') } catch (e) { assert.equal(e.httpStatus, 401) }
}

// ── §5 validateSmsPayload ────────────────────────────────────────────────────
{
  const ok = validateSmsPayload({
    storeId: 's1', gatewayId: 'g1', sender: 'OrangeMoney',
    rawBody: 'Depot de 10000 FCFA reussi.', receivedAt: 1700000000000,
  })
  assert.equal(ok.storeId, 's1')
  assert.equal(ok.rawBody, 'Depot de 10000 FCFA reussi.')
  assert.equal(ok.receivedAt, 1700000000000)

  // Champs optionnels conservés
  const ok2 = validateSmsPayload({
    storeId: 's1', gatewayId: 'g1', sender: 'MoovMoney', rawBody: 'x',
    receivedAt: 1700000000000, network: 'Moov', simSlot: 1,
  })
  assert.equal(ok2.network, 'Moov')
  assert.equal(ok2.simSlot, 1)

  // Requis manquants / vides
  assert.throws(() => validateSmsPayload({ gatewayId: 'g1', sender: 's', rawBody: 'x', receivedAt: 1 }), SmsGatewayError) // storeId manquant
  assert.throws(() => validateSmsPayload({ storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: '   ', receivedAt: 1 }), SmsGatewayError) // corps vide
  assert.throws(() => validateSmsPayload({ storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: 'x' }), SmsGatewayError) // receivedAt manquant
  assert.throws(() => validateSmsPayload({ storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: 'x', receivedAt: 'hier' }), SmsGatewayError) // receivedAt non numérique
  assert.throws(() => validateSmsPayload({ storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: 'x', receivedAt: -5 }), SmsGatewayError) // receivedAt <= 0

  // Types invalides / prototype pollution (mêmes garanties que validateInputPayload)
  assert.throws(() => validateSmsPayload(null), SmsGatewayError)
  assert.throws(() => validateSmsPayload([]), SmsGatewayError)
  assert.throws(() => validateSmsPayload('x'), SmsGatewayError)
  assert.throws(() => validateSmsPayload(Object.create(null)), SmsGatewayError)
  assert.throws(() => validateSmsPayload(new Date()), SmsGatewayError)
  const withProto = JSON.parse('{"storeId":"s1","gatewayId":"g1","sender":"s","rawBody":"x","receivedAt":1,"__proto__":{"evil":"x"}}')
  // La clé __proto__ propre issue de JSON.parse doit être rejetée (clé non attendue)
  assert.throws(() => validateSmsPayload(withProto), SmsGatewayError)
}

// ── §6 buildInboxDoc ─────────────────────────────────────────────────────────
{
  const payload = validateSmsPayload({
    storeId: 's1', gatewayId: 'g1', sender: 'OrangeMoney',
    rawBody: 'Depot de 10000 FCFA', receivedAt: 1700000000000, network: 'Orange',
  })
  const hash = computeSmsHash(payload)
  const doc = buildInboxDoc(payload, { hash, serverTimestamp: 'TS' })
  assert.equal(doc.status, 'received', 'statut initial')
  assert.equal(doc.hash, hash)
  assert.equal(doc.storeId, 's1')
  assert.equal(doc.rawBody, 'Depot de 10000 FCFA')
  assert.equal(doc.network, 'Orange')
  assert.equal(doc.ingestedAt, 'TS', 'horodatage serveur injecté')
  // simSlot absent → null (pas undefined, interdit par Firestore)
  assert.equal(doc.simSlot, null)
}

// ── §7 ingestSmsHandler — chemin nominal + idempotence + rejets ──────────────
{
  // Faux db en mémoire : doc(path).create(data) échoue si le path existe déjà (ALREADY_EXISTS = code 6).
  function makeFakeDb() {
    const store = new Map()
    return {
      store,
      doc(path) {
        return {
          async create(data) {
            if (store.has(path)) { const e = new Error('ALREADY_EXISTS'); e.code = 6; throw e }
            store.set(path, data)
            return { path }
          },
        }
      },
    }
  }

  const deps0 = { db: makeFakeDb(), expectedSecret: 's3cr3t', serverTimestamp: 'TS' }
  const body = { storeId: 's1', gatewayId: 'g1', sender: 'OrangeMoney', rawBody: 'Depot de 10000 FCFA', receivedAt: 1700000000000 }

  // Nominal → 201 received + document écrit sous smsInbox/{hash}
  const r1 = await ingestSmsHandler({ method: 'POST', secret: 's3cr3t', body }, deps0)
  assert.equal(r1.status, 201)
  assert.equal(r1.json.status, 'received')
  const hash = computeSmsHash(validateSmsPayload(body))
  assert.equal(r1.json.id, hash)
  assert.equal(deps0.db.store.size, 1)
  assert.equal(deps0.db.store.get(`${SMS_INBOX_COLLECTION}/${hash}`).status, 'received')

  // Rejeu identique → 200 duplicate, aucun nouveau document (idempotence)
  const r2 = await ingestSmsHandler({ method: 'POST', secret: 's3cr3t', body }, deps0)
  assert.equal(r2.status, 200)
  assert.equal(r2.json.status, 'duplicate')
  assert.equal(deps0.db.store.size, 1, 'aucun doublon créé')

  // Mauvais secret → SmsGatewayError 401, rien écrit
  const deps1 = { db: makeFakeDb(), expectedSecret: 's3cr3t', serverTimestamp: 'TS' }
  await assert.rejects(
    () => ingestSmsHandler({ method: 'POST', secret: 'mauvais', body }, deps1),
    (e) => e instanceof SmsGatewayError && e.httpStatus === 401,
  )
  assert.equal(deps1.db.store.size, 0)

  // Mauvaise méthode → 405, rien écrit
  const deps2 = { db: makeFakeDb(), expectedSecret: 's3cr3t', serverTimestamp: 'TS' }
  await assert.rejects(
    () => ingestSmsHandler({ method: 'GET', secret: 's3cr3t', body }, deps2),
    (e) => e instanceof SmsGatewayError && e.httpStatus === 405,
  )
  assert.equal(deps2.db.store.size, 0)

  // Payload invalide → 400, rien écrit
  const deps3 = { db: makeFakeDb(), expectedSecret: 's3cr3t', serverTimestamp: 'TS' }
  await assert.rejects(
    () => ingestSmsHandler({ method: 'POST', secret: 's3cr3t', body: { storeId: 's1' } }, deps3),
    (e) => e instanceof SmsGatewayError && e.httpStatus === 400,
  )
  assert.equal(deps3.db.store.size, 0)
}

// ── §8 errorToHttp — mapping sûr erreur → réponse (masquage de l'interne) ─────
{
  assert.deepEqual(
    errorToHttp(new SmsGatewayError('INVALID_PAYLOAD', 'Payload invalide.', 400)),
    { status: 400, json: { error: 'Payload invalide.' } },
  )
  assert.deepEqual(
    errorToHttp(new SmsGatewayError('UNAUTHENTICATED', 'Secret invalide.', 401)),
    { status: 401, json: { error: 'Secret invalide.' } },
  )
  // Erreur inconnue → 500 générique, message interne JAMAIS exposé.
  const r = errorToHttp(new Error('secret interne base de données'))
  assert.equal(r.status, 500)
  assert.ok(!JSON.stringify(r).includes('secret'), 'ne doit pas fuiter le message interne')
}

// ── §9 computeSmsHash — canonicalisation non ambiguë (revue M1) ──────────────
{
  // Deux tuples distincts dont la concaténation « espace » serait identique
  // ("s Orange Money recu 1") DOIVENT produire des hash différents.
  const a = computeSmsHash({ storeId: 's', sender: 'Orange', rawBody: 'Money recu', receivedAt: 1 })
  const b = computeSmsHash({ storeId: 's', sender: 'Orange Money', rawBody: 'recu', receivedAt: 1 })
  assert.notEqual(a, b, 'frontière sender|rawBody non ambiguë')

  const c = computeSmsHash({ storeId: 's Orange', sender: 'x', rawBody: 'y', receivedAt: 1 })
  const d = computeSmsHash({ storeId: 's', sender: 'Orange x', rawBody: 'y', receivedAt: 1 })
  assert.notEqual(c, d, 'frontière storeId|sender non ambiguë')
}

// ── §10 validateSmsPayload — bornes de longueur (revue M2) ───────────────────
{
  const base = { storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: 'x', receivedAt: 1 }
  assert.throws(() => validateSmsPayload({ ...base, rawBody: 'x'.repeat(2001) }), SmsGatewayError, 'rawBody trop long')
  assert.throws(() => validateSmsPayload({ ...base, storeId: 'x'.repeat(201) }), SmsGatewayError, 'storeId trop long')
  assert.throws(() => validateSmsPayload({ ...base, sender: 'x'.repeat(201) }), SmsGatewayError, 'sender trop long')
  assert.throws(() => validateSmsPayload({ ...base, network: 'x'.repeat(201) }), SmsGatewayError, 'network trop long')
  // Longueurs limites acceptées
  assert.equal(validateSmsPayload({ ...base, rawBody: 'x'.repeat(2000) }).rawBody.length, 2000)
}

// ── §11 validateSmsPayload — simSlot & network (couverture manquante) ────────
{
  const base = { storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: 'x', receivedAt: 1 }
  assert.throws(() => validateSmsPayload({ ...base, simSlot: 8 }), SmsGatewayError)
  assert.throws(() => validateSmsPayload({ ...base, simSlot: -1 }), SmsGatewayError)
  assert.throws(() => validateSmsPayload({ ...base, simSlot: 1.5 }), SmsGatewayError)
  assert.equal(validateSmsPayload({ ...base, simSlot: 0 }).simSlot, 0)
  assert.equal(validateSmsPayload({ ...base, network: '  Moov  ' }).network, 'Moov')
}

// ── §12 validateSmsPayload — clé Symbol rejetée (revue F1) ───────────────────
{
  const d = { storeId: 's1', gatewayId: 'g1', sender: 's', rawBody: 'x', receivedAt: 1 }
  d[Symbol('evil')] = 1
  assert.throws(() => validateSmsPayload(d), SmsGatewayError, 'clé Symbol rejetée')
}

// ── §13 shouldLogError — misconfig 500 loggé, erreurs 4xx non (revue M3) ──────
{
  assert.equal(shouldLogError(new SmsGatewayError('SERVER_MISCONFIGURED', 'x', 500)), true)
  assert.equal(shouldLogError(new SmsGatewayError('UNAUTHENTICATED', 'x', 401)), false)
  assert.equal(shouldLogError(new SmsGatewayError('INVALID_PAYLOAD', 'x', 400)), false)
  assert.equal(shouldLogError(new SmsGatewayError('METHOD_NOT_ALLOWED', 'x', 405)), false)
  assert.equal(shouldLogError(new Error('inattendu')), true)
}

console.log('SMS gateway validation OK — errors, shared, ingestSms opérationnels.')
