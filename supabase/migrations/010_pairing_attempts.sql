-- Atomically count failed claims against a pairing-code id without storing the
-- submitted plaintext code. Only the server's service_role may call this RPC.
create or replace function public.record_pairing_failure(p_pairing_code_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_attempts integer;
begin
  update public.pairing_codes
     set attempts = coalesce(attempts, 0) + 1,
         invalidated_at = case
           when coalesce(attempts, 0) + 1 >= 5 then now()
           else invalidated_at
         end
   where id = p_pairing_code_id
     and claimed_at is null
     and invalidated_at is null
     and expires_at > now()
  returning attempts into new_attempts;

  return new_attempts;
end;
$$;

revoke all on function public.record_pairing_failure(uuid) from public, anon, authenticated;
grant execute on function public.record_pairing_failure(uuid) to service_role;
