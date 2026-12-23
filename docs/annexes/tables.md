# Dictionnaire des tables

> Page produite par `npm run docs:api` à partir du code. Ne pas la modifier à la main.

55 tables. Les schémas de relations et les règles de gestion sont dans [modele-de-donnees.md](../modele-de-donnees.md).

## settings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `key` | text | oui | clé primaire |
| `value` | jsonb | oui |  |
| `updated_at` | timestamptz | oui |  |
| `updated_by` | text |  |  |

## divisions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `code` | text | oui |  |
| `name` | text | oui |  |
| `director_id` | text |  | → users, vidé à sa suppression |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |

Unicité : (code).

## activities

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `division_id` | text |  | → divisions |
| `lead_id` | text |  | → users, vidé à sa suppression |
| `color` | integer | oui |  |
| `description` | text |  |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |

Unicité : (key).

## users

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `email` | text | oui |  |
| `first_name` | text | oui |  |
| `last_name` | text | oui |  |
| `job_title` | text |  |  |
| `division_id` | text |  | → divisions |
| `activity_id` | text |  | → activities |
| `active` | boolean | oui |  |
| `password_hash` | text |  |  |
| `failed_logins` | integer | oui |  |
| `locked_until` | timestamptz |  |  |
| `last_login_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `must_change_password` | boolean | oui |  |

Unicité : (email).

## roles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `description` | text |  |  |
| `system` | boolean | oui |  |
| `permissions` | text[] | oui |  |

Unicité : (key).

## user_roles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `user_id` | text | oui | clé primaire ; → users, supprimé avec elle |
| `role_id` | text | oui | clé primaire ; → roles, supprimé avec elle |

## sessions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui | → users, supprimé avec elle |
| `created_at` | timestamptz | oui |  |
| `last_seen_at` | timestamptz | oui |  |
| `expires_at` | timestamptz | oui |  |
| `revoked_at` | timestamptz |  |  |
| `user_agent` | text |  |  |
| `ip` | text |  |  |

## api_keys

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `prefix` | text | oui |  |
| `key_hash` | text | oui |  |
| `user_id` | text | oui | → users, supprimé avec elle |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `expires_at` | timestamptz |  |  |
| `last_used_at` | timestamptz |  |  |
| `revoked_at` | timestamptz |  |  |

Unicité : (key_hash).

## clients

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `sector` | text |  |  |
| `size_label` | text |  |  |
| `city` | text |  |  |
| `website` | text |  |  |
| `description` | text |  |  |
| `notes` | text |  |  |
| `logo_document_id` | text |  |  |
| `logo_source` | text |  |  |
| `logo_status` | text | oui | `absent`, `a_valider`, `valide` |
| `logo_validated_by` | text |  | → users |
| `logo_validated_at` | timestamptz |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |

## client_contacts

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `client_id` | text | oui | → clients, supprimé avec elle |
| `name` | text | oui |  |
| `role` | text |  |  |
| `email` | text |  |  |
| `phone` | text |  |  |
| `notes` | text |  |  |

## affairs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `reference` | text | oui |  |
| `name` | text | oui |  |
| `client_id` | text | oui | → clients |
| `consultation_ref` | text |  |  |
| `consultation_type` | text | oui | `RFI`, `RFP`, `RFQ` |
| `service_type` | text | oui | `forfait`, `regie`, `mco`, `hybride` |
| `owner_id` | text | oui | → users |
| `division_id` | text |  | → divisions |
| `estimated_budget` | double |  |  |
| `published_on` | date |  |  |
| `received_on` | date |  |  |
| `launched_on` | date |  |  |
| `questions_due_on` | date |  |  |
| `due_at` | timestamptz |  |  |
| `defense_on` | date |  |  |
| `priority` | text | oui | `P1`, `P2`, `P3`, `P4` |
| `confidentiality` | text | oui | `standard`, `restreinte` |
| `stage` | text | oui |  |
| `stage_since` | timestamptz | oui |  |
| `state` | text | oui | `active`, `suspendue`, `abandonnee` |
| `go_decision` | text |  | `go`, `no_go` |
| `go_reason` | text |  |  |
| `go_by` | text |  | → users |
| `go_at` | timestamptz |  |  |
| `submitted_at` | timestamptz |  |  |
| `submission_channel` | text |  |  |
| `outcome` | text |  | `gagnee`, `perdue`, `abandonnee`, `sans_suite` |
| `outcome_on` | date |  |  |
| `outcome_note` | text |  |  |
| `awarded_amount` | double |  |  |
| `closed_at` | timestamptz |  |  |
| `summary` | text |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |

Unicité : (reference).

## affair_members

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `affair_id` | text | oui | clé primaire ; → affairs, supprimé avec elle |
| `user_id` | text | oui | clé primaire ; → users, supprimé avec elle |
| `added_at` | timestamptz | oui |  |

## stage_history

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `from_stage` | text |  |  |
| `to_stage` | text | oui |  |
| `reason` | text |  |  |
| `waived` | jsonb | oui |  |
| `actor_id` | text |  | → users |
| `at` | timestamptz | oui |  |

## blobs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `key` | text | oui | clé primaire |
| `bytes` | bytea | oui |  |
| `created_at` | timestamptz | oui |  |

## documents

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `scope` | text | oui | `affaire`, `client`, `modele` |
| `affair_id` | text |  | → affairs, supprimé avec elle |
| `client_id` | text |  | → clients, supprimé avec elle |
| `kind` | text | oui |  |
| `name` | text | oui |  |
| `current_version` | integer | oui |  |
| `confidentiality` | text | oui | `standard`, `restreinte` |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `deleted_at` | timestamptz |  |  |

## document_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `document_id` | text | oui | → documents, supprimé avec elle |
| `version` | integer | oui |  |
| `file_name` | text | oui |  |
| `mime` | text | oui |  |
| `size` | integer | oui |  |
| `sha256` | text | oui |  |
| `blob_key` | text | oui |  |
| `parse_status` | text | oui | `en_attente`, `en_cours`, `lu`, `echec`, `sans_objet` |
| `parse_error` | text |  |  |
| `page_count` | integer |  |  |
| `char_count` | integer |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

Unicité : (document_id, version).

## passages

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `version_id` | text | oui | → document_versions, supprimé avec elle |
| `affair_id` | text |  | → affairs, supprimé avec elle |
| `ordinal` | integer | oui |  |
| `page` | integer |  |  |
| `section` | text |  |  |
| `kind` | text | oui |  |
| `text` | text | oui |  |
| `search_text` | text | oui |  |
| `tsv` | tsvector |  |  |

## analysis_runs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `engine` | text | oui |  |
| `model` | text |  |  |
| `status` | text | oui | `en_attente`, `en_cours`, `terminee`, `echec` |
| `progress` | integer | oui |  |
| `step` | text |  |  |
| `stats` | jsonb | oui |  |
| `error` | text |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |

## findings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `run_id` | text |  | → analysis_runs, vidé à sa suppression |
| `code` | text | oui |  |
| `category` | text | oui |  |
| `nature` | text | oui |  |
| `obligation` | text | oui |  |
| `title` | text | oui |  |
| `statement` | text | oui |  |
| `priority` | text | oui |  |
| `weight` | double |  |  |
| `topics` | text[] | oui |  |
| `value` | jsonb |  |  |
| `confidence` | text | oui |  |
| `status` | text | oui | `propose`, `accepte`, `corrige`, `rejete` |
| `origin` | text | oui |  |
| `source_version_id` | text |  | → document_versions, vidé à sa suppression |
| `source_passage_id` | text |  | → passages, vidé à sa suppression |
| `source_document` | text |  |  |
| `source_page` | integer |  |  |
| `source_section` | text |  |  |
| `source_excerpt` | text |  |  |
| `source_verified` | boolean | oui |  |
| `original` | jsonb |  |  |
| `review_note` | text |  |  |
| `reviewed_by` | text |  | → users |
| `reviewed_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `superseded` | jsonb |  |  |

