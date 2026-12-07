// Cookie сессии читается только сервером. В браузере остаётся снимок статистики для офлайн-режима.
window.accountStore = (() => {
  const cacheKey = "saga_account_snapshot";
  let state = {user:null};
  try {
    state = JSON.parse(localStorage.getItem(cacheKey)) || state;
    localStorage.removeItem("saga_users");
    localStorage.removeItem("saga_session");
  } catch {}
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("saga-account") : null;
  // На loopback браузер может обращаться к локальному серверу при отключённом интернете.
  const canReachServer = () => navigator.onLine || ["localhost", "127.0.0.1"].includes(location.hostname);
  async function request(path, body) {
    const response = await fetch("/api/"+path, {method:body?"POST":"GET",cache:"no-store",
      headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
    const result=await response.json().catch(()=>({error:"Запусти сайт через node server.mjs."}));
    if(!response.ok || result.error) throw Object.assign(new Error(result.error || "Сервер недоступен."),{status:response.status});
    return result;
  }
  let revision=0;
  function apply(result) {
    revision++;
    const changed=state.user?.id!==result.user?.id || state.user?.email!==result.user?.email;
    state={...result,aiEnabled:result.aiEnabled ?? state.aiEnabled,localDemo:result.localDemo ?? state.localDemo};
    try {localStorage.setItem(cacheKey,JSON.stringify(state));} catch {}
    document.dispatchEvent(new Event(changed?"saga:identity":"saga:stats"));
  }
  async function refresh() {
    if (!canReachServer()) return;
    const current=revision;
    try {
      const result=await request("session");
      if(current===revision) apply(result);
      document.querySelector("#server-notice").hidden=true;
      await sync();
    } catch {
      if(canReachServer()) document.querySelector("#server-notice").hidden=false;
    }
  }
  let syncing=false;
  async function sync() {
    if(syncing || !state.user || !canReachServer()) return;
    syncing=true;
    try {
      const id=state.user.id;
      const email=state.user.email;
      const prefix=pendingPrefix(state.user);
      while(state.user?.id===id && state.user.email===email) {
        const key=Object.keys(localStorage).find(k=>k.startsWith(prefix));
        if(!key) break;
        const item=JSON.parse(localStorage.getItem(key));
        if(!item || item.owner!==id || item.ownerEmail!==email) break;
        const updated=await request("activity",item);
        localStorage.removeItem(key);
        if(updated.progress?.some(r=>r.topic===item.topic && r.kind===item.kind && r.ratio>=(item.kind==="quiz"?0.8:1))) localStorage.removeItem("saga_course_v1:"+encodeURIComponent(updated.user.email)+":pending-pass:"+item.kind+":"+item.topic);
        if(state.user?.id===id && state.user.email===email) apply(updated);
      }
    } finally {syncing=false;}
  }
  // После смены базы старый числовой id может принадлежать другому студенту.
  function pendingPrefix(user) {
    return "saga_pending:"+user.id+":"+encodeURIComponent(user.email)+":";
  }
  function enqueue(topic,kind,answers) {
    const event=crypto.randomUUID();
    const item={event,topic,kind,answers,owner:state.user.id,ownerEmail:state.user.email};
    localStorage.setItem(pendingPrefix(state.user)+event,JSON.stringify(item));
    sync().catch(()=>{});
  }
  window.addEventListener("online",refresh);
  window.addEventListener("focus",refresh);
  channel?.addEventListener("message",refresh);
  return {get state(){return state;},canReachServer,request,apply,refresh,enqueue,notify(){channel?.postMessage("refresh");}};
})();
