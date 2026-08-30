/**
 * Parser deterministe des SMS Orange Money BF (extraction pure, sans IA).
 *
 * Deux formats couverts (echantillons reels fournis) :
 *   - received (depot recu)   : "Vous avez recu {montant} FCFA du {num},{nom}.
 *       Le solde de votre compte est de {solde} FCFA Trans ID: {ref}."
 *   - sent (retrait transfere) : "vous avez transfere {montant} FCFA au numero
 *       {num}, {nom}. Votre solde est de {solde} FCFA. ID Trans: {ref}."
 *
 * Retourne { matched:false } si aucun format ne correspond : on n'invente JAMAIS
 * un resultat (le SMS non reconnu part en file "a verifier", cf. plan).
 *
 * `reference` (Trans ID) est l'identifiant unique de transaction : cle
 * d'idempotence financiere en aval (confirme cote metier).
 */

const PATTERNS = [
  {
    direction: 'received',
    re: /vous avez recu\s+([\d.,]+)\s*FCFA\s+du\s+(\d+)\s*,\s*(.+?)\.\s*Le solde de votre compte est de\s+([\d.,]+)\s*FCFA\s+Trans ID:\s*(PP\d+(?:\.\d+)*)/i,
  },
  {
    direction: 'sent',
    re: /vous avez transfere\s+([\d.,]+)\s*FCFA\s+au numero\s+(\d+)\s*,\s*(.+?)\.\s*Votre solde est de\s+([\d.,]+)\s*FCFA\.\s*ID Trans:\s*(PP\d+(?:\.\d+)*)/i,
  },
]

/** "450,000.00" | "7607000.0" -> 450000 | 7607000 (entier FCFA, decimales ignorees). */
function parseAmount(s) {
  const n = parseFloat(String(s).replace(/,/g, ''))
  return Number.isFinite(n) ? Math.round(n) : null
}

export function parseOrange(rawBody) {
  const text = typeof rawBody === 'string' ? rawBody : ''
  for (const { direction, re } of PATTERNS) {
    const m = text.match(re)
    if (m) {
      return {
        matched: true,
        network: 'Orange',
        direction,
        amount: parseAmount(m[1]),
        counterpartyNumber: m[2],
        counterpartyName: m[3].trim(),
        newBalance: parseAmount(m[4]),
        reference: m[5],
      }
    }
  }
  return { matched: false }
}
