# Dictionnaire des tables

> Page produite par `npm run docs:api` à partir du code. Ne pas la modifier à la main.

104 tables. Les schémas de relations et les règles de gestion sont dans [modele-de-donnees.md](../modele-de-donnees.md).

## settings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `key` | text | oui | clé primaire |
| `value` | jsonb | oui |  |
| `updated_at` | timestamptz | oui |  |
| `updated_by` | text |  |  |
| `tenant_id` | text | oui | clé primaire ; → tenants, supprimé avec elle |

## divisions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `code` | text | oui |  |
| `name` | text | oui |  |
| `director_id` | text |  |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, code) ; (tenant_id, id).

## activities

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `division_id` | text |  |  |
| `lead_id` | text |  |  |
| `color` | integer | oui |  |
| `description` | text |  |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (tenant_id, key).

## users

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `email` | text | oui |  |
| `first_name` | text | oui |  |
| `last_name` | text | oui |  |
| `job_title` | text |  |  |
| `division_id` | text |  |  |
| `activity_id` | text |  |  |
| `active` | boolean | oui |  |
| `password_hash` | text |  |  |
| `failed_logins` | integer | oui |  |
| `locked_until` | timestamptz |  |  |
| `last_login_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `must_change_password` | boolean | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `licensed` | boolean | oui |  |
| `phone` | text |  |  |
| `photo_key` | text |  |  |
| `presence` | text | oui | `disponible`, `occupe`, `absent` |
| `presence_note` | text |  |  |
| `away_from` | date |  |  |
| `away_until` | date |  |  |
| `totp_secret` | text |  |  |
| `totp_confirmed_at` | timestamptz |  |  |
| `totp_step` | bigint | oui |  |
| `recovery_codes` | jsonb | oui |  |
| `sso_subject` | text |  |  |
| `preferences` | jsonb | oui |  |
| `anonymised_at` | timestamptz |  |  |

Unicité : (tenant_id, id).

## roles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `description` | text |  |  |
| `system` | boolean | oui |  |
| `permissions` | text[] | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (tenant_id, key).

## user_roles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `user_id` | text | oui | clé primaire |
| `role_id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## sessions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui |  |
| `created_at` | timestamptz | oui |  |
| `last_seen_at` | timestamptz | oui |  |
| `expires_at` | timestamptz | oui |  |
| `revoked_at` | timestamptz |  |  |
| `user_agent` | text |  |  |
| `ip` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `method` | text | oui |  |

Unicité : (tenant_id, id).

## api_keys

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `prefix` | text | oui |  |
| `key_hash` | text | oui |  |
| `user_id` | text | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `expires_at` | timestamptz |  |  |
| `last_used_at` | timestamptz |  |  |
| `revoked_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (key_hash).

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
| `logo_validated_by` | text |  |  |
| `logo_validated_at` | timestamptz |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## client_contacts

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `client_id` | text | oui |  |
| `name` | text | oui |  |
| `role` | text |  |  |
| `email` | text |  |  |
| `phone` | text |  |  |
| `notes` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## affairs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `reference` | text | oui |  |
| `name` | text | oui |  |
| `client_id` | text | oui |  |
| `consultation_ref` | text |  |  |
| `consultation_type` | text | oui | `RFI`, `RFP`, `RFQ` |
| `service_type` | text | oui | `forfait`, `regie`, `mco`, `hybride` |
| `owner_id` | text | oui |  |
| `division_id` | text |  |  |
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
| `go_by` | text |  |  |
| `go_at` | timestamptz |  |  |
| `submitted_at` | timestamptz |  |  |
| `submission_channel` | text |  |  |
| `outcome` | text |  | `gagnee`, `perdue`, `abandonnee`, `sans_suite` |
| `outcome_on` | date |  |  |
| `outcome_note` | text |  |  |
| `awarded_amount` | double |  |  |
| `closed_at` | timestamptz |  |  |
| `summary` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `workflow_version_id` | text |  |  |
| `step` | text |  |  |
| `step_due_on` | date |  |  |
| `step_late_at` | timestamptz |  |  |
| `auto_step` | boolean | oui |  |
| `step_checks` | jsonb | oui |  |
| `signals` | jsonb | oui |  |

Unicité : (tenant_id, id) ; (tenant_id, reference).

## affair_members

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `affair_id` | text | oui | clé primaire |
| `user_id` | text | oui | clé primaire |
| `added_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## stage_history

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `from_stage` | text |  |  |
| `to_stage` | text | oui |  |
| `reason` | text |  |  |
| `waived` | jsonb | oui |  |
| `actor_id` | text |  |  |
| `at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `from_step` | text |  |  |
| `to_step` | text |  |  |
| `step_label` | text |  |  |

Unicité : (tenant_id, id).

## blobs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `key` | text | oui | clé primaire |
| `bytes` | bytea | oui |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## documents

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `scope` | text | oui | `affaire`, `client`, `modele` |
| `affair_id` | text |  |  |
| `client_id` | text |  |  |
| `kind` | text | oui |  |
| `name` | text | oui |  |
| `current_version` | integer | oui |  |
| `confidentiality` | text | oui | `standard`, `restreinte` |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `deleted_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## document_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `document_id` | text | oui |  |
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
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (document_id, version) ; (tenant_id, id).

