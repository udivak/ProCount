import webpush from "npm:web-push@3.6.7";

export async function sendOnce(device, message, vapidDetails, fetcher = fetch) {
  // Endpoints come from the client. Never follow redirects or send to arbitrary hosts.
  const url = new URL(device.endpoint);
  const hosts = ["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"];
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !(hosts.includes(url.hostname) || url.hostname.endsWith(".push.apple.com"))) return 400;
  const request = webpush.generateRequestDetails(device, JSON.stringify(message), {
    TTL: 900, vapidDetails, contentEncoding: "aes128gcm",
  });
  const response = await fetcher(url.href, {
    method: "POST", headers: request.headers, body: new Uint8Array(request.body),
    redirect: "error", signal: AbortSignal.timeout(8000),
  });
  await response.body?.cancel();
  return response.status;
}

export async function deliver(send, wait = () => new Promise(resolve => setTimeout(resolve, 1500))) {
  try {
    let status = await send();
    if (status === 429 || status === 503) {
      await wait();
      status = await send();
    }
    if (status === 404 || status === 410) return "expired";
    return status >= 200 && status < 300 ? "accepted" : "failed";
  } catch {
    return "unknown";
  }
}
