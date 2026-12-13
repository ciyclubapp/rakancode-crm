// The WhatsApp gateway (numbers linked by QR, decision 0009). In the Worker it is the container behind the
// WHATSAPP_GATEWAY Durable Object (one instance, "main"); in local tests a plain address (GATEWAY_URL).
import { gatewayClient, type GatewayApi } from "@rakancode/core";
import { appEnv } from "./env";

export function gatewayApi(): GatewayApi | null {
  const e = appEnv();
  if (!e.GATEWAY_SECRET) return null;
  if (e.GATEWAY_URL && e.ENVIRONMENT === "local") {
    const base = e.GATEWAY_URL.replace(/\/+$/, "");
    return gatewayClient((path, init) => fetch(base + path, init), e.GATEWAY_SECRET);
  }
  const ns = e.WHATSAPP_GATEWAY;
  if (!ns) return null;
  const stub = ns.getByName("main");
  return gatewayClient((path, init) => stub.fetch(new Request(`http://gateway${path}`, init)), e.GATEWAY_SECRET);
}
