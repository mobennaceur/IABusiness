-- Plusieurs entreprises clientes sur une même installation. Chaque ligne appartient à une entreprise et la base elle-même refuse
-- qu'une entreprise lise, écrive ou référence une ligne d'une autre : sécurité au niveau des lignes, clés étrangères composites, rôles SQL séparés.

-- Rôles ------------------------------------------------------------------------------------------
-- app_entreprise : tout le travail d'une entreprise, borné à ses lignes. app_plateforme : exploitation du service, sans accès au contenu des dossiers.
do $$
begin
  begin create role app_entreprise nologin; exception when duplicate_object or unique_violation then null; end;
  begin create role app_plateforme nologin; exception when duplicate_object or unique_violation then null; end;
  -- Depuis PostgreSQL 16, créer un rôle ne suffit plus pour le prendre : l'option se demande explicitement.
  begin execute format('grant app_entreprise, app_plateforme to %I with inherit false, set true', current_user);
  exception when others then begin execute format('grant app_entreprise, app_plateforme to %I', current_user); exception when others then null; end; end;
end $$;
grant usage on schema public to app_entreprise, app_plateforme;

-- Entreprises clientes ---------------------------------------------------------------------------
create table tenants (
  id text primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  kind text not null default 'client' check (kind in ('client', 'demonstration')),
  status text not null default 'essai' check (status in ('essai', 'active', 'suspendue', 'resiliee')),
  status_since timestamptz not null default now(),
  status_reason text,
  trial_ends_on date,
  sector text,
  size_label text,
  country text not null default 'FR',
  logo_key text,
  quotas jsonb not null default '{}',
  features jsonb not null default '{}', -- fonctions coupées ou ouvertes pour cette entreprise ; une fonction absente suit le réglage général
  notes text, -- note interne de l'exploitant
  maintenance text, -- opération qui suspend les écritures, le temps d'une restauration
  purge_on date,
  purged_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text
);

