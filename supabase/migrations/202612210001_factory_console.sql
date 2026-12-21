-- Provision verified operator IDs separately via the SQL editor.
create schema if not exists factory_private;
revoke all on schema factory_private from public,anon,authenticated;
create table factory_private.operators (
 user_id uuid primary key references auth.users(id) on delete cascade
);
create table factory_private.records (
 order_id uuid primary key references public.delivery_orders(id) on delete cascade,
 note text not null default '', due date, docs jsonb not null default '[]',
 subscription text not null default '', changed_at timestamptz default now()
);
revoke all on all tables in schema factory_private from public,anon,authenticated;
alter table factory_private.operators enable row level security;
alter table factory_private.records enable row level security;

create function factory_private.snapshot(o public.delivery_orders) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object(
 'id',o.id,'organization',o.organization,'service',o.service,'stage',o.stage,
 'starts_on',o.starts_on,'ends_on',o.ends_on,'linked',o.client_id is not null,
 'steps',coalesce((select jsonb_agg(to_jsonb(s)-'order_id' order by position)
 from public.delivery_steps s where s.order_id=o.id),'[]'::jsonb),
 'internal',coalesce((select to_jsonb(r)-'order_id' from factory_private.records r where r.order_id=o.id),'{}'::jsonb))
$$;

create function public.factory_console(prior jsonb default null, edits jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 o public.delivery_orders; step jsonb; meta jsonb; n int; last_pos int;
begin
 if not exists(select 1 from factory_private.operators a join auth.users u on a.user_id=u.id
 where a.user_id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null
 and (u.banned_until is null or u.banned_until < now())) then
 raise insufficient_privilege using message='Operator access required';
 end if;
 if edits is not null then
 select * into strict o from public.delivery_orders where id=(prior->>'id')::uuid for update;
 perform 1 from public.delivery_steps where order_id=o.id for update;
 if prior is distinct from factory_private.snapshot(o) then
 raise exception 'STALE_ORDER' using errcode='PT409';
 end if;
 meta:=edits->'internal';
 n:=jsonb_array_length(prior->'steps');
 if coalesce(length(trim(edits->>'service')),0) not between 1 and 120
 or coalesce(length(trim(edits->>'stage')),0) not between 1 and 160
 or jsonb_typeof(edits->'steps') is distinct from 'array'
 or jsonb_array_length(edits->'steps') not between n and n+50
 or jsonb_typeof(meta->'docs') is distinct from 'array'
 or length(meta::text)>30000 then raise exception 'Invalid details'; end if;
 update public.delivery_orders set service=trim(edits->>'service'),stage=trim(edits->>'stage'),
 starts_on=(edits->>'starts_on')::date,ends_on=(edits->>'ends_on')::date where id=o.id;
 select coalesce(max(position),0) into last_pos from public.delivery_steps where order_id=o.id;
 for i in 0..jsonb_array_length(edits->'steps')-1 loop
 step:=edits->'steps'->i;
 if coalesce(length(trim(step->>'title')),0) not between 1 and 500 then raise exception 'Invalid task'; end if;
 insert into public.delivery_steps(order_id,position,title,done,client_action)
 values(o.id,case when i<n then (prior->'steps'->i->>'position')::int else last_pos+i-n+1 end,
 trim(step->>'title'),(step->>'done')::boolean,(step->>'client_action')::boolean)
 on conflict(order_id,position) do update set title=excluded.title,done=excluded.done,client_action=excluded.client_action;
 end loop;
 insert into factory_private.records(order_id,note,due,docs,subscription)
 values(o.id,meta->>'note',(meta->>'due')::date,meta->'docs',meta->>'subscription')
 on conflict(order_id) do update set note=excluded.note,due=excluded.due,docs=excluded.docs,
 subscription=excluded.subscription,changed_at=clock_timestamp();
 end if;
 return coalesce((select jsonb_agg(factory_private.snapshot(d) order by d.created_at desc)
 from public.delivery_orders d),'[]'::jsonb);
end $$;
revoke all on function factory_private.snapshot(public.delivery_orders) from public,anon,authenticated;
revoke all on function public.factory_console(jsonb,jsonb) from public,anon;
grant execute on function public.factory_console(jsonb,jsonb) to authenticated;
