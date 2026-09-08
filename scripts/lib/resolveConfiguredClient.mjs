/**
 * resolveConfiguredClient.mjs — identifiant du client CONFIGURÉ dans cet environnement.
 * ─────────────────────────────────────────────────────────────────────────────
 * Source unique pour les générateurs d'artefacts (règles Firestore, config functions)
 * et pour les hooks `predeploy` de firebase.json.
 *
 * Pourquoi ne pas écrire le client en dur dans firebase.json : le dépôt est mono-repo
 * multi-clients. Un identifiant figé dans la configuration de déploiement redeviendrait
 * faux au client suivant — exactement la dérive que ces hooks doivent empêcher.
 *
 * Ordre de résolution, sans repli silencieux :
 *   1. process.env.CLIENT_ID       (surcharge explicite, CI ou déploiement ponctuel)
 *   2. process.env.VITE_CLIENT_ID  (déjà exporté dans certains environnements)
 *   3. VITE_CLIENT_ID lu dans le fichier .env à la racine du dépôt
 *
 * Aucune valeur par défaut : si rien n'est trouvé, on LÈVE. Un générateur qui
 * retomberait sur un client arbitraire produirait des artefacts pour le mauvais
 * client, ce qui est pire que l'absence de génération.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const envPath = resolve(__dirname, '../../.env')

/**
 * Extrait une clé d'un contenu de fichier .env.
 * Gère les commentaires, les espaces et les guillemets simples ou doubles.
 *
 * @param {string} contenu
 * @param {string} cle
 * @returns {string|null}
 */
export function lireCleEnv(contenu, cle) {
  for (const ligne of String(contenu).split(/\r?\n/)) {
    const nette = ligne.trim()
    if (nette === '' || nette.startsWith('#')) continue
    const separateur = nette.indexOf('=')
    if (separateur === -1) continue
    if (nette.slice(0, separateur).trim() !== cle) continue
    let valeur = nette.slice(separateur + 1).trim()
    if (
      (valeur.startsWith('"') && valeur.endsWith('"') && valeur.length >= 2) ||
      (valeur.startsWith("'") && valeur.endsWith("'") && valeur.length >= 2)
    ) {
      valeur = valeur.slice(1, -1)
    }
    return valeur.trim() === '' ? null : valeur.trim()
  }
  return null
}

/**
 * @param {{ env?: object, envFileContent?: string|null }} [opts] — injection pour les tests.
 * @returns {string} identifiant client non vide
 * @throws {Error} si aucune source ne fournit d'identifiant
 */
export function resolveConfiguredClient({ env = process.env, envFileContent } = {}) {
  const direct = env.CLIENT_ID ?? env.VITE_CLIENT_ID
  if (typeof direct === 'string' && direct.trim() !== '') return direct.trim()

  let contenu = envFileContent
  if (contenu === undefined) {
    try {
      contenu = readFileSync(envPath, 'utf8')
    } catch {
      contenu = null
    }
  }
  if (contenu !== null && contenu !== undefined) {
    const depuisFichier = lireCleEnv(contenu, 'VITE_CLIENT_ID')
    if (depuisFichier) return depuisFichier
  }

  throw new Error(
    'Client non déterminé : renseignez CLIENT_ID dans l\'environnement, ou VITE_CLIENT_ID dans .env, ' +
      'ou passez --client <id> explicitement.',
  )
}
