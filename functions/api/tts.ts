// Cloudflare Pages Function: GET /api/tts?voice=en-US-AvaNeural&rate=-5%25&text=...
// Delegates to an optional configured upstream TTS service (<TTS_BASE_URL>/v1/tts with optional Bearer auth)
// or falls back to stateless Edge-TTS synthesis when TTS_BASE_URL is unset, with Cloudflare Edge Cache (caches.default).
import {
  handleTtsRequest,
  resolveUpstreamTtsUrl,
  type PagesContext,
  type TtsEnv,
} from '../../demos/shared/tts-handler.ts';

export { resolveUpstreamTtsUrl, type PagesContext, type TtsEnv };

export async function onRequest(ctx: PagesContext): Promise<Response> {
  return handleTtsRequest(ctx);
}
