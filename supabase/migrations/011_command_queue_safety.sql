-- Queue safety: pending commands expire, and polling claims them atomically.
alter table public.node_commands
  add column if not exists expires_at timestamptz not null default (now() + interval '30 minutes');

alter table public.node_commands drop constraint if exists node_commands_status_check;
alter table public.node_commands add constraint node_commands_status_check
  check (status in ('pending', 'claimed', 'running', 'completed', 'failed', 'cancelled', 'expired'));

-- Skip expired work and claim in one transaction. A stale command is terminal
-- and will never be delivered after an agent reconnects.
create or replace function public.claim_node_commands(p_node_id uuid, p_limit integer default 5)
returns setof public.node_commands
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.node_commands
     set status = 'expired', completed_at = now(), error_message = 'Command expired before the node claimed it.'
   where node_id = p_node_id
     and status in ('pending', 'claimed')
     and started_at is null
     and expires_at <= now();

  return query
  with candidates as (
    select c.id from public.node_commands c
    join public.nodes n on n.id = c.node_id
    where c.node_id = p_node_id and c.status = 'pending'
      and c.expires_at > now() and n.revoked_at is null
      and (
        (c.server_id is not null and exists (
          select 1 from public.servers s where s.id = c.server_id and s.node_id = c.node_id
        ))
        or (c.server_id is null and c.command_type <> 'delete_server')
        or (c.server_id is null and c.command_type = 'delete_server' and not exists (
          select 1 from public.servers s where s.id::text = c.payload->>'server_id' and s.node_id = c.node_id
        ))
      )
    order by c.created_at
    limit least(greatest(coalesce(p_limit, 5), 1), 5)
    for update of c skip locked
  )
  update public.node_commands c
     set status = 'claimed', claimed_at = now(), expires_at = least(c.expires_at, now() + interval '2 minutes')
    from candidates x where c.id = x.id
  returning c.*;
end;
$$;

revoke all on function public.claim_node_commands(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_node_commands(uuid, integer) to service_role;

-- Revalidate node ownership and target existence at the moment the agent starts
-- execution, not only when work is first queued or claimed.
create or replace function public.start_node_command(p_node_id uuid, p_command_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.node_commands c
     set status = 'running', started_at = now()
    from public.nodes n
   where c.id = p_command_id
     and c.node_id = p_node_id
     and c.status = 'claimed'
     and c.expires_at > now()
     and n.id = c.node_id
     and n.revoked_at is null
     and (
       (c.server_id is not null and exists (
         select 1 from public.servers s where s.id = c.server_id and s.node_id = c.node_id
       ))
       or (c.server_id is null and c.command_type <> 'delete_server')
       or (c.server_id is null and c.command_type = 'delete_server' and not exists (
         select 1 from public.servers s where s.id::text = c.payload->>'server_id' and s.node_id = c.node_id
       ))
     );
  return found;
end;
$$;

revoke all on function public.start_node_command(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_node_command(uuid, uuid) to service_role;
