import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { getMediaUrl } from "@/lib/whatsapp/media";
import { ehOgg, oggParaWav } from "@/lib/whatsapp/ouvir";

/**
 * GET /api/whatsapp/media/[mediaId]
 *
 * Proxy that fetches WhatsApp media on demand.
 *
 * WhatsApp CDN URLs expire in ~5 minutes, so we can't store them.
 * Instead we store the raw media_id in WhatsappMessage.mediaUrl and
 * call this proxy from the CRM frontend — it fetches a fresh temp URL
 * from Meta and pipes the bytes back to the browser.
 *
 * `?formato=wav`: áudio de voz convertido, para o iPhone/Safari que não abre ogg/opus.
 *
 * The browser receives a 1-hour private cache header so repeated opens
 * of the same conversation don't hammer Meta's API.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ mediaId: string }> }
) {
  const { mediaId } = await params;

  if (!mediaId || mediaId.length < 5) {
    return NextResponse.json({ error: "Invalid media ID" }, { status: 400 });
  }

  console.log(`[MediaProxy] Solicitando media_id=${mediaId}`);

  try {
    // ── Resolve access token ──────────────────────────────────────────────────
    // Look up the provider config that owns a message with this mediaId so we
    // use the correct per-account token (falls back to the global env token).
    let accessToken: string | null | undefined =
      process.env.META_WHATSAPP_ACCESS_TOKEN;

    const msg = await prisma.whatsappMessage.findFirst({
      where: { mediaUrl: mediaId },
      select: {
        conversation: {
          select: {
            provider: { select: { accessToken: true } },
          },
        },
      },
    });

    const providerToken = msg?.conversation?.provider?.accessToken;
    if (providerToken) accessToken = providerToken;

    if (!accessToken) {
      console.error(`[MediaProxy] Nenhum token para media_id=${mediaId}`);
      return NextResponse.json({ error: "No access token configured" }, { status: 503 });
    }

    // ── Fetch temp CDN URL from Meta ─────────────────────────────────────────
    const tempUrl = await getMediaUrl(mediaId, accessToken);
    console.log(`[MediaProxy] media_id=${mediaId} → CDN URL obtida (${tempUrl.slice(0, 60)}…)`);

    // ── Proxy bytes from Meta CDN ────────────────────────────────────────────
    const upstream = await fetch(tempUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!upstream.ok) {
      console.error(
        `[MediaProxy] CDN fetch falhou: ${upstream.status} para media_id=${mediaId}`
      );
      return NextResponse.json({ error: "Media fetch failed" }, { status: 502 });
    }

    const contentType =
      upstream.headers.get("content-type") ?? "application/octet-stream";
    const contentLength = upstream.headers.get("content-length");

    if (req.nextUrl.searchParams.get("formato") === "wav") {
      const original = new Uint8Array(await upstream.arrayBuffer());
      const corpo = ehOgg(original) ? await oggParaWav(original) : original;
      // em stream: resposta inteira de uma vez tem teto de 4,5 MB na Vercel (áudio de mais de 2 min)
      const stream = new ReadableStream<Uint8Array>({
        start(c) { for (let i = 0; i < corpo.length; i += 65_536) c.enqueue(corpo.subarray(i, i + 65_536)); c.close(); },
      });
      return new NextResponse(stream, { headers: { "Content-Type": corpo === original ? contentType : "audio/wav", "Cache-Control": "private, max-age=3600" } });
    }

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      // Cache privately in browser for 1 hour to avoid repeated Meta API calls
      "Cache-Control": "private, max-age=3600",
    };
    if (contentLength) headers["Content-Length"] = contentLength;

    console.log(`[MediaProxy] Streaming media_id=${mediaId} | type=${contentType} | size=${contentLength ?? "?"}B`);

    // Stream body directly — avoids buffering large videos in server memory
    return new NextResponse(upstream.body, { headers });
  } catch (err) {
    console.error(`[MediaProxy] Erro para media_id=${mediaId}:`, err);
    // a Meta guarda a mídia por 30 dias; depois responde que o objeto não existe
    if (/does not exist|"code":\s*100\b/.test(String(err))) return NextResponse.json({ error: "Media expired" }, { status: 410 });
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
