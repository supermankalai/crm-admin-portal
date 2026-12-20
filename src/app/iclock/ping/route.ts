/** GET /iclock/ping: some firmware checks the server is reachable during long uploads. */
export function GET() {
  return new Response("OK", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
