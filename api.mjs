const URL = 'https://megqvegbmylmjcztgidd.supabase.co';
const KEY = 'sb_publishable_xh2dMdYGXShbYaJmNpPLwA_spqDZ9rz';
export let session = JSON.parse(localStorage.getItem('pf-session') || 'null');
let refreshing;

export function setSession(value) {
  session = value;
  if (value) localStorage.setItem('pf-session', JSON.stringify(value));
  else localStorage.removeItem('pf-session');
}

export async function request(path, {method='GET', body, token, headers={}}={}) {
  const response = await fetch(URL+path, {
    method, signal:AbortSignal.timeout(15000),
    headers:{apikey:KEY, ...(token ? {Authorization:'Bearer '+token} : {}),
      ...(body && !(body instanceof Blob) ? {'Content-Type':'application/json'} : {}), ...headers},
    body:body instanceof Blob ? body : body===undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.text();
  let data;
  try { data = JSON.parse(result); } catch { data = result; }
  if (!response.ok) throw Object.assign(new Error(data?.msg || data?.message || data?.error_description || 'Server antwortet mit '+response.status), {status:response.status, code:data?.code});
  return data;
}

export async function auth(action, values) {
  const redirect=new globalThis.URL(location.pathname,location.origin);
  const invite=new URLSearchParams(location.search).get('einladung');
  if (invite) redirect.searchParams.set('einladung',invite);
  const path = action==='signup' ? '/signup?redirect_to='+encodeURIComponent(redirect.href) : '/token?grant_type=password';
  const data = await request('/auth/v1'+path,{method:'POST',body:values});
  if (data.access_token) setSession(data);
  return data;
}

export async function requestPasswordReset(email) {
  const redirect = new globalThis.URL(location.pathname, location.origin);
  try {
    await request('/auth/v1/recover?redirect_to='+encodeURIComponent(redirect.href), {
      method:'POST', body:{email}
    });
  } catch (error) {
    // Keep responses independent of account existence and address-specific limits.
    if (!error.status || error.status >= 500) throw error;
  }
}

export function updatePassword(accessToken, password) {
  return request('/auth/v1/user', {method:'PUT', token:accessToken, body:{password}});
}

async function token() {
  if (!session) throw new Error('Bitte anmelden.');
  if (session.expires_at > Date.now()/1000+60) return session.access_token;
  refreshing ??= request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}})
    .then(data => { setSession(data); return data.access_token; }).finally(() => { refreshing = null; });
  return refreshing;
}

export async function signOut(accessToken) {
  await request('/auth/v1/logout?scope=local',{method:'POST',token:accessToken || await token()});
}

export async function db(path, options={}) {
  return request('/rest/v1/'+path,{...options,token:await token()});
}
export const rpc = (name, body) => db('rpc/'+name,{method:'POST',body});

export async function storage(path, options={}) {
  return request('/storage/v1/'+path,{...options,token:await token()});
}

export function realtime(change) {
  let socket, closed=false, beat, retry;
  async function connect() {
    try {
      const access = await token();
      if (closed) return;
      socket = new WebSocket(URL.replace('https','wss')+'/realtime/v1/websocket?apikey='+KEY+'&vsn=1.0.0');
      socket.onopen = () => {
        socket.send(JSON.stringify({topic:'realtime:pf',event:'phx_join',ref:'1',payload:{
          config:{broadcast:{self:false},presence:{enabled:false},postgres_changes:[
            {event:'*',schema:'public',table:'entries'},{event:'*',schema:'public',table:'memberships'}]},access_token:access
        }}));
        beat = setInterval(() => socket.send(JSON.stringify({topic:'phoenix',event:'heartbeat',payload:{},ref:String(Date.now())})),25000);
      };
      socket.onmessage = event => { if (JSON.parse(event.data).event==='postgres_changes') change(); };
      socket.onclose = () => { clearInterval(beat); if (!closed) retry=setTimeout(connect,5000); };
    } catch { if (!closed) retry=setTimeout(connect,10000); }
  }
  connect();
  return () => { closed=true; clearInterval(beat); clearTimeout(retry); socket?.close(); };
}
