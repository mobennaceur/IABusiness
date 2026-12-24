-- Agents : fournisseurs de modèles, missions, étapes, propositions à valider, contexte partagé, assistant, prévision.
create table ai_providers (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('anthropic', 'openai', 'azure')),
  base_url text,
  api_version text,
  secret text, -- chiffré par le coffre du serveur
  models jsonb not null default '[]', -- identifiant, prix au million de jetons, usage
  active boolean not null default true,
  checked_at timestamptz,
  check_error text,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table agent_runs (
  id text primary key,
  affair_id text references affairs(id) on delete cascade,
  parent_id text references agent_runs(id) on delete cascade,
  agent text not null,
  trigger text not null default 'humain' check (trigger in ('humain', 'workflow', 'evenement', 'planifie', 'orchestrateur')),
  instruction text,
  target text, -- livrable ou tâche visé, quand la mission ne porte que sur lui
  status text not null default 'en_attente' check (status in ('en_attente', 'en_cours', 'terminee', 'echec', 'annulee')),
  engine text not null default 'regles',
  model text,
  summary text, -- résultat établi par les outils
  opinion text, -- bilan rédigé par un modèle de langage : un avis, montré à part
  checks jsonb not null default '[]', -- chiffres et dates de cet avis que les lectures ne confirment pas
  stats jsonb not null default '{}',
  error text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd double precision not null default 0,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index agent_runs_affair on agent_runs(affair_id, created_at);
create index agent_runs_parent on agent_runs(parent_id);
create table agent_steps (
  id text primary key,
  run_id text not null references agent_runs(id) on delete cascade,
  position int not null,
  kind text not null check (kind in ('outil', 'message', 'proposition', 'erreur')),
  label text not null,
  input jsonb,
  output jsonb,
  duration_ms int not null default 0,
  at timestamptz not null default now()
);
create index agent_steps_run on agent_steps(run_id, position);
-- Rien de ce que propose un agent ne s'applique sans une décision humaine, faite avec les droits de la personne qui décide.
create table agent_proposals (
  id text primary key,
  run_id text not null references agent_runs(id) on delete cascade,
  affair_id text not null references affairs(id) on delete cascade,
  agent text not null,
  kind text not null,
  key text not null, -- évite de proposer deux fois la même chose
  title text not null,
  detail text not null default '',
  payload jsonb not null default '{}',
  sources jsonb not null default '[]',
  confidence text not null default 'moyenne' check (confidence in ('haute', 'moyenne', 'basse')),
  status text not null default 'proposee' check (status in ('proposee', 'acceptee', 'refusee', 'perimee')),
  result jsonb,
  decided_by text references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index agent_proposals_affair on agent_proposals(affair_id, status);
create table agent_notes ( -- contexte que les agents se transmettent
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  run_id text references agent_runs(id) on delete set null,
  agent text not null,
  topic text not null,
  content text not null,
  data jsonb,
  created_at timestamptz not null default now()
);
create index agent_notes_affair on agent_notes(affair_id, created_at);
create table assistant_threads (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  affair_id text references affairs(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table assistant_messages (
  id text primary key,
  thread_id text not null references assistant_threads(id) on delete cascade,
  role text not null check (role in ('personne', 'assistant')),
  content text not null,
  sources jsonb not null default '[]',
  steps jsonb not null default '[]',
  checks jsonb not null default '[]', -- chiffres, dates ou renvois que les lectures ne confirment pas
  engine text,
  created_at timestamptz not null default now()
);
create index assistant_messages_thread on assistant_messages(thread_id, created_at);
-- Prévision enregistrée à chaque calcul : elle se compare au résultat réel une fois celui-ci connu.
create table forecasts (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  probability double precision not null,
  low double precision not null,
  high double precision not null,
  factors jsonb not null,
  sample int not null,
  model text not null,
  created_at timestamptz not null default now()
);
create index forecasts_affair on forecasts(affair_id, created_at);
-- Historique importé d'avant l'application : il nourrit la prévision sans créer de fausses affaires.
create table past_deals (
  id text primary key,
  label text not null,
  client_name text not null,
  client_id text references clients(id) on delete set null,
  sector text,
  service_type text,
  consultation_type text,
  amount double precision,
  budget double precision,
  received_on date,
  submitted_on date,
  decided_on date,
  outcome text not null check (outcome in ('gagnee', 'perdue')),
  note text,
  source text not null default 'import',
  created_at timestamptz not null default now()
);
alter table tasks
  add column skills text[] not null default '{}',
  add column review text check (review in ('a_revoir', 'revue')); -- tâche générée : quelqu'un l'a-t-il relue ?
-- Date du rattachement : une réponse écrite avant une exigence ne vaut pas réponse à cette exigence. Vide sur les rattachements antérieurs.
alter table task_findings add column linked_at timestamptz;
alter table task_findings alter column linked_at set default now();
-- Ce que l'équipe commerciale sait du contexte et qui n'est écrit dans aucun document : sortant, concurrents, relation, accès au décideur.
alter table affairs add column signals jsonb not null default '{}';
-- Référentiel de compétences et niveau de chaque collaborateur. Le vivier de consultants garde les siennes dans sa fiche.
create table skills (
  id text primary key,
  name text not null,
  category text not null default 'Autres',
  description text,
  activity_id text references activities(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table user_skills (
  user_id text not null references users(id) on delete cascade,
  skill_id text not null references skills(id) on delete cascade,
  level int not null default 2 check (level between 1 and 4),
  source text not null default 'saisie',
  updated_at timestamptz not null default now(),
  primary key (user_id, skill_id)
);
alter table ai_calls add column run_id text references agent_runs(id) on delete set null, add column provider text;
-- Mission qui mène l'analyse, quand un agent l'a lancée : sans mission ni travail vivant, l'analyse est close.
alter table analysis_runs add column agent_run_id text references agent_runs(id) on delete set null;

select app_cloisonner(t::regclass) from unnest(array['ai_providers', 'agent_runs', 'agent_steps', 'agent_proposals', 'agent_notes', 'assistant_threads', 'assistant_messages', 'forecasts', 'past_deals', 'skills', 'user_skills']) t;
create unique index skills_name on skills (tenant_id, lower(name));
create unique index agent_proposals_open on agent_proposals(tenant_id, affair_id, kind, key) where status = 'proposee';
do $$ declare t text; begin foreach t in array array['ai_providers', 'agent_runs', 'agent_steps', 'agent_proposals', 'agent_notes', 'assistant_threads', 'assistant_messages', 'forecasts', 'past_deals', 'skills', 'user_skills', 'ai_calls', 'analysis_runs'] loop perform app_relier(t::regclass); end loop; end $$;
create policy exploitation on agent_runs for select to app_plateforme using (true);
grant select (id, tenant_id, agent, trigger, status, engine, model, input_tokens, output_tokens, cost_usd, created_at, started_at, finished_at) on agent_runs to app_plateforme;
grant select (provider) on ai_calls to app_plateforme;
