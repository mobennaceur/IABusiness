-- Imports de référentiels et d'historiques : le fichier lu, la correspondance des colonnes, le compte rendu ligne à ligne.
create table imports (
  id text primary key,
  kind text not null,
  affair_id text references affairs(id) on delete cascade,
  file_name text not null,
  blob_key text, -- vidé une fois la durée de conservation passée
  sheet text,
  headers jsonb not null default '[]',
  mapping jsonb not null default '{}', -- colonne attendue -> rang dans le fichier
  rows jsonb not null default '[]',
  first_line int not null default 2,
  attachments jsonb not null default '[]',
  status text not null default 'a_verifier' check (status in ('a_verifier', 'importe', 'annule')),
  duplicates text not null default 'ignorer' check (duplicates in ('ignorer', 'completer', 'remplacer')),
  counts jsonb not null default '{}',
  rejected jsonb not null default '[]', -- lignes refusées à l'application, avec leur motif
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
select app_cloisonner('imports');
select app_relier('imports');
create index imports_recent on imports(tenant_id, created_at);

-- Rappels par courriel : une notification déjà envoyée ne repart pas.
alter table notifications add column mailed_at timestamptz;

-- Sauvegardes et restaurations : l'archive se construit et se reçoit par morceaux, sans jamais tenir entière en mémoire.
create table transfers (
  id text primary key,
  kind text not null check (kind in ('sauvegarde', 'restauration')),
  status text not null default 'en_attente' check (status in ('reception', 'en_attente', 'en_cours', 'pret', 'termine', 'echec')),
  name text not null,
  size bigint not null default 0,     -- octets rangés jusqu'ici
  expected bigint,                    -- octets annoncés, pour un envoi
  parts jsonb not null default '[]',  -- fichiers qui portent les morceaux, dans l'ordre
  progress int not null default 0,
  step text,
  error text,
  stats jsonb not null default '{}',
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  expires_at timestamptz not null
);
select app_cloisonner('transfers');
select app_relier('transfers');
create index transfers_recent on transfers(tenant_id, created_at);

