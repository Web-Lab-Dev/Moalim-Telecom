/**
 * TC-090 — La liquidité dealer est INDÉPENDANTE du réseau.
 *
 * Règle métier protégée :
 *   Le stock est détenu PAR RÉSEAU (du float chez Orange, chez Moov…).
 *   La liquidité est UNIQUE — c'est l'argent liquide du dealer, il n'appartient
 *   à aucun opérateur. Elle est donc toujours rangée dans le casier primaire
 *   (dealerNetworks[0]), quel que soit le réseau transmis par le client, et un
 *   mouvement de liquidité n'exige aucun réseau.
 *
 * Contrainte serveur assumée (SECURITY.md) : l'invariant ne repose pas sur le
 * fait que l'interface cache le sélecteur — le handler ignore le réseau reçu.
 *
 * Héritage toléré : des liquidités déjà éparpillées sur des casiers non
 * primaires (défaut corrigé ici) restent retirables. Le débit consomme le
 * casier primaire d'abord, puis les autres dans l'ordre du profil — aucune
 * migration de données n'est nécessaire.
 *
 * Exécution : npm run test:functions (émulateur Firestore, projet demo-akayis-test).
 */

import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest'
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { replenishDealerInventoryHandler } from '../../functions/src/storeTransfers/replenishDealerInventory.js'
import { decreaseDealerInventoryHandler } from '../../functions/src/storeTransfers/decreaseDealerInventory.js'

// Profil MULTI-réseaux injecté explicitement : c'est la configuration de Moalim
// (les 5 réseaux) et la seule où le défaut se manifeste.
const MULTI_NETWORKS = ['Orange', 'Moov', 'Telecel', 'Coris', 'Sank']
const PRIMARY = MULTI_NETWORKS[0]

let adminApp
let db

const PROJECT_ID = process.env.GCLOUD_PROJECT
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST

beforeAll(() => {
  if (!FIRESTORE_HOST) throw new Error('SÉCURITÉ : FIRESTORE_EMULATOR_HOST non défini. Lancer via : npm run test:functions')
  if (!PROJECT_ID) throw new Error('SÉCURITÉ : GCLOUD_PROJECT non défini. Lancer via : npm run test:functions')
  if (PROJECT_ID !== 'demo-akayis-test') throw new Error(`SÉCURITÉ : projectId doit être "demo-akayis-test". Reçu : "${PROJECT_ID}"`)
  adminApp = getApps().length === 0 ? initializeApp({ projectId: PROJECT_ID }) : getApps()[0]
  db = getFirestore(adminApp)
})

afterAll(async () => { if (adminApp) await deleteApp(adminApp) })

