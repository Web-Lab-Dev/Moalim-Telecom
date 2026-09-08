#!/usr/bin/env node
/**
 * send-test-sms.mjs — envoie un SMS de test à l'endpoint `ingestSms`.
 * ─────────────────────────────────────────────────────────────────────────────
 * Outil de mise au point de la passerelle : il remplace les commandes PowerShell
 * multi-lignes, dont le collage se casse systématiquement (le prompt « >> » est
 * recopié avec le texte, ou une virgule en fin de ligne déclenche la
 * continuation). Ici tout tient sur une ligne, et le corps JSON est construit
 * par du code plutôt que par la mise en forme du terminal.
 *
 * Usage :
 *   node scripts/send-test-sms.mjs --store moalim-siege-RH4d5a --body "Vous avez recu 10000 FCFA de 70000000. Ref: T1"
 *
 * Le secret est lu dans SMS_GATEWAY_SECRET, ou passé par --secret.
 *
 * Options :
 *   --store <id>      identifiant du document boutique (requis)
 *   --body <texte>    corps du SMS (requis)
 *   --secret <valeur> à défaut de la variable d'environnement
 *   --sender <nom>    défaut « OrangeMoney »
 *   --network <nom>   défaut « Orange »
 *   --gateway <id>    défaut « test-cli »
 *   --at <ms>         horodatage epoch en MILLISECONDES ; défaut = maintenant.
 *                     Figer cette valeur et relancer permet de vérifier
 *                     l'idempotence : la seconde réponse doit être « duplicate ».
 *   --sim <n>         emplacement SIM, 0 à 7 ; défaut 0
 *   --url <url>       endpoint ; défaut = production europe-west1
 *
 * N'écrit rien en local et n'affiche jamais le secret.
 */

const URL_DEFAUT = 'https://europe-west1-moalim-crm.cloudfunctions.net/ingestSms'

function arg(nom) {
  const i = process.argv.indexOf(`--${nom}`)
  return i !== -1 ? process.argv[i + 1] : undefined
}

const storeId = arg('store')
const rawBody = arg('body')
const secret = arg('secret') ?? process.env.SMS_GATEWAY_SECRET

const manquants = []
if (!storeId) manquants.push('--store')
if (!rawBody) manquants.push('--body')
if (!secret) manquants.push('--secret (ou la variable SMS_GATEWAY_SECRET)')
if (manquants.length > 0) {
  console.error(`Manque : ${manquants.join(', ')}`)
  console.error('Exemple : node scripts/send-test-sms.mjs --store moalim-siege-RH4d5a --body "Vous avez recu 10000 FCFA de 70000000. Ref: T1"')
  process.exit(2)
}

// receivedAt DOIT être un nombre JSON en millisecondes. Le serveur vérifie qu'il
// est fini et positif, mais PAS son ordre de grandeur : des secondes passeraient
// la validation et enregistreraient une date de 1970. On borne donc ici.
const at = arg('at') === undefined ? Date.now() : Number(arg('at'))
if (!Number.isFinite(at) || at <= 0) {
  console.error('--at doit être un entier positif (epoch en millisecondes).')
  process.exit(2)
}
if (at < 1_000_000_000_000) {
  console.error(`--at vaut ${at}, ce qui ressemble à des SECONDES. Attendu : des millisecondes (13 chiffres).`)
  process.exit(2)
}

const payload = {
  storeId,
  gatewayId: arg('gateway') ?? 'test-cli',
  sender: arg('sender') ?? 'OrangeMoney',
  rawBody,
  receivedAt: at,
  network: arg('network') ?? 'Orange',
  simSlot: arg('sim') === undefined ? 0 : Number(arg('sim')),
}

const url = arg('url') ?? URL_DEFAUT

console.log(`→ POST ${url}`)
console.log(`  storeId=${payload.storeId} sender=${payload.sender} network=${payload.network}`)
console.log(`  receivedAt=${payload.receivedAt} (${new Date(payload.receivedAt).toISOString()})`)
console.log(`  rawBody=${JSON.stringify(payload.rawBody)}`)

const reponse = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Gateway-Secret': secret },
  body: JSON.stringify(payload),
})

const texte = await reponse.text()
console.log(`\n← ${reponse.status} ${texte}`)

if (reponse.status === 201) console.log('\nOK — SMS ingéré, document créé dans smsInbox.')
else if (reponse.status === 200) console.log('\nOK — doublon détecté, aucun document créé (idempotence).')
else if (reponse.status === 401) console.log('\nSecret refusé : la valeur ne correspond pas à celle liée à la fonction déployée.')
else if (reponse.status === 400) console.log('\nCharge utile refusée : le champ fautif est nommé ci-dessus.')

process.exit(reponse.status === 201 || reponse.status === 200 ? 0 : 1)
