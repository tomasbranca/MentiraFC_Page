import { sentryVitePlugin } from "@sentry/vite-plugin";
import { Buffer } from "node:buffer";
import { cwd } from "node:process";
import process from "node:process";
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const isEnabled = (value) => /^(1|true|yes)$/i.test(value ?? "");

const createNodeRequestBody = async (request) => {
  if (request.method === "GET" || request.method === "HEAD") {
    return undefined;
  }

  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
};

const writeWebResponse = async (response, nodeResponse) => {
  nodeResponse.statusCode = response.status;

  response.headers.forEach((value, key) => {
    nodeResponse.setHeader(key, value);
  });

  const body = Buffer.from(await response.arrayBuffer());
  nodeResponse.end(body);
};

export const DASHBOARD_API_RESOURCES = new Set([
  "news",
  "matches",
  "galleries",
  "table",
  "tournaments",
  "organizations",
  "teams",
  "players",
  "staff",
]);

export const PUBLIC_API_ROUTES = new Set(["reactions", "comments"]);

export const ADMIN_API_RESOURCES = new Set([
  "users",
  "roles",
  "footer-settings",
  "moderation",
  "reports",
  "audit-log",
  "metrics",
  "feature-flags",
  "auth-controls",
  "maintenance",
]);

const PUBLIC_API_ERROR_MESSAGES = {
  reactions: "No pudimos ejecutar la API local de reacciones.",
  comments: "No pudimos ejecutar la API local de comentarios.",
};

export const createSentryReleaseConfig = ({
  name,
  setCommits = false,
}) => ({
  name,
  ...(setCommits
    ? {
        setCommits: {
          auto: true,
        },
      }
    : {}),
});

