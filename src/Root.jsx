import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase.js";
import { reconcilePushOwner } from "./lib/push.js";
import Login from "./Login.jsx";
import App from "./App.jsx";
import OAuthConsent from "./OAuthConsent.jsx";
import { installStandaloneViewport } from "./lib/viewport.js";

// Auth gate: the session persists on the device, so this is rarely seen.
export default function Root() {
  const [session, setSession] = useState(undefined); // undefined = still checking

  useEffect(() => installStandaloneViewport(), []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const account = session?.user?.id;
  const ready = session !== undefined;
  useEffect(() => {
    if (ready) reconcilePushOwner(account).catch(() => {});
  }, [ready,account]);

  if (session === undefined) return <div className="app" />;
  if (!session) return <Login />;
  if (location.pathname === "/oauth/consent") return <OAuthConsent />;
  return <App key={session.user.id} session={session} />;
}
