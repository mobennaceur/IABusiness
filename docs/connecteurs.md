# Connecteurs

Chaque connecteur appelle réellement le service qu'il nomme. Tant que ses identifiants ne sont pas saisis et que l'essai n'a pas réussi, il s'affiche « À configurer » ou « À essayer », et aucun écran ne propose l'usage correspondant.

**Ce qui a été vérifié.** Les échanges sont testés sur des serveurs locaux qui reproduisent le protocole de chaque éditeur : authentification, pagination, limites de débit, erreurs, reprises. Aucun compte réel n'était disponible pendant la réalisation. Le premier essai avec vos identifiants reste à faire, service par service, avec le bouton *Essayer*.

**Où cela fonctionne.** Sur le serveur. Dans l'espace de démonstration en ligne, l'application tourne dans le navigateur : les éditeurs refusent ce type d'appel, l'écran de configuration l'indique et ne simule rien.

## Vue d'ensemble

| Connecteur | Usages, activés séparément | Rythme livré |
|---|---|---|
| Microsoft 365 | Dossiers SharePoint ou OneDrive, calendrier Outlook, envoi de courriels, boîte des consultations, Planner, annuaire Entra | 15 à 30 minutes, une fois par jour pour l'annuaire |
| Microsoft Teams, Slack | Annonces dans un canal | À l'événement |
| Salesforce, HubSpot, Dynamics 365 Sales | Opportunités reçues, comptes, retour de l'étape, du montant et du résultat | 30 minutes, deux fois par jour pour les comptes |
| Jira | Tâches transformées en tickets, avancement relu | 15 minutes |
| Dossiers de compétences | Vivier tenu dans une autre application, selon [le contrat fourni](contrats/competences.openapi.yaml) | Deux fois par jour |
| Webhook sortant | Appel signé vers votre système, à l'événement ou depuis une étape de workflow | À l'événement |
| Webhook entrant | Adresse où un autre système dépose une consultation | À la réception |

