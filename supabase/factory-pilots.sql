-- Run separately in Factory only. Source keys are stable Notion page ids.
begin;
insert into public.delivery_orders(source_key,organization,stage) values
('437da0045d4a80209e28cf67de87bc8b','الكيان','بانتظار اعتماد المشروع الأول'),
('437da0045d4a803b95c4f408309bc0ec','مشرق المدينة','جمع المتطلبات')
on conflict(source_key) do nothing;
with projects as (
 select id,source_key='437da0045d4a80209e28cf67de87bc8b' kayan from public.delivery_orders
 where source_key in ('437da0045d4a80209e28cf67de87bc8b','437da0045d4a803b95c4f408309bc0ec')
)
insert into public.delivery_steps(order_id,position,title,client_action,done)
select id,position,title,client_action,done from projects cross join lateral (values
 (1,'تقديم السجل التجاري',true,not kayan),
 (2,'تقديم الهوية البصرية وصور المشروع والبروشورات',true,kayan),
 (3,'اعتماد المشروع الأول وتحديد موقعه والوحدات',true,false),
 (4,'تأكيد معرّفات الوحدات والأسعار والتوافر',true,false),
 (5,'تأكيد بيانات التواصل وروابط الحسابات',true,false),
 (6,'تقديم التراخيص وعقود الوساطة اللازمة للنشر حسب الانطباق',true,false),
 (7,'تحديد المستخدمين والبريد والدور لكل مستخدم',true,false),
 (8,'تجهيز الموقع على رابط مؤقت',false,false),
 (9,'إعداد مساحة تيار والوحدات والصلاحيات',false,false),
 (10,'اختبار انعكاس تعديل المدير للسعر في الموقع',false,false),
 (11,'التحقق من تسجيل الاهتمام ومصدره وإسناده ومتابعته',false,false),
 (12,'تسليم النسخة التشغيلية الأولى',false,false),
 (13,'ربط النطاق والبريد بالتوازي',false,false)
) as tasks(position,title,client_action,done)
on conflict(order_id,position) do nothing;
commit;