-- Exploitation de la plateforme ------------------------------------------------------------------
-- Demandes d'essai en attente : aucune entreprise ne s'ouvre avant que l'adresse soit vérifiée. L'identifiant est l'empreinte du jeton envoyé.
create table signups (
  id text primary key,
  email text not null,
  request jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index signups_email on signups(email, created_at);
create table platform_users (
  id text primary key,
  email text not null,
  first_name text not null,
  last_name text not null,
  role text not null default 'exploitation' check (role in ('proprietaire', 'exploitation', 'facturation', 'support')),
  password_hash text,
  must_change_password boolean not null default false,
  totp_secret text,
  totp_confirmed_at timestamptz,
  totp_step bigint not null default 0, -- dernier code accepté : il ne sert qu'une fois
  recovery_codes jsonb not null default '[]',
  active boolean not null default true,
  failed_logins int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index platform_users_email on platform_users (lower(email));
create table platform_sessions (
  id text primary key,
  user_id text not null references platform_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  user_agent text,
  ip text
);
create table platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
create table platform_log (
  seq bigint primary key,
  at timestamptz not null default now(),
  actor_id text,
  actor_label text,
  action text not null,
  object_type text not null,
  object_id text,
  tenant_ref text,
  summary text not null,
  details jsonb,
  request_id text,
  prev_hash text,
  hash text not null
);
create index platform_log_tenant on platform_log(tenant_ref, seq);
create table error_events (
  id text primary key,
  fingerprint text not null unique,
  tenant_ref text,
  source text not null, -- api, travail, connecteur, agent
  place text not null,
  message text not null,
  detail text,
  occurrences int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);
create index error_events_last on error_events(last_at);

-- Abonnements et facturation ---------------------------------------------------------------------
create table plans (
  id text primary key,
  key text not null unique,
  name text not null,
  description text,
  unit_amount_cents int not null check (unit_amount_cents >= 0), -- hors taxes, par licence et par mois
  currency text not null default 'EUR',
  trial_days int not null default 30,
  quotas jsonb not null default '{}',
  active boolean not null default true,
  position int not null default 0
);
create table billing_profiles (
  tenant_id text primary key references tenants(id) on delete cascade,
  legal_name text,
  registration text, -- SIREN ou équivalent
  vat_number text,
  address_line1 text,
  address_line2 text,
  postal_code text,
  city text,
  country text not null default 'FR',
  email text,
  purchase_order text,
  payment_method text not null default 'virement' check (payment_method in ('virement', 'carte', 'prelevement')),
  provider text,
  provider_customer text,
  provider_method text,
  updated_at timestamptz not null default now()
);
create table subscriptions (
  id text primary key,
  tenant_id text not null unique references tenants(id) on delete cascade,
  plan_id text not null references plans(id),
  status text not null default 'essai' check (status in ('essai', 'active', 'impayee', 'suspendue', 'resiliee')),
  unit_amount_cents int not null check (unit_amount_cents >= 0),
  started_on date not null,
  period_start date not null,
  period_end date not null, -- dernier jour inclus
  period_amount_cents int, -- prix de la période en cours : un nouveau tarif attend la suivante
  billed_until date, -- dernier jour facturé ; vide tant que la première période ne l'est pas
  paid_seats int not null default 0, -- licences déjà facturées sur la période en cours
  seat_limit int, -- plafond choisi par l'entreprise ; vide : pas de plafond
  activated_at timestamptz, -- commande confirmée par l'entreprise ; pendant l'essai, elle prend effet à son terme
  cancel_at_period_end boolean not null default false,
  cancel_requested_at timestamptz,
  cancel_reason text,
  ended_on date,
  notice_level int not null default 0, -- avis de fin d'essai déjà envoyés
  updated_at timestamptz not null default now(),
  check (period_start <= period_end)
);
create table seat_events (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  at timestamptz not null default now(),
  on_day date not null,
  user_id text,
  user_label text,
  delta int not null check (delta <> 0),
  seats_after int not null,
  billable_days int not null default 0, -- jours restants à facturer au prorata, zéro si la place était déjà payée
  period_days int not null default 0,
  unit_amount_cents int not null default 0,
  invoiced_id text,
  reason text not null
);
create index seat_events_tenant on seat_events(tenant_id, at);
create table invoices (
  id text primary key,
  tenant_id text not null references tenants(id),
  number text unique, -- attribué à l'émission, suite continue
  kind text not null default 'facture' check (kind in ('facture', 'avoir')),
  status text not null default 'brouillon' check (status in ('brouillon', 'emise', 'payee', 'annulee')),
  corrects_id text references invoices(id),
  reason text,
  issued_on date,
  due_on date,
  period_start date,
  period_end date,
  currency text not null default 'EUR',
  net_cents bigint not null default 0,
  vat_rate double precision not null default 20,
  vat_cents bigint not null default 0,
  total_cents bigint not null default 0,
  paid_cents bigint not null default 0,
  credited_cents bigint not null default 0, -- montant repris par des avoirs
  vat_note text,
  seller jsonb not null default '{}', -- mentions figées à l'émission
  buyer jsonb not null default '{}',
  payment_link text,
  provider text,
  provider_ref text,
  reminder_level int not null default 0,
  last_reminder_on date,
  manual boolean not null default false, -- préparée par l'exploitant : le cycle ne l'émet pas à sa place
  drafted_on date not null default current_date,
  charge_attempts int not null default 0, -- prélèvements refusés
  next_charge_on date, -- prochain prélèvement prévu
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index invoices_tenant on invoices(tenant_id, issued_on);
create table invoice_lines (
  id text primary key,
  invoice_id text not null references invoices(id) on delete cascade,
  tenant_id text not null references tenants(id),
  position int not null,
  label text not null,
  detail text,
  quantity double precision not null,
  unit_cents bigint not null,
  net_cents bigint not null
);
create table payments (
  id text primary key,
  tenant_id text not null references tenants(id),
  invoice_id text references invoices(id),
  received_on date not null,
  amount_cents bigint not null check (amount_cents <> 0),
  refunded_cents bigint not null default 0 check (refunded_cents = 0 or refunded_cents between 0 and amount_cents),
  method text not null check (method in ('virement', 'carte', 'prelevement', 'cheque', 'autre', 'report')), -- report : trop-perçu passé d'une facture à une autre
  reference text,
  provider text,
  provider_ref text,
  status text not null default 'recu' check (status in ('recu', 'en_cours', 'refuse', 'rembourse')),
  note text,
  created_by text,
  created_at timestamptz not null default now()
);
create unique index payments_provider on payments(provider, provider_ref) where provider_ref is not null;
create index payments_invoice on payments(invoice_id);
-- Le document remis au client, tel qu'il est parti : il se relit, il ne se recalcule pas.
create table invoice_files (
  invoice_id text primary key references invoices(id),
  tenant_id text not null references tenants(id),
  name text not null,
  sha256 text not null,
  bytes bytea not null,
  created_at timestamptz not null default now()
);
create table provider_events (
  id text primary key, -- identifiant du prestataire : un événement reçu deux fois n'est traité qu'une fois
  provider text not null,
  type text not null,
  tenant_ref text,
  received_at timestamptz not null default now(),
  handled_at timestamptz,
  outcome text,
  payload jsonb not null
);
-- Une facture émise ne se modifie plus : seuls son règlement, ses relances et son lien de paiement évoluent.
create function hors_reprise() returns boolean language sql stable as $$ select coalesce(current_setting('app.reprise', true), '') <> 'oui' $$;
create function invoices_figees() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.number is not null and hors_reprise() then raise exception 'Une facture émise ne se supprime pas : elle se corrige par un avoir.' using errcode = 'insufficient_privilege'; end if;
    return old;
  end if;
  if old.number is null or not hors_reprise() then return new; end if;
  if (new.number, new.kind, new.tenant_id, new.corrects_id, new.reason, new.issued_on, new.due_on, new.period_start, new.period_end, new.net_cents, new.vat_rate, new.vat_cents, new.total_cents, new.vat_note, new.seller, new.buyer, new.currency)
    is distinct from (old.number, old.kind, old.tenant_id, old.corrects_id, old.reason, old.issued_on, old.due_on, old.period_start, old.period_end, old.net_cents, old.vat_rate, old.vat_cents, old.total_cents, old.vat_note, old.seller, old.buyer, old.currency)
  then raise exception 'Une facture émise ne se modifie pas : elle se corrige par un avoir.' using errcode = 'insufficient_privilege'; end if;
  -- Le montant réglé et le montant repris se déduisent des règlements et des avoirs : ils ne se saisissent pas.
  if new.paid_cents <> old.paid_cents and new.paid_cents <> (select coalesce(sum(amount_cents - refunded_cents), 0) from payments where invoice_id = new.id and status in ('recu', 'rembourse')) then raise exception 'Le montant réglé ne correspond pas aux règlements enregistrés.' using errcode = 'insufficient_privilege'; end if;
  if new.credited_cents <> old.credited_cents and new.credited_cents <> (select coalesce(-sum(total_cents), 0) from invoices where corrects_id = new.id and number is not null) then raise exception 'Le montant repris ne correspond pas aux avoirs émis.' using errcode = 'insufficient_privilege'; end if;
  return new;
end $$;
create trigger invoices_figees before update or delete on invoices for each row execute function invoices_figees();
create function invoice_lines_figees() returns trigger language plpgsql as $$
begin
  if hors_reprise() and exists (select 1 from invoices where id in (case when tg_op <> 'INSERT' then old.invoice_id end, case when tg_op <> 'DELETE' then new.invoice_id end) and number is not null) then
    raise exception 'Les lignes d’une facture émise ne changent pas : elle se corrige par un avoir.' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger invoice_lines_figees before insert or update or delete on invoice_lines for each row execute function invoice_lines_figees();
-- Un règlement reçu ne change plus que par un remboursement ; une tentative en cours ou refusée peut encore aboutir.
create function payments_figes() returns trigger language plpgsql as $$
begin
  if not hors_reprise() then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then raise exception 'Un règlement enregistré ne se supprime pas.' using errcode = 'insufficient_privilege'; end if;
  if (new.id, new.tenant_id, new.invoice_id, new.method, new.provider, new.provider_ref) is distinct from (old.id, old.tenant_id, old.invoice_id, old.method, old.provider, old.provider_ref)
    or (old.status in ('recu', 'rembourse') and ((new.amount_cents, new.received_on) is distinct from (old.amount_cents, old.received_on) or new.status not in ('recu', 'rembourse') or new.refunded_cents < old.refunded_cents))
  then raise exception 'Un règlement reçu ne se modifie pas : il se rembourse.' using errcode = 'insufficient_privilege'; end if;
  return new;
end $$;
create trigger payments_figes before update or delete on payments for each row execute function payments_figes();
create function invoice_files_figes() returns trigger language plpgsql as $$
begin
  if hors_reprise() then raise exception 'Le document d’une facture émise ne change pas.' using errcode = 'insufficient_privilege'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger invoice_files_figes before update or delete on invoice_files for each row execute function invoice_files_figes();

-- Mesure de l'usage : un compteur par jour, tenu au fil des actions ---------------------------------
create table usage_counters (
  tenant_id text not null references tenants(id) on delete cascade,
  day date not null,
  metric text not null,
  value double precision not null default 0,
  primary key (tenant_id, day, metric)
);

-- Cloisonnement -----------------------------------------------------------------------------------
-- Rattache une table à l'entreprise courante : colonne, unicité (entreprise, identifiant), politique d'accès, droits.
-- Le compte propriétaire des tables n'est pas borné : il ne sert qu'aux migrations et aux contrôles. Toute demande tourne sous « app_entreprise » ou « app_plateforme ».
create function app_cloisonner(t regclass) returns void language plpgsql as $$
declare has_id boolean; nom text := (select relname from pg_class where oid = t);
begin
  if not exists (select 1 from pg_attribute where attrelid = t and attname = 'tenant_id' and not attisdropped) then
    execute format('alter table %s add column tenant_id text not null default nullif(current_setting(''app.tenant'', true), '''') references tenants(id) on delete cascade', t);
  end if;
  select exists (select 1 from pg_attribute where attrelid = t and attname = 'id' and not attisdropped) into has_id;
  if has_id then execute format('alter table %s add constraint %I unique (tenant_id, id)', t, nom || '_entreprise');
  else execute format('create index %I on %s (tenant_id)', nom || '_entreprise', t); end if;
  execute format('alter table %s enable row level security', t);
  execute format('create policy cloison on %s to app_entreprise using (tenant_id = current_setting(''app.tenant'', true)) with check (tenant_id = current_setting(''app.tenant'', true))', t);
  execute format('grant select, insert, update, delete on %s to app_entreprise', t);
end $$;
-- Une clé étrangère ne regarde pas la politique d'accès de la table visée. Elle porte donc aussi l'entreprise : une ligne ne peut pas en désigner une d'une autre entreprise.
create function app_relier(t regclass) returns void language plpgsql as $$
declare k record; col text; ref text; suite text;
begin
  for k in select c.oid, c.conname, c.confrelid, c.conkey, c.confkey, c.confdeltype from pg_constraint c where c.contype = 'f' and c.conrelid = t and array_length(c.conkey, 1) = 1
    and exists (select 1 from pg_attribute a where a.attrelid = c.confrelid and a.attname = 'tenant_id' and not a.attisdropped) and c.confrelid <> 'tenants'::regclass loop
    select attname into col from pg_attribute where attrelid = t and attnum = k.conkey[1];
    select attname into ref from pg_attribute where attrelid = k.confrelid and attnum = k.confkey[1];
    if col = 'tenant_id' or ref <> 'id' then continue; end if;
    suite := case k.confdeltype when 'c' then ' on delete cascade' when 'n' then format(' on delete set null (%I)', col) when 'r' then ' on delete restrict' else '' end;
    execute format('alter table %s drop constraint %I', t, k.conname);
    execute format('alter table %s add constraint %I foreign key (tenant_id, %I) references %s (tenant_id, id)%s', t, k.conname, col, k.confrelid::regclass, suite);
  end loop;
end $$;

-- Liens d'invitation et de réinitialisation : seule l'empreinte du jeton est gardée, il sert une fois.
create table account_tokens (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null check (kind in ('invitation', 'reinitialisation')),
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
-- Courriels à envoyer. La file garde une trace de ce qui est parti, et de ce qui n'a pas pu l'être.
create table outbox (
  id text primary key,
  recipient text not null,
  user_id text references users(id) on delete set null,
  kind text not null,
  subject text not null,
  body text not null,
  link text,
  status text not null default 'en_attente' check (status in ('en_attente', 'envoye', 'echec', 'sans_envoi')),
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_status on outbox(status, created_at);

-- Reprise d'une installation existante : ses données deviennent celles d'une première entreprise.
insert into tenants (id, slug, name, kind, status)
select 'org_initiale', 'organisation', coalesce((select value->>'name' from settings where key = 'cabinet'), 'Mon entreprise'), 'client', 'active' where exists (select 1 from settings) or exists (select 1 from users) or exists (select 1 from service_catalog);
select set_config('app.tenant', 'org_initiale', true) where exists (select 1 from tenants);

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename not in ('schema_migrations', 'tenants', 'platform_users', 'platform_sessions', 'platform_settings', 'platform_log', 'error_events', 'plans', 'billing_profiles', 'subscriptions', 'seat_events', 'invoices', 'invoice_lines', 'invoice_files', 'payments', 'provider_events', 'usage_counters', 'signups') order by tablename loop
    perform app_cloisonner(t::regclass);
  end loop;
end $$;

-- L'unicité vaut désormais dans une entreprise : deux clients peuvent avoir chacun leur division « INF ».
alter table settings drop constraint settings_pkey, add primary key (tenant_id, key);
alter table divisions drop constraint divisions_code_key, add constraint divisions_code_key unique (tenant_id, code);
alter table activities drop constraint activities_key_key, add constraint activities_key_key unique (tenant_id, key);
alter table roles drop constraint roles_key_key, add constraint roles_key_key unique (tenant_id, key);
alter table users drop constraint users_email_key;
create unique index users_email on users (tenant_id, lower(email));
create index users_email_partout on users (lower(email));
alter table affairs drop constraint affairs_reference_key, add constraint affairs_reference_key unique (tenant_id, reference);
alter table profiles drop constraint profiles_key_key, add constraint profiles_key_key unique (tenant_id, key);
alter table effort_references drop constraint effort_references_key_key, add constraint effort_references_key_key unique (tenant_id, key);
alter table service_catalog drop constraint service_catalog_code_key, add constraint service_catalog_code_key unique (tenant_id, code);
alter table integrations drop constraint integrations_key_key, add constraint integrations_key_key unique (tenant_id, key);
drop index clients_name;
create unique index clients_name on clients (tenant_id, lower(name));
drop index consultants_external;
create unique index consultants_external on consultants (tenant_id, source, external_ref) where external_ref is not null;
alter table audit_log drop constraint audit_log_pkey, add primary key (tenant_id, seq);

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity loop
    perform app_relier(t::regclass);
  end loop;
end $$;

create or replace function audit_log_fige() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.reprise', true), '') <> 'oui' then
    raise exception 'Une entrée du journal ne se modifie pas.' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger platform_log_immuable before update or delete on platform_log for each row execute function audit_log_fige();

-- Comptes : licence, identité visuelle, double authentification ----------------------------------
alter table users
  add column licensed boolean not null default true,
  add column phone text,
  add column photo_key text,
  add column presence text not null default 'disponible' check (presence in ('disponible', 'occupe', 'absent')),
  add column presence_note text,
  add column away_from date,
  add column away_until date,
  add column totp_secret text,
  add column totp_confirmed_at timestamptz,
  add column totp_step bigint not null default 0,
  add column recovery_codes jsonb not null default '[]',
  add column sso_subject text,
  add column preferences jsonb not null default '{}',
  add column anonymised_at timestamptz;
alter table sessions add column method text not null default 'mot_de_passe';

-- Droits de l'exploitant : les compteurs et l'état des comptes, jamais le contenu -------------------
grant select, insert, update, delete on tenants, platform_users, platform_sessions, platform_settings, error_events, plans, billing_profiles, subscriptions, seat_events, invoices, invoice_lines, invoice_files, payments, provider_events, usage_counters, signups to app_plateforme;
grant select, insert on platform_log to app_plateforme;
create policy exploitation on users for select to app_plateforme using (true);
grant select (id, tenant_id, email, first_name, last_name, job_title, active, licensed, last_login_at, created_at, sso_subject) on users to app_plateforme;
create policy exploitation on sessions to app_plateforme using (true) with check (true);
grant select, update (last_seen_at, revoked_at), delete on sessions to app_plateforme;
create policy exploitation on account_tokens for select to app_plateforme using (true);
grant select (id, tenant_id, user_id, kind, expires_at, used_at) on account_tokens to app_plateforme;
create policy exploitation on api_keys to app_plateforme using (true) with check (true);
grant select, update (last_used_at) on api_keys to app_plateforme;
-- Signe de vie du processus qui mène le travail : sans lui, un autre le reprend.
alter table jobs add column beat_at timestamptz;
-- Tour de rôle entre entreprises : la dernière servie se lit sans parcourir l'historique.
create index on jobs (tenant_id, started_at);
create policy exploitation on jobs to app_plateforme using (true) with check (true);
grant select (id, tenant_id, type, status, attempts, max_attempts, run_after, progress, error, created_at, started_at, beat_at, finished_at), update (status, attempts, started_at, beat_at, finished_at, error, run_after) on jobs to app_plateforme;
create policy exploitation on ai_calls for select to app_plateforme using (true);
grant select (id, tenant_id, at, purpose, model, input_tokens, cached_tokens, output_tokens, cost_usd, duration_ms, status) on ai_calls to app_plateforme;
create policy exploitation on roles for select to app_plateforme using (true);
grant select (id, tenant_id, key, name) on roles to app_plateforme;
create policy exploitation on user_roles for select to app_plateforme using (true);
grant select on user_roles to app_plateforme;

-- Une entreprise lit son abonnement et ses factures ; seul le service de facturation les écrit.
do $$
declare t text;
begin
  foreach t in array array['billing_profiles', 'subscriptions', 'seat_events', 'invoices', 'invoice_lines', 'invoice_files', 'payments', 'usage_counters'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy lecture on %I for select to app_entreprise using (tenant_id = current_setting(''app.tenant'', true))', t);
    execute format('create policy exploitation on %I to app_plateforme using (true) with check (true)', t);
    execute format('grant select on %I to app_entreprise', t);
  end loop;
end $$;
alter table tenants enable row level security;
create policy lecture on tenants for select to app_entreprise using (id = current_setting('app.tenant', true));
create policy exploitation on tenants to app_plateforme using (true) with check (true);
grant select (id, slug, name, kind, status, status_since, maintenance, trial_ends_on, sector, size_label, country, logo_key, quotas, features, created_at) on tenants to app_entreprise;
create policy compteur on usage_counters for insert to app_entreprise with check (tenant_id = current_setting('app.tenant', true));
create policy compteur_suite on usage_counters for update to app_entreprise using (tenant_id = current_setting('app.tenant', true)) with check (tenant_id = current_setting('app.tenant', true));
grant insert, update on usage_counters to app_entreprise;
grant select (key, value) on platform_settings to app_entreprise;
grant select on plans to app_entreprise;

-- Plafond fixé par l'exploitant à une entreprise : le sien, sinon celui par défaut ; vide : aucun.
create function plafond(entreprise text, cle text) returns double precision language sql stable security definer set search_path = public as $$
  select case when t.quotas ? cle then (t.quotas->>cle)::float8 else (select (value->>cle)::float8 from platform_settings where key = 'quotas') end from tenants t where t.id = entreprise
$$;
-- Plafond le plus bas entre celui que l'entreprise s'est fixé et celui de l'exploitant ; vide : aucun.
create function licences_plafond(entreprise text, propre int) returns int language sql stable security definer set search_path = public as $$
  select least(propre, plafond(entreprise, 'licences')::int)
$$;
-- Licences : tout changement d'un compte qui en ouvre ou en libère une laisse une trace chiffrée, dans la même transaction.
-- Une place ajoutée au-delà de celles déjà facturées se paie au prorata des jours restants ; une place libérée se réutilise sans frais jusqu'à l'échéance.
create function licences_suivre() returns trigger language plpgsql security definer set search_path = public as $$
declare
  avant boolean := false; apres boolean := false; entreprise text; abo record; places int; jours int := 0; duree int := 0; jour date := (now() at time zone 'Europe/Paris')::date; plafond int; qui record; ouverture boolean;
begin
  if tg_op <> 'INSERT' then avant := old.active and old.licensed; entreprise := old.tenant_id; qui := old; end if;
  if tg_op <> 'DELETE' then apres := new.active and new.licensed; entreprise := new.tenant_id; qui := new; end if;
  if avant = apres or coalesce(current_setting('app.reprise', true), '') = 'oui' then return null; end if;
  -- Le verrou met les changements de licences d'une même entreprise à la file.
  select * into abo from subscriptions where tenant_id = entreprise for update;
  if not found then return null; end if;
  select count(*) into places from users where tenant_id = entreprise and active and licensed;
  -- Le premier jour, les licences ouvertes entrent dans la première facture : elles se comptent en fin de journée, sans prorata.
  ouverture := abo.billed_until is null and abo.status in ('active', 'impayee') and jour <= abo.period_start;
  if ouverture then update subscriptions set paid_seats = places, updated_at = now() where id = abo.id; end if;
  if apres then
    plafond := licences_plafond(entreprise, abo.seat_limit);
    if plafond is not null and places > plafond then raise exception 'Plafond de % licences atteint.', plafond using errcode = 'P0402'; end if;
    if abo.status in ('active', 'impayee') and places > abo.paid_seats and not ouverture then
      jours := greatest(abo.period_end - jour + 1, 0); duree := abo.period_end - abo.period_start + 1;
      -- Une place par ligne : une création groupée passe ici une fois pour chaque compte, et chacun se paie.
      update subscriptions set paid_seats = abo.paid_seats + 1, updated_at = now() where id = abo.id;
    end if;
  end if;
  insert into seat_events (id, tenant_id, on_day, user_id, user_label, delta, seats_after, billable_days, period_days, unit_amount_cents, reason)
  values ('lic_' || replace(gen_random_uuid()::text, '-', ''), entreprise, jour, qui.id, qui.first_name || ' ' || qui.last_name, case when apres then 1 else -1 end, places, jours, duree, coalesce(abo.period_amount_cents, abo.unit_amount_cents),
    case when tg_op = 'INSERT' then 'Compte créé' when tg_op = 'DELETE' then 'Compte supprimé' when old.active <> new.active and new.active then 'Compte réactivé' when old.active <> new.active then 'Compte désactivé' when new.licensed then 'Licence attribuée' else 'Licence retirée' end);
  return null;
end $$;
create trigger licences_suivre after insert or delete or update of active, licensed on users for each row execute function licences_suivre();
-- Un compte anonymisé l'est aussi dans le relevé des licences, que l'entreprise ne peut pas modifier elle-même.
create function licences_anonymiser() returns trigger language plpgsql security definer set search_path = public as $$
begin update seat_events set user_label = new.first_name || ' ' || new.last_name where tenant_id = new.tenant_id and user_id = new.id; return null; end $$;
create trigger licences_anonymiser after update of anonymised_at on users for each row when (new.anonymised_at is not null and old.anonymised_at is null) execute function licences_anonymiser();
-- Après une reprise de sauvegarde, le nombre de licences a pu changer d'un coup : même plafond et même prorata que des comptes ouverts à la main.
create function licences_recompter(avant int) returns int language plpgsql security definer set search_path = public as $$
declare entreprise text := current_setting('app.tenant', true); abo record; places int; plafond int; plus int := 0; jour date := (now() at time zone 'Europe/Paris')::date; jours int := 0; duree int := 0; prix int;
begin
  select * into abo from subscriptions where tenant_id = entreprise for update;
  select count(*) into places from users where tenant_id = entreprise and active and licensed;
  if abo.id is null or places = avant then return places; end if;
  plafond := licences_plafond(entreprise, abo.seat_limit); prix := coalesce(abo.period_amount_cents, abo.unit_amount_cents);
  if plafond is not null and places > plafond and places > avant then raise exception 'Cette sauvegarde porte % licences actives, pour un plafond de %.', places, plafond using errcode = 'P0402'; end if;
  if abo.billed_until is null and abo.status in ('active', 'impayee') and jour <= abo.period_start then
    update subscriptions set paid_seats = places, updated_at = now() where id = abo.id;
  elsif abo.status in ('active', 'impayee') and places > abo.paid_seats then
    plus := places - abo.paid_seats; jours := greatest(abo.period_end - jour + 1, 0); duree := abo.period_end - abo.period_start + 1;
    insert into seat_events (id, tenant_id, on_day, user_label, delta, seats_after, billable_days, period_days, unit_amount_cents, reason)
    select 'lic_' || replace(gen_random_uuid()::text, '-', ''), entreprise, jour, null, 1, abo.paid_seats + n, jours, duree, prix, 'Sauvegarde restaurée' from generate_series(1, plus) n;
    update subscriptions set paid_seats = places, updated_at = now() where id = abo.id;
  end if;
  if places - avant - plus <> 0 then
    insert into seat_events (id, tenant_id, on_day, delta, seats_after, unit_amount_cents, reason) values ('lic_' || replace(gen_random_uuid()::text, '-', ''), entreprise, jour, places - avant - plus, places, prix, 'Sauvegarde restaurée');
  end if;
  return places;
end $$;
