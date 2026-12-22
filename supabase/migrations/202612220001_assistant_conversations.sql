-- Assistant transcripts: private writes through the server, verified operators only for reads.
create table public.assistant_turns (
 id uuid primary key default gen_random_uuid(),
 session_id text not null check (length(session_id) between 16 and 128),
 language text not null check (language in ('ar','en')),
 user_message text not null check (length(user_message) between 1 and 2000),
 assistant_message text check (length(assistant_message) <= 2500),
 created_at timestamptz not null default now()
);
create index assistant_turns_session_idx on public.assistant_turns(session_id,created_at,id);
create index assistant_turns_recent_idx on public.assistant_turns(created_at desc);
alter table public.assistant_turns enable row level security;
revoke all on public.assistant_turns from public,anon,authenticated;
grant select,insert,update,delete on public.assistant_turns to service_role;

create table factory_private.assistant_reviews (
 session_id text primary key check (length(session_id) between 16 and 128),
 interest text not null check (interest in ('new','interested','follow_up','closed')),
 updated_at timestamptz not null default now()
);
alter table factory_private.assistant_reviews enable row level security;
revoke all on factory_private.assistant_reviews from public,anon,authenticated;

create function public.factory_assistant_conversations(target_session text default null, new_interest text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from factory_private.operators a join auth.users u on a.user_id=u.id
 where a.user_id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null
 and (u.banned_until is null or u.banned_until < now())) then
 raise insufficient_privilege using message='Operator access required';
 end if;
 if new_interest is not null then
 if target_session is null or new_interest not in ('new','interested','follow_up','closed')
 or not exists(select 1 from public.assistant_turns t where t.session_id=target_session) then
 raise exception 'Invalid conversation or status'; end if;
 insert into factory_private.assistant_reviews(session_id,interest) values(target_session,new_interest)
 on conflict(session_id) do update set interest=excluded.interest,updated_at=now();
 end if;
 if target_session is not null then
 return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'created_at',t.created_at,'user',t.user_message,'assistant',t.assistant_message) order by t.created_at,t.id)
 from public.assistant_turns t where t.session_id=target_session and t.created_at>=now()-interval '90 days'),'[]'::jsonb);
 end if;
 return coalesce((select jsonb_agg(to_jsonb(s) order by s.last_at desc) from (
 select t.session_id,max(t.created_at) last_at,min(t.created_at) first_at,count(*) turns,
 coalesce(r.interest,'new') interest,
 (array_agg(t.user_message order by t.created_at desc,t.id desc))[1] preview,
 exists(select 1 from public.leads l where l.session_id=t.session_id and l.consent_at is not null) has_lead,
 (select jsonb_build_object('name',l.name,'contact',l.contact,'contact_method',l.contact_method) from public.leads l where l.session_id=t.session_id and l.consent_at is not null order by l.consent_at desc limit 1) lead
 from public.assistant_turns t left join factory_private.assistant_reviews r on r.session_id=t.session_id
 where t.created_at>=now()-interval '90 days'
 group by t.session_id,r.interest order by max(t.created_at) desc limit 100
 ) s),'[]'::jsonb);
end $$;
revoke all on function public.factory_assistant_conversations(text,text) from public,anon;
grant execute on function public.factory_assistant_conversations(text,text) to authenticated;
