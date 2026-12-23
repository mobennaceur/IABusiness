-- BidOps, schéma initial. PostgreSQL 16 et supérieurs (moteur embarqué PGlite dans le navigateur, même dialecte).
-- Conventions : identifiants aléatoires non devinables, jours en `date`, instants en `timestamptz`, structures variables en `jsonb`.

create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Organisation et habilitations -------------------------------------------------------------
create table divisions (
  id text primary key,
  code text not null unique,
  name text not null,
  director_id text,
  active boolean not null default true,
  position int not null default 0
);
create table activities (
  id text primary key,
  key text not null unique,
  name text not null,
  division_id text references divisions(id),
  lead_id text,
  color int not null default 0,
  description text,
  active boolean not null default true,
  position int not null default 0
);
create table users (
  id text primary key,
  email text not null unique,
  first_name text not null,
  last_name text not null,
  job_title text,
  division_id text references divisions(id),
  activity_id text references activities(id),
  active boolean not null default true,
  password_hash text,
  failed_logins int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);
alter table divisions add constraint divisions_director_fk foreign key (director_id) references users(id) on delete set null;
alter table activities add constraint activities_lead_fk foreign key (lead_id) references users(id) on delete set null;
create table roles (
  id text primary key,
  key text not null unique,
  name text not null,
  description text,
  system boolean not null default false,
  permissions text[] not null default '{}'
);
create table user_roles (
  user_id text not null references users(id) on delete cascade,
  role_id text not null references roles(id) on delete cascade,
  primary key (user_id, role_id)
);
create table sessions (
  id text primary key, -- empreinte SHA-256 du jeton, jamais le jeton
  user_id text not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  user_agent text,
  ip text
);
create index sessions_user on sessions(user_id);
create table api_keys (
  id text primary key,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  user_id text not null references users(id) on delete cascade,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- Clients et affaires -----------------------------------------------------------------------
create table clients (
  id text primary key,
  name text not null,
  sector text,
  size_label text,
  city text,
  website text,
  description text,
  notes text,
  logo_document_id text,
  logo_source text,
  logo_status text not null default 'absent' check (logo_status in ('absent', 'a_valider', 'valide')),
  logo_validated_by text references users(id),
  logo_validated_at timestamptz,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index clients_name on clients (lower(name));
create table client_contacts (
  id text primary key,
  client_id text not null references clients(id) on delete cascade,
  name text not null,
  role text,
  email text,
  phone text,
  notes text
);
create table affairs (
  id text primary key,
  reference text not null unique,
  name text not null,
  client_id text not null references clients(id),
  consultation_ref text,
  consultation_type text not null check (consultation_type in ('RFI', 'RFP', 'RFQ')),
  service_type text not null check (service_type in ('forfait', 'regie', 'mco', 'hybride')),
  owner_id text not null references users(id),
  division_id text references divisions(id),
  estimated_budget double precision,
  published_on date,
  received_on date,
  launched_on date,
  questions_due_on date,
  due_at timestamptz,
  defense_on date,
  priority text not null default 'P3' check (priority in ('P1', 'P2', 'P3', 'P4')),
  confidentiality text not null default 'standard' check (confidentiality in ('standard', 'restreinte')),
  stage text not null default 'qualification',
  stage_since timestamptz not null default now(),
  state text not null default 'active' check (state in ('active', 'suspendue', 'abandonnee')),
  go_decision text check (go_decision in ('go', 'no_go')),
  go_reason text,
  go_by text references users(id),
  go_at timestamptz,
  submitted_at timestamptz,
  submission_channel text,
  outcome text check (outcome in ('gagnee', 'perdue', 'abandonnee', 'sans_suite')),
  outcome_on date,
  outcome_note text,
  awarded_amount double precision,
  closed_at timestamptz,
  summary text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index affairs_owner on affairs(owner_id);
create index affairs_division on affairs(division_id);
create index affairs_client on affairs(client_id);
create table affair_members (
  affair_id text not null references affairs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (affair_id, user_id)
);
create table stage_history (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  reason text,
  waived jsonb not null default '[]',
  actor_id text references users(id),
  at timestamptz not null default now()
);
create index stage_history_affair on stage_history(affair_id, at);

-- Documents ---------------------------------------------------------------------------------
create table blobs (
  key text primary key,
  bytes bytea not null,
  created_at timestamptz not null default now()
);
create table documents (
  id text primary key,
  scope text not null check (scope in ('affaire', 'client', 'modele')),
  affair_id text references affairs(id) on delete cascade,
  client_id text references clients(id) on delete cascade,
  kind text not null default 'autre',
  name text not null,
  current_version int not null default 1,
  confidentiality text not null default 'standard' check (confidentiality in ('standard', 'restreinte')),
  created_by text references users(id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index documents_affair on documents(affair_id);
create table document_versions (
  id text primary key,
  document_id text not null references documents(id) on delete cascade,
  version int not null,
  file_name text not null,
  mime text not null,
  size int not null,
  sha256 text not null,
  blob_key text not null,
  parse_status text not null default 'en_attente' check (parse_status in ('en_attente', 'en_cours', 'lu', 'echec', 'sans_objet')),
  parse_error text,
  page_count int,
  char_count int,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  unique (document_id, version)
);
create table passages (
  id text primary key,
  version_id text not null references document_versions(id) on delete cascade,
  affair_id text references affairs(id) on delete cascade,
  ordinal int not null,
  page int,
  section text,
  kind text not null default 'texte',
  text text not null,
  search_text text not null,
  tsv tsvector generated always as (to_tsvector('french', search_text)) stored
);
create index passages_version on passages(version_id, ordinal);
create index passages_affair on passages(affair_id);
create index passages_tsv on passages using gin(tsv);

-- Analyse -----------------------------------------------------------------------------------
create table analysis_runs (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  engine text not null,
  model text,
  status text not null default 'en_attente' check (status in ('en_attente', 'en_cours', 'terminee', 'echec')),
  progress int not null default 0,
  step text,
  stats jsonb not null default '{}',
  error text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index analysis_runs_affair on analysis_runs(affair_id, created_at);
create table findings (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  run_id text references analysis_runs(id) on delete set null,
  code text not null,
  category text not null,
  nature text not null,
  obligation text not null default 'information',
  title text not null,
  statement text not null,
  priority text not null default 'P3',
  weight double precision,
  topics text[] not null default '{}',
  value jsonb,
  confidence text not null default 'moyenne',
  status text not null default 'propose' check (status in ('propose', 'accepte', 'corrige', 'rejete')),
  origin text not null,
  source_version_id text references document_versions(id) on delete set null,
  source_passage_id text references passages(id) on delete set null,
  source_document text,
  source_page int,
  source_section text,
  source_excerpt text,
  source_verified boolean not null default false,
  original jsonb,
  review_note text,
  reviewed_by text references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (affair_id, code)
);
create index findings_affair on findings(affair_id, category);
create table briefs (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  version int not null,
  origin text not null,
  content jsonb not null,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  unique (affair_id, version)
);
create table client_questions (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  finding_id text references findings(id) on delete set null,
  text text not null,
  status text not null default 'a_poser' check (status in ('a_poser', 'posee', 'repondue', 'abandonnee')),
  answer text,
  origin text not null default 'humain',
  asked_on date,
  answered_on date,
  created_by text references users(id),
  created_at timestamptz not null default now()
);

-- Tâches, livrables, échanges ---------------------------------------------------------------
create table tasks (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  code text not null,
  parent_id text references tasks(id) on delete cascade,
  kind text not null default 'tache' check (kind in ('tache', 'sous_tache', 'jalon')),
  phase text not null default 'production',
  family text,
  gate text,
  title text not null,
  description text not null default '',
  rationale text not null default '',
  activity_id text references activities(id),
  assignee_id text references users(id),
  status text not null default 'a_faire' check (status in ('a_faire', 'en_cours', 'bloquee', 'a_valider', 'validee', 'annulee')),
  priority text not null default 'P3',
  start_on date,
  due_on date,
  effort_days double precision,
  spent_days double precision not null default 0,
  progress int not null default 0 check (progress between 0 and 100),
  acceptance jsonb not null default '[]',
  origin text not null default 'humain',
  origin_ref jsonb,
  position int not null default 0,
  blocked_reason text,
  completed_at timestamptz,
  validated_by text references users(id),
  validated_at timestamptz,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (affair_id, code)
);
create index tasks_affair on tasks(affair_id, position);
create index tasks_assignee on tasks(assignee_id);
create index tasks_activity on tasks(activity_id);
create table task_dependencies (
  task_id text not null references tasks(id) on delete cascade,
  depends_on_id text not null references tasks(id) on delete cascade,
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);
create table task_findings (
  task_id text not null references tasks(id) on delete cascade,
  finding_id text not null references findings(id) on delete cascade,
  primary key (task_id, finding_id)
);
create table task_contributors (
  task_id text not null references tasks(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  primary key (task_id, user_id)
);
create table deliverables (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  task_id text not null references tasks(id) on delete cascade,
  title text not null,
  section text,
  required boolean not null default true,
  status text not null default 'attendu' check (status in ('attendu', 'brouillon', 'soumis', 'valide', 'rejete')),
  current_version int not null default 0,
  validated_version int,
  validated_by text references users(id),
  validated_at timestamptz,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index deliverables_task on deliverables(task_id);
create index deliverables_affair on deliverables(affair_id);
create table deliverable_versions (
  id text primary key,
  deliverable_id text not null references deliverables(id) on delete cascade,
  version int not null,
  content text not null default '',
  document_id text references documents(id) on delete set null,
  status text not null default 'brouillon' check (status in ('brouillon', 'soumis', 'valide', 'rejete')),
  origin text not null default 'humain',
  note text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_note text,
  unique (deliverable_id, version)
);
create table comments (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  object_type text not null,
  object_id text not null,
  body text not null,
  author_id text references users(id),
  created_at timestamptz not null default now()
);
create index comments_object on comments(object_type, object_id);

-- Audit qualité -----------------------------------------------------------------------------
create table quality_audits (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  number int not null,
  engine text not null,
  model text,
  status text not null default 'en_attente' check (status in ('en_attente', 'en_cours', 'termine', 'clos', 'echec')),
  score double precision,
  axes jsonb not null default '{}',
  stats jsonb not null default '{}',
  error text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  closed_at timestamptz,
  closed_by text references users(id),
  unique (affair_id, number)
);
create table quality_findings (
  id text primary key,
  audit_id text not null references quality_audits(id) on delete cascade,
  affair_id text not null references affairs(id) on delete cascade,
  position int not null default 0,
  axis text not null,
  rule text not null,
  severity text not null,
  object_type text,
  object_id text,
  object_label text,
  passage text,
  problem text not null,
  suggestion text not null,
  rationale text not null,
  origin text not null,
  status text not null default 'ouverte' check (status in ('ouverte', 'acceptee', 'modifiee', 'refusee', 'traitee')),
  decision_text text,
  decision_note text,
  decided_by text references users(id),
  decided_at timestamptz,
  task_id text references tasks(id) on delete set null
);
create index quality_findings_audit on quality_findings(audit_id, position);

-- Référentiels de chiffrage -----------------------------------------------------------------
create table profiles (
  id text primary key,
  key text not null unique,
  name text not null,
  activity_id text references activities(id),
  description text,
  active boolean not null default true,
  position int not null default 0
);
create table rate_cards (
  id text primary key,
  name text not null,
  client_id text references clients(id) on delete cascade,
  division_id text references divisions(id),
  valid_from date not null,
  valid_to date,
  source text not null,
  active boolean not null default true,
  created_by text references users(id),
  created_at timestamptz not null default now()
);
create table rates (
  id text primary key,
  rate_card_id text not null references rate_cards(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  seniority text not null,
  daily_rate double precision not null check (daily_rate > 0),
  daily_cost double precision check (daily_cost > 0),
  unique (rate_card_id, profile_id, seniority)
);
create table effort_references (
  id text primary key,
  key text not null unique,
  label text not null,
  family text not null,
  unit text not null,
  low double precision not null,
  likely double precision not null,
  high double precision not null,
  profile_key text not null,
  seniority text not null default 'confirme',
  note text,
  source text not null,
  active boolean not null default true,
  position int not null default 0,
  check (low <= likely and likely <= high)
);
create table service_catalog (
  id text primary key,
  code text not null unique,
  name text not null,
  category text not null,
  description text not null,
  driver text not null,
  nature text not null default 'recurrent',
  low double precision not null,
  likely double precision not null,
  high double precision not null,
  profile_key text not null,
  seniority text not null default 'confirme',
  sla_note text,
  source text not null,
  active boolean not null default true,
  position int not null default 0
);

-- Chiffrage ---------------------------------------------------------------------------------
create table estimates (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  label text not null,
  kind text not null,
  current_version int not null default 0,
  approved_version_id text,
  created_by text references users(id),
  created_at timestamptz not null default now()
);
create table estimate_versions (
  id text primary key,
  estimate_id text not null references estimates(id) on delete cascade,
  affair_id text not null references affairs(id) on delete cascade,
  version int not null,
  base_version_id text references estimate_versions(id) on delete set null,
  status text not null default 'brouillon' check (status in ('brouillon', 'soumis', 'approuve', 'refuse', 'a_corriger', 'remplace')),
  origin text not null,
  note text,
  rate_card_id text references rate_cards(id),
  horizon_months int not null default 12,
  assumptions jsonb not null default '[]',
  factors jsonb not null default '[]',
  risks jsonb not null default '[]',
  params jsonb not null default '[]',
  adjustment jsonb,
  totals jsonb not null default '{}',
  created_by text references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  approved_at timestamptz,
  unique (estimate_id, version)
);
create table estimate_lines (
  id text primary key,
  version_id text not null references estimate_versions(id) on delete cascade,
  position int not null,
  phase text not null default '',
  lot text not null default '',
  family text not null,
  title text not null,
  description text not null default '',
  nature text not null default 'ponctuel' check (nature in ('ponctuel', 'recurrent', 'transition')),
  profile_id text references profiles(id),
  seniority text not null default 'confirme',
  headcount double precision not null default 1,
  driver text,
  quantity double precision,
  low_days double precision not null default 0,
  base_days double precision not null default 0,
  high_days double precision not null default 0,
  factor_pct double precision not null default 0,
  days double precision not null default 0,
  daily_rate double precision,
  daily_cost double precision,
  rate_source text,
  confidence text not null default 'moyenne',
  assumptions jsonb not null default '[]',
  risks jsonb not null default '[]',
  deliverables jsonb not null default '[]',
  depends_on jsonb not null default '[]',
  finding_ids jsonb not null default '[]',
  missing text,
  origin text not null,
  locked boolean not null default false
);
create index estimate_lines_version on estimate_lines(version_id, position);

-- Validation --------------------------------------------------------------------------------
create table approval_policies (
  id text primary key,
  name text not null,
  object_type text not null,
  position int not null default 0,
  conditions jsonb not null default '{}',
  steps jsonb not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create table approvals (
  id text primary key,
  object_type text not null,
  object_id text not null,
  affair_id text not null references affairs(id) on delete cascade,
  policy_id text references approval_policies(id) on delete set null,
  policy_name text not null,
  context jsonb not null default '{}',
  status text not null default 'en_cours' check (status in ('en_cours', 'approuve', 'refuse', 'a_corriger', 'annule')),
  started_by text references users(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index approvals_object on approvals(object_type, object_id);
create index approvals_affair on approvals(affair_id);
create table approval_steps (
  id text primary key,
  approval_id text not null references approvals(id) on delete cascade,
  position int not null,
  label text not null,
  resolver text not null,
  approver_ids text[] not null default '{}',
  status text not null default 'en_attente' check (status in ('en_attente', 'a_decider', 'approuve', 'refuse', 'a_corriger', 'sans_objet')),
  comment text,
  decided_by text references users(id),
  decided_at timestamptz,
  opened_at timestamptz
);
create index approval_steps_approval on approval_steps(approval_id, position);

-- Staffing ----------------------------------------------------------------------------------
create table consultants (
  id text primary key,
  external_ref text,
  source text not null default 'saisie',
  first_name text not null,
  last_name text not null,
  title text not null,
  seniority text not null,
  years int not null default 0,
  city text,
  mobility text[] not null default '{}',
  remote boolean not null default true,
  daily_rate double precision,
  languages jsonb not null default '[]',
  certifications text[] not null default '{}',
  skills jsonb not null default '[]',
  experiences jsonb not null default '[]',
  availability text not null default 'inconnue' check (availability in ('confirmee', 'declaree', 'inconnue')),
  available_from date,
  availability_note text,
  availability_by text references users(id),
  availability_at timestamptz,
  active boolean not null default true,
  search_text text not null default '',
  updated_at timestamptz not null default now()
);
create unique index consultants_external on consultants(source, external_ref) where external_ref is not null;
create table missions (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  title text not null,
  position int not null default 0,
  headcount int not null default 1,
  context text not null default '',
  responsibilities jsonb not null default '[]',
  skills jsonb not null default '[]',
  functional_skills jsonb not null default '[]',
  seniority text,
  min_years int,
  certifications text[] not null default '{}',
  languages jsonb not null default '[]',
  city text,
  remote_policy text,
  start_on date,
  duration_months double precision,
  rate_ceiling double precision,
  constraints jsonb not null default '[]',
  origin text not null default 'humain',
  matched_at timestamptz,
  created_at timestamptz not null default now()
);
create table candidacies (
  id text primary key,
  mission_id text not null references missions(id) on delete cascade,
  affair_id text not null references affairs(id) on delete cascade,
  consultant_id text not null references consultants(id) on delete cascade,
  score double precision not null,
  breakdown jsonb not null,
  strengths jsonb not null default '[]',
  gaps jsonb not null default '[]',
  weights jsonb not null,
  status text not null default 'evalue' check (status in ('evalue', 'shortlist', 'en_validation', 'valide', 'refuse')),
  note text,
  proposed_rate double precision,
  computed_at timestamptz not null default now(),
  unique (mission_id, consultant_id)
);

-- Proposition -------------------------------------------------------------------------------
create table deck_templates (
  id text primary key,
  name text not null,
  description text,
  service_type text,
  client_id text references clients(id) on delete set null,
  document_id text references documents(id) on delete cascade,
  is_default boolean not null default false,
  analysis jsonb not null default '{}',
  active boolean not null default true,
  created_by text references users(id),
  created_at timestamptz not null default now()
);
create table decks (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  version int not null,
  template_id text references deck_templates(id),
  title text not null,
  status text not null default 'brouillon' check (status in ('brouillon', 'soumis', 'valide', 'remplace')),
  estimate_version_id text references estimate_versions(id) on delete set null,
  origin text not null,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  validated_by text references users(id),
  validated_at timestamptz,
  unique (affair_id, version)
);
create table slides (
  id text primary key,
  deck_id text not null references decks(id) on delete cascade,
  position int not null,
  kind text not null,
  section text,
  title text not null,
  content jsonb not null,
  sources jsonb not null default '[]',
  notes text,
  origin text not null,
  revision int not null default 1,
  history jsonb not null default '[]',
  updated_by text references users(id),
  updated_at timestamptz not null default now()
);
create index slides_deck on slides(deck_id, position);

-- REX et connaissance -----------------------------------------------------------------------
create table retrospectives (
  affair_id text primary key references affairs(id) on delete cascade,
  answers jsonb not null default '{}',
  estimated_days double precision, -- charge de la réponse, prévue
  actual_days double precision, -- charge de la réponse, passée
  completed_by text references users(id),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
create table knowledge (
  id text primary key,
  kind text not null,
  title text not null,
  body text not null,
  tags text[] not null default '{}',
  context jsonb not null default '{}',
  affair_id text references affairs(id) on delete set null,
  source_label text not null,
  division_id text references divisions(id),
  confidentiality text not null default 'standard',
  status text not null default 'publie' check (status in ('propose', 'publie', 'archive')),
  search_text text not null,
  tsv tsvector generated always as (to_tsvector('french', search_text)) stored,
  created_by text references users(id),
  created_at timestamptz not null default now()
);
create index knowledge_tsv on knowledge using gin(tsv);
create table knowledge_uses (
  id text primary key,
  knowledge_id text not null references knowledge(id) on delete cascade,
  affair_id text not null references affairs(id) on delete cascade,
  score double precision not null,
  fit jsonb not null default '{}',
  decision text not null default 'suggeree' check (decision in ('suggeree', 'retenue', 'ecartee')),
  reason text,
  decided_by text references users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (knowledge_id, affair_id)
);

-- Exploitation ------------------------------------------------------------------------------
create table audit_log (
  seq bigint primary key, -- numérotation continue, attribuée sous verrou : un numéro absent signale un retrait
  at timestamptz not null default now(),
  actor_id text,
  actor_label text,
  action text not null,
  object_type text not null,
  object_id text,
  affair_id text,
  summary text not null,
  details jsonb,
  request_id text,
  prev_hash text,
  hash text not null
);
create index audit_log_affair on audit_log(affair_id, seq);
create index audit_log_object on audit_log(object_type, object_id);
-- Une entrée du journal ne se modifie ni ne se retire. Seul le chargement du jeu de démonstration étale ses dates, sous un réglage limité à sa transaction.
create function audit_log_fige() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('bidops.reprise', true), '') <> 'oui' then
    raise exception 'Une entrée du journal ne se modifie pas.' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger audit_log_immuable before update or delete on audit_log for each row execute function audit_log_fige();
create table ai_calls (
  id text primary key,
  at timestamptz not null default now(),
  user_id text references users(id),
  affair_id text references affairs(id) on delete set null,
  purpose text not null,
  model text not null,
  prompt_version text not null,
  input_tokens int not null default 0,
  cached_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd double precision not null default 0,
  duration_ms int not null default 0,
  status text not null,
  request_id text,
  error text
);
create index ai_calls_at on ai_calls(at);
create table jobs (
  id text primary key,
  type text not null,
  payload jsonb not null default '{}',
  affair_id text references affairs(id) on delete cascade,
  status text not null default 'en_attente' check (status in ('en_attente', 'en_cours', 'termine', 'echec')),
  attempts int not null default 0,
  max_attempts int not null default 3,
  run_after timestamptz not null default now(),
  progress int not null default 0,
  step text,
  error text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index jobs_queue on jobs(status, run_after);
create table notifications (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  affair_id text references affairs(id) on delete cascade,
  dedupe text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on notifications(user_id, read_at, created_at);
create unique index notifications_dedupe on notifications(user_id, dedupe) where dedupe is not null;
create table integrations (
  id text primary key,
  key text not null unique,
  name text not null,
  description text not null,
  base_url text,
  auth_header text,
  secret text,
  status text not null default 'non_configuree' check (status in ('non_configuree', 'configuree', 'operationnelle', 'en_erreur')),
  last_check_at timestamptz,
  last_message text,
  settings jsonb not null default '{}'
);
