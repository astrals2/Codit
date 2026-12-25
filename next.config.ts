import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import packageJson from "./package.json";
import {
  buildCsp,
  SANDBOX_HOST_CSP,
  SANDBOX_HOST_PATH,
  SERVICE_WORKER_CSP,
} from "./csp.config.mjs";

function buildGlobalCsp(isDev: boolean, selfHostPyodide: boolean): string {
  // Fonte única: csp.config.mjs (PLAT-01).
  return buildCsp({
    target: "web",
    dev: isDev,
    pyodideCdn: !selfHostPyodide,
  });
}

function createSecurityHeaders(
  isDev: boolean,
  selfHostPyodide: boolean,
): NonNullable<NextConfig["headers"]> {
  const globalHeaders = [
    {
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      key: "Permissions-Policy",
      value: "camera=(self), microphone=(self), display-capture=(self), geolocation=()",
    },
    {
      key: "Content-Security-Policy",
      value: buildGlobalCsp(isDev, selfHostPyodide),
    },
    ...(isDev
      ? []
      : [
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ]),
  ];

  return async () => [
    {
      source: "/(.*)",
      headers: globalHeaders,
    },
    {
      source: "/sw.js",
      headers: [
        {
          key: "Content-Type",
          value: "application/javascript; charset=utf-8",
        },
        {
          key: "Cache-Control",
          value: "no-cache, no-store, must-revalidate",
        },
        {
          key: "Service-Worker-Allowed",
          value: "/",
        },
        {
          key: "Content-Security-Policy",
          value: SERVICE_WORKER_CSP,
        },
      ],
    },
    {
      source: SANDBOX_HOST_PATH,
      headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: SANDBOX_HOST_CSP },
      ],
    },
    {
      source: "/manifest.webmanifest",
      headers: [
        {
          key: "Content-Type",
          value: "application/manifest+json; charset=utf-8",
        },
        {
          key: "Cache-Control",
          value: "public, max-age=0, must-revalidate",
        },
      ],
    },
  ];
}

export default function createNextConfig(phase: string): NextConfig {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  const isServerBuild = process.env.CODIT_BUILD_TARGET === "server";
  const useStaticExport = !isDev && !isServerBuild;
  // Mesma regra de scripts/copy-pyodide.mjs: todo export estático (web, desktop,
  // Android) leva a cópia local do Pyodide; o `next dev` usa o CDN.
  const selfHostPyodide =
    useStaticExport && process.env.CODIT_SELF_HOST_PYODIDE !== "0";

  return {
    reactStrictMode: true,
    poweredByHeader: false,
    env: {
      NEXT_PUBLIC_APP_VERSION: packageJson.version,
      NEXT_PUBLIC_PYODIDE_SELF_HOSTED: selfHostPyodide ? "1" : "",
    },
    images: {
      unoptimized: true,
    },
    ...(useStaticExport ? { output: "export" as const } : {}),
    ...(useStaticExport
      ? {}
      : {
          headers: createSecurityHeaders(isDev, selfHostPyodide),
          rewrites: async () => [
            { source: SANDBOX_HOST_PATH, destination: `${SANDBOX_HOST_PATH}.html` },
          ],
        }),
  };
}