Unicité : (affair_id, code).

## briefs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `version` | integer | oui |  |
| `origin` | text | oui |  |
| `content` | jsonb | oui |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

Unicité : (affair_id, version).

## client_questions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `finding_id` | text |  | → findings, vidé à sa suppression |
| `text` | text | oui |  |
| `status` | text | oui | `a_poser`, `posee`, `repondue`, `abandonnee` |
| `answer` | text |  |  |
| `origin` | text | oui |  |
| `asked_on` | date |  |  |
| `answered_on` | date |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

## tasks

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `code` | text | oui |  |
| `parent_id` | text |  | → tasks, supprimé avec elle |
| `kind` | text | oui | `tache`, `sous_tache`, `jalon` |
| `phase` | text | oui |  |
| `family` | text |  |  |
| `gate` | text |  |  |
| `title` | text | oui |  |
| `description` | text | oui |  |
| `rationale` | text | oui |  |
| `activity_id` | text |  | → activities |
| `assignee_id` | text |  | → users |
| `status` | text | oui | `a_faire`, `en_cours`, `bloquee`, `a_valider`, `validee`, `annulee` |
| `priority` | text | oui |  |
| `start_on` | date |  |  |
| `due_on` | date |  |  |
| `effort_days` | double |  |  |
| `spent_days` | double | oui |  |
| `progress` | integer | oui |  |
| `acceptance` | jsonb | oui |  |
| `origin` | text | oui |  |
| `origin_ref` | jsonb |  |  |
| `position` | integer | oui |  |
| `blocked_reason` | text |  |  |
| `completed_at` | timestamptz |  |  |
| `validated_by` | text |  | → users |
| `validated_at` | timestamptz |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |

