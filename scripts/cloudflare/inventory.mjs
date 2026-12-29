export function routeMatchesHost(pattern, hostname) {
  const host = pattern.replace(/^https?:\/\//, "").split("/")[0];
  const expression = host
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${expression}$`, "i").test(hostname);
}
export async function inventory(cf, infra) {
  const { model } = infra;
  const zones = await cf.list("/zones", { name: model.zone, "account.id": cf.account });
  if (zones.length !== 1 || zones[0].status !== "active")
    throw new Error("Expected one active Cloudflare zone in the selected account");
  const zone = { id: zones[0].id, name: zones[0].name };
  const [databases, queues, domains, routes, workers, rawWidgets] = await Promise.all([
    cf.list(cf.accountPath("/d1/database")),
    cf.list(cf.accountPath("/queues")),
    cf.list(cf.accountPath("/workers/domains")),
    cf.list(`/zones/${zone.id}/workers/routes`),
    cf.list(cf.accountPath("/workers/scripts")),
    cf.list(cf.accountPath("/challenges/widgets")),
  ]);
  if (!workers.some((worker) => worker.id === model.api.name))
    throw new Error(
      "The existing iam-app Worker is missing; never recreate it or replace its auth secret automatically.",
    );
  // This POST only computes a proposed domain changeset; it does not apply DNS.
  // Workers OAuth supports it, unlike direct DNS API access. Probe all desired
  // hosts against the existing backend; unknown origins remain forbidden.
  const changes = await cf.mutate(
    "POST",
    cf.accountPath(`/workers/scripts/${model.api.name}/domains/changeset?replace_state=true`),
    [model.api, ...model.clients].map((worker) => ({
      hostname: worker.hostname,
      zone_id: zone.id,
    })),
  );
  if (!Array.isArray(changes?.conflicting))
    throw new Error("Cannot verify Custom Domain DNS conflicts; refusing deployment.");
  const consumers = Object.fromEntries(
    await Promise.all(
      queues
        .filter((queue) => model.api.queues.includes(queue.queue_name))
        .map(async (queue) => [
          queue.queue_name,
          await cf.list(cf.accountPath(`/queues/${queue.queue_id}/consumers`)),
        ]),
    ),
  );
  // Widget details can contain a secret. Never put it into inventory/state.
  const widgets = rawWidgets.map(({ name, mode, domains, sitekey }) => ({
    name,
    mode,
    domains,
    sitekey,
  }));
  return {
    account: cf.account,
    zone,
    databases,
    queues,
    domains,
    routes,
    workers,
    widgets,
    conflicts: changes.conflicting.map(({ hostname }) => ({ hostname })),
    consumers,
  };
}
export function validateInventory(infra, state, { owners = {}, routes = [] } = {}) {
  const { model } = infra;
  const iam = state.databases.filter((db) => db.name === model.api.management_database.name);
  if (iam.length !== 1 || iam[0].uuid !== model.api.management_database.id)
    throw new Error(
      "The existing management D1 identity does not match. No resource may be created or changed.",
    );
  if (!state.workers.some((worker) => worker.id === model.api.name))
    throw new Error("The existing iam-app Worker must be preserved, not recreated.");
  const requests = state.databases.filter((db) => db.name === model.api.requests_database);
  if (requests.length > 1 || requests.some((db) => db.uuid === model.api.management_database.id))
    throw new Error("Ambiguous or unsafe form D1 binding");
  const configured = infra.api.d1_databases.find((db) => db.binding === "REQUESTS_DB").database_id;
  if (
    requests.length &&
    configured !== "REPLACE_WITH_D1_DATABASE_ID" &&
    configured !== requests[0].uuid
  )
    throw new Error("Form D1 ID drift: never bind another database silently");
  if (state.conflicts.length)
    throw new Error(
      "Conflicting existing DNS origin (including CNAME) at a requested Custom Domain; no overwrite is allowed.",
    );
  for (const worker of [model.api, ...model.clients]) {
    const matches = state.domains.filter((domain) => domain.hostname === worker.hostname);
    if (
      matches.length > 1 ||
      matches.some(
        (domain) => domain.service !== worker.name && domain.service !== owners[worker.hostname],
      )
    )
      throw new Error(
        `Unexpected Worker owner for ${worker.hostname}; first migration requires deploy:migrate`,
      );
  }
  // Publishing the API's exact domains can remove its other domains. Refuse
  // unknown connections; only the known old Gest domain may be detached.
  if (
    state.domains.some(
      (domain) =>
        domain.service === model.api.name &&
        domain.hostname !== model.api.hostname &&
        owners[domain.hostname] !== model.api.name,
    )
  )
    throw new Error(
      "Unexpected Custom Domain on the existing API Worker; no connection may be removed implicitly.",
    );
  for (const route of state.routes) {
    if (
      ![model.api.hostname, ...model.clients.map((client) => client.hostname)].some((host) =>
        routeMatchesHost(route.pattern, host),
      )
    )
      continue;
    if (
      !routes.some(
        (expected) => expected.pattern === route.pattern && expected.script === route.script,
      )
    )
      throw new Error(`Overlapping Worker route requires review: ${route.pattern}`);
  }
  const widgets = state.widgets.filter((widget) => widget.name === model.turnstile.name);
  if (
    widgets.length > 1 ||
    widgets.some(
      (widget) =>
        widget.mode !== model.turnstile.mode ||
        JSON.stringify([...widget.domains].sort()) !== JSON.stringify(model.turnstile.domains),
    )
  )
    throw new Error("Production Turnstile widget is ambiguous or has unreviewed domains/settings");
  for (const [queue, consumers] of Object.entries(state.consumers)) {
    if (
      consumers.length > 1 ||
      consumers.some(
        (consumer) => consumer.type !== "worker" || consumer.script_name !== model.api.name,
      )
    )
      throw new Error(
        `${queue}: refusing to replace an existing queue consumer; drain/review it separately`,
      );
  }
  return state;
}
export function provisionPlan(infra, state) {
  const { model } = infra;
  const plan = [];
  if (!state.databases.some((db) => db.name === model.api.requests_database))
    plan.push({ directory: "api", args: ["d1", "create", model.api.requests_database] });
  for (const queue of model.api.queues)
    if (!state.queues.some((entry) => entry.queue_name === queue))
      plan.push({ directory: "api", args: ["queues", "create", queue] });
  if (!state.widgets.some((widget) => widget.name === model.turnstile.name))
    plan.push({ widget: model.turnstile });
  return plan;
}
