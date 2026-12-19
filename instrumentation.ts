import type { Instrumentation } from "next";

/** Error tracking, only when SENTRY_DSN is set. Request bodies, cookies and query strings are never sent: questions are private. */
export async function register() {
  if (!process.env.SENTRY_DSN || process.env.NEXT_RUNTIME !== "nodejs") return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init({
    dsn: process.env.SENTRY_DSN, tracesSampleRate: 0,
    dataCollection: {
      userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, databaseQueryData: false,
      stackFrameVariables: false, queues: false, genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false }, graphQL: { document: false, variables: false },
    },
    beforeSend(e) {
      if (e.request) e.request = { method: e.request.method, url: e.request.url?.split("?")[0] };
      delete e.user;
      return e;
    },
    beforeBreadcrumb: () => null,
  });
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!process.env.SENTRY_DSN || process.env.NEXT_RUNTIME !== "nodejs") return;
  (await import("@sentry/nextjs")).captureRequestError(...args);
};
