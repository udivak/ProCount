// A unique cursor keeps existing rows from shifting across pages during other writes.
export async function readAll(build, key = "id") {
  const pageSize = 1000;
  const rows = [];
  let cursor;
  for (;;) {
    const query = build().order(key).limit(pageSize);
    const { data, error } = await (cursor == null ? query : query.gt(key, cursor));
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < pageSize) return rows;
    cursor = data.at(-1)[key];
  }
}
