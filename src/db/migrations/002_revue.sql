-- Suites de la revue approfondie : identité stable des lignes de chiffrage, mot de passe provisoire, constats liés à une version de document.

-- D'où vient une ligne générée : service du catalogue, abaque ou profil retenu. Un titre se réécrit, cette clé non.
alter table estimate_lines add column source_key text;
-- Lignes retirées par une personne, gardées entières : un recalcul ne les ramène pas, et elles se remettent telles quelles.
alter table estimate_versions add column dropped jsonb not null default '[]';

-- Un mot de passe attribué par un tiers se change à la première connexion.
alter table users add column must_change_password boolean not null default false;

-- Quand le client remplace un document, l'ancienne lecture d'un constat reste consultable à côté de la nouvelle.
alter table findings add column superseded jsonb;

-- Deux services ajoutés au catalogue livré. Une base neuve les reçoit avec le reste du référentiel, d'où la condition.
insert into service_catalog (id, code, name, category, description, driver, nature, low, likely, high, profile_key, seniority, source, position)
select v.id, v.code, v.name, v.category, v.description, v.driver, 'recurrent', v.low, v.likely, v.high, v.profile_key, 'confirme', 'Catalogue de démonstration, à recaler sur les contrats du cabinet', 100 + v.rank
from (values
  ('srv_exp04', 'EXP-04', 'Tenue des environnements et mises en production', 'Exploitation', 'Rafraîchissement des données, livraisons, mises en production et contrôle de cohérence entre environnements.', 'environnements', 0.3::double precision, 0.5::double precision, 0.9::double precision, 'ingenieur_systeme', 1),
  ('srv_sup04', 'SUP-04', 'Présence au-delà de la plage standard', 'Support', 'Présence d’une personne en dehors de 8 h à 18 h, du lundi au vendredi. Une heure par semaine représente 4,3 heures par mois, soit 0,6 jour.', 'plage_service', 0.5, 0.6, 0.8, 'technicien_support', 2)
) as v (id, code, name, category, description, driver, low, likely, high, profile_key, rank)
where exists (select 1 from service_catalog) and not exists (select 1 from service_catalog s where s.code = v.code);