## passages

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `version_id` | text | oui |  |
| `affair_id` | text |  |  |
| `ordinal` | integer | oui |  |
| `page` | integer |  |  |
| `section` | text |  |  |
| `kind` | text | oui |  |
| `text` | text | oui |  |
| `search_text` | text | oui |  |
| `tsv` | tsvector |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## analysis_runs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `engine` | text | oui |  |
| `model` | text |  |  |
| `status` | text | oui | `en_attente`, `en_cours`, `terminee`, `echec` |
| `progress` | integer | oui |  |
| `step` | text |  |  |
| `stats` | jsonb | oui |  |
| `error` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `agent_run_id` | text |  |  |

Unicité : (tenant_id, id).

## findings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `run_id` | text |  |  |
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
| `source_version_id` | text |  |  |
| `source_passage_id` | text |  |  |
| `source_document` | text |  |  |
| `source_page` | integer |  |  |
| `source_section` | text |  |  |
| `source_excerpt` | text |  |  |
| `source_verified` | boolean | oui |  |
| `original` | jsonb |  |  |
| `review_note` | text |  |  |
| `reviewed_by` | text |  |  |
| `reviewed_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `superseded` | jsonb |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (affair_id, code) ; (tenant_id, id).

## briefs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `version` | integer | oui |  |
| `origin` | text | oui |  |
| `content` | jsonb | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (affair_id, version) ; (tenant_id, id).

## client_questions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `finding_id` | text |  |  |
| `text` | text | oui |  |
| `status` | text | oui | `a_poser`, `posee`, `repondue`, `abandonnee` |
| `answer` | text |  |  |
| `origin` | text | oui |  |
| `asked_on` | date |  |  |
| `answered_on` | date |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## tasks

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `code` | text | oui |  |
| `parent_id` | text |  |  |
| `kind` | text | oui | `tache`, `sous_tache`, `jalon` |
| `phase` | text | oui |  |
| `family` | text |  |  |
| `gate` | text |  |  |
| `title` | text | oui |  |
| `description` | text | oui |  |
| `rationale` | text | oui |  |
| `activity_id` | text |  |  |
| `assignee_id` | text |  |  |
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
| `validated_by` | text |  |  |
| `validated_at` | timestamptz |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `skills` | text[] | oui |  |
| `review` | text |  | `a_revoir`, `revue` |

Unicité : (affair_id, code) ; (tenant_id, id).

## task_dependencies

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `task_id` | text | oui | clé primaire |
| `depends_on_id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## task_findings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `task_id` | text | oui | clé primaire |
| `finding_id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `linked_at` | timestamptz |  |  |

## task_contributors

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `task_id` | text | oui | clé primaire |
| `user_id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## deliverables

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `task_id` | text | oui |  |
| `title` | text | oui |  |
| `section` | text |  |  |
| `required` | boolean | oui |  |
| `status` | text | oui | `attendu`, `brouillon`, `soumis`, `valide`, `rejete` |
| `current_version` | integer | oui |  |
| `validated_version` | integer |  |  |
| `validated_by` | text |  |  |
| `validated_at` | timestamptz |  |  |
| `position` | integer | oui |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## deliverable_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `deliverable_id` | text | oui |  |
| `version` | integer | oui |  |
| `content` | text | oui |  |
| `document_id` | text |  |  |
| `status` | text | oui | `brouillon`, `soumis`, `valide`, `rejete` |
| `origin` | text | oui |  |
| `note` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `decision_note` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (deliverable_id, version) ; (tenant_id, id).

## comments

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `object_type` | text | oui |  |
| `object_id` | text | oui |  |
| `body` | text | oui |  |
| `author_id` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## quality_audits

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `number` | integer | oui |  |
| `engine` | text | oui |  |
| `model` | text |  |  |
| `status` | text | oui | `en_attente`, `en_cours`, `termine`, `clos`, `echec` |
| `score` | double |  |  |
| `axes` | jsonb | oui |  |
| `stats` | jsonb | oui |  |
| `error` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |
| `closed_at` | timestamptz |  |  |
| `closed_by` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (affair_id, number) ; (tenant_id, id).

## quality_findings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `audit_id` | text | oui |  |
| `affair_id` | text | oui |  |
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
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `task_id` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## profiles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `activity_id` | text |  |  |
| `description` | text |  |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (tenant_id, key).

