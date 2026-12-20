import { progress } from './progress.mjs';

const $ = selector => document.querySelector(selector);
const message = $('#message');
const ordering = new URLSearchParams(location.search).get('service') === 'smart';
let email, token, config;
const add = (parent, tag, value) => {
  const child = document.createElement(tag);
  child.textContent = value;
  parent.append(child);
  return child;
};

async function call(path, body) {
  config ??= await fetch('/api/delivery-config').then(r => r.json());
  if (!config.url || !config.key) throw Error();
  const headers = {apikey:config.key, 'Content-Type':'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(config.url + path, {
    method: body ? 'POST' : 'GET', headers, cache:'no-store',
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    if (response.status === 401 && token) location.reload();
    throw Error();
  }
  return response.status === 204 ? null : response.json();
}

async function pairing(card,id) {
  const check = async issue => {
    const response = await fetch('/api/site-code',{method:'POST',cache:'no-store',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({id,issue})});
    if (!response.ok) throw Error();
    return response.json();
  };
  const state = await check(false);
  if (state.status === 'linked') return add(card,'p','الموقع مرتبط بتيار للمعاينة الخاصة.');
  if (state.status !== 'ready') return;
  add(card,'h3','ربط الموقع بتيار');
  add(card,'p','من إعدادات تيار افتح التكاملات ثم ربط الموقع الإلكتروني. إصدار رمز جديد يلغي السابق.');
  const button = add(card,'button','إصدار رمز الربط');
  button.type = 'button';
  const output = add(card,'p','');
  output.setAttribute('role','status');
  let timer;
  button.onclick = async () => {
    button.disabled = true;
    try {
      const result = await check(true);
      if (result.status === 'wait') { message.textContent='انتظر دقيقة من آخر إصدار.'; return; }
      clearTimeout(timer);
      message.textContent='';
      output.replaceChildren();
      if (result.status === 'linked') { button.hidden=true; output.textContent='الموقع مرتبط بتيار.'; return; }
      if (!result.code) throw Error();
      add(output,'bdi',result.code.match(/.{4}/g).join('-')).dir='ltr';
      add(output,'span',' · صالح لمرة واحدة خلال ٣٠ دقيقة للمعاينة الخاصة فقط.');
      timer=setTimeout(()=>{output.textContent='انتهت صلاحية الرمز.';},1800000);
    } catch { message.textContent='تعذّر إصدار الرمز. حدّث الطلبات وحاول مجددًا.'; }
    finally { button.disabled=false; }
  };
}

function render(order) {
  const card = add($('#orders'),'article','');
  add(card,'h2', order.organization);
  add(card,'p', order.service + ' · ' + order.stage);
  add(card,'p','بداية الخدمة ' + (order.starts_on || 'غير محددة') + ' — النهاية ' + (order.ends_on || 'غير محددة'));
  const steps = order.delivery_steps.sort((a,b)=>a.position-b.position);
  const percent = progress(steps);
  add(card,'strong','إنجاز المهام ' + percent + '%');
  const meter = add(card,'progress','');
  meter.max = 100;
  meter.value = percent;
  meter.setAttribute('aria-label','إنجاز المهام');
  add(card,'h3','المطلوب منك');
  const pending = steps.filter(step => step.client_action && !step.done);
  if (!pending.length) add(card,'p','لا توجد مهام مطلوبة منك حاليًا.');
  const actions = add(card,'ul','');
  pending.forEach(step => add(actions,'li',step.title));
  void pairing(card,order.id).catch(()=>{});
  const details = add(card,'details','');
  add(details,'summary','جميع خطوات التسليم');
  steps.forEach(step => add(details,'p',(step.done ? '✓ مكتمل · ' : 'متبقٍ · ') + step.title));
}

async function refresh() {
  const orders = await call('/rest/v1/delivery_orders?select=id,organization,service,stage,starts_on,ends_on,delivery_steps(*)&order=created_at.desc');
  $('#orders').replaceChildren();
  $('#request').hidden = !ordering || orders.length > 0;
  if (!orders.length && !ordering) add($('#orders'),'p','لا توجد طلبات مرتبطة بهذا الحساب. لتأكيد ربط مشروع سابق تواصل مع contactus@ketcode.com');
  orders.forEach(render);
}

function bind(selector, action, error) {
  const element = $(selector);
  const button = element.querySelector('button') || element;
  element.addEventListener(element.tagName === 'FORM' ? 'submit' : 'click', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    message.textContent = 'جارٍ التحميل…';
    try {
      message.textContent = (await action(element.querySelector('input')?.value.trim())) || '';
    } catch {
      message.textContent = error;
    } finally {
      button.disabled = false;
    }
  });
}
bind('#email',async value => {
  email = value;
  const redirect = location.origin + '/orders.html' + (ordering ? '?service=smart' : '');
  await call('/auth/v1/otp?redirect_to=' + encodeURIComponent(redirect),{email,create_user:ordering});
  $('#email').hidden = true;
  $('#otp').hidden = false;
  return 'افتح رابط الدخول في بريدك أو أدخل رمز التحقق إذا وصلك رمز.';
},'تعذّر إرسال الرمز. تأكد من بريد الحساب وحاول لاحقًا.');
bind('#otp',async value => {
  const session = await call('/auth/v1/verify',{email,token:value,type:'email'});
  if (!session.user?.email_confirmed_at || !session.access_token) throw Error();
  token = session.access_token;
  $('#otp').hidden = true;
  $('main').hidden = $('#exit').hidden = false;
  try { await refresh(); } catch { return 'تعذر تحميل الطلبات. اضغط تحديث الطلبات.'; }
},'تحقق من الرمز أو اطلب رمزًا جديدًا.');
bind('#request',async company => {
  await call('/rest/v1/rpc/request_transformation',{company});
  $('#request').hidden = true;
  await refresh();
  return 'تم تسجيل الطلب للمراجعة.';
},'تعذر تأكيد النتيجة. حدّث الطلبات قبل إعادة المحاولة.');
bind('#reload',refresh,'تعذّر التحديث. حاول مجددًا.');
$('#exit').onclick = async () => {
  $('main').hidden = true;
  try { await call('/auth/v1/logout?scope=local',{}); } finally { location.reload(); }
};
window.addEventListener('pageshow',event => { if (event.persisted) location.reload(); });

async function acceptEmailLink() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (!fragment.has('access_token') && !fragment.has('error')) return;
  history.replaceState(null, '', location.pathname + location.search);
  token = fragment.get('access_token');
  try {
    if (!token || !(await call('/auth/v1/user')).email_confirmed_at) throw Error();
    $('#email').hidden = $('#otp').hidden = true;
    $('main').hidden = $('#exit').hidden = false;
    await refresh();
  } catch {
    if ($('main').hidden) token = null;
    message.textContent = 'تعذر فتح الطلبات. اطلب رابطًا جديدًا أو حدّث الطلبات.';
  }
}
acceptEmailLink();
