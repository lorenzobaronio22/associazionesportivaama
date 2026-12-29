// Legacy cleanup and data verification. New runtime code never depends on this.
import { routeMatchesHost } from "./inventory.mjs";

export function legacyLayout(infra) {
  return {
    workers: infra.model.legacy.workers,
    databases: infra.model.legacy.databases,
    queues: infra.model.legacy.queues,
  };
}

export const PRESERVED_DATA_TABLES = [
  "user",
  "members",
  "services",
  "card_numerators",
  "account",
  "member_cards",
  "editions",
  "edition_links",
  "participations",
  "audit_log",
  "form_requests",
];

async function countRows(cf, databaseId, table) {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`Unsafe table name: ${table}`);
  const result = await cf.mutate("POST", cf.accountPath(`/d1/database/${databaseId}/query`), {
    sql: `SELECT COUNT(*) AS n FROM "${table}";`,
  });
  return { value: result?.[0]?.results?.[0]?.n, success: result?.[0]?.success === true };
}

async function checkForeignKeys(cf, databaseId) {
  const result = await cf.mutate("POST", cf.accountPath(`/d1/database/${databaseId}/query`), {
    sql: "PRAGMA foreign_key_check;",
  });
  if (result?.[0]?.success !== true || (result?.[0]?.results ?? []).length)
    throw new Error("Foreign key check failed");
}

export async function verifyDatabaseCounts(cf, databaseId, counts, { foreignKeys = true } = {}) {
  const actual = {};
  for (const [table, expected] of Object.entries(counts)) {
    const { value, success } = await countRows(cf, databaseId, table);
    if (!success || value !== expected)
      throw new Error(`Data verification failed for ${table}: expected ${expected}, got ${value}`);
    actual[table] = value;
  }
  if (foreignKeys) await checkForeignKeys(cf, databaseId);
  return actual;
}

/** Confirms preserved data rows still exist; auth/session rows may change after deployment. */
export async function verifyPreservedData(cf, databaseId, counts) {
  const actual = {};
  for (const table of PRESERVED_DATA_TABLES) {
    if (!Object.hasOwn(counts, table))
      throw new Error(`The receipt does not include preserved table ${table}`);
    const expected = counts[table];
    const { value, success } = await countRows(cf, databaseId, table);
    if (!success || value < expected)
      throw new Error(
        `Data verification failed for ${table}: expected at least ${expected}, got ${value}`,
      );
    actual[table] = value;
  }
  await checkForeignKeys(cf, databaseId);
  return actual;
}

/** Confirms the prepared snapshot is not stale before anything is imported. */
export async function verifyLegacySnapshotCounts(cf, infra, state, counts) {
  const [managementName, formsName] = infra.model.legacy.databases;
  const find = (name) => {
    const matches = state.databases.filter((db) => db.name === name);
    if (matches.length !== 1)
      throw new Error(`Expected exactly one legacy D1 database named ${name} to verify the snapshot`);
    return matches[0].uuid;
  };
  const ids = { [managementName]: find(managementName), [formsName]: find(formsName) };
  for (const table of Object.keys(counts)) {
    const databaseId = table === "form_requests" ? ids[formsName] : ids[managementName];
    const result = await cf.mutate("POST", cf.accountPath(`/d1/database/${databaseId}/query`), {
      sql: `SELECT COUNT(*) AS n FROM "${table}";`,
    });
    const live = result?.[0]?.results?.[0]?.n;
    if (result?.[0]?.success !== true || live !== counts[table])
      throw new Error(
        `Snapshot is stale for ${table}: snapshot has ${counts[table]} row(s), live legacy D1 has ${live}. Take fresh snapshots before migrating.`,
      );
  }
  return ids;
}

export async function legacyWorkerPlan(cf, infra, state) {
  const legacy = legacyLayout(infra);
  for (const worker of state.workers.filter((entry) => !legacy.workers.includes(entry.id))) {
    const settings = await cf.get(cf.accountPath(`/workers/scripts/${worker.id}/settings`));
    if (
      (settings.bindings ?? []).some(
        (binding) => binding.type === "service" && legacy.workers.includes(binding.service),
      )
    )
      throw new Error("Another Worker still has a service binding to a legacy Worker");
  }
  const present = legacy.workers.filter((name) =>
    state.workers.some((worker) => worker.id === name),
  );
  const domains = state.domains.filter((domain) => legacy.workers.includes(domain.service));
  const routes = state.routes.filter((route) => legacy.workers.includes(route.script));
  return {
    present,
    domains,
    routes,
    deletes: present.map((name) => ({ directory: "api", args: ["delete", name] })),
  };
}

