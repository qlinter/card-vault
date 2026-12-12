const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const { appendActionFields, fetchTestServer, listenTestServer } = require("../scripts/test-http-flow-utils");

test("action fixtures only use fields and versions from the requested form", () => {
  const html = '<form><input type="hidden" name="$ACTION_ID_wrong"/><input name="editVersion" value="old"/></form>' +
    '<form class="share-form"><input type="hidden" name="$ACTION_REF_1"/><input type="hidden" name="$ACTION_1:0" value="&quot;abc&amp;&quot;"/><input name="editVersion" value="a&amp;b"/></form>';
  const data = new FormData();
  appendActionFields(data, html, '<form class="share-form"');
  assert.deepEqual([...data], [["$ACTION_REF_1", ""], ["$ACTION_1:0", '"abc&"'], ["editVersion", "a&b"]]);
  assert.throws(() => appendActionFields(data, html, "missing"), /Missing action form/);
  assert.throws(() => appendActionFields(data, "<form>Edit</form>", "Edit"), /Missing Server Action/);
});

async function localServer(t, handler) {
  const server = http.createServer(handler);
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${await listenTestServer(server)}`;
}

test("HTTP fixtures use Fetch-compatible ports and handle occupied ones", async t => {
  const first = http.createServer();
  const second = http.createServer();
  t.after(() => { first.close(); second.close(); });
  const port = await listenTestServer(first);
  assert.ok(port >= 20000 && port < 45000);
  const alternate = await listenTestServer(second, port);
  assert.ok(alternate > port);
  assert.equal(second.address().port, alternate);
});

test("fixture HTTP requests use separate connections and preserve headers, bodies and error responses", async t => {
  const sockets = new Set();
  const requests = [];
  const base = await localServer(t, (request, response) => {
    sockets.add(request.socket);
    let body = "";
    request.setEncoding("utf8");
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      requests.push({ method: request.method, headers: request.headers, body });
      response.writeHead(request.method === "POST" ? 400 : 200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: request.method !== "POST" }));
    });
  });
  assert.deepEqual(await (await fetchTestServer(base)).json(), { ok: true });
  const response = await fetchTestServer(base, {
    method: "POST", headers: new Headers({ "Content-Type": "application/json", Origin: base }),
    body: JSON.stringify({ id: "missing-wish" })
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false });
  assert.equal(sockets.size, 2);
  assert.ok(requests.every(request => request.headers.connection === "close"));
  assert.equal(requests[1].headers["content-type"], "application/json");
  assert.equal(requests[1].headers.origin, base);
  assert.deepEqual(JSON.parse(requests[1].body), { id: "missing-wish" });
});

test("a reset write fails with request context and is not retried", async t => {
  let writes = 0;
  const base = await localServer(t, request => {
    writes++;
    request.resume();
    request.on("end", () => request.socket.destroy());
  });
  await assert.rejects(fetchTestServer(`${base}/write`, { method: "POST", body: "payload" }), error => {
    assert.equal(error.message, `POST ${base}/write failed`);
    assert.ok(error.cause instanceof Error);
    return true;
  });
  assert.equal(writes, 1);
});