Unicité : (affair_id, code).

## task_dependencies

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `task_id` | text | oui | clé primaire ; → tasks, supprimé avec elle |
| `depends_on_id` | text | oui | clé primaire ; → tasks, supprimé avec elle |

## task_findings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `task_id` | text | oui | clé primaire ; → tasks, supprimé avec elle |
| `finding_id` | text | oui | clé primaire ; → findings, supprimé avec elle |

## task_contributors

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `task_id` | text | oui | clé primaire ; → tasks, supprimé avec elle |
| `user_id` | text | oui | clé primaire ; → users, supprimé avec elle |

## deliverables

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `task_id` | text | oui | → tasks, supprimé avec elle |
| `title` | text | oui |  |
| `section` | text |  |  |
| `required` | boolean | oui |  |
| `status` | text | oui | `attendu`, `brouillon`, `soumis`, `valide`, `rejete` |
| `current_version` | integer | oui |  |
| `validated_version` | integer |  |  |
| `validated_by` | text |  | → users |
| `validated_at` | timestamptz |  |  |
| `position` | integer | oui |  |
| `created_at` | timestamptz | oui |  |

## deliverable_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `deliverable_id` | text | oui | → deliverables, supprimé avec elle |
| `version` | integer | oui |  |
| `content` | text | oui |  |
| `document_id` | text |  | → documents, vidé à sa suppression |
| `status` | text | oui | `brouillon`, `soumis`, `valide`, `rejete` |
| `origin` | text | oui |  |
| `note` | text |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `decided_by` | text |  | → users |
| `decided_at` | timestamptz |  |  |
| `decision_note` | text |  |  |

Unicité : (deliverable_id, version).

## comments

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `object_type` | text | oui |  |
| `object_id` | text | oui |  |
| `body` | text | oui |  |
| `author_id` | text |  | → users |
| `created_at` | timestamptz | oui |  |

## quality_audits

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `number` | integer | oui |  |
| `engine` | text | oui |  |
| `model` | text |  |  |
| `status` | text | oui | `en_attente`, `en_cours`, `termine`, `clos`, `echec` |
| `score` | double |  |  |
| `axes` | jsonb | oui |  |
| `stats` | jsonb | oui |  |
| `error` | text |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |
| `closed_at` | timestamptz |  |  |
| `closed_by` | text |  | → users |

Unicité : (affair_id, number).

## quality_findings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `audit_id` | text | oui | → quality_audits, supprimé avec elle |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `position` | integer | oui |  |
| `axis` | text | oui |  |
| `rule` | text | oui |  |
| `severity` | text | oui |  |
| `object_type` | text |  |  |
| `object_id` | text |  |  |
| `object_label` | text |  |  |
| `passage` | text |  |  |
| `problem` | text | oui |  |
| `suggestion` | text | oui |  |
| `rationale` | text | oui |  |
| `origin` | text | oui |  |
| `status` | text | oui | `ouverte`, `acceptee`, `modifiee`, `refusee`, `traitee` |
| `decision_text` | text |  |  |
| `decision_note` | text |  |  |
| `decided_by` | text |  | → users |
| `decided_at` | timestamptz |  |  |
| `task_id` | text |  | → tasks, vidé à sa suppression |