## rate_cards

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `client_id` | text |  |  |
| `division_id` | text |  |  |
| `valid_from` | date | oui |  |
| `valid_to` | date |  |  |
| `source` | text | oui |  |
| `active` | boolean | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## rates

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `rate_card_id` | text | oui |  |
| `profile_id` | text | oui |  |
| `seniority` | text | oui |  |
| `daily_rate` | double | oui |  |
| `daily_cost` | double |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (rate_card_id, profile_id, seniority).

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
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (tenant_id, key).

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
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, code) ; (tenant_id, id).

## estimates

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `label` | text | oui |  |
| `kind` | text | oui |  |
| `current_version` | integer | oui |  |
| `approved_version_id` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## estimate_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `estimate_id` | text | oui |  |
| `affair_id` | text | oui |  |
| `version` | integer | oui |  |
| `base_version_id` | text |  |  |
| `status` | text | oui | `brouillon`, `soumis`, `approuve`, `refuse`, `a_corriger`, `remplace` |
| `origin` | text | oui |  |
| `note` | text |  |  |
| `rate_card_id` | text |  |  |
| `horizon_months` | integer | oui |  |
| `assumptions` | jsonb | oui |  |
| `factors` | jsonb | oui |  |
| `risks` | jsonb | oui |  |
| `params` | jsonb | oui |  |
| `adjustment` | jsonb |  |  |
| `totals` | jsonb | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `submitted_at` | timestamptz |  |  |
| `approved_at` | timestamptz |  |  |
| `dropped` | jsonb | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (estimate_id, version).

## estimate_lines

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `version_id` | text | oui |  |
| `position` | integer | oui |  |
| `phase` | text | oui |  |
| `lot` | text | oui |  |
| `family` | text | oui |  |
| `title` | text | oui |  |
| `description` | text | oui |  |
| `nature` | text | oui | `ponctuel`, `recurrent`, `transition` |
| `profile_id` | text |  |  |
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
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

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
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## approvals

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `object_type` | text | oui |  |
| `object_id` | text | oui |  |
| `affair_id` | text | oui |  |
| `policy_id` | text |  |  |
| `policy_name` | text | oui |  |
| `context` | jsonb | oui |  |
| `status` | text | oui | `en_cours`, `approuve`, `refuse`, `a_corriger`, `annule` |
| `started_by` | text |  |  |
| `started_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## approval_steps

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `approval_id` | text | oui |  |
| `position` | integer | oui |  |
| `label` | text | oui |  |
| `resolver` | text | oui |  |
| `approver_ids` | text[] | oui |  |
| `status` | text | oui | `en_attente`, `a_decider`, `approuve`, `refuse`, `a_corriger`, `sans_objet` |
| `comment` | text |  |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `opened_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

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
| `availability_by` | text |  |  |
| `availability_at` | timestamptz |  |  |
| `active` | boolean | oui |  |
| `search_text` | text | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## missions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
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
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## candidacies

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `mission_id` | text | oui |  |
| `affair_id` | text | oui |  |
| `consultant_id` | text | oui |  |
| `score` | double | oui |  |
| `breakdown` | jsonb | oui |  |
| `strengths` | jsonb | oui |  |
| `gaps` | jsonb | oui |  |
| `weights` | jsonb | oui |  |
| `status` | text | oui | `evalue`, `shortlist`, `en_validation`, `valide`, `refuse` |
| `note` | text |  |  |
| `proposed_rate` | double |  |  |
| `computed_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (mission_id, consultant_id).

## deck_templates

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `description` | text |  |  |
| `service_type` | text |  |  |
| `client_id` | text |  |  |
| `document_id` | text |  |  |
| `is_default` | boolean | oui |  |
| `analysis` | jsonb | oui |  |
| `active` | boolean | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## decks

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `version` | integer | oui |  |
| `template_id` | text |  |  |
| `title` | text | oui |  |
| `status` | text | oui | `brouillon`, `soumis`, `valide`, `remplace` |
| `estimate_version_id` | text |  |  |
| `origin` | text | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `validated_by` | text |  |  |
| `validated_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (affair_id, version) ; (tenant_id, id).

