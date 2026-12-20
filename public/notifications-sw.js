// Imported by the existing Workbox worker, keeping its cache and update lifecycle.
const reminderTargets = new Set(["water","breakfast","lunch","dinner","today","workouts"]);
self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { /* show a generic notification */ }
  const target = reminderTargets.has(payload?.target) ? payload.target : "today";
  event.waitUntil(self.registration.showNotification("ProCount", {
    body: payload?.body || "תזכורת חדשה", tag: payload?.tag, data:{target}, icon:"/icon-192.png",
    dir:"rtl", lang:"he",
  }));
});
self.addEventListener("notificationclick", event => {
  const target = event.notification.data?.target;
  event.notification.close();
  if (!reminderTargets.has(target)) return;
  event.waitUntil((async()=>{
    const windows = await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const existing = windows.find(client => new URL(client.url).pathname === "/");
    if (existing) {
      existing.postMessage({type:"procount-reminder",target});
      await existing.focus();
    } else {
      await self.clients.openWindow("/?reminder="+target);
    }
  })());
});
