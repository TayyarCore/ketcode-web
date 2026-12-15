-- Disposable local database only. Apply migration and seed twice (seed only).
begin;
update public.delivery_orders set client_id=null;
insert into auth.users(id,email,email_confirmed_at) values
('00000000-0000-4000-8000-000000000001','one@example.test',now()),
('00000000-0000-4000-8000-000000000002','two@example.test',now());
update public.delivery_orders set client_id='00000000-0000-4000-8000-000000000001' where source_key='437da0045d4a80209e28cf67de87bc8b';
update public.delivery_orders set client_id='00000000-0000-4000-8000-000000000002' where source_key='437da0045d4a803b95c4f408309bc0ec';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
begin
 if (select count(*) from public.delivery_orders)<>1 or
 (select count(*) from public.delivery_steps)<>13 or
 exists(select from public.delivery_orders where organization='مشرق المدينة')
 then raise exception 'Isolation failed'; end if;
 begin
 update public.delivery_steps set done=true;
 raise exception 'Customer write allowed';
 exception when insufficient_privilege then null; end;
 if public.request_transformation('Test')<>public.request_transformation('Test')
 then raise exception 'Duplicate request'; end if;
end $$;
rollback;
