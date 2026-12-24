# Cahier des charges technique – Plateforme de données
Société Solvène Énergies

## A. Situation
Solvène Énergies exploite 46 parcs solaires. Les données de production arrivent dans quatre outils différents, sans rapprochement possible.

## B. Cible
### B.1 Collecte
Collecte quotidienne des fichiers des onduleurs (CSV, 3 millions de lignes par jour).
Connexion à l'ERP Sage X3 par API.
Contrôles de cohérence paramétrables ; rejet des fichiers non conformes avec notification de l'exploitant.
### B.2 Stockage
Historique de 5 ans en ligne, 10 ans en archive.
Région Azure France Centre imposée.
### B.3 Restitution
Tableaux de bord Power BI pour 85 utilisateurs, dont 12 administrateurs.
Rafraîchissement toutes les 15 minutes.
Export Excel de chaque vue.
### B.4 Sécurité
SSO Entra ID. MFA pour les administrateurs. Journal des accès conservé 1 an.

## C. Exploitation
Support N2/N3 en jours ouvrés 9h-18h. GTI 2 h ouvrées, GTR 1 jour ouvré pour les incidents bloquants. RPO 24 h, RTO 48 h.
Disponibilité : 99,5 %.

## D. Conditions
Forfait. Démarrage souhaité mi-mars 2027. Durée maximale du projet : 7 mois.
Budget maximum 280 k€ HT, licences comprises.
Option : application mobile pour les techniciens.
Non inclus : fourniture des capteurs, réseau des sites.

## E. Réponse
Réponse par courriel à achats@solvene.example, au plus tard le 26 janvier 2027.
Contenu : compréhension du besoin, architecture proposée, planning, équipe, prix détaillé par lot.
