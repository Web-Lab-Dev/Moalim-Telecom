#!/usr/bin/env node
/**
 * deploy-prod.mjs — déploiement production avec les garde-fous du dépôt.
 * ─────────────────────────────────────────────────────────────────────────────
 *   npm run deploy:prod                                    # tout : règles + index + functions
 *   node scripts/deploy-prod.mjs --only functions:ingestSms # cible restreinte
 *
 * ⚠ Pour une cible restreinte, appeler ce script DIRECTEMENT et non via npm.
 * npm intercepte les options en --xxx avant de nous les transmettre, même après
 * `--` : `--only` heurte sa propre option (null|prod|production) et devient
 * « invalid config », tout autre nom devient « Unknown cli config ». Dans les
 * deux cas l'argument n'arrive jamais ici et le script deploie la cible par
 * DEFAUT — un deploiement plus large que voulu, avec pour seul indice un
 * avertissement npm noye dans la sortie. D'ou le rappel systematique de la
 * cible reelle affiche ci-dessous avant tout lancement.
 *
 * --target est accepte comme alias de --only pour les appels directs.
 *
 * Rôle unique : poser FUNCTIONS_DISCOVERY_TIMEOUT avant de passer la main au CLI
 * Firebase. Ce script n'ajoute AUCUNE logique de déploiement — les vérifications
 * d'artefacts restent dans les hooks `predeploy` de firebase.json, qui s'exécutent
 * quel que soit le chemin d'appel (y compris `firebase deploy` lancé à la main).
 *
 * Pourquoi ce timeout : pour découvrir les fonctions, le CLI charge
 * functions/src/index.js et abandonne au bout de 10 s. Sur poste Windows, le
 * PREMIER chargement après modification des fichiers prend ~14,5 s (cache de
 * modules froid + analyse antivirus) contre ~1 s à chaud — mesuré. Le
 * déploiement échouait donc par intermittence, avec un message évoquant du code
 * lent à l'initialisation alors que le code n'est pas en cause.
 *
 * La valeur est en SECONDES (firebase-tools :
 * deploy/functions/runtimes/discovery/index.js → `+(env || 0) * 1000`).
 */

import { spawn } from 'node:child_process'

const TIMEOUT_DECOUVERTE_S = '120'
const ARGS_PAR_DEFAUT = [
  'deploy',
  '--project', 'production',
  '--only', 'firestore:rules,firestore:indexes,functions',
]

// Les arguments passés après `--` remplacent entièrement les valeurs par défaut,
// pour permettre un déploiement ciblé sans perdre le réglage du timeout.
const argsUtilisateur = process.argv.slice(2).map((a) => (a === '--target' ? '--only' : a))
const args = argsUtilisateur.length > 0
  ? ['deploy', '--project', 'production', ...argsUtilisateur]
  : ARGS_PAR_DEFAUT

// Filet : npm a mange le --only et rien n'est arrive jusqu'ici alors que
// l'appelant croyait cibler. On ne peut pas le detecter apres coup — d'ou le
// rappel systematique de la cible reelle avant de lancer quoi que ce soit.
if (argsUtilisateur.length === 0) {
  console.log('[deploy:prod] cible par defaut (aucun --target fourni)')
}

const env = { ...process.env }
// Ne pas écraser une valeur choisie explicitement par l'appelant.
if (!env.FUNCTIONS_DISCOVERY_TIMEOUT) env.FUNCTIONS_DISCOVERY_TIMEOUT = TIMEOUT_DECOUVERTE_S

console.log(`[deploy:prod] firebase ${args.join(' ')}`)
console.log(`[deploy:prod] FUNCTIONS_DISCOVERY_TIMEOUT=${env.FUNCTIONS_DISCOVERY_TIMEOUT}s`)

// shell: true — `firebase` est un .cmd sous Windows, non exécutable directement.
const enfant = spawn('firebase', args, { env, stdio: 'inherit', shell: true })

enfant.on('error', (err) => {
  console.error(`[deploy:prod] Lancement impossible : ${err.message}`)
  process.exit(1)
})

enfant.on('close', (code) => process.exit(code ?? 1))
