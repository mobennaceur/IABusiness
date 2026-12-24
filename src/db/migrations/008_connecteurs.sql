-- Connecteurs : connexions, synchronisations, liens avec les objets externes, événements sortants, réceptions, connexion unique.
create table connections (
  id text primary key,
  kind text not null,
  name text not null,
  settings jsonb not null default '{}', -- valeurs non secrètes
  secrets jsonb not null default '{}',  -- valeurs chiffrées par le coffre du serveur
  uses jsonb not null default '[]',     -- usages ouverts
  events jsonb not null default '[]',   -- événements envoyés
  status text not null default 'a_configurer' check (status in ('a_configurer', 'a_verifier', 'operationnelle', 'en_erreur', 'suspendue')),
  checks jsonb not null default '[]',   -- résultat du dernier essai, usage par usage
  checked_at timestamptz,
  last_error text,
  entry_hash text unique,               -- empreinte du jeton d'une adresse d'entrée
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table connection_syncs (
  id text primary key,
  connection_id text not null references connections(id) on delete cascade,
  task text not null,
  every_minutes int check (every_minutes between 5 and 10080), -- vide : à la demande
  cursor jsonb,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text
);
create table connection_runs (
  id text primary key,
  connection_id text not null references connections(id) on delete cascade,
  task text not null,
  trigger text not null default 'manuel' check (trigger in ('manuel', 'planifie', 'workflow')),
  status text not null default 'en_cours' check (status in ('en_cours', 'terminee', 'partielle', 'echec')),
  read_count int not null default 0,
  created_count int not null default 0,
  updated_count int not null default 0,
  skipped_count int not null default 0,
  failed_count int not null default 0,
  message text,
  lines jsonb not null default '[]',
  requested_by text references users(id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index connection_runs_recent on connection_runs(connection_id, started_at);
-- Un objet de l'application et son double chez l'éditeur. L'empreinte évite de renvoyer ce qui n'a pas changé.
create table external_links (
  id text primary key,
  connection_id text not null references connections(id) on delete cascade,
  object_type text not null,
  object_id text not null,
  affair_id text references affairs(id) on delete cascade,
  external_id text not null,
  external_url text,
  stamp text,
  data jsonb not null default '{}',
  synced_at timestamptz not null default now()
);
create unique index external_links_object on external_links(connection_id, object_type, object_id);
create index external_links_remote on external_links(connection_id, object_type, external_id);
create index external_links_affair on external_links(affair_id);
create table event_queue (
  id text primary key default 'evt_' || replace(gen_random_uuid()::text, '-', ''),
  at timestamptz not null default now(),
  action text not null,
  object_type text not null,
  object_id text,
  affair_id text,
  actor text,
  summary text not null,
  claimed_at timestamptz
);
create table deliveries (
  id text primary key,
  connection_id text not null references connections(id) on delete cascade,
  event text not null,
  affair_id text references affairs(id) on delete cascade,
  payload jsonb not null,
  status text not null default 'en_attente' check (status in ('en_attente', 'livree', 'echec')),
  attempts int not null default 0,
  response_status int,
  response_excerpt text,
  duration_ms int,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index deliveries_recent on deliveries(connection_id, created_at);
-- Consultations arrivées par un connecteur, en attente d'une décision : ouvrir une affaire ou l'écarter.
create table intake (
  id text primary key,
  connection_id text references connections(id) on delete set null,
  source text not null,
  external_id text not null,
  external_url text,
  title text not null,
  client_name text,
  sender text,
  summary text,
  amount double precision,
  due_at timestamptz,
  received_at timestamptz not null default now(),
  data jsonb not null default '{}',
  files jsonb not null default '[]',
  status text not null default 'a_traiter' check (status in ('a_traiter', 'convertie', 'ecartee')),
  affair_id text references affairs(id) on delete set null,
  decided_by text references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text
);
create index intake_status on intake(status, received_at);

do $$
declare t text;
begin
  foreach t in array array['connections', 'connection_syncs', 'connection_runs', 'external_links', 'event_queue', 'deliveries', 'intake'] loop perform app_cloisonner(t::regclass); end loop;
  foreach t in array array['connections', 'connection_syncs', 'connection_runs', 'external_links', 'event_queue', 'deliveries', 'intake'] loop perform app_relier(t::regclass); end loop;
end $$;
create unique index connection_syncs_task on connection_syncs (tenant_id, connection_id, task);
create unique index intake_origin on intake (tenant_id, source, external_id);

-- L'exploitant voit qu'un connecteur existe et comment il se porte, sans ses réglages ni ses secrets.
create policy exploitation on connections for select to app_plateforme using (true);
grant select (id, tenant_id, kind, uses, status, checked_at, last_error, entry_hash, created_at) on connections to app_plateforme;
create policy exploitation on connection_syncs for select to app_plateforme using (true);
grant select (id, tenant_id, connection_id, task, every_minutes, next_run_at, last_run_at, last_status) on connection_syncs to app_plateforme;
create policy exploitation on connection_runs for select to app_plateforme using (true);
grant select (id, tenant_id, connection_id, task, trigger, status, read_count, created_count, updated_count, failed_count, message, started_at, finished_at) on connection_runs to app_plateforme;
create policy exploitation on event_queue for select to app_plateforme using (true);
grant select (tenant_id, at, claimed_at) on event_queue to app_plateforme;
create policy exploitation on deliveries for select to app_plateforme using (true);
grant select (id, tenant_id, connection_id, event, status, attempts, response_status, created_at, delivered_at) on deliveries to app_plateforme;

-- Le journal est la source des événements : tout ce qui s'y inscrit peut partir vers un système externe, dans la même transaction.
create function journal_vers_evenements() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.reprise', true), '') = 'oui' then return new; end if;
  if exists (select 1 from connections where status = 'operationnelle' and jsonb_array_length(events) > 0) then
    insert into event_queue (tenant_id, action, object_type, object_id, affair_id, actor, summary) values (new.tenant_id, new.action, new.object_type, new.object_id, new.affair_id, new.actor_label, new.summary);
  end if;
  return new;
end $$;
create trigger journal_evenements after insert on audit_log for each row execute function journal_vers_evenements();

-- Connexion unique : aller-retour chez le fournisseur d'identité. Table de l'installation, sans donnée personnelle.
create table sso_attempts (
  id text primary key, -- empreinte de l'état
  tenant_id text not null references tenants(id) on delete cascade,
  nonce text not null,
  verifier text not null,
  back text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table sso_attempts enable row level security;
create policy exploitation on sso_attempts to app_plateforme using (true) with check (true);
grant select, insert, delete on sso_attempts to app_plateforme;
create unique index users_sso on users (tenant_id, sso_subject) where sso_subject is not null;

-- Les quatre emplacements de la première version n'étaient reliés à rien, sauf la plateforme de compétences : son adresse est reprise, son secret est à saisir de nouveau dans le coffre.
insert into connections (id, tenant_id, kind, name, settings, uses, status, created_at)
  select id, tenant_id, 'competences', name, jsonb_build_object('adresse', base_url, 'enTete', coalesce(auth_header, 'Authorization')), '["consultants"]', case when secret is null then 'a_verifier' else 'a_configurer' end, now() from integrations where key = 'competences' and base_url is not null;
drop table integrations;
