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
  let conflicts = [];
  if (workers.some((worker) => worker.id === model.api.name)) {
    // This POST only computes a proposed domain changeset; it does not apply DNS.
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
    conflicts = changes.conflicting.map(({ hostname }) => ({ hostname }));
  }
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
    conflicts,
    consumers,
  };
}

export function validateInventory(infra, state, { permitLegacy = false } = {}) {
  const { model } = infra;
  const legacyNames = model.legacy.workers;
  const databases = state.databases.filter((db) => db.name === model.api.database.name);
  if (databases.length > 1) throw new Error("Ambiguous ama D1 database");
  if (state.conflicts.length)
    throw new Error(
      "Conflicting existing DNS origin (including CNAME) at a requested Custom Domain; no overwrite is allowed.",
    );
  const targetHosts = [model.api.hostname, ...model.clients.map((client) => client.hostname)];
  for (const worker of [model.api, ...model.clients]) {
    const matches = state.domains.filter((domain) => domain.hostname === worker.hostname);
    if (
      matches.length > 1 ||
      matches.some(
        (domain) =>
          domain.service !== worker.name &&
          !(permitLegacy && legacyNames.includes(domain.service)),
      )
    )
      throw new Error(
        `Unexpected Worker owner for ${worker.hostname}; remove legacy routing before deploying`,
      );
  }
  if (
    state.domains.some(
      (domain) => domain.service === model.api.name && !targetHosts.includes(domain.hostname),
    )
  )
    throw new Error("Unexpected Custom Domain on the API Worker; no connection may be removed implicitly.");
  for (const route of state.routes) {
    if (!targetHosts.some((host) => routeMatchesHost(route.pattern, host))) continue;
    if (permitLegacy && legacyNames.includes(route.script)) continue;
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
      consumers.some((consumer) => {
        if (consumer.type !== "worker") return true;
        const name = consumer.script ?? consumer.script_name ?? consumer.service;
        return name !== model.api.name;
      })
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
  if (!state.databases.some((db) => db.name === model.api.database.name))
    plan.push({ directory: "api", args: ["d1", "create", model.api.database.name] });
  for (const queue of model.api.queues)
    if (!state.queues.some((entry) => entry.queue_name === queue))
      plan.push({ directory: "api", args: ["queues", "create", queue] });
  if (!state.widgets.some((widget) => widget.name === model.turnstile.name))
    plan.push({ widget: model.turnstile });
  return plan;
}