## slides

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `deck_id` | text | oui |  |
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
| `updated_by` | text |  |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## retrospectives

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `affair_id` | text | oui | clé primaire |
| `answers` | jsonb | oui |  |
| `estimated_days` | double |  |  |
| `actual_days` | double |  |  |
| `completed_by` | text |  |  |
| `completed_at` | timestamptz |  |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## knowledge

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `kind` | text | oui |  |
| `title` | text | oui |  |
| `body` | text | oui |  |
| `tags` | text[] | oui |  |
| `context` | jsonb | oui |  |
| `affair_id` | text |  |  |
| `source_label` | text | oui |  |
| `division_id` | text |  |  |
| `confidentiality` | text | oui |  |
| `status` | text | oui | `propose`, `publie`, `archive` |
| `search_text` | text | oui |  |
| `tsv` | tsvector |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## knowledge_uses

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `knowledge_id` | text | oui |  |
| `affair_id` | text | oui |  |
| `score` | double | oui |  |
| `fit` | jsonb | oui |  |
| `decision` | text | oui | `suggeree`, `retenue`, `ecartee` |
| `reason` | text |  |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (knowledge_id, affair_id).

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
| `tenant_id` | text | oui | clé primaire ; → tenants, supprimé avec elle |

## ai_calls

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `at` | timestamptz | oui |  |
| `user_id` | text |  |  |
| `affair_id` | text |  |  |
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
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `run_id` | text |  |  |
| `provider` | text |  |  |

Unicité : (tenant_id, id).

## jobs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `type` | text | oui |  |
| `payload` | jsonb | oui |  |
| `affair_id` | text |  |  |
| `status` | text | oui | `en_attente`, `en_cours`, `termine`, `echec` |
| `attempts` | integer | oui |  |
| `max_attempts` | integer | oui |  |
| `run_after` | timestamptz | oui |  |
| `progress` | integer | oui |  |
| `step` | text |  |  |
| `error` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `started_at` | timestamptz |  |  |
| `finished_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `beat_at` | timestamptz |  |  |

Unicité : (tenant_id, id).

## notifications

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui |  |
| `kind` | text | oui |  |
| `title` | text | oui |  |
| `body` | text |  |  |
| `link` | text |  |  |
| `affair_id` | text |  |  |
| `dedupe` | text |  |  |
| `read_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `mailed_at` | timestamptz |  |  |

Unicité : (tenant_id, id).

## tenants

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `slug` | text | oui |  |
| `name` | text | oui |  |
| `kind` | text | oui | `client`, `demonstration` |
| `status` | text | oui | `essai`, `active`, `suspendue`, `resiliee` |
| `status_since` | timestamptz | oui |  |
| `status_reason` | text |  |  |
| `trial_ends_on` | date |  |  |
| `sector` | text |  |  |
| `size_label` | text |  |  |
| `country` | text | oui |  |
| `logo_key` | text |  |  |
| `quotas` | jsonb | oui |  |
| `features` | jsonb | oui |  |
| `notes` | text |  |  |
| `maintenance` | text |  |  |
| `purge_on` | date |  |  |
| `purged_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `created_by` | text |  |  |

Unicité : (slug).

## signups

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `email` | text | oui |  |
| `request` | jsonb | oui |  |
| `created_at` | timestamptz | oui |  |
| `expires_at` | timestamptz | oui |  |
| `used_at` | timestamptz |  |  |

## platform_users

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `email` | text | oui |  |
| `first_name` | text | oui |  |
| `last_name` | text | oui |  |
| `role` | text | oui | `proprietaire`, `exploitation`, `facturation`, `support` |
| `password_hash` | text |  |  |
| `must_change_password` | boolean | oui |  |
| `totp_secret` | text |  |  |
| `totp_confirmed_at` | timestamptz |  |  |
| `totp_step` | bigint | oui |  |
| `recovery_codes` | jsonb | oui |  |
| `active` | boolean | oui |  |
| `failed_logins` | integer | oui |  |
| `locked_until` | timestamptz |  |  |
| `last_login_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |

## platform_sessions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui | → platform_users, supprimé avec elle |
| `created_at` | timestamptz | oui |  |
| `last_seen_at` | timestamptz | oui |  |
| `expires_at` | timestamptz | oui |  |
| `revoked_at` | timestamptz |  |  |
| `user_agent` | text |  |  |
| `ip` | text |  |  |

## platform_settings

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `key` | text | oui | clé primaire |
| `value` | jsonb | oui |  |
| `updated_at` | timestamptz | oui |  |
| `updated_by` | text |  |  |

## platform_log

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `seq` | bigint | oui | clé primaire |
| `at` | timestamptz | oui |  |
| `actor_id` | text |  |  |
| `actor_label` | text |  |  |
| `action` | text | oui |  |
| `object_type` | text | oui |  |
| `object_id` | text |  |  |
| `tenant_ref` | text |  |  |
| `summary` | text | oui |  |
| `details` | jsonb |  |  |
| `request_id` | text |  |  |
| `prev_hash` | text |  |  |
| `hash` | text | oui |  |

## error_events

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `fingerprint` | text | oui |  |
| `tenant_ref` | text |  |  |
| `source` | text | oui |  |
| `place` | text | oui |  |
| `message` | text | oui |  |
| `detail` | text |  |  |
| `occurrences` | integer | oui |  |
| `first_at` | timestamptz | oui |  |
| `last_at` | timestamptz | oui |  |
| `resolved_at` | timestamptz |  |  |
| `resolved_by` | text |  |  |