## profiles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `activity_id` | text |  | → activities |
| `description` | text |  |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |

Unicité : (key).

## rate_cards

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `client_id` | text |  | → clients, supprimé avec elle |
| `division_id` | text |  | → divisions |
| `valid_from` | date | oui |  |
| `valid_to` | date |  |  |
| `source` | text | oui |  |
| `active` | boolean | oui |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

## rates

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `rate_card_id` | text | oui | → rate_cards, supprimé avec elle |
| `profile_id` | text | oui | → profiles, supprimé avec elle |
| `seniority` | text | oui |  |
| `daily_rate` | double | oui |  |
| `daily_cost` | double |  |  |

Unicité : (rate_card_id, profile_id, seniority).

## effort_references

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `label` | text | oui |  |
| `family` | text | oui |  |
| `unit` | text | oui |  |
| `low` | double | oui |  |
| `likely` | double | oui |  |
| `high` | double | oui |  |
| `profile_key` | text | oui |  |
| `seniority` | text | oui |  |
| `note` | text |  |  |
| `source` | text | oui |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |

Unicité : (key).

## service_catalog

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `code` | text | oui |  |
| `name` | text | oui |  |
| `category` | text | oui |  |
| `description` | text | oui |  |
| `driver` | text | oui |  |
| `nature` | text | oui |  |
| `low` | double | oui |  |
| `likely` | double | oui |  |
| `high` | double | oui |  |
| `profile_key` | text | oui |  |
| `seniority` | text | oui |  |
| `sla_note` | text |  |  |
| `source` | text | oui |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |

Unicité : (code).

## estimates

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `label` | text | oui |  |
| `kind` | text | oui |  |
| `current_version` | integer | oui |  |
| `approved_version_id` | text |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

## estimate_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `estimate_id` | text | oui | → estimates, supprimé avec elle |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `version` | integer | oui |  |
| `base_version_id` | text |  | → estimate_versions, vidé à sa suppression |
| `status` | text | oui | `brouillon`, `soumis`, `approuve`, `refuse`, `a_corriger`, `remplace` |
| `origin` | text | oui |  |
| `note` | text |  |  |
| `rate_card_id` | text |  | → rate_cards |
| `horizon_months` | integer | oui |  |
| `assumptions` | jsonb | oui |  |
| `factors` | jsonb | oui |  |
| `risks` | jsonb | oui |  |
| `params` | jsonb | oui |  |
| `adjustment` | jsonb |  |  |
| `totals` | jsonb | oui |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `submitted_at` | timestamptz |  |  |
| `approved_at` | timestamptz |  |  |
| `dropped` | jsonb | oui |  |

Unicité : (estimate_id, version).

## estimate_lines

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `version_id` | text | oui | → estimate_versions, supprimé avec elle |
| `position` | integer | oui |  |
| `phase` | text | oui |  |
| `lot` | text | oui |  |
| `family` | text | oui |  |
| `title` | text | oui |  |
| `description` | text | oui |  |
| `nature` | text | oui | `ponctuel`, `recurrent`, `transition` |
| `profile_id` | text |  | → profiles |
| `seniority` | text | oui |  |
| `headcount` | double | oui |  |
| `driver` | text |  |  |
| `quantity` | double |  |  |
| `low_days` | double | oui |  |
| `base_days` | double | oui |  |
| `high_days` | double | oui |  |
| `factor_pct` | double | oui |  |
| `days` | double | oui |  |
| `daily_rate` | double |  |  |
| `daily_cost` | double |  |  |
| `rate_source` | text |  |  |
| `confidence` | text | oui |  |
| `assumptions` | jsonb | oui |  |
| `risks` | jsonb | oui |  |
| `deliverables` | jsonb | oui |  |
| `depends_on` | jsonb | oui |  |
| `finding_ids` | jsonb | oui |  |
| `missing` | text |  |  |
| `origin` | text | oui |  |
| `locked` | boolean | oui |  |
| `source_key` | text |  |  |

## approval_policies

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `object_type` | text | oui |  |
| `position` | integer | oui |  |
| `conditions` | jsonb | oui |  |
| `steps` | jsonb | oui |  |
| `active` | boolean | oui |  |
| `updated_at` | timestamptz | oui |  |

