// A small in-memory stand-in for the database's REST API, for tests that run
// the real supabase-js query builder: createClient(url, key, { global: { fetch: db.fetch } }).
// Knows eq/is/in filters, single-row answers, unique keys and upserts. Joined data
// is whatever a row holds under that name ({ recipe: {...} }).

export type Row = Record<string, unknown>;

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const at = (row: Row, path: string) => path.split(".").reduce<unknown>((value, key) => (value as Row | undefined)?.[key], row);
const RESERVED = new Set(["select", "order", "limit", "on_conflict", "columns"]);

function matcher(url: URL) {
  const filters = [...url.searchParams].filter(([key]) => !RESERVED.has(key));
  return (row: Row) =>
    filters.every(([path, filter]) => {
      const [, op, value] = /^(\w+)\.(.*)$/.exec(filter)!;
      if (op === "eq") return String(at(row, path)) === value;
      if (op === "is") return String(at(row, path) ?? null) === value;
      if (op === "in") return value.slice(1, -1).split(",").includes(String(at(row, path)));
      throw new Error(`fakePostgrest: unsupported filter ${path}=${filter}`);
    });
}

export function fakePostgrest(tables: Record<string, Row[]>, unique: Record<string, string[]> = {}) {
  let nextId = 1;
  /** Every request that changed something, as "METHOD table". */
  const writes: string[] = [];
  /** Return a response to answer with it instead, e.g. to simulate a failure. */
  const hooks: { before?: (method: string, table: string) => Response | void | Promise<Response | void> } = {};

  const clashes = (table: string, row: Row) =>
    unique[table]?.every((column) => row[column] != null) &&
    tables[table].find((other) => other !== row && unique[table].every((column) => other[column] === row[column]));
  const duplicate = () => json({ code: "23505", message: "duplicate key value violates unique constraint", details: null, hint: null }, 409);

  async function fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop()!;
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const early = await hooks.before?.(method, table);
    if (early) return early;
    if (method !== "GET") writes.push(`${method} ${table}`);

    let rows = tables[table].filter(matcher(url));
    if (method === "PATCH") {
      const change = JSON.parse(init.body as string);
      const clashing = rows.map((row) => clashes(table, { ...row, ...change }));
      if (clashing.some((other) => other && !rows.includes(other))) return duplicate();
      rows.forEach((row) => Object.assign(row, change));
    } else if (method === "POST") {
      const ignore = headers.get("Prefer")?.includes("resolution=ignore-duplicates");
      rows = [];
      for (const body of [JSON.parse(init.body as string)].flat()) {
        const row = { id: `new${nextId++}`, ...body };
        if (clashes(table, row)) {
          if (ignore) continue;
          return duplicate();
        }
        tables[table].push(row);
        rows.push(row);
      }
    } else if (method === "DELETE") {
      tables[table] = tables[table].filter((row) => !rows.includes(row));
    }

    if (method !== "GET" && !headers.get("Prefer")?.includes("return=representation")) return json(null, method === "POST" ? 201 : 204);
    if (headers.get("Accept")?.includes("vnd.pgrst.object")) {
      return rows.length === 1
        ? json(rows[0])
        : json({ code: "PGRST116", message: "Cannot coerce the result to a single JSON object", details: `The result contains ${rows.length} rows`, hint: null }, 406);
    }
    return json(rows);
  }

  return { fetch, tables, writes, hooks };
}