Unicité : (fingerprint).

## plans

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `key` | text | oui |  |
| `name` | text | oui |  |
| `description` | text |  |  |
| `unit_amount_cents` | integer | oui |  |
| `currency` | text | oui |  |
| `trial_days` | integer | oui |  |
| `quotas` | jsonb | oui |  |
| `active` | boolean | oui |  |
| `position` | integer | oui |  |

Unicité : (key).

## billing_profiles

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `tenant_id` | text | oui | clé primaire ; → tenants, supprimé avec elle |
| `legal_name` | text |  |  |
| `registration` | text |  |  |
| `vat_number` | text |  |  |
| `address_line1` | text |  |  |
| `address_line2` | text |  |  |
| `postal_code` | text |  |  |
| `city` | text |  |  |
| `country` | text | oui |  |
| `email` | text |  |  |
| `purchase_order` | text |  |  |
| `payment_method` | text | oui | `virement`, `carte`, `prelevement` |
| `provider` | text |  |  |
| `provider_customer` | text |  |  |
| `provider_method` | text |  |  |
| `updated_at` | timestamptz | oui |  |

## subscriptions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `plan_id` | text | oui | → plans |
| `status` | text | oui | `essai`, `active`, `impayee`, `suspendue`, `resiliee` |
| `unit_amount_cents` | integer | oui |  |
| `started_on` | date | oui |  |
| `period_start` | date | oui |  |
| `period_end` | date | oui |  |
| `period_amount_cents` | integer |  |  |
| `billed_until` | date |  |  |
| `paid_seats` | integer | oui |  |
| `seat_limit` | integer |  |  |
| `activated_at` | timestamptz |  |  |
| `cancel_at_period_end` | boolean | oui |  |
| `cancel_requested_at` | timestamptz |  |  |
| `cancel_reason` | text |  |  |
| `ended_on` | date |  |  |
| `notice_level` | integer | oui |  |
| `updated_at` | timestamptz | oui |  |

Unicité : (tenant_id).

## seat_events

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `at` | timestamptz | oui |  |
| `on_day` | date | oui |  |
| `user_id` | text |  |  |
| `user_label` | text |  |  |
| `delta` | integer | oui |  |
| `seats_after` | integer | oui |  |
| `billable_days` | integer | oui |  |
| `period_days` | integer | oui |  |
| `unit_amount_cents` | integer | oui |  |
| `invoiced_id` | text |  |  |
| `reason` | text | oui |  |

## invoices

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants |
| `number` | text |  |  |
| `kind` | text | oui | `facture`, `avoir` |
| `status` | text | oui | `brouillon`, `emise`, `payee`, `annulee` |
| `corrects_id` | text |  | → invoices |
| `reason` | text |  |  |
| `issued_on` | date |  |  |
| `due_on` | date |  |  |
| `period_start` | date |  |  |
| `period_end` | date |  |  |
| `currency` | text | oui |  |
| `net_cents` | bigint | oui |  |
| `vat_rate` | double | oui |  |
| `vat_cents` | bigint | oui |  |
| `total_cents` | bigint | oui |  |
| `paid_cents` | bigint | oui |  |
| `credited_cents` | bigint | oui |  |
| `vat_note` | text |  |  |
| `seller` | jsonb | oui |  |
| `buyer` | jsonb | oui |  |
| `payment_link` | text |  |  |
| `provider` | text |  |  |
| `provider_ref` | text |  |  |
| `reminder_level` | integer | oui |  |
| `last_reminder_on` | date |  |  |
| `manual` | boolean | oui |  |
| `drafted_on` | date | oui |  |
| `charge_attempts` | integer | oui |  |
| `next_charge_on` | date |  |  |
| `created_at` | timestamptz | oui |  |
| `paid_at` | timestamptz |  |  |

Unicité : (number).

## invoice_lines

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `invoice_id` | text | oui | → invoices, supprimé avec elle |
| `tenant_id` | text | oui | → tenants |
| `position` | integer | oui |  |
| `label` | text | oui |  |
| `detail` | text |  |  |
| `quantity` | double | oui |  |
| `unit_cents` | bigint | oui |  |
| `net_cents` | bigint | oui |  |

## payments

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants |
| `invoice_id` | text |  | → invoices |
| `received_on` | date | oui |  |
| `amount_cents` | bigint | oui |  |
| `refunded_cents` | bigint | oui |  |
| `method` | text | oui | `virement`, `carte`, `prelevement`, `cheque`, `autre`, `report` |
| `reference` | text |  |  |
| `provider` | text |  |  |
| `provider_ref` | text |  |  |
| `status` | text | oui | `recu`, `en_cours`, `refuse`, `rembourse` |
| `note` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |

## invoice_files

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `invoice_id` | text | oui | clé primaire ; → invoices |
| `tenant_id` | text | oui | → tenants |
| `name` | text | oui |  |
| `sha256` | text | oui |  |
| `bytes` | bytea | oui |  |
| `created_at` | timestamptz | oui |  |

## provider_events

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `provider` | text | oui |  |
| `type` | text | oui |  |
| `tenant_ref` | text |  |  |
| `received_at` | timestamptz | oui |  |
| `handled_at` | timestamptz |  |  |
| `outcome` | text |  |  |
| `payload` | jsonb | oui |  |

## usage_counters

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `tenant_id` | text | oui | clé primaire ; → tenants, supprimé avec elle |
| `day` | date | oui | clé primaire |
| `metric` | text | oui | clé primaire |
| `value` | double | oui |  |

## account_tokens

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui |  |
| `kind` | text | oui | `invitation`, `reinitialisation` |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `expires_at` | timestamptz | oui |  |
| `used_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## outbox

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `recipient` | text | oui |  |
| `user_id` | text |  |  |
| `kind` | text | oui |  |
| `subject` | text | oui |  |
| `body` | text | oui |  |
| `link` | text |  |  |
| `status` | text | oui | `en_attente`, `envoye`, `echec`, `sans_envoi` |
| `attempts` | integer | oui |  |
| `error` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `sent_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## workflows

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `description` | text |  |  |
| `applies` | jsonb | oui |  |
| `is_default` | boolean | oui |  |
| `standard` | boolean | oui |  |
| `affair_id` | text |  |  |
| `position` | integer | oui |  |
| `archived_at` | timestamptz |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## workflow_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `workflow_id` | text | oui |  |
| `number` | integer | oui |  |
| `status` | text | oui | `brouillon`, `publiee`, `remplacee` |
| `graph` | jsonb | oui |  |
| `note` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `published_by` | text |  |  |
| `published_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (workflow_id, number).

## workflow_events

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `step` | text | oui |  |
| `kind` | text | oui |  |
| `label` | text | oui |  |
| `detail` | jsonb |  |  |
| `ok` | boolean | oui |  |
| `at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## offers

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `reference` | text | oui |  |
| `activity_id` | text | oui |  |
| `owner_id` | text |  |  |
| `status` | text | oui | `brouillon`, `active`, `archivee` |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (tenant_id, reference).