async function clearFirestoreEmulator() {
  const url = `http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`
  const res = await fetch(url, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Impossible de vider l'émulateur : HTTP ${res.status}`)
}
beforeEach(async () => { await clearFirestoreEmulator() })

const DEALER_UID = 'dealer-uid'
const DEALER_PROFILE = { role: 'dealer', active: true, email: 'dealer@t.test', name: 'Dealer Test' }

const seedUser = (uid, data) => db.doc(`users/${uid}`).set(data)
const seedBalances = (uid, balances) => db.doc(`dealerBalances/${uid}`).set({ balances })
const makeRequest = (uid, data) => ({ auth: uid ? { uid, token: {} } : null, data: data ?? {} })
const deps = { db, FieldValue, dealerNetworks: MULTI_NETWORKS }

const readBalances = async (uid) => (await db.doc(`dealerBalances/${uid}`).get()).data()?.balances ?? {}
const readAudit = async (uid) => {
  const snap = await db.collection(`dealerBalances/${uid}/auditLogs`).get()
  return snap.docs.map(d => d.data())
}

async function expectError(promise, code) {
  await expect(promise).rejects.toMatchObject({ code })
}

beforeEach(async () => { await seedUser(DEALER_UID, DEALER_PROFILE) })

// ── Approvisionnement ───────────────────────────────────────────────────────
describe('TC-090 §A — créditer de la liquidité n\'exige aucun réseau', () => {
  it('[LI-01] profil multi-réseaux, aucun réseau transmis : crédite le casier primaire', async () => {
    const res = await replenishDealerInventoryHandler(
      makeRequest(DEALER_UID, { resource: 'liquidite', amount: 50000 }),
      { ...deps, db },
    )

    const balances = await readBalances(DEALER_UID)
    expect(balances[PRIMARY].liquidite).toBe(50000)
    expect(res.newBalance).toBe(50000)
  })

  it('[LI-02] un réseau transmis par le client est ignoré : la liquidité reste dans le casier primaire', async () => {
    await replenishDealerInventoryHandler(
      makeRequest(DEALER_UID, { resource: 'liquidite', amount: 30000, network: 'Moov' }),
      { ...deps, db },
    )

    const balances = await readBalances(DEALER_UID)
    expect(balances[PRIMARY].liquidite).toBe(30000)
    expect(balances.Moov?.liquidite ?? 0).toBe(0)
  })

  it('[LI-03] la piste d\'audit d\'un mouvement de liquidité ne porte aucun réseau', async () => {
    await replenishDealerInventoryHandler(
      makeRequest(DEALER_UID, { resource: 'liquidite', amount: 30000, network: 'Moov' }),
      { ...deps, db },
    )

    const audit = await readAudit(DEALER_UID)
    expect(audit).toHaveLength(1)
    expect(audit[0].resource).toBe('liquidite')
    expect(audit[0].network).toBeNull()
    expect(audit[0].amount).toBe(30000)
  })
})

// ── Diminution ──────────────────────────────────────────────────────────────
describe('TC-090 §B — retirer de la liquidité traite la caisse comme un tout', () => {
  it('[LI-04] liquidité héritée éparpillée : le débit consomme le casier primaire puis les autres', async () => {
    await seedBalances(DEALER_UID, {
      Orange: { stock: 0, liquidite: 20000 },
      Moov:   { stock: 0, liquidite: 100000 },
    })

    const res = await decreaseDealerInventoryHandler(
      makeRequest(DEALER_UID, { resource: 'liquidite', amount: 60000 }),
      { ...deps, db },
    )

    const balances = await readBalances(DEALER_UID)
    expect(balances.Orange.liquidite).toBe(0)       // 20 000 consommés en premier
    expect(balances.Moov.liquidite).toBe(60000)     // puis 40 000 pris sur Moov
    expect(res.previousBalance).toBe(120000)        // totaux, pas un casier
    expect(res.newBalance).toBe(60000)
  })

  it('[LI-05] au-delà du total disponible : refus et aucune écriture', async () => {
    await seedBalances(DEALER_UID, {
      Orange: { stock: 0, liquidite: 20000 },
      Moov:   { stock: 0, liquidite: 10000 },
    })

    await expectError(
      decreaseDealerInventoryHandler(
        makeRequest(DEALER_UID, { resource: 'liquidite', amount: 50000 }),
        { ...deps, db },
      ),
      'INSUFFICIENT_DEALER_BALANCE',
    )

    const balances = await readBalances(DEALER_UID)
    expect(balances.Orange.liquidite).toBe(20000)
    expect(balances.Moov.liquidite).toBe(10000)
    expect(await readAudit(DEALER_UID)).toHaveLength(0)
  })
})

// ── Non-régression : le stock, lui, reste porté par le réseau ───────────────
describe('TC-090 §C — le stock reste par réseau', () => {
  it('[LI-06] stock sans réseau sur un profil multi-réseaux : toujours refusé', async () => {
    await expectError(
      replenishDealerInventoryHandler(
        makeRequest(DEALER_UID, { resource: 'stock', amount: 1000 }),
        { ...deps, db },
      ),
      'INVALID_TRANSFER_NETWORK',
    )
  })

  it('[LI-07] stock avec réseau : crédite ce réseau et l\'audit le porte', async () => {
    await replenishDealerInventoryHandler(
      makeRequest(DEALER_UID, { resource: 'stock', amount: 1000, network: 'Moov' }),
      { ...deps, db },
    )

    const balances = await readBalances(DEALER_UID)
    expect(balances.Moov.stock).toBe(1000)

    const audit = await readAudit(DEALER_UID)
    expect(audit[0].network).toBe('Moov')
    expect(audit[0].resource).toBe('stock')
  })
})