## approvals

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `object_type` | text | oui |  |
| `object_id` | text | oui |  |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `policy_id` | text |  | → approval_policies, vidé à sa suppression |
| `policy_name` | text | oui |  |
| `context` | jsonb | oui |  |
| `status` | text | oui | `en_cours`, `approuve`, `refuse`, `a_corriger`, `annule` |
| `started_by` | text |  | → users |
| `started_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |

## approval_steps

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `approval_id` | text | oui | → approvals, supprimé avec elle |
| `position` | integer | oui |  |
| `label` | text | oui |  |
| `resolver` | text | oui |  |
| `approver_ids` | text[] | oui |  |
| `status` | text | oui | `en_attente`, `a_decider`, `approuve`, `refuse`, `a_corriger`, `sans_objet` |
| `comment` | text |  |  |
| `decided_by` | text |  | → users |
| `decided_at` | timestamptz |  |  |
| `opened_at` | timestamptz |  |  |

## consultants

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `external_ref` | text |  |  |
| `source` | text | oui |  |
| `first_name` | text | oui |  |
| `last_name` | text | oui |  |
| `title` | text | oui |  |
| `seniority` | text | oui |  |
| `years` | integer | oui |  |
| `city` | text |  |  |
| `mobility` | text[] | oui |  |
| `remote` | boolean | oui |  |
| `daily_rate` | double |  |  |
| `languages` | jsonb | oui |  |
| `certifications` | text[] | oui |  |
| `skills` | jsonb | oui |  |
| `experiences` | jsonb | oui |  |
| `availability` | text | oui | `confirmee`, `declaree`, `inconnue` |
| `available_from` | date |  |  |
| `availability_note` | text |  |  |
| `availability_by` | text |  | → users |
| `availability_at` | timestamptz |  |  |
| `active` | boolean | oui |  |
| `search_text` | text | oui |  |
| `updated_at` | timestamptz | oui |  |

## missions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `title` | text | oui |  |
| `position` | integer | oui |  |
| `headcount` | integer | oui |  |
| `context` | text | oui |  |
| `responsibilities` | jsonb | oui |  |
| `skills` | jsonb | oui |  |
| `functional_skills` | jsonb | oui |  |
| `seniority` | text |  |  |
| `min_years` | integer |  |  |
| `certifications` | text[] | oui |  |
| `languages` | jsonb | oui |  |
| `city` | text |  |  |
| `remote_policy` | text |  |  |
| `start_on` | date |  |  |
| `duration_months` | double |  |  |
| `rate_ceiling` | double |  |  |
| `constraints` | jsonb | oui |  |
| `origin` | text | oui |  |
| `matched_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |

## candidacies

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `mission_id` | text | oui | → missions, supprimé avec elle |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `consultant_id` | text | oui | → consultants, supprimé avec elle |
| `score` | double | oui |  |
| `breakdown` | jsonb | oui |  |
| `strengths` | jsonb | oui |  |
| `gaps` | jsonb | oui |  |
| `weights` | jsonb | oui |  |
| `status` | text | oui | `evalue`, `shortlist`, `en_validation`, `valide`, `refuse` |
| `note` | text |  |  |
| `proposed_rate` | double |  |  |
| `computed_at` | timestamptz | oui |  |

Unicité : (mission_id, consultant_id).

## deck_templates

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `description` | text |  |  |
| `service_type` | text |  |  |
| `client_id` | text |  | → clients, vidé à sa suppression |
| `document_id` | text |  | → documents, supprimé avec elle |
| `is_default` | boolean | oui |  |
| `analysis` | jsonb | oui |  |
| `active` | boolean | oui |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

## decks

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `version` | integer | oui |  |
| `template_id` | text |  | → deck_templates |
| `title` | text | oui |  |
| `status` | text | oui | `brouillon`, `soumis`, `valide`, `remplace` |
| `estimate_version_id` | text |  | → estimate_versions, vidé à sa suppression |
| `origin` | text | oui |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `validated_by` | text |  | → users |
| `validated_at` | timestamptz |  |  |

Unicité : (affair_id, version).

