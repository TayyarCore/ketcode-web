-- Run in Factory SQL Editor only. Replace placeholders after verifying authority
-- and matching the confirmed email to the contracting party off-platform.
-- Never put contact information into source control. One order per transaction.
begin;
do $$
declare
 pilot text := 'REPLACE_WITH_SOURCE_KEY';
 email_ text := 'REPLACE_WITH_VERIFIED_EMAIL';
 owner_ uuid;
 target uuid;
 completed integer[] := '{}'; -- reviewed step numbers to mark complete
 phase text := null; -- optional customer-facing stage
 start_ date := null;
 end_ date := null;
begin
 select id into strict owner_ from auth.users
 where lower(email)=lower(email_) and email_confirmed_at is not null and deleted_at is null;
 select id into strict target from public.delivery_orders
 where (source_key=pilot or id::text=pilot) and (client_id is null or client_id=owner_) for update;
 if exists(select from unnest(completed) n where not exists(
 select from public.delivery_steps where order_id=target and position=n))
 then raise exception 'Invalid step'; end if;
 update public.delivery_orders set client_id=owner_, stage=coalesce(phase,stage),
 starts_on=coalesce(start_,starts_on), ends_on=coalesce(end_,ends_on) where id=target;
 update public.delivery_steps set done=true where order_id=target and position=any(completed);
end $$;
commit;
