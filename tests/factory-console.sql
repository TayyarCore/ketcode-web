-- Run in a test database with a seeded operator and one sample project only.
begin;
do $$ declare x jsonb; y jsonb; begin
perform set_config('request.jwt.claim.sub',(select user_id::text from factory_private.operators),true);
x:=public.factory_console()->0;
if x is null then raise exception 'Missing test project'; end if;
y:=jsonb_set(x,'{internal}','{"note":"test","subscription":"","docs":[]}');
perform public.factory_console(x,y);
if public.factory_console()->0->'internal'->>'note' is distinct from 'test' then raise exception 'save failed'; end if;
begin perform public.factory_console(x,y);raise exception 'conflict missing'; exception when sqlstate 'PT409' then null;end;
perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
begin perform public.factory_console();raise exception 'access leak'; exception when insufficient_privilege then null;end;
end $$;
rollback;
