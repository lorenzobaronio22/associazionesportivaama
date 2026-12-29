// One-time infrastructure migration only. No legacy client/API compatibility layer.
import { routeMatchesHost } from "./inventory.mjs";

export function legacyLayout(infra) {
  const [gest, project] = infra.model.clients;
  return {
    owners: { [gest.hostname]: infra.model.api.name, [project.hostname]: "projects-site" },
    routes: [{ pattern: `${project.hostname}/api/*`, script: "projects-api" }],
    names: ["projects-site", "projects-api"],
  };
}
export async function detachForMigration(cf, infra, zone, client) {
  const legacy = legacyLayout(infra);
  const domains = await cf.list(cf.accountPath("/workers/domains"));
  const matches = domains.filter((domain) => domain.hostname === client.hostname);
  if (
    matches.length > 1 ||
    matches.some(
      (domain) => ![client.name, legacy.owners[client.hostname]].includes(domain.service),
    )
  )
    throw new Error(`Domain ownership changed: ${client.hostname}; no forced reassignment`);
  const routes = await cf.list(`/zones/${zone}/workers/routes`);
  const relevant = routes.filter((route) => routeMatchesHost(route.pattern, client.hostname));
  if (
    relevant.some(
      (route) =>
        !legacy.routes.some(
          (expected) => expected.pattern === route.pattern && expected.script === route.script,
        ),
    ) ||
    relevant.length > 1
  )
    throw new Error(`Unexpected route owner at ${client.hostname}`);
  // Only the project site's own API route is removed immediately before its
  // static Worker upload. The other site's legacy routing stays undisturbed.
  for (const route of relevant)
    await cf.mutate("DELETE", `/zones/${zone}/workers/routes/${route.id}`);
  if (matches.length && matches[0].service !== client.name)
    await cf.mutate("DELETE", cf.accountPath(`/workers/domains/${matches[0].id}`));
}
export async function retirementPlan(cf, infra, state) {
  const legacy = legacyLayout(infra);
  if (state.domains.some((domain) => legacy.names.includes(domain.service)))
    throw new Error(
      "A legacy Worker still has a Custom Domain; finish migration before retirement",
    );
  // Check references across every visible account zone and queue, not just
  // the project's routes. Insufficient inspection permissions fail closed.
  const zones = await cf.list("/zones", { "account.id": cf.account });
  for (const zone of zones) {
    const routes = await cf.list(`/zones/${zone.id}/workers/routes`);
    if (routes.some((route) => legacy.names.includes(route.script)))
      throw new Error("A legacy Worker still has a zone route; refusing retirement");
  }
  for (const queue of state.queues) {
    const consumers = await cf.list(cf.accountPath(`/queues/${queue.queue_id}/consumers`));
    if (consumers.some((consumer) => legacy.names.includes(consumer.script_name)))
      throw new Error("A legacy Worker is still a queue consumer; refusing retirement");
  }
  for (const worker of state.workers.filter((worker) => !legacy.names.includes(worker.id))) {
    const settings = await cf.get(cf.accountPath(`/workers/scripts/${worker.id}/settings`));
    if (
      (settings.bindings ?? []).some(
        (binding) => binding.type === "service" && legacy.names.includes(binding.service),
      )
    )
      throw new Error("Another Worker still has a service binding to a legacy Worker");
  }
  return legacy.names
    .filter((name) => state.workers.some((worker) => worker.id === name))
    .map((name) => ({ directory: "api", args: ["delete", name] }));
}
