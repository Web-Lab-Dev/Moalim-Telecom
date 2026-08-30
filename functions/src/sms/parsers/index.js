/**
 * Registre des parsers de SMS par reseau (extraction deterministe, sans IA).
 *
 * Ajouter un reseau = ajouter son parser ici. `parseSms` renvoie le premier
 * resultat reconnu, sinon { matched:false } (le SMS part en file "a verifier").
 */

import { parseOrange } from './orange.js'

const PARSERS = {
  Orange: parseOrange,
}

/**
 * @param {string} rawBody  Corps brut du SMS.
 * @param {{ network?: string }} [opts]  Reseau attendu (indice) ; si inconnu ou
 *   absent, tous les parsers sont essayes.
 */
export function parseSms(rawBody, { network } = {}) {
  if (network && PARSERS[network]) {
    return PARSERS[network](rawBody)
  }
  for (const parse of Object.values(PARSERS)) {
    const result = parse(rawBody)
    if (result.matched) return result
  }
  return { matched: false }
}
