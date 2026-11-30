import assert from "node:assert/strict";
import test from "node:test";
import { mysqlConfig } from "../server/db.js";

test("MySQL accepts a managed database URL with encoded credentials and TLS", () => {
  const cfg = mysqlConfig({
    MYSQL_URL: "mysql://app:p%40ss%2Fword@mysql.railway.internal:3307/railway",
    MYSQL_HOST: "localhost", MYSQL_SSL: "1",
  });
  assert.equal(cfg.host, "mysql.railway.internal");
  assert.equal(cfg.port, 3307);
  assert.equal(cfg.user, "app");
  assert.equal(cfg.password, "p@ss/word");
  assert.equal(cfg.database, "railway");
  assert.equal(cfg.ssl.minVersion, "TLSv1.2");
});

test("MySQL accepts DATABASE_URL and existing Railway-style variables", () => {
  assert.equal(mysqlConfig({ DATABASE_URL: "mysql://app@mysql.example/db" }).port, 3306);
  const cfg = mysqlConfig({ MYSQLHOST: "mysql.internal", MYSQLPORT: "3307", MYSQLUSER: "app", MYSQLPASSWORD: "pw", MYSQLDATABASE: "railway" });
  assert.equal(cfg.host, "mysql.internal");
  assert.equal(cfg.port, 3307);
  assert.equal(cfg.user, "app");
  assert.equal(cfg.password, "pw");
  assert.equal(cfg.database, "railway");
});

test("MySQL config rejects invalid settings without logging credentials", () => {
  assert.throws(() => mysqlConfig({ MYSQL_PORT: "not-a-port" }), /MySQL port/);
  assert.throws(() => mysqlConfig({ DATABASE_URL: "postgres://app:secret@host/db" }), (err) => {
    assert.match(err.message, /MySQL URL/);
    assert.doesNotMatch(err.message, /secret/);
    return true;
  });
});
