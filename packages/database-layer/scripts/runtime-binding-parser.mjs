import { parse as parseToml } from 'smol-toml';
import { parse as parseJson, printParseErrorCode } from 'jsonc-parser';

export function isRuntimeConfigPath(filePath) {
  return /(?:^|\/)wrangler(?:\.[^/]+)?\.(?:toml|jsonc?)$/.test(filePath);
}
const string = (value) => (typeof value === 'string' && value ? value : undefined);
const array = (value) => (Array.isArray(value) ? value : []);
function declaration(config, environment) {
  const bindings = [];
  const add = (kind, items, nameKey, targetKey, extras = () => ({})) => {
    for (const item of array(items)) {
      const name = string(item?.[nameKey]);
      if (name)
        bindings.push({
          kind,
          name,
          ...(string(item[targetKey]) ? { target: item[targetKey] } : {}),
          ...extras(item)
        });
    }
  };
  add('d1', config.d1_databases, 'binding', 'database_name');
  add('durable_object', config.durable_objects?.bindings, 'name', 'class_name', (i) => ({
    ...(string(i.script_name) ? { scriptName: i.script_name } : {}),
    ...(string(i.environment) ? { environment: i.environment } : {})
  }));
  // IDs are opaque binding targets retained for compatibility; account IDs and variable values are never read.
  add('kv', config.kv_namespaces, 'binding', 'id');
  add('r2', config.r2_buckets, 'binding', 'bucket_name');
  add('vectorize', config.vectorize, 'binding', 'index_name');
  add('queue', config.queues?.producers, 'binding', 'queue', () => ({ role: 'producer' }));
  add('queue', config.queues?.consumers, 'queue', 'queue', (i) => ({
    role: 'consumer',
    ...(string(i.dead_letter_queue) ? { deadLetterQueue: i.dead_letter_queue } : {})
  }));
  add('workflow', config.workflows, 'binding', 'name', (i) => ({
    ...(string(i.class_name) ? { workflowClassName: i.class_name } : {}),
    ...(string(i.script_name) ? { scriptName: i.script_name } : {})
  }));
  add('service', config.services, 'binding', 'service', (i) => ({
    ...(string(i.environment) ? { environment: i.environment } : {}),
    ...(string(i.entrypoint) ? { entrypoint: i.entrypoint } : {})
  }));
  if (string(config.assets?.binding))
    bindings.push({
      kind: 'assets',
      name: config.assets.binding,
      ...(string(config.assets.directory) ? { target: config.assets.directory } : {})
    });
  for (const name of Object.keys(config.vars ?? {})) bindings.push({ kind: 'var', name });
  const routes = [
    ...new Set(
      [...array(config.routes), ...(config.route ? [config.route] : [])]
        .map((r) => string(r) ?? string(r?.pattern))
        .filter(Boolean)
    )
  ].sort();
  for (const name of routes) bindings.push({ kind: 'route', name });
  const serviceDependencies = array(config.services)
    .filter((i) => string(i?.binding) && string(i?.service))
    .map((i) => ({
      binding: i.binding,
      service: i.service,
      ...(string(i.environment) ? { environment: i.environment } : {}),
      ...(string(i.entrypoint) ? { entrypoint: i.entrypoint } : {})
    }));
  return {
    ...(environment === undefined ? {} : { environment }),
    name: string(config.name),
    main: string(config.main),
    compatibilityDate: string(config.compatibility_date),
    pagesBuildOutputDir: string(config.pages_build_output_dir),
    bindings: [...new Map(bindings.map((b) => [JSON.stringify(b), b])).values()].sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) ||
        a.name.localeCompare(b.name) ||
        String(a.role ?? '').localeCompare(String(b.role ?? ''))
    ),
    routes,
    triggers: [...new Set(array(config.triggers?.crons).filter((s) => typeof s === 'string'))]
      .sort()
      .map((schedule) => ({ kind: 'cron', schedule })),
    serviceDependencies
  };
}
export function parseRuntimeConfigs(text, format, accounts = {}) {
  let config;
  if (format === 'toml') config = parseToml(text);
  else {
    const errors = [];
    config = parseJson(text, errors, {
      allowTrailingComma: true,
      disallowComments: format === 'json'
    });
    if (errors.length)
      throw new Error(
        errors.map((e) => `${printParseErrorCode(e.error)} at ${e.offset}`).join('; ')
      );
  }
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw new Error('Runtime config must be an object');
  // Environment records describe explicit declarations only. Wrangler inheritance is not claimed.
  const scoped = (value, environment) => {
    const record = declaration(value, environment);
    // A local, private reconciliation may supply account aliases. Never emit IDs.
    if (value.account_id && Object.keys(accounts).length)
      record.account =
        Object.entries(accounts).find(([, id]) => id === value.account_id)?.[0] ?? 'unmapped';
    return record;
  };
  return [
    scoped(config),
    ...Object.entries(config.env ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([environment, value]) => scoped(value, environment))
  ];
}
