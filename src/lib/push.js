// Browser-side permission and subscription only. All API calls live in store.js.
export function pushAvailability() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && !navigator.standalone && !matchMedia("(display-mode: standalone)").matches)
    return "באייפון יש להוסיף את ProCount למסך הבית דרך תפריט השיתוף ולפתוח אותה משם.";
  if (!("Notification" in window && "serviceWorker" in navigator && "PushManager" in window))
    return "התראות אינן זמינות כאן. באייפון נדרש iOS 16.4 ומעלה.";
  if (Notification.permission === "denied") return "ההתראות חסומות. יש לאפשר אותן בהגדרות ההתראות של המכשיר.";
  return "";
}

export async function currentSubscription() {
  const registration = await navigator.serviceWorker?.getRegistration();
  return await registration?.pushManager?.getSubscription() || null;
}

export async function subscribe(publicKey) {
  if (!publicKey) throw Error("unconfigured");
  if (await Notification.requestPermission() !== "granted") throw Error("denied");
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) throw Error("inactive");
  const key = Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")), ch=>ch.charCodeAt(0));
  const current = await registration.pushManager.getSubscription();
  if (current && !current.options?.applicationServerKey) return current;
  if (current) {
    const oldKey = new Uint8Array(current.options.applicationServerKey);
    if (oldKey.length === key.length && oldKey.every((v,i)=>v===key[i])) return current;
    await current.unsubscribe();
  }
  return registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
}

// Browser subscriptions survive sign-out. Never reuse an endpoint across accounts.
const ownerKey = "procount-push-owner";
export function setPushOwner(userId) {
  if (userId) localStorage.setItem(ownerKey,userId);
  else localStorage.removeItem(ownerKey);
}

export async function reconcilePushOwner(userId) {
  if (!("serviceWorker" in navigator)) return;
  const sub = await currentSubscription();
  if (userId && localStorage.getItem(ownerKey) === userId) return;
  setPushOwner(null);
  if (sub) await sub.unsubscribe();
}
