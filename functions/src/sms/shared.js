/**
 * Helpers purs de la passerelle SMS (validation + normalisation + hachage).
 * Aucune dependance Firestore ici : testables sans emulateur.
 */

import { createHash, timingSafeEqual } from 'node:crypto'
import { SmsGatewayError } from './errors.js'

/** Collection racine, immuable = piste d'audit des SMS bruts. */
export const SMS_INBOX_COLLECTION = 'smsInbox'

const ALLOWED_PAYLOAD_KEYS = new Set([
  'storeId', 'gatewayId', 'sender', 'rawBody', 'receivedAt', 'network', 'simSlot',
])

const MAX_FIELD_LEN = 200
const MAX_RAW_BODY_LEN = 2000

/**
 * Hash stable d'un SMS pour l'idempotence (dedup des renvois de la passerelle).
 * Fonde sur le contenu stable (boutique + expediteur + corps + horodatage de
 * reception cote telephone), jamais sur l'horodatage serveur.
 *
 * Hypothese assumee : `rawBody` porte un identifiant de transaction unique par
 * reseau ; deux SMS distincts au contenu ET a l'horodatage (ms) strictement
 * identiques seraient traites comme un doublon (cas quasi impossible).
 *
 * Canonicalisation via JSON.stringify d'un tableau : frontieres de champs non
 * ambigues (un separateur simple le serait — cf. revue M1).
 */
export function computeSmsHash({ storeId, sender, rawBody, receivedAt }) {
  return createHash('sha256')
    .update(JSON.stringify([storeId, sender, rawBody, receivedAt]))
    .digest('hex')
}

export function validateHttpMethod(method) {
  if (method !== 'POST') {
    throw new SmsGatewayError('METHOD_NOT_ALLOWED', 'Methode non autorisee.', 405)
  }
  return method
}

/** Comparaison a temps constant via empreintes de meme longueur (pas de fuite de longueur). */
function secretsMatch(a, b) {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function validateGatewaySecret(provided, expected) {
  // Secret serveur non configure -> erreur serveur ; ne JAMAIS accepter par defaut.
  if (typeof expected !== 'string' || expected.length === 0) {
    throw new SmsGatewayError('SERVER_MISCONFIGURED', 'Passerelle non configuree.', 500)
  }
  if (typeof provided !== 'string' || provided.length === 0 || !secretsMatch(provided, expected)) {
    throw new SmsGatewayError('UNAUTHENTICATED', 'Secret de passerelle invalide.', 401)
  }
  return true
}

function isPlainObject(v) {
  if (v === null || typeof v !== 'object') return false
  return Object.getPrototypeOf(v) === Object.prototype
}

function requireTrimmedString(v, name, maxLen = MAX_FIELD_LEN) {
  if (typeof v !== 'string' || v.trim() === '') {
    throw new SmsGatewayError('INVALID_PAYLOAD', `Champ « ${name} » requis.`, 400)
  }
  const trimmed = v.trim()
  if (trimmed.length > maxLen) {
    throw new SmsGatewayError('INVALID_PAYLOAD', `Champ « ${name} » trop long.`, 400)
  }
  return trimmed
}

function requireEpochMs(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
    throw new SmsGatewayError('INVALID_PAYLOAD', 'Champ « receivedAt » (ms epoch) invalide.', 400)
  }
  return v
}

function normalizeSimSlot(v) {
  if (!Number.isInteger(v) || v < 0 || v > 7) {
    throw new SmsGatewayError('INVALID_PAYLOAD', 'Champ « simSlot » invalide.', 400)
  }
  return v
}

/**
 * Valide et normalise le corps JSON recu de la passerelle.
 * Rejette objets non plain / cles inconnues (dont __proto__ propre issu de
 * JSON.parse) / cles non-string (Symbol) via Reflect.ownKeys.
 * Conserve `rawBody` verbatim (audit) — seule la presence non vide + une borne
 * de longueur sont verifiees.
 */
export function validateSmsPayload(data) {
  if (!isPlainObject(data)) {
    throw new SmsGatewayError('INVALID_PAYLOAD', 'Payload invalide.', 400)
  }
  for (const key of Reflect.ownKeys(data)) {
    if (typeof key !== 'string' || !ALLOWED_PAYLOAD_KEYS.has(key)) {
      throw new SmsGatewayError('INVALID_PAYLOAD', 'Champ non autorise.', 400)
    }
  }

  const storeId = requireTrimmedString(data.storeId, 'storeId')
  const gatewayId = requireTrimmedString(data.gatewayId, 'gatewayId')
  const sender = requireTrimmedString(data.sender, 'sender')
  // Presence non vide + borne de longueur, mais on garde le corps EXACT (audit).
  if (typeof data.rawBody !== 'string' || data.rawBody.trim() === '') {
    throw new SmsGatewayError('INVALID_PAYLOAD', 'Champ « rawBody » requis.', 400)
  }
  if (data.rawBody.length > MAX_RAW_BODY_LEN) {
    throw new SmsGatewayError('INVALID_PAYLOAD', 'Champ « rawBody » trop long.', 400)
  }
  const receivedAt = requireEpochMs(data.receivedAt)

  const out = { storeId, gatewayId, sender, rawBody: data.rawBody, receivedAt }
  if (data.network !== undefined) out.network = requireTrimmedString(data.network, 'network')
  if (data.simSlot !== undefined) out.simSlot = normalizeSimSlot(data.simSlot)
  return out
}

/** Document `smsInbox/{hash}` : SMS brut + metadonnees + statut initial. */
export function buildInboxDoc(payload, { hash, serverTimestamp }) {
  return {
    storeId: payload.storeId,
    gatewayId: payload.gatewayId,
    sender: payload.sender,
    rawBody: payload.rawBody,
    receivedAt: payload.receivedAt,
    network: payload.network ?? null,
    simSlot: payload.simSlot ?? null,
    hash,
    status: 'received',
    ingestedAt: serverTimestamp,
  }
}