const createDashboardApiDevPlugin = (env) => ({
  name: "dashboard-api-dev",
  configureServer(server) {
    Object.assign(process.env, env);

    server.middlewares.use("/api/dashboard", async (request, response) => {
      try {
        const relativePath = request.url ?? "/";
        const normalizedRelativePath = relativePath.startsWith("/")
          ? relativePath
          : `/${relativePath}`;
        const relativeUrl = new URL(normalizedRelativePath, "http://localhost");
        const pathParts = relativeUrl.pathname.split("/").filter(Boolean);
        const resource = pathParts[0];

        if (!DASHBOARD_API_RESOURCES.has(resource)) {
          response.statusCode = 404;
          response.setHeader("Content-Type", "application/json");
          response.end(
            JSON.stringify({
              error: "Dashboard API route not found.",
            })
          );
          return;
        }

        const requestUrl = new URL(
          `/api/dashboard${normalizedRelativePath}`,
          "http://localhost"
        );
        const routeModulePath = `/api/dashboard/[resource].ts`;
        const routeModule = await server.ssrLoadModule(routeModulePath);
        const routeHandler =
          routeModule.default?.fetch ?? routeModule.default;

        if (typeof routeHandler !== "function") {
          throw new Error("Invalid dashboard API route handler.");
        }

        const body = await createNodeRequestBody(request);
        const headers = new Headers();

        Object.entries(request.headers).forEach(([key, value]) => {
          if (Array.isArray(value)) {
            value.forEach((item) => headers.append(key, item));
            return;
          }

          if (typeof value === "string") {
            headers.set(key, value);
          }
        });
        const webRequest = new Request(requestUrl, {
          method: request.method,
          headers,
          body,
        });
        const webResponse = await routeHandler(webRequest);

        await writeWebResponse(webResponse, response);
      } catch {
        response.statusCode = 500;
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({
            error: "No pudimos ejecutar la API local del dashboard.",
          })
        );
      }
    });

    server.middlewares.use("/api/admin", async (request, response) => {
      try {
        const relativePath = request.url ?? "/";
        const normalizedRelativePath = relativePath.startsWith("/")
          ? relativePath
          : `/${relativePath}`;
        const relativeUrl = new URL(normalizedRelativePath, "http://localhost");
        const pathParts = relativeUrl.pathname.split("/").filter(Boolean);
        const resource = pathParts[0];

        if (!ADMIN_API_RESOURCES.has(resource)) {
          response.statusCode = 404;
          response.setHeader("Content-Type", "application/json");
          response.end(
            JSON.stringify({
              error: "Admin API route not found.",
            })
          );
          return;
        }

        const requestUrl = new URL(
          `/api/admin${normalizedRelativePath}`,
          "http://localhost"
        );
        const routeModule = await server.ssrLoadModule("/api/admin/[resource].ts");
        const routeHandler =
          routeModule.default?.fetch ?? routeModule.default;

        if (typeof routeHandler !== "function") {
          throw new Error("Invalid admin API route handler.");
        }

        const body = await createNodeRequestBody(request);
        const headers = new Headers();

        Object.entries(request.headers).forEach(([key, value]) => {
          if (Array.isArray(value)) {
            value.forEach((item) => headers.append(key, item));
            return;
          }

          if (typeof value === "string") {
            headers.set(key, value);
          }
        });

        const webRequest = new Request(requestUrl, {
          method: request.method,
          headers,
          body,
        });
        const webResponse = await routeHandler(webRequest);

        await writeWebResponse(webResponse, response);
      } catch (error) {
        console.error("[vite] admin API dev error:", error);
        response.statusCode = 500;
        response.setHeader("Content-Type", "application/json");
        response.end(
          JSON.stringify({
            error: "No pudimos ejecutar la API local del admin.",
          })
        );
      }
    });

    for (const routeName of PUBLIC_API_ROUTES) {
      server.middlewares.use(`/api/${routeName}`, async (request, response) => {
        try {
          const relativePath = request.url ?? "/";
          const normalizedRelativePath = relativePath.startsWith("/")
            ? relativePath
            : `/${relativePath}`;
          const requestUrl = new URL(
            `/api/${routeName}${normalizedRelativePath}`,
            "http://localhost"
          );
          const routeModule = await server.ssrLoadModule(
            `/api/${routeName}/index.ts`
          );
          const routeHandler =
            routeModule.default?.fetch ?? routeModule.default;

          if (typeof routeHandler !== "function") {
            throw new Error(`Invalid ${routeName} API route handler.`);
          }

          const body = await createNodeRequestBody(request);
          const headers = new Headers();

          Object.entries(request.headers).forEach(([key, value]) => {
            if (Array.isArray(value)) {
              value.forEach((item) => headers.append(key, item));
              return;
            }

            if (typeof value === "string") {
              headers.set(key, value);
            }
          });

          const webRequest = new Request(requestUrl, {
            method: request.method,
            headers,
            body,
          });
          const webResponse = await routeHandler(webRequest);

          await writeWebResponse(webResponse, response);
        } catch (error) {
          console.error(`[vite] ${routeName} API dev error:`, error);
          response.statusCode = 500;
          response.setHeader("Content-Type", "application/json");
          response.end(
            JSON.stringify({
              error:
                PUBLIC_API_ERROR_MESSAGES[routeName] ??
                "No pudimos ejecutar la API local.",
            })
          );
        }
      });
    }
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, cwd(), "");
  const sentryOrg = env.SENTRY_ORG || "tomas-brancatisano";
  const sentryProject = env.SENTRY_PROJECT || "mentira-fc";
  const sentryRelease = env.SENTRY_RELEASE || env.VERCEL_GIT_COMMIT_SHA;
  const shouldSetSentryReleaseCommits = isEnabled(env.SENTRY_SET_COMMITS);
  const shouldUploadSentrySourcemaps = Boolean(
    env.SENTRY_AUTH_TOKEN &&
      sentryOrg &&
      sentryProject &&
      sentryRelease
  );
  const shouldGenerateSourcemaps =
    shouldUploadSentrySourcemaps || isEnabled(env.VITE_BUILD_SOURCEMAP);

  return {
    plugins: [
      react(),
      tailwindcss(),
      createDashboardApiDevPlugin(env),
      ...(shouldUploadSentrySourcemaps
        ? [
            sentryVitePlugin({
              org: sentryOrg,
              project: sentryProject,
              authToken: env.SENTRY_AUTH_TOKEN,
              release: createSentryReleaseConfig({
                name: sentryRelease,
                setCommits: shouldSetSentryReleaseCommits,
              }),
              sourcemaps: {
                assets: "./dist/assets/**",
                filesToDeleteAfterUpload: "./dist/**/*.map",
              },
              telemetry: false,
            }),
          ]
        : []),
    ],

    build: {
      sourcemap: shouldUploadSentrySourcemaps
        ? "hidden"
        : shouldGenerateSourcemaps,
      // Pin the Vite 8 baseline. Tailwind 4's CSS support starts at Firefox 128.
      target: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
      cssTarget: ["chrome111", "firefox128", "safari16.4", "ios16.4"],
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              { name: "react-vendor", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              { name: "validation-vendor", test: /[\\/]node_modules[\\/]zod[\\/]/ },
            ],
          },
        },
      },
    },
  };
})
