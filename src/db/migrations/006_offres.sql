-- Catalogue d'offres des responsables d'activité, avec PDF de référence obligatoire, versions et validation ; index de recherche commun à toutes les sources.
create table offers (
  id text primary key,
  reference text not null,
  activity_id text not null references activities(id),
  owner_id text references users(id) on delete set null,
  status text not null default 'brouillon' check (status in ('brouillon', 'active', 'archivee')),
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table offer_versions (
  id text primary key,
  offer_id text not null references offers(id) on delete cascade,
  number int not null,
  status text not null default 'brouillon' check (status in ('brouillon', 'soumise', 'publiee', 'remplacee', 'refusee')),
  name text not null,
  positioning text not null default '', -- description et positionnement
  pitch text not null default '', -- présentation commerciale
  structure jsonb not null default '[]', -- volets de l'offre : titre, contenu
  problems text[] not null default '{}',
  needs text[] not null default '{}',
  method jsonb not null default '[]', -- étapes d'intervention : titre, contenu
  services jsonb not null default '[]', -- prestations : titre, contenu
  skills text[] not null default '{}',
  expertises text[] not null default '{}',
  cases jsonb not null default '[]', -- références et cas d'usage
  deliverables text[] not null default '{}',
  strengths text[] not null default '{}',
  service_types text[] not null default '{}',
  sectors text[] not null default '{}',
  note text, -- ce qui change dans cette version
  pdf_key text,
  pdf_name text,
  pdf_size int,
  pdf_sha256 text,
  pdf_pages int,
  pdf_chars int,
  pdf_error text,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by text references users(id) on delete set null,
  submitted_at timestamptz,
  decided_by text references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  published_at timestamptz,
  unique (offer_id, number),
  -- La règle vaut quel que soit le chemin d'écriture : aucune offre ne se soumet ni ne se publie sans son PDF de référence.
  constraint offre_avec_pdf check (status not in ('soumise', 'publiee') or pdf_key is not null)
);
create unique index offer_versions_live on offer_versions(offer_id) where status = 'publiee';
create unique index offer_versions_open on offer_versions(offer_id) where status in ('brouillon', 'soumise', 'refusee');
create table offer_passages (
  id text primary key,
  version_id text not null references offer_versions(id) on delete cascade,
  ordinal int not null,
  page int,
  section text,
  text text not null
);
create index offer_passages_version on offer_passages(version_id, ordinal);
create table offer_files (
  id text primary key,
  version_id text not null references offer_versions(id) on delete cascade,
  name text not null,
  mime text not null,
  size int not null,
  blob_key text not null,
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now()
);
-- Adéquation d'une offre avec une consultation : couverture exigence par exigence, écarts, décision humaine.
create table offer_matches (
  id text primary key,
  affair_id text not null references affairs(id) on delete cascade,
  offer_id text not null references offers(id) on delete cascade,
  version_id text not null references offer_versions(id) on delete cascade,
  score double precision not null,
  coverage jsonb not null default '[]',
  gaps jsonb not null default '[]',
  reasons jsonb not null default '[]',
  engine text not null default 'regles',
  decision text not null default 'suggeree' check (decision in ('suggeree', 'retenue', 'ecartee')),
  decision_note text,
  decided_by text references users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (affair_id, offer_id)
);
create index offer_matches_affair on offer_matches(affair_id);

-- Index de recherche : le même pour les documents, les offres, les enseignements, le vivier et les réponses validées.
create table search_index (
  id text primary key,
  kind text not null check (kind in ('document', 'offre', 'connaissance', 'consultant', 'reponse')),
  ref_id text not null, -- document, offre, enseignement, consultant ou tâche
  part text not null, -- passage ou rubrique dans la source
  affair_id text references affairs(id) on delete cascade,
  title text not null,
  place text,
  page int,
  text text not null,
  stamp text not null, -- empreinte du texte : ce qui n'a pas changé ne se recalcule pas
  search_text text not null,
  tsv tsvector generated always as (to_tsvector('french', search_text)) stored,
  model text not null,
  vector bytea,
  signature bit(256),
  updated_at timestamptz not null default now()
);
create index search_index_ref on search_index(kind, ref_id);
create index search_index_affair on search_index(affair_id);
create index search_index_tsv on search_index using gin(tsv);

-- Sources à indexer. Les déclencheurs marquent ce qui change : aucune écriture ne peut oublier de prévenir la recherche.
create table index_queue (
  kind text not null,
  ref_id text not null,
  at timestamptz not null default now(),
  claimed_at timestamptz
);

select app_cloisonner('offers');
select app_cloisonner('offer_versions');
select app_cloisonner('offer_passages');
select app_cloisonner('offer_files');
select app_cloisonner('offer_matches');
select app_cloisonner('search_index');
select app_cloisonner('index_queue');
alter table index_queue add primary key (tenant_id, kind, ref_id);
create policy exploitation on index_queue for select to app_plateforme using (true);
grant select (tenant_id, at, claimed_at) on index_queue to app_plateforme;
alter table offers add constraint offers_reference_key unique (tenant_id, reference);
create unique index search_index_part on search_index(tenant_id, kind, ref_id, part);
do $$ declare t text; begin foreach t in array array['offers', 'offer_versions', 'offer_passages', 'offer_files', 'offer_matches', 'search_index'] loop perform app_relier(t::regclass); end loop; end $$;

create function index_marquer() returns trigger language plpgsql as $$
declare ligne jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  insert into index_queue (tenant_id, kind, ref_id) values (ligne->>'tenant_id', tg_argv[0], ligne->>tg_argv[1])
  on conflict (tenant_id, kind, ref_id) do update set at = now(), claimed_at = null;
  return null;
end $$;
create trigger index_document after insert or delete or update of name, kind, deleted_at on documents for each row execute function index_marquer('document', 'id');
create trigger index_document_lu after update of parse_status on document_versions for each row when (new.parse_status = 'lu') execute function index_marquer('document', 'document_id');
create trigger index_connaissance after insert or update or delete on knowledge for each row execute function index_marquer('connaissance', 'id');
create trigger index_consultant after insert or delete or update of title, years, skills, certifications, experiences, active, first_name, last_name on consultants for each row execute function index_marquer('consultant', 'id');
create trigger index_offre after update of status or delete on offers for each row execute function index_marquer('offre', 'id');
create trigger index_offre_version after insert or update of status on offer_versions for each row when (new.status in ('publiee', 'remplacee')) execute function index_marquer('offre', 'offer_id');
create function index_marquer_reponse() returns trigger language plpgsql as $$
begin
  insert into index_queue (tenant_id, kind, ref_id) select d.tenant_id, 'reponse', d.task_id from deliverables d where d.id = new.deliverable_id
  on conflict (tenant_id, kind, ref_id) do update set at = now(), claimed_at = null;
  return null;
end $$;
create trigger index_reponse after insert or update of status on deliverable_versions for each row when (new.status = 'valide') execute function index_marquer_reponse();
-- Une installation existante indexe ce qu'elle contient déjà.
insert into index_queue (tenant_id, kind, ref_id) select tenant_id, 'document', id from documents where deleted_at is null union all select tenant_id, 'connaissance', id from knowledge union all select tenant_id, 'consultant', id from consultants where active;
