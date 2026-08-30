# Conception — Passerelle SMS autonome + moteur de règles (sans IA)

- **Date** : 2026-08-18
- **Statut** : en cours (Phases 2, 3 Orange, et 4 en mode **shadow** livrées ; reste l'écriture financière « live »)
- **Contexte projet** : application en production réelle (CRM mobile money, FCFA). Contraintes `CLAUDE.md` : piste d'audit immuable, idempotence, moindre privilège, jamais d'autorisation sur la seule foi des données client, build/tests sur émulateurs, mode « shadow » avant « live ».

## 1. Problème & objectif

Chaque opération mobile money (dépôt / retrait / transfert) génère un **SMS de confirmation** sur la SIM de la boutique. Aujourd'hui l'agent **ressaisit** la transaction à la main. Objectif : rendre le système **autonome** — intercepter le SMS, l'**analyser par des règles déterministes**, **décider** (créer / rembourser / rapprocher) en réutilisant la logique financière existante, et écrire dans Firestore, avec une piste d'audit complète.

Remplace un ancien montage **n8n** (webhook → agents → Firestore). Ici, le backend Cloud Functions existant **est** l'orchestrateur : plus de service tiers à héberger.

## 2. Décisions validées

| Sujet | Décision |
|---|---|
| Interception | Téléphone Android **dédié** par boutique + appli forwarder **open-source gratuite** → POST HTTPS |
| Coût | Passerelle **gratuite** ; pas de LLM au pilote |
| Analyse | **100 % règles/regex, SANS IA**. IA = filet optionnel futur pour SMS de format inconnu |
| Autonomie | Le pipeline écrit seul, encadré par audit + shadow-first + kill switch |
| Périmètre | **Pilote 1 boutique Moalim**, 1–2 réseaux (dual-SIM) |

**Justification du « sans IA »** : les SMS mobile money ont un format fixe par réseau, et les décisions se ramènent à des `si… alors…` clairs. Des règles sont plus fiables, gratuites, déterministes et **auditables** qu'un LLM sur une base financière. La logique de décision (remboursement / règlement / impact soldes) **existe déjà** dans le code et est réutilisée telle quelle.

## 3. Architecture (4 couches)

```
[SIM boutique] → SMS → [Tél. Android dédié + appli forwarder OSS]
   → HTTPS POST (secret) → [Function ingestSms] → smsInbox/{hash} (brut, immuable, audit)
   → [Function processSms] → PARSER regex par réseau (extraction déterministe)
   → [MOTEUR DE RÈGLES decideAndApply] → réutilise la logique financière existante
   → drafts|history + networkBalances   (+ decisionLog/{id} = trace de la décision)
```

### Couche 1 — passerelle (matériel, gratuit)
Téléphone Android dédié, SIM insérées, allumé/chargé, data/Wi‑Fi. Appli forwarder OSS (candidats : `SMS to URL Forwarder` de bogkonstantin ; `android-sms-gateway` de capcom6). Filtrage par expéditeur (`OrangeMoney`, `MoovMoney`, codes courts). Repli (YAGNI) : appli Kotlin maison si les apps OSS échouent.

### Couche 2 — ingestion (`ingestSms`, onRequest HTTPS) — **LIVRÉE**
- Authentifie la passerelle par **secret partagé** (`X-Gateway-Secret`, via Secret Manager `SMS_GATEWAY_SECRET`).
- Écrit le SMS **verbatim** dans `smsInbox/{hash}`.
- **Idempotence** : le hash SHA-256 du contenu stable (`storeId sender rawBody receivedAt`) sert d'ID de document ; `create()` échoue si déjà présent → réponse `duplicate`, aucun doublon.
- Erreurs masquées (500 générique), log sûr, comparaison de secret à temps constant.

### Couche 3 — analyse (`processSms`, trigger onCreate de smsInbox) — À VENIR
- **Un parser regex par réseau** dans `functions/src/sms/parsers/`, extrayant `{ operation, montant, numeroClient, reference, nouveauSolde, occurredAt }`.
- Aucun parser ne matche → statut `unparsed`, file « à vérifier » (jamais perdu). Point d'insertion futur d'une IA de repli.

### Couche 4 — décision (`decideAndApply`, règles déterministes) — À VENIR
- `si… alors…` explicites réutilisant les fonctions existantes (`addTransactionRefund`, création de transaction `drafts`/`history`, impact soldes `networkBalances`).
- Chaque écriture taguée `source:'sms-gateway'`, liée à `smsInboxId`, **idempotente** par `reference`.
- Journal `decisionLog/{id}` (SMS + extraction + règle appliquée + écritures).
- `config/smsGateway` : `enabled` (kill switch) + `mode:'shadow'|'live'`. **shadow** par défaut au pilote (journalise sans écrire les vraies transactions), **live** après validation de l'exactitude.

## 4. Modèle de données

| Collection | Écriture | Lecture | Rôle |
|---|---|---|---|
| `smsInbox/{hash}` | Functions Admin only (`allow create,update,delete: if false`) | gérant de la boutique (`isStoreAdmin(storeId)`) ou `system_manager` | SMS brut immuable = audit |
| `decisionLog/{id}` | Functions Admin only | gérant / system_manager | trace explicable des décisions |
| `config/smsGateway` | Functions/console only | gérant / system_manager | kill switch + mode |
| `clients/{storeId}/drafts,history` | existant | existant | transactions créées par le moteur |

## 5. Sécurité & conformité CLAUDE.md

- Émulateurs uniquement pendant le build ; jamais d'écriture prod par l'assistant.
- Audit immuable (`smsInbox`, `decisionLog`) jamais supprimé.
- Moindre privilège : client web ne peut pas écrire ces collections.
- Idempotence financière double (`hash` à l'ingestion, `reference` à la décision).
- Kill switch + shadow-first : autonomie activée seulement après preuve d'exactitude.
- Chaque règle de décision livrée **avec son test de caractérisation** ; refactor et changement métier séparés.

## 6. Tests

- Logique pure + handler (db injecté) : `functions/validate-sms.js`, exécuté par `npm test --prefix functions`, **sans émulateur**.
- À venir : un test par parser (sur vrais échantillons), un test de caractérisation par règle de décision, tests des règles Firestore (2 boutiques), test du mode shadow (aucune écriture réelle).

## 7. Phases

1. Spike passerelle (choix appli forwarder) — matériel (utilisateur).
2. **Ingestion + audit — LIVRÉE** (revue indépendante + durcissement M1/M2/M3/F1). Reste : endpoint heartbeat.
3. **Parser Orange (dépôt + retrait) + registre — LIVRÉ.**
4. **Moteur de règles en mode shadow — LIVRÉ** (trigger `processSms` → `decisionLog`, kill switch, mapping recu→Retrait / transfere→Dépôt). **Aucune écriture financière.**
5. Écriture financière « live » — **À FAIRE**, sous deux conditions : (a) règles de décision confirmées (remboursement-si-dette ?), (b) tests de caractérisation sur émulateur (exigé CLAUDE.md, bloqué sur cette machine Windows).

## 8. Données à fournir (prérequis Phases 3–4)

- Réseaux du pilote (Orange / Moov / … ).
- 2–3 vrais SMS de confirmation par réseau (texte exact).
- Liste des décisions attendues, chacune en `si… alors…`.

## 9. Déploiement

Build + tests émulateur, commit sur `main`, **l'utilisateur pousse** → redeploy. Déploiement des Functions + configuration du secret `SMS_GATEWAY_SECRET` décidés par l'utilisateur (CLAUDE.md).