La connexion unique (OpenID Connect) se règle dans *Administration > Authentification*. Elle est décrite dans le [guide administrateur](guide-administrateur.md#connexion-unique).

Word, Excel, PowerPoint et PDF n'ont pas besoin de connecteur : l'application lit et écrit ces formats elle-même.

## Mise en service, quel que soit le service

1. *Connecteurs*, puis *Relier* sur le service voulu. L'écran affiche la procédure chez l'éditeur, étape par étape.
2. Reporter les valeurs obtenues. Un secret est chiffré à l'enregistrement et n'est plus jamais affiché.
3. Activer les usages voulus. Chacun indique le droit à accorder chez l'éditeur : n'accorder que ceux-là.
4. *Essayer*. L'essai appelle le service pour chaque usage et nomme celui qui manque d'un droit. Un usage en échec se ferme seul, les autres restent ouverts.
5. Régler le rythme de synchronisation, ou lancer un passage à la main.

Le serveur doit avoir une clé de coffre (`ADJUGO_SECRET_KEY`). Sans elle, l'application refuse d'enregistrer un secret et le dit.

Chaque passage laisse un compte rendu : lus, créés, mis à jour, écartés, en échec, avec une ligne par objet. Il est conservé quatre-vingt-dix jours. Un accès refusé par l'éditeur arrête la connexion et prévient les administrateurs, une seule fois.

## Procédures par éditeur

### Microsoft 365

1. **Enregistrer une application** : centre d'administration Microsoft Entra, *Inscriptions d'applications*, *Nouvelle inscription*, « Comptes dans cet annuaire uniquement ». Aucune adresse de redirection.
2. **Accorder les droits** : *API autorisées*, *Microsoft Graph*, *Autorisations d'application*, puis *Accorder un consentement d'administrateur*.
3. **Borner les accès** : `Sites.Selected` n'ouvre que les sites désignés par l'administrateur SharePoint. Pour les boîtes et les agendas, Exchange Online limite l'application aux boîtes voulues avec les rôles d'application (*RBAC for Applications*).
4. **Créer un secret** : *Certificats et secrets*. Copier sa valeur aussitôt et noter son échéance, car la connexion s'arrête ce jour-là.

| Usage | Autorisation d'application |
|---|---|
| Dossiers SharePoint | `Sites.Selected` avec écriture sur le site choisi, ou `Sites.ReadWrite.All` |
| Dossiers OneDrive | `Files.ReadWrite.All` |
| Calendrier | `Calendars.ReadWrite` |
| Envoi de courriels | `Mail.Send` |
| Boîte des consultations | `Mail.Read` |
| Planner | `Tasks.ReadWrite.All` et `User.ReadBasic.All` |
| Annuaire | `User.Read.All`, et `GroupMember.Read.All` pour se limiter à un groupe |

**Ce que fait la synchronisation des dossiers.** Chaque affaire reçoit un sous-dossier. Une pièce déposée dans SharePoint devient un document de l'affaire, versionné et prêt pour l'analyse. L'application y dépose les fichiers qu'une personne choisit. Elle ne supprime jamais un fichier de votre côté. Une affaire à diffusion restreinte n'est ni créée ni complétée chez Microsoft.

**Dossier des nouvelles consultations.** Le réglage du même nom désigne un dossier surveillé. Chaque sous-dossier, ou chaque fichier posé seul, devient une consultation reçue. Elle est relue à chaque passage tant qu'une personne ne l'a pas triée : une pièce ajoutée le lendemain la rejoint. Choisir un dossier distinct de celui des affaires, l'application refuse le même.

**Dans l'application**, l'écran *Documents* d'une affaire donne le lien du dossier partagé et permet d'y déposer des pièces choisies. Une tâche suivie dans Planner ou Jira porte le lien vers sa fiche.

### Microsoft Teams

Les connecteurs Office 365 ont été retirés de Teams : l'annonce passe par un flux Workflows. Dans le canal, ouvrir *Workflows*, choisir le modèle de publication à la réception d'une requête webhook, puis copier l'adresse. Cette adresse contient sa propre signature, elle est donc gardée comme un secret.

### Salesforce

1. *Setup > External Client App Manager > New External Client App*, avec OAuth et le périmètre « Manage user data via APIs (api) ».
2. Activer le flux *Client Credentials* et désigner l'utilisateur d'intégration sous lequel l'application travaille. Lui donner la lecture des opportunités et des comptes, et l'écriture des opportunités si le retour est activé.
3. Reporter l'adresse *My Domain*, la clé et le secret. `login.salesforce.com` ne convient pas à ce flux.

### HubSpot

Créer une application à authentification statique dans la plateforme développeur et l'installer sur le compte. Périmètres : `crm.objects.deals.read`, `crm.objects.companies.read`, `crm.objects.owners.read`, et `crm.objects.deals.write` pour le retour.

### Dynamics 365 Sales

Enregistrer une application dans Entra, créer un secret, puis ajouter un *utilisateur d'application* dans l'environnement Power Platform, avec un rôle de sécurité limité aux opportunités et aux comptes.

### Jira

Choisir un compte de service qui n'accède qu'au projet voulu et créer un jeton d'API. Les champs Échéance, Responsable, Description et Étiquettes doivent figurer sur l'écran de création du type de ticket.

## Une opportunité devient une affaire

Une opportunité du CRM, un message de la boîte des consultations ou un appel entrant arrive dans *Réceptions*. Une personne l'ouvre ou l'écarte avec un motif. L'ouverture reprend les pièces, le client, le montant et la date. Un réglage du connecteur CRM ouvre l'affaire sans passer par cette étape.

Le retour vers le CRM écrit l'étape et le montant, selon la correspondance saisie dans le connecteur. Une ligne vide n'écrit rien. Dynamics 365 reçoit en plus la clôture, gagnée ou perdue. Salesforce et HubSpot closent une opportunité par son étape : l'essai exige donc celles d'une affaire gagnée et d'une affaire perdue.

## Webhook sortant

Requête `POST`, corps JSON. Le destinataire répond par un code 2xx en moins de quinze secondes. Sinon l'envoi est repris, six essais au total.

| En-tête | Contenu |
|---|---|
| `X-Adjugo-Evenement` | Nom de l'événement, par exemple `affaire.remise` |
| `X-Adjugo-Livraison` | Identifiant de l'envoi, identique à chaque reprise : il sert à écarter un doublon |
| `X-Adjugo-Signature` | `t=<horodatage>,v1=<HMAC-SHA256 en hexadécimal de « t.corps »>` |

```json
{
  "evenement": "affaire.remise",
  "le": "2026-12-24T09:12:00.000Z",
  "resume": "Offre remise le 24 décembre",
  "par": "Camille Roussel",
  "entreprise": { "id": "ent_…", "nom": "…" },
  "affaire": { "id": "aff_…", "reference": "AO-2026-014", "nom": "…", "client": "…", "etape": "Remise", "phase": "remise", "etat": "en_cours", "resultat": null, "echeance": "2026-12-24T11:00:00Z", "priorite": "P2", "responsable": { "nom": "…", "courriel": "…" }, "lien": "https://…" },
  "objet": { "type": "affaire", "id": "aff_…" }
}
```

Aucun montant, aucun TJM et aucun contenu de document ne partent : le lien mène à l'application, qui applique les droits. Une affaire à diffusion restreinte n'est transmise que si la connexion l'autorise.

Vérifier la signature en Node.js :

```js
import { createHmac, timingSafeEqual } from 'node:crypto';
export function valide(corps, entete, cle) {
  const t = /t=(\d+)/.exec(entete)?.[1], v1 = /v1=([0-9a-f]{64})/.exec(entete)?.[1];
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const attendu = createHmac('sha256', cle).update(`${t}.${corps}`).digest();
  return timingSafeEqual(attendu, Buffer.from(v1, 'hex'));
}
```

Événements disponibles : `affaire.creee`, `affaire.modifiee`, `affaire.etape`, `affaire.remise`, `affaire.resultat`, `document.ajoute`, `analyse.prete`, `tache.creee`, `tache.affectee`, `tache.avancement`, `tache.relancee`, `livrable.soumis`, `livrable.decide`, `validation.demandee`, `validation.decidee`, `offre.publiee`.

## Webhook entrant

L'enregistrement tire une adresse au hasard, affichée une fois : `https://votre-serveur/api/entrees/<jeton>`. Elle vaut un mot de passe.

```bash
curl -X POST "$ADRESSE" -H 'content-type: application/json' -d '{
  "reference": "VEILLE-88213",
  "titre": "Infogérance des serveurs applicatifs",
  "client": "Syndicat des eaux de la Brenne",
  "echeance": "2027-02-12T12:00:00+01:00",
  "montant": 320000,
  "lien": "https://portail.exemple/88213",
  "fichiers": [{ "nom": "cctp.pdf", "contenu": "<base64>" }]
}'
```

`reference` et `titre` sont obligatoires. Les fichiers font 20 Mo au total, vingt au plus. Deux appels avec la même référence mettent à jour la même réception, tant que personne n'en a décidé. La réponse est `202` avec l'identifiant et le statut. Si une clé de signature est définie, un appel non signé est refusé ; la signature suit le format décrit ci-dessus.

## API

L'API complète est décrite dans [api/routes.md](api/routes.md) et en [OpenAPI 3.1](api/openapi.json), servie aussi sur `/api/openapi.json`. Une clé se crée dans *Administration > Clés d'API* et agit avec les droits du compte choisi.

## Sécurité des appels

- Les secrets sont chiffrés en AES-256-GCM. La clé vient de l'environnement du serveur et ne se trouve pas dans la base.
- Le serveur refuse d'appeler une adresse privée, de boucle locale ou de métadonnées d'hébergeur. Le contrôle porte sur l'adresse réellement atteinte, redirections comprises. `ADJUGO_HOTES_INTERNES` ouvre des hôtes précis.
- Une redirection n'est suivie que pour un téléchargement : ailleurs, elle emporterait un jeton.
- Une réponse de plus de 100 Mo est coupée, une synchronisation s'arrête au bout de quinze minutes, et une liste qui tourne en boucle est interrompue.
- L'exploitant voit l'état de chaque connexion dans *Supervision > Intégrations*, sans les réglages ni les données.

## Ajouter un connecteur

1. **Décrire le service** dans `src/shared/connectors.ts` : usages, champs, droits à accorder, procédure. L'écran de configuration, les contrôles de saisie et l'aide se construisent à partir de cette description.
2. **Écrire l'appel** dans `src/api/integrations/`, avec `remote()` de `http.ts`. Il apporte le renouvellement de jeton, les reprises sur 429 et 5xx, l'attente demandée par l'éditeur et des messages d'erreur en français.
3. **Brancher les usages** : une fonction par usage dans `modules/connectors/sync.ts` (table `SYNCS`), et un essai dans `runner.ts` (table `probesOf`). Une synchronisation reçoit la connexion ouverte, son curseur et un compte rendu à remplir.
4. **Tester sur un double du protocole**, comme dans `tests/api/connecteurs.test.ts`.

Un CRM supplémentaire implémente l'interface `Crm` de `integrations/crm.ts` : opportunités modifiées depuis une date, comptes, étapes, mise à jour. Les trois usages fonctionnent alors sans autre développement.
