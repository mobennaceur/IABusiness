-- Workflows décrits en données : versions figées une fois publiées, étape courante de chaque affaire, trace de ce qui s'est exécuté.
create table workflows (
  id text primary key,
  name text not null,
  description text,
  applies jsonb not null default '{}', -- consultations auxquelles il s'applique de lui-même ; vide : sur choix
  is_default boolean not null default false,
  standard boolean not null default false, -- livré avec l'application
  affair_id text references affairs(id) on delete cascade, -- parcours propre à une seule affaire
  position int not null default 0,
  archived_at timestamptz,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table workflow_versions (
  id text primary key,
  workflow_id text not null references workflows(id) on delete cascade,
  number int not null,
  status text not null default 'brouillon' check (status in ('brouillon', 'publiee', 'remplacee')),
  graph jsonb not null,
  note text,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_by text references users(id) on delete set null,
  published_at timestamptz,
  unique (workflow_id, number)
);
create unique index workflow_versions_draft on workflow_versions(workflow_id) where status = 'brouillon';
create unique index workflow_versions_live on workflow_versions(workflow_id) where status = 'publiee';
-- Une affaire suit la version avec laquelle elle a commencé : la modifier changerait ses règles sous ses pieds.
create function workflow_version_figee() returns trigger language plpgsql as $$
begin
  if old.status <> 'brouillon' and new.graph is distinct from old.graph and coalesce(current_setting('app.reprise', true), '') <> 'oui' then
    raise exception 'Une version publiée ne se modifie pas : ouvrez une nouvelle version.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger workflow_version_figee before update on workflow_versions for each row execute function workflow_version_figee();

alter table affairs
  add column workflow_version_id text references workflow_versions(id),
  add column step text, -- étape du graphe ; « stage » en garde la phase
  add column step_due_on date,
  add column step_late_at timestamptz,
  add column auto_step boolean not null default false,
  add column step_checks jsonb not null default '{}';
update affairs set step = stage;
alter table stage_history add column from_step text, add column to_step text, add column step_label text;
update stage_history set from_step = from_stage, to_step = to_stage;
create table workflow_events (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  step text not null,
  kind text not null, -- entree, tache, agent, notification, webhook, validation, retard, passage
  label text not null,
  detail jsonb,
  ok boolean not null default true,
  at timestamptz not null default now()
);
create index workflow_events_affair on workflow_events(affair_id, at);

select app_cloisonner('workflows');
select app_cloisonner('workflow_versions');
select app_cloisonner('workflow_events');
create unique index workflows_default on workflows(tenant_id) where is_default and archived_at is null;
do $$ declare t text; begin foreach t in array array['workflows', 'workflow_versions', 'workflow_events', 'affairs'] loop perform app_relier(t::regclass); end loop; end $$;