## slides

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `deck_id` | text | oui | → decks, supprimé avec elle |
| `position` | integer | oui |  |
| `kind` | text | oui |  |
| `section` | text |  |  |
| `title` | text | oui |  |
| `content` | jsonb | oui |  |
| `sources` | jsonb | oui |  |
| `notes` | text |  |  |
| `origin` | text | oui |  |
| `revision` | integer | oui |  |
| `history` | jsonb | oui |  |
| `updated_by` | text |  | → users |
| `updated_at` | timestamptz | oui |  |

## retrospectives

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `affair_id` | text | oui | clé primaire ; → affairs, supprimé avec elle |
| `answers` | jsonb | oui |  |
| `estimated_days` | double |  |  |
| `actual_days` | double |  |  |
| `completed_by` | text |  | → users |
| `completed_at` | timestamptz |  |  |
| `updated_at` | timestamptz | oui |  |

## knowledge

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `kind` | text | oui |  |
| `title` | text | oui |  |
| `body` | text | oui |  |
| `tags` | text[] | oui |  |
| `context` | jsonb | oui |  |
| `affair_id` | text |  | → affairs, vidé à sa suppression |
| `source_label` | text | oui |  |
| `division_id` | text |  | → divisions |
| `confidentiality` | text | oui |  |
| `status` | text | oui | `propose`, `publie`, `archive` |
| `search_text` | text | oui |  |
| `tsv` | tsvector |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |

## knowledge_uses

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `knowledge_id` | text | oui | → knowledge, supprimé avec elle |
| `affair_id` | text | oui | → affairs, supprimé avec elle |
| `score` | double | oui |  |
| `fit` | jsonb | oui |  |
| `decision` | text | oui | `suggeree`, `retenue`, `ecartee` |
| `reason` | text |  |  |
| `decided_by` | text |  | → users |
| `decided_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |

Unicité : (knowledge_id, affair_id).

## audit_log

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `seq` | bigint | oui | clé primaire |
| `at` | timestamptz | oui |  |
| `actor_id` | text |  |  |
| `actor_label` | text |  |  |
| `action` | text | oui |  |
| `object_type` | text | oui |  |
| `object_id` | text |  |  |
| `affair_id` | text |  |  |
| `summary` | text | oui |  |
| `details` | jsonb |  |  |
| `request_id` | text |  |  |
| `prev_hash` | text |  |  |
| `hash` | text | oui |  |

## ai_calls

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `at` | timestamptz | oui |  |
| `user_id` | text |  | → users |
| `affair_id` | text |  | → affairs, vidé à sa suppression |
| `purpose` | text | oui |  |
| `model` | text | oui |  |
| `prompt_version` | text | oui |  |
| `input_tokens` | integer | oui |  |
| `cached_tokens` | integer | oui |  |
| `output_tokens` | integer | oui |  |
| `cost_usd` | double | oui |  |
| `duration_ms` | integer | oui |  |
| `status` | text | oui |  |
| `request_id` | text |  |  |
| `error` | text |  |  |

## jobs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `type` | text | oui |  |
| `payload` | jsonb | oui |  |
| `affair_id` | text |  | → affairs, supprimé avec elle |
| `status` | text | oui | `en_attente`, `en_cours`, `termine`, `echec` |
| `attempts` | integer | oui |  |
| `max_attempts` | integer | oui |  |
| `run_after` | timestamptz | oui |  |
| `progress` | integer | oui |  |
| `step` | text |  |  |
| `error` | text |  |  |
| `created_by` | text |  | → users |
| `created_at` | timestamptz | oui |  |
| `started_at` | timestamptz |  |  |
| `finished_at` | timestamptz |  |  |

## notifications

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui | → users, supprimé avec elle |
| `kind` | text | oui |  |
| `title` | text | oui |  |
| `body` | text |  |  |
| `link` | text |  |  |
| `affair_id` | text |  | → affairs, supprimé avec elle |
| `dedupe` | text |  |  |
| `read_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |

## integrations

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `description` | text | oui |  |
| `base_url` | text |  |  |
| `auth_header` | text |  |  |
| `secret` | text |  |  |
| `status` | text | oui | `non_configuree`, `configuree`, `operationnelle`, `en_erreur` |
| `last_check_at` | timestamptz |  |  |
| `last_message` | text |  |  |
| `settings` | jsonb | oui |  |

Unicité : (key).