export async function detachAndDeleteLegacyWorkers(cf, infra, state, runWrangler) {
  const plan = await legacyWorkerPlan(cf, infra, state);
  const removed = {
    domains: plan.domains.map((domain) => domain.hostname),
    routes: plan.routes.map((route) => route.pattern),
    workers: plan.present,
  };
  for (const domain of plan.domains)
    await cf.mutate("DELETE", cf.accountPath(`/workers/domains/${domain.id}`));
  for (const route of plan.routes)
    await cf.mutate("DELETE", `/zones/${state.zone.id}/workers/routes/${route.id}`);
  for (const step of plan.deletes) runWrangler(step, cf.deploymentEnv());
  return removed;
}

export async function legacyDataPlan(cf, infra, state, receipt) {
  const legacy = legacyLayout(infra);
  if (
    !receipt ||
    receipt.verified !== true ||
    receipt.account !== cf.account ||
    typeof receipt.counts !== "object" ||
    receipt.counts === null
  )
    throw new Error("A verified data migration receipt for this account is required");
  const ama = state.databases.find((db) => db.name === infra.model.api.database.name);
  if (!ama || receipt.database !== ama.uuid)
    throw new Error("The data migration receipt does not match the current ama D1 database");
  for (const worker of [infra.model.api, ...infra.model.clients])
    if (!state.workers.some((entry) => entry.id === worker.name))
      throw new Error(
        `The new Worker ${worker.name} is not deployed yet; refusing legacy data deletion`,
      );
  if (state.workers.some((entry) => legacy.workers.includes(entry.id)))
    throw new Error("Legacy Workers still exist; retire them before deleting legacy data");
  if (state.domains.some((domain) => legacy.workers.includes(domain.service)))
    throw new Error(
      "A legacy Worker still has a Custom Domain; retire legacy Workers before deleting data",
    );
  const zones = await cf.list("/zones", { "account.id": cf.account });
  for (const zone of zones) {
    const routes = await cf.list(`/zones/${zone.id}/workers/routes`);
    if (routes.some((route) => legacy.workers.includes(route.script)))
      throw new Error("A legacy Worker still has a zone route; refusing legacy data deletion");
    if (targetHostOverlap(infra, routes))
      throw new Error("An unexpected route overlaps a legacy hostname; refusing legacy data deletion");
  }
  const databases = state.databases.filter((db) => legacy.databases.includes(db.name));
  for (const database of databases)
    if (receipt.legacy?.[database.name] !== database.uuid)
      throw new Error(
        `The data migration receipt does not match the legacy database ${database.name}`,
      );
  const queues = state.queues.filter((queue) => legacy.queues.includes(queue.queue_name));
  for (const queue of queues) {
    const consumers = await cf.list(cf.accountPath(`/queues/${queue.queue_id}/consumers`));
    if (consumers.length)
      throw new Error(`Legacy queue ${queue.queue_name} still has a consumer; refusing deletion`);
  }
  // Preserved rows can grow after deployment, but must not drop below the imported counts.
  await verifyPreservedData(cf, ama.uuid, receipt.counts);
  return { databases, queues };
}

function targetHostOverlap(infra, routes) {
  const hosts = [
    infra.model.api.hostname,
    ...infra.model.clients.map((client) => client.hostname),
  ];
  return routes.some((route) => hosts.some((host) => routeMatchesHost(route.pattern, host)));
}

export async function deleteLegacyData(cf, infra, state, receipt) {
  const plan = await legacyDataPlan(cf, infra, state, receipt);
  for (const database of plan.databases)
    await cf.mutate("DELETE", cf.accountPath(`/d1/database/${database.uuid}`));
  for (const queue of plan.queues)
    await cf.mutate("DELETE", cf.accountPath(`/queues/${queue.queue_id}`));
  return {
    databases: plan.databases.map((database) => database.name),
    queues: plan.queues.map((queue) => queue.queue_name),
  };
}
