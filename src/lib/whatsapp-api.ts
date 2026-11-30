import { createServerFn } from "@tanstack/react-start";
import { Capacitor, CapacitorHttp } from "@capacitor/core";

// Cria um fetch com SSL bypassado para w-api.app (necessário pois o servidor deles tem
// problema de SNI que causa ERR_SSL_TLSV1_UNRECOGNIZED_NAME no Node.js)
async function fetchWithSslBypass(url: string, options: RequestInit): Promise<Response> {
  // Só aplica o bypass no Node.js (server-side), não no browser
  if (typeof window === 'undefined' && url.includes('w-api.app')) {
    try {
      // Usa undici (embutido no Node.js 18+) com rejectUnauthorized: false apenas no servidor
      const modName = 'undici';
      const { Agent } = await import(/* @vite-ignore */ modName);
      const agent = new Agent({ connect: { rejectUnauthorized: false } });
      return fetch(url, { ...options, dispatcher: agent } as any);
    } catch {
      // undici não disponível como módulo separado, tenta variável de ambiente
      const prevTLS = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
      try {
        return await fetch(url, options);
      } finally {
        if (prevTLS === undefined) {
          delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
        } else {
          process.env.NODE_TLS_REJECT_UNAUTHORIZED = prevTLS;
        }
      }
    }
  }
  return fetch(url, options);
}

export async function executeWhatsappHttp(
  endpoint: string,
  headers: Record<string, string>,
  payload: any,
) {
  // Se estiver executando no APK nativo (Capacitor Android/iOS), usa HTTP nativo contornando restrições de CORS do WebView
  if (Capacitor.isNativePlatform()) {
    try {
      let res = await CapacitorHttp.post({
        url: endpoint,
        headers,
        data: payload,
      });

      if (res.status === 404) {
        const fallbackEndpoint = endpoint.includes("/message/")
          ? endpoint.replace("/message/", "/messages/")
          : endpoint.replace("/messages/", "/message/");
        res = await CapacitorHttp.post({
          url: fallbackEndpoint,
          headers,
          data: payload,
        });
      }

      const text = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
      if (res.status >= 200 && res.status < 300) {
        return { ok: true, status: res.status, text };
      }
      return { ok: false, status: res.status, text };
    } catch (nativeErr: any) {
      console.warn("[WhatsApp] CapacitorHttp falhou, caindo para fetch:", nativeErr);
    }
  }

  // Fallback para fetch padrão (Node.js no servidor SSR ou navegador web)
  let res: Response;
  try {
    res = await fetchWithSslBypass(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
  } catch (fetchErr: any) {
    // Se falhar o primeiro endpoint por erro de rede/timeout, tenta o fallback com troca de /message/ e /messages/
    const fallbackEndpoint = endpoint.includes("/message/")
      ? endpoint.replace("/message/", "/messages/")
      : endpoint.replace("/messages/", "/message/");

    if (fallbackEndpoint !== endpoint) {
      try {
        res = await fetchWithSslBypass(fallbackEndpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(12000),
        });
      } catch (fallbackErr: any) {
        throw new Error(fetchErr?.message || "Falha de conexão com a API do WhatsApp (timeout/indisponível)");
      }
    } else {
      throw new Error(fetchErr?.message || "Falha de conexão com a API do WhatsApp (timeout/indisponível)");
    }
  }

  // Fallback se 404
  if (res.status === 404) {
    const fallbackEndpoint = endpoint.includes("/message/")
      ? endpoint.replace("/message/", "/messages/")
      : endpoint.replace("/messages/", "/message/");

    try {
      res = await fetchWithSslBypass(fallbackEndpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });
    } catch (_) {}
  }

  const resultText = await res.text();
  return { ok: res.ok, status: res.status, text: resultText };
}

