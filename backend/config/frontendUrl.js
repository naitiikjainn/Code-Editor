// Resolve after dotenv has loaded. Auth redirects must come from server
// configuration, never from a request's Host, Origin or return URL.
export function getFrontendUrl() {
  const url = (process.env.FRONTEND_URL || "http://localhost:5173").trim().replace(/\/+$/, "");
  // The original deployment URL is still present in some production configs.
  // Keep sign-in, room state and the extension on the same browser origin.
  if (url === "https://code-editor-phi-two.vercel.app" || url === "https://cod-play.tech") {
    return "https://www.cod-play.tech";
  }
  return url;
}
