/**
 * Garde de projet Firebase — pure, sans connexion réseau.
 *
 * assertFirebaseProject(projectId) : vérifie qu'un projectId est sûr pour
 * les opérations émulateur. Lance une AssertFirebaseProjectError en cas d'échec.
 * Aucun SDK Firebase importé, aucune connexion réseau possible depuis ce module.
 *
 * Règles :
 *   1. projectId doit exister et être une string non vide (après trim).
 *   2. taofic-ajagbe est bloqué ABSOLUMENT — production d'un autre client,
 *      qu'aucun opt-in ne débloque.
 *   3. Le projectId doit commencer par "demo-" (casse sensible)…
 *   4. …SAUF si l'invocation courante le NOMME dans FIREBASE_ALLOW_PROJECT.
 *
 * Sur l'opt-in (règle 4) : ce garde existe pour arrêter les ACCIDENTS, pas les
 * décisions. Interdire tout projet non-demo empêchait aussi les opérations
 * légitimes sur la production du client courant (créer le compte agent système,
 * amorcer des boutiques). L'opt-in exige de NOMMER le projet visé plutôt qu'un
 * booléen « autorise tout » : une variable oubliée dans un shell ne peut donc
 * pas débloquer un projet auquel on ne pensait pas.
 *
 * ⚠ Ce garde reste la seule protection devant resetDataToZero.mjs --execute et
 * deleteExistingAccounts.mjs --execute. Ne jamais exporter FIREBASE_ALLOW_PROJECT
 * de façon permanente : le poser pour une commande, pas pour une session.
 */

export class AssertFirebaseProjectError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AssertFirebaseProjectError'
    this.code = code
  }
}

export function assertFirebaseProject(rawProjectId, { env = process.env } = {}) {
  if (rawProjectId === null || rawProjectId === undefined) {
    throw new AssertFirebaseProjectError(
      'MISSING_PROJECT_ID',
      'Aucun projectId fourni (null ou undefined).'
    )
  }
  if (typeof rawProjectId !== 'string') {
    throw new AssertFirebaseProjectError(
      'INVALID_PROJECT_ID_TYPE',
      `projectId doit être une chaîne, reçu : ${typeof rawProjectId}.`
    )
  }
  const projectId = rawProjectId.trim()
  if (projectId === '') {
    throw new AssertFirebaseProjectError(
      'MISSING_PROJECT_ID',
      'Le projectId est vide ou ne contient que des espaces.'
    )
  }
  if (projectId === 'taofic-ajagbe') {
    throw new AssertFirebaseProjectError(
      'PRODUCTION_PROJECT_BLOCKED',
      'Le projet de production taofic-ajagbe est bloqué. Utiliser --project demo-akayis-test.'
    )
  }
  // Opt-in : le projet visé doit être nommé explicitement pour cette invocation.
  const autorise = env?.FIREBASE_ALLOW_PROJECT
  if (typeof autorise === 'string' && autorise.trim() !== '' && autorise.trim() === projectId) {
    return projectId
  }

  if (!projectId.startsWith('demo-')) {
    throw new AssertFirebaseProjectError(
      'NON_DEMO_PROJECT',
      `Le projectId "${projectId}" n'est pas un projet demo-. Aucune opération Firebase autorisée. ` +
        `Pour une opération délibérée sur ce projet : FIREBASE_ALLOW_PROJECT=${projectId} <commande>.`
    )
  }
  return projectId
}
