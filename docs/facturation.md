# Facturation et licences

Une licence coûte **15 € hors taxes par utilisateur actif et par mois**. Vingt licences donnent 300 € HT, soit 360 € TTC avec une TVA à 20 %. Le prix public se modifie dans la console d'exploitation ; un abonnement garde le sien tant qu'il n'est pas changé.

Est facturé un compte **actif et sous licence**. Un compte sans licence existe, reste affecté à ses travaux passés, et n'ouvre aucun écran de travail.

## Vie d'un abonnement

```mermaid
stateDiagram-v2
  [*] --> essai: entreprise ouverte, 30 jours
  essai --> active: abonnement commandé, effet au terme de l'essai
  essai --> lecture_seule: essai terminé sans commande, aucune facture
  active --> impayee: une facture dépasse son échéance
  impayee --> active: règlement complet
  impayee --> suspendue: 30 jours de retard, lecture et export seulement
  suspendue --> active: règlement complet
  active --> resiliee: demande de résiliation, effet à la fin de la période payée
  resiliee --> supprimee: 90 jours plus tard, contenu effacé, factures gardées
```

Ces délais se règlent dans *Réglages > Règles de facturation*.

## Calcul d'une facture

La période est mensuelle et part du premier jour payé : un abonnement ouvert le 14 se renouvelle le 14. Un 31 se ramène au dernier jour des mois courts, puis revient au 31.

| Situation | Effet |
|---|---|
| Renouvellement | Licences actives au jour du renouvellement × prix unitaire, à échoir |
| Licence ajoutée en cours de période | Prorata au jour, compté sur la facture suivante : 15 € × jours restants ÷ jours de la période |
| Licence retirée en cours de période | Rien à rembourser : la place reste disponible jusqu'à l'échéance, puis disparaît de la facture |
| Personne remplacée le même mois | La place payée sert au remplaçant, sans supplément |
| Suspension | Aucune période n'est facturée pendant l'interruption ; une nouvelle commence à la réouverture |
| Fin d'abonnement | Une dernière facture ne reprend que les proratas en attente. Elle est relancée comme les autres |
| Commande annulée avant la fin de l'essai | Aucune facture |
| Entreprise ouverte sans essai | Première facture dès le lendemain, pour les licences du premier jour |
| Changement de tarif | La période en cours garde son prix, proratas compris |

**Exemple.** Vingt licences du 1er au 31 mars, deux ajoutées le 17 mars. La facture d'avril porte 22 × 15,00 € = 330,00 €, plus 2 × 7,26 € de prorata (15 jours sur 31), soit 344,52 € HT et 413,42 € TTC.

Les montants sont tenus en centimes entiers. La TVA se calcule sur le total hors taxes. Un client d'un autre pays de l'Union identifié à la TVA est facturé en autoliquidation ; hors de l'Union, sans TVA française, avec la mention correspondante.

## Factures

- Le numéro n'est attribué qu'à l'émission, dans une suite continue par année (`F2026-00001`). Les avoirs ont la leur (`A2026-00001`).
- Une facture émise ne se modifie plus. La seule correction possible est un avoir, total ou partiel.
- Une facture dont une mention obligatoire manque, côté émetteur ou côté client, reste en attente. La console dit ce qu'il faut compléter. Si c'est au client de le faire, il est averti, puis les délais habituels de suspension s'appliquent.
- La TVA, l'identité du client et les mentions sont relevées au jour de l'émission. Le PDF émis est conservé avec son empreinte : une nouvelle demande rend le même fichier.
- Plusieurs avoirs partiels soldent une facture au centime près.
- Une facture libre, préparée par l'exploitant, n'est émise que par lui. Le client en est prévenu par courriel.
- Trois relances partent par courriel, à 3, 10 et 20 jours de retard.

Le PDF est au format **Factur-X, profil EN 16931** : il porte en pièce jointe les mêmes données au format XML. Les 32 factures de la démonstration et sept cas types (facture simple, prorata, remise, avoir total, avoir partiel, client de l'Union, client hors Union) sont conformes au schéma, aux règles européennes et aux règles françaises de la facturation électronique. La conformité PDF/A-3 n'a pas été certifiée par un outil tiers.

**Ce que l'application ne fait pas.** La transmission des factures électroniques passe en France par une plateforme agréée. Adjugo produit le fichier, il ne le transmet pas : raccorder l'éditeur à la plateforme de son choix.

## Règlement

**Virement**, toujours possible : l'exploitant enregistre le règlement reçu, en une ou plusieurs fois.

**Carte ou prélèvement SEPA**, si Stripe est branché dans *Réglages > Paiement en ligne* :

1. Créer une clé secrète dans Stripe, limitée si possible aux paiements, clients et remboursements.
2. Déclarer dans Stripe un point d'appel vers `https://votre-serveur/api/paiement/stripe`, pour les événements `payment_intent.succeeded`, `payment_intent.processing`, `payment_intent.payment_failed` et `charge.refunded`.
3. Reporter la clé et le secret de signature dans la console. L'enregistrement appelle Stripe et indique s'il s'agit d'un compte de test.

Le client paie sur la page hébergée par Stripe : aucune carte ne traverse l'application. Le moyen enregistré sert ensuite aux échéances suivantes. Chaque appel de Stripe est vérifié par sa signature et reconnu s'il arrive deux fois.

| Situation | Ce que fait l'application |
|---|---|
| Annonce tardive, « en cours » ou « refusé », après un règlement reçu | Le règlement reste acquis |
| Remboursement partiel | Seul le montant remboursé est retiré |
| Page de paiement ouverte deux fois | La même page est rouverte |
| Montant reçu supérieur au dû | Le trop-perçu est signalé et reporté sur la facture suivante |
| Prélèvement refusé | Nouvel essai à dates fixes, le client prévenu à chaque fois |
| Prélèvement resté sans réponse | Rejoué avec la même clé : Stripe ne prélève qu'une fois |

L'intégration a été testée sur un double du protocole de Stripe. **Aucun compte Stripe réel n'a été utilisé** : jouer un paiement complet en mode test avant l'ouverture du service.

Un autre prestataire se branche en implémentant l'interface `PaymentProvider` de `src/api/modules/platform/payments.ts`.

## Où cela se passe

| Qui | Où | Quoi |
|---|---|---|
| Administrateur de l'entreprise | *Abonnement* | Licences, coût du mois prochain, plafond, coordonnées, factures, paiement, résiliation |
| Exploitant | Console, *Entreprises clientes*, *Factures*, *Réglages* | Ouverture, suspension, facture libre, avoir, règlement, relances |
| Serveur | Toutes les trente minutes, une fois par jour et par entreprise | Renouvellements, émissions, relances, suspensions, suppressions |

Le cycle rattrape seul un arrêt prolongé : les échéances passées sont rejouées une par une, à leur date. Relancé le même jour, il ne facture rien de plus. Une suppression qui échoue n'empêche pas les suivantes.

## Vérification

`tests/api/facturation.test.ts` couvre le prix (20 licences, 300 € HT), les proratas, les fins de mois, la numérotation, les avoirs, la TVA, le plafond de licences, les relances, la suspension, la reprise, la résiliation, la suppression et les événements de Stripe reçus deux fois.
