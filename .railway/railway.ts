import { defineRailway, project, service } from "railway/iac";

// Apply changes with: npx @railway/cli config apply
export default defineRailway(() => {
  const books = service("x402-books", {
    build: { builder: "RAILPACK" },
    start: "env HOST=0.0.0.0 TRUST_PROXY=1 VISITOR_HEADER=x-real-ip node src/server.js",
    healthcheck: "/healthz",
    healthcheckTimeout: 120,
    replicas: { ams: 1 }, // Amsterdam, and one copy only: price quotes are kept in memory
    deploy: {
      drainingSeconds: 120, // Railway's default is 0, which would cut off a sale after charging for it
      sleepApplication: false,
    },
  });

  return project("x402-books", {
    variables: { managed: false }, // PAY_TO and the other settings live in Railway, not here
    resources: [books],
  });
});