export const sendWhatsappTextOnServer = createServerFn({ method: "POST" })
  .validator(
    (data: { url: string; token: string; instanceId: string; phone: string; text: string }) => data,
  )
  .handler(async ({ data }) => {
    try {
      let baseUrl = data.url.trim();
      if (baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);

      // Convert w-api URL format if needed
      if (baseUrl.includes("painel.w-api.app")) {
        baseUrl = "https://api.w-api.app/v1";
      } else if (baseUrl.includes("api.w-api.app") && !baseUrl.includes("/v1")) {
        baseUrl = baseUrl + "/v1";
      }

      // Default Evolution API endpoint
      let endpoint = `${baseUrl}/message/sendText/${data.instanceId}`;

      // If it's w-api.app, use their specific query param structure
      if (baseUrl.includes("api.w-api.app")) {
        endpoint = `${baseUrl}/message/send-text?instanceId=${data.instanceId}`;
      }

      const payload = {
        number: data.phone,
        phone: data.phone,
        text: data.text,
        message: data.text,
      };

      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.token}`,
        apikey: data.token,
      };

      const res = await executeWhatsappHttp(endpoint, headers, payload);

      if (!res.ok) {
        throw new Error(`W-API error (${res.status}): ${res.text}`);
      }
      return { success: true, result: res.text };
    } catch (e: any) {
      console.error("sendWhatsappTextOnServer error:", e);
      throw new Error(e.message || "Erro no envio W-API");
    }
  });

export const sendWhatsappMediaOnServer = createServerFn({ method: "POST" })
  .validator(
    (data: {
      url: string;
      token: string;
      instanceId: string;
      phone: string;
      caption: string;
      base64Media?: string;
      fileName?: string;
      imageUrl?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    try {
      let baseUrl = data.url.trim();
      if (baseUrl.endsWith("/")) baseUrl = baseUrl.slice(0, -1);

      // Convert w-api URL format if needed
      if (baseUrl.includes("painel.w-api.app")) {
        baseUrl = "https://api.w-api.app/v1";
      } else if (baseUrl.includes("api.w-api.app") && !baseUrl.includes("/v1")) {
        baseUrl = baseUrl + "/v1";
      }

      // Default Evolution API endpoint
      let endpoint = `${baseUrl}/message/sendMedia/${data.instanceId}`;

      let isWApiApp = false;
      // If it's w-api.app
      if (baseUrl.includes("api.w-api.app")) {
        isWApiApp = true;
        endpoint = `${baseUrl}/message/send-image?instanceId=${data.instanceId}`;
      }

      let pureBase64 = data.base64Media || "";
      let base64Uri = data.base64Media || "";

      // Se não veio base64 mas veio imageUrl, baixa no servidor Node.js sem bloqueio de CORS
      if (!pureBase64 && data.imageUrl) {
        try {
          const imgFetch = await fetch(data.imageUrl, { signal: AbortSignal.timeout(8000) });
          if (imgFetch.ok) {
            const arrBuf = await imgFetch.arrayBuffer();
            pureBase64 = Buffer.from(arrBuf).toString("base64");
            const contentType = imgFetch.headers.get("content-type") || "image/jpeg";
            base64Uri = `data:${contentType};base64,${pureBase64}`;
          }
        } catch (fetchErr) {
          console.warn("[WhatsApp API] Não foi possível carregar imageUrl no servidor para base64:", fetchErr);
        }
      }

      let mime = "image/png";
      if (pureBase64.includes("image/jpeg") || base64Uri.includes("image/jpeg")) mime = "image/jpeg";
      else if (data.fileName?.endsWith(".jpg") || data.fileName?.endsWith(".jpeg"))
        mime = "image/jpeg";

      if (pureBase64.includes("base64,")) {
        pureBase64 = pureBase64.split("base64,")[1];
      }

      // Para a W-API, prioriza a URL pública se disponível (evita payloads pesados de base64 e timeouts)
      const primaryImage = (data.imageUrl && data.imageUrl.startsWith("http")) ? data.imageUrl : base64Uri;

      // Format payload depending on API
      // W-API accepts image, imageUrl or mediaUrl
      const payload = isWApiApp
        ? {
            phone: data.phone,
            number: data.phone,
            image: primaryImage,
            media: primaryImage,
            imageUrl: data.imageUrl || undefined,
            mediaUrl: data.imageUrl || undefined,
            caption: data.caption,
          }
        : {
            number: data.phone,
            phone: data.phone,
            mediatype: "image",
            mimetype: mime,
            fileName: data.fileName || "recibo-epi.jpg",
            caption: data.caption,
            message: data.caption,
            media: data.imageUrl || pureBase64,
            base64: pureBase64,
          };

      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.token}`,
        apikey: data.token,
      };

      let res = await executeWhatsappHttp(endpoint, headers, payload);

      // Se falhou e tínhamos base64 alternativo ao imageUrl (ou vice-versa), tenta a alternativa
      if (!res.ok && isWApiApp) {
        if (primaryImage === data.imageUrl && base64Uri) {
          console.warn(`[WhatsApp API] Tentativa com imageUrl falhou (${res.status}), tentando fallback para base64 direto...`);
          const altPayload = {
            ...payload,
            image: base64Uri,
            media: base64Uri,
          };
          const altRes = await executeWhatsappHttp(endpoint, headers, altPayload);
          if (altRes.ok) {
            res = altRes;
          }
        } else if (primaryImage === base64Uri && data.imageUrl && data.imageUrl.startsWith("http")) {
          console.warn(`[WhatsApp API] Tentativa com base64 falhou (${res.status}), tentando fallback para imageUrl direto...`);
          const altPayload = {
            ...payload,
            image: data.imageUrl,
            media: data.imageUrl,
          };
          const altRes = await executeWhatsappHttp(endpoint, headers, altPayload);
          if (altRes.ok) {
            res = altRes;
          }
        }
      }

      if (!res.ok) {
        throw new Error(`W-API error (${res.status}): ${res.text}`);
      }
      return { success: true, response: res.text };
    } catch (e: any) {
      console.error("sendWhatsappMediaOnServer error:", e);
      throw new Error(e.message || "Erro no envio W-API");
    }
  });