## offer_versions

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `offer_id` | text | oui |  |
| `number` | integer | oui |  |
| `status` | text | oui | `brouillon`, `soumise`, `publiee`, `remplacee`, `refusee` |
| `name` | text | oui |  |
| `positioning` | text | oui |  |
| `pitch` | text | oui |  |
| `structure` | jsonb | oui |  |
| `problems` | text[] | oui |  |
| `needs` | text[] | oui |  |
| `method` | jsonb | oui |  |
| `services` | jsonb | oui |  |
| `skills` | text[] | oui |  |
| `expertises` | text[] | oui |  |
| `cases` | jsonb | oui |  |
| `deliverables` | text[] | oui |  |
| `strengths` | text[] | oui |  |
| `service_types` | text[] | oui |  |
| `sectors` | text[] | oui |  |
| `note` | text |  |  |
| `pdf_key` | text |  |  |
| `pdf_name` | text |  |  |
| `pdf_size` | integer |  |  |
| `pdf_sha256` | text |  |  |
| `pdf_pages` | integer |  |  |
| `pdf_chars` | integer |  |  |
| `pdf_error` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `submitted_by` | text |  |  |
| `submitted_at` | timestamptz |  |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `decision_note` | text |  |  |
| `published_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (offer_id, number).

## offer_passages

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `version_id` | text | oui |  |
| `ordinal` | integer | oui |  |
| `page` | integer |  |  |
| `section` | text |  |  |
| `text` | text | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## offer_files

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `version_id` | text | oui |  |
| `name` | text | oui |  |
| `mime` | text | oui |  |
| `size` | integer | oui |  |
| `blob_key` | text | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## offer_matches

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `offer_id` | text | oui |  |
| `version_id` | text | oui |  |
| `score` | double | oui |  |
| `coverage` | jsonb | oui |  |
| `gaps` | jsonb | oui |  |
| `reasons` | jsonb | oui |  |
| `engine` | text | oui |  |
| `decision` | text | oui | `suggeree`, `retenue`, `ecartee` |
| `decision_note` | text |  |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (affair_id, offer_id) ; (tenant_id, id).

## search_index

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `kind` | text | oui | `document`, `offre`, `connaissance`, `consultant`, `reponse` |
| `ref_id` | text | oui |  |
| `part` | text | oui |  |
| `affair_id` | text |  |  |
| `title` | text | oui |  |
| `place` | text |  |  |
| `page` | integer |  |  |
| `text` | text | oui |  |
| `stamp` | text | oui |  |
| `search_text` | text | oui |  |
| `tsv` | tsvector |  |  |
| `model` | text | oui |  |
| `vector` | bytea |  |  |
| `signature` | bit(256) |  |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## index_queue

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `kind` | text | oui | clé primaire |
| `ref_id` | text | oui | clé primaire |
| `at` | timestamptz | oui |  |
| `claimed_at` | timestamptz |  |  |
| `tenant_id` | text | oui | clé primaire ; → tenants, supprimé avec elle |

## ai_providers

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `kind` | text | oui | `anthropic`, `openai`, `azure` |
| `base_url` | text |  |  |
| `api_version` | text |  |  |
| `secret` | text |  |  |
| `models` | jsonb | oui |  |
| `active` | boolean | oui |  |
| `checked_at` | timestamptz |  |  |
| `check_error` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## agent_runs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text |  |  |
| `parent_id` | text |  |  |
| `agent` | text | oui |  |
| `trigger` | text | oui | `humain`, `workflow`, `evenement`, `planifie`, `orchestrateur` |
| `instruction` | text |  |  |
| `target` | text |  |  |
| `status` | text | oui | `en_attente`, `en_cours`, `terminee`, `echec`, `annulee` |
| `engine` | text | oui |  |
| `model` | text |  |  |
| `summary` | text |  |  |
| `opinion` | text |  |  |
| `checks` | jsonb | oui |  |
| `stats` | jsonb | oui |  |
| `error` | text |  |  |
| `input_tokens` | integer | oui |  |
| `output_tokens` | integer | oui |  |
| `cost_usd` | double | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `started_at` | timestamptz |  |  |
| `finished_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## agent_steps

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `run_id` | text | oui |  |
| `position` | integer | oui |  |
| `kind` | text | oui | `outil`, `message`, `proposition`, `erreur` |
| `label` | text | oui |  |
| `input` | jsonb |  |  |
| `output` | jsonb |  |  |
| `duration_ms` | integer | oui |  |
| `at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## agent_proposals

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `run_id` | text | oui |  |
| `affair_id` | text | oui |  |
| `agent` | text | oui |  |
| `kind` | text | oui |  |
| `key` | text | oui |  |
| `title` | text | oui |  |
| `detail` | text | oui |  |
| `payload` | jsonb | oui |  |
| `sources` | jsonb | oui |  |
| `confidence` | text | oui | `haute`, `moyenne`, `basse` |
| `status` | text | oui | `proposee`, `acceptee`, `refusee`, `perimee` |
| `result` | jsonb |  |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `decision_note` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## agent_notes

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `run_id` | text |  |  |
| `agent` | text | oui |  |
| `topic` | text | oui |  |
| `content` | text | oui |  |
| `data` | jsonb |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## assistant_threads

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `user_id` | text | oui |  |
| `affair_id` | text |  |  |
| `title` | text | oui |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## assistant_messages

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `thread_id` | text | oui |  |
| `role` | text | oui | `personne`, `assistant` |
| `content` | text | oui |  |
| `sources` | jsonb | oui |  |
| `steps` | jsonb | oui |  |
| `checks` | jsonb | oui |  |
| `engine` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## forecasts

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `affair_id` | text | oui |  |
| `probability` | double | oui |  |
| `low` | double | oui |  |
| `high` | double | oui |  |
| `factors` | jsonb | oui |  |
| `sample` | integer | oui |  |
| `model` | text | oui |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## past_deals

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `label` | text | oui |  |
| `client_name` | text | oui |  |
| `client_id` | text |  |  |
| `sector` | text |  |  |
| `service_type` | text |  |  |
| `consultation_type` | text |  |  |
| `amount` | double |  |  |
| `budget` | double |  |  |
| `received_on` | date |  |  |
| `submitted_on` | date |  |  |
| `decided_on` | date |  |  |
| `outcome` | text | oui | `gagnee`, `perdue` |
| `note` | text |  |  |
| `source` | text | oui |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## skills

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `name` | text | oui |  |
| `category` | text | oui |  |
| `description` | text |  |  |
| `activity_id` | text |  |  |
| `active` | boolean | oui |  |
| `created_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## user_skills

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `user_id` | text | oui | clé primaire |
| `skill_id` | text | oui | clé primaire |
| `level` | integer | oui |  |
| `source` | text | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

