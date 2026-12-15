begin;
create table public.delivery_orders (
 id uuid primary key default gen_random_uuid(),
 client_id uuid references auth.users(id) on delete set null,
 source_key text unique,
 organization text not null check(length(trim(organization)) between 1 and 120),
 service text not null default 'التحول الذكي',
 stage text not null default 'طلب جديد',
 starts_on date, ends_on date,
 check(ends_on >= starts_on),
 created_at timestamptz not null default now()
);
create unique index one_open_request on public.delivery_orders(client_id, service) where stage='طلب جديد';
create table public.delivery_steps (
 order_id uuid not null references public.delivery_orders on delete cascade,
 position integer not null,
 title text not null,
 client_action boolean not null default false,
 done boolean not null default false,
 primary key(order_id,position)
);
alter table public.delivery_orders enable row level security;
alter table public.delivery_steps enable row level security;
revoke all on public.delivery_orders, public.delivery_steps from anon, authenticated, public;
grant select on public.delivery_orders, public.delivery_steps to authenticated;
create policy owned_orders on public.delivery_orders for select to authenticated
 using(client_id=(select auth.uid()));
create policy owned_steps on public.delivery_steps for select to authenticated
 using(exists(select 1 from public.delivery_orders o where o.id=order_id));

create function public.request_transformation(company text) returns uuid
language plpgsql security definer set search_path='' as $$
declare uid_ uuid := auth.uid(); project uuid;
begin
 if not exists(select from auth.users where id=uid_ and email_confirmed_at is not null and deleted_at is null)
 then raise exception 'Verified account required'; end if;
 insert into public.delivery_orders(client_id,organization)
 values(uid_,trim(company))
 on conflict(client_id,service) where stage='طلب جديد' do nothing returning id into project;
 if project is null then
  select id into project from public.delivery_orders where client_id=uid_ and stage='طلب جديد' and service='التحول الذكي';
 else
  insert into public.delivery_steps(order_id,position,title) values
   (project,1,'مراجعة الطلب وتأكيد نطاق الخدمة'),(project,2,'اعتماد متطلبات التنفيذ'),
   (project,3,'تجهيز المعاينة'),(project,4,'الاختبار والتسليم');
 end if;
 return project;
end $$;
revoke execute on function public.request_transformation(text) from public,anon;
grant execute on function public.request_transformation(text) to authenticated;
commit;
