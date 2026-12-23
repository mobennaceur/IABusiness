-- Une tâche de chiffrage ou de composition suit désormais le document soumis (`followDocument`).
-- Sur une base déjà installée, celles dont la demande court passent à valider ; sans cela elles resteraient comptées en retard jusqu'à la décision.
update tasks t
set status = 'a_valider', progress = greatest(t.progress, 90), blocked_reason = null, updated_at = now()
from approvals a
where a.affair_id = t.affair_id and a.status = 'en_cours' and t.kind = 'tache' and t.status in ('a_faire', 'en_cours', 'bloquee')
  and ((a.object_type = 'chiffrage' and t.family = 'Chiffrage') or (a.object_type = 'proposition' and t.family = 'Proposition'));