## connections

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `kind` | text | oui |  |
| `name` | text | oui |  |
| `settings` | jsonb | oui |  |
| `secrets` | jsonb | oui |  |
| `uses` | jsonb | oui |  |
| `events` | jsonb | oui |  |
| `status` | text | oui | `a_configurer`, `a_verifier`, `operationnelle`, `en_erreur`, `suspendue` |
| `checks` | jsonb | oui |  |
| `checked_at` | timestamptz |  |  |
| `last_error` | text |  |  |
| `entry_hash` | text |  |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `updated_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id) ; (entry_hash).

## connection_syncs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `connection_id` | text | oui |  |
| `task` | text | oui |  |
| `every_minutes` | integer |  |  |
| `cursor` | jsonb |  |  |
| `next_run_at` | timestamptz |  |  |
| `last_run_at` | timestamptz |  |  |
| `last_status` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## connection_runs

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `connection_id` | text | oui |  |
| `task` | text | oui |  |
| `trigger` | text | oui | `manuel`, `planifie`, `workflow` |
| `status` | text | oui | `en_cours`, `terminee`, `partielle`, `echec` |
| `read_count` | integer | oui |  |
| `created_count` | integer | oui |  |
| `updated_count` | integer | oui |  |
| `skipped_count` | integer | oui |  |
| `failed_count` | integer | oui |  |
| `message` | text |  |  |
| `lines` | jsonb | oui |  |
| `requested_by` | text |  |  |
| `started_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## external_links

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `connection_id` | text | oui |  |
| `object_type` | text | oui |  |
| `object_id` | text | oui |  |
| `affair_id` | text |  |  |
| `external_id` | text | oui |  |
| `external_url` | text |  |  |
| `stamp` | text |  |  |
| `data` | jsonb | oui |  |
| `synced_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## event_queue

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `at` | timestamptz | oui |  |
| `action` | text | oui |  |
| `object_type` | text | oui |  |
| `object_id` | text |  |  |
| `affair_id` | text |  |  |
| `actor` | text |  |  |
| `summary` | text | oui |  |
| `claimed_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## deliveries

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `connection_id` | text | oui |  |
| `event` | text | oui |  |
| `affair_id` | text |  |  |
| `payload` | jsonb | oui |  |
| `status` | text | oui | `en_attente`, `livree`, `echec` |
| `attempts` | integer | oui |  |
| `response_status` | integer |  |  |
| `response_excerpt` | text |  |  |
| `duration_ms` | integer |  |  |
| `created_at` | timestamptz | oui |  |
| `delivered_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## intake

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `connection_id` | text |  |  |
| `source` | text | oui |  |
| `external_id` | text | oui |  |
| `external_url` | text |  |  |
| `title` | text | oui |  |
| `client_name` | text |  |  |
| `sender` | text |  |  |
| `summary` | text |  |  |
| `amount` | double |  |  |
| `due_at` | timestamptz |  |  |
| `received_at` | timestamptz | oui |  |
| `data` | jsonb | oui |  |
| `files` | jsonb | oui |  |
| `status` | text | oui | `a_traiter`, `convertie`, `ecartee` |
| `affair_id` | text |  |  |
| `decided_by` | text |  |  |
| `decided_at` | timestamptz |  |  |
| `decision_note` | text |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## sso_attempts

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |
| `nonce` | text | oui |  |
| `verifier` | text | oui |  |
| `back` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `expires_at` | timestamptz | oui |  |

## imports

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `kind` | text | oui |  |
| `affair_id` | text |  |  |
| `file_name` | text | oui |  |
| `blob_key` | text |  |  |
| `sheet` | text |  |  |
| `headers` | jsonb | oui |  |
| `mapping` | jsonb | oui |  |
| `rows` | jsonb | oui |  |
| `first_line` | integer | oui |  |
| `attachments` | jsonb | oui |  |
| `status` | text | oui | `a_verifier`, `importe`, `annule` |
| `duplicates` | text | oui | `ignorer`, `completer`, `remplacer` |
| `counts` | jsonb | oui |  |
| `rejected` | jsonb | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `applied_at` | timestamptz |  |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).

## transfers

| Colonne | Type | Obligatoire | Précisions |
|---|---|:-:|---|
| `id` | text | oui | clé primaire |
| `kind` | text | oui | `sauvegarde`, `restauration` |
| `status` | text | oui | `reception`, `en_attente`, `en_cours`, `pret`, `termine`, `echec` |
| `name` | text | oui |  |
| `size` | bigint | oui |  |
| `expected` | bigint |  |  |
| `parts` | jsonb | oui |  |
| `progress` | integer | oui |  |
| `step` | text |  |  |
| `error` | text |  |  |
| `stats` | jsonb | oui |  |
| `created_by` | text |  |  |
| `created_at` | timestamptz | oui |  |
| `finished_at` | timestamptz |  |  |
| `expires_at` | timestamptz | oui |  |
| `tenant_id` | text | oui | → tenants, supprimé avec elle |

Unicité : (tenant_id, id).
