/**
 * Session and clock contract tests. Proves Stage 1's definition of done:
 *   1. A session advances through the full timeline of SKH-ED-HLIP-001.
 *   2. Its state survives "reload" (a fresh db connection to the same file).
 *   3. The sim clock actually gates information_items[].available_from_min —
 *      INFO-004 (available_from_min: 12) must not appear until the clock
 *      reaches a node with t_min >= 12.
 *
 * Each test opens an isolated SQLite file in a temp directory so this never
 * touches the dev database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/lib/db.ts";
import {
  advanceSession,
  createSession,
  getSession,
  SessionCompletedError,
} from "../src/lib/session.ts";
import { loadScenario } from "../src/lib/scenario-loader.ts";

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "goshawk-sim-test-"));
  return join(dir, "test.sqlite");
}

test("session advances through the full timeline and persists across reload", async () => {
  const dbPath = tempDbPath();
  const db = openDatabase(dbPath);

  const result = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const scenario = result.scenario;

  const created = createSession(scenario.scenario_id, scenario, db);
  assert.equal(created.status, "active");
  assert.equal(created.currentNode, null);
  assert.equal(created.currentSimMin, 0);

  let state = created;
  const seenNodeIds: string[] = [];
  for (let i = 0; i < scenario.timeline.length; i++) {
    state = advanceSession(created.id, scenario, db);
    assert.ok(state.currentNode, `node ${i} should exist after advance`);
    seenNodeIds.push(state.currentNode!.nodeId);
  }
  assert.deepEqual(
    seenNodeIds,
    scenario.timeline.map((n) => n.node_id)
  );
  assert.equal(state.status, "completed");
  assert.equal(state.currentSimMin, scenario.timeline.at(-1)!.t_min);

  // Advancing past resolution must fail, not silently no-op.
  assert.throws(() => advanceSession(created.id, scenario, db), SessionCompletedError);

  // Simulate a reload: close this connection, open a fresh one to the same file.
  db.close();
  const reopened = openDatabase(dbPath);
  const reloaded = getSession(created.id, scenario, reopened);
  assert.ok(reloaded);
  assert.equal(reloaded!.status, "completed");
  assert.equal(
    reloaded!.currentNode!.nodeId,
    scenario.timeline.at(-1)!.node_id
  );
  assert.equal(reloaded!.currentSimMin, scenario.timeline.at(-1)!.t_min);
  reopened.close();
});

test("sim clock gates available_from_min: INFO-004 only appears once T+12 is reached", async () => {
  const dbPath = tempDbPath();
  const db = openDatabase(dbPath);

  const result = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const scenario = result.scenario;

  const item004 = scenario.information_items.find((i) => i.item_id === "INFO-004");
  assert.ok(item004);
  assert.equal(item004!.available_from_min, 12);

  const created = createSession(scenario.scenario_id, scenario, db);

  let state = advanceSession(created.id, scenario, db); // N01, t_min 0
  assert.equal(state.currentSimMin, 0);
  assert.ok(!state.availableInformationItemIds.includes("INFO-004"));
  // Items with available_from_min 0 are available from the very first node.
  assert.ok(state.availableInformationItemIds.includes("INFO-001"));

  state = advanceSession(created.id, scenario, db); // N02, t_min 8
  assert.equal(state.currentSimMin, 8);
  assert.ok(
    !state.availableInformationItemIds.includes("INFO-004"),
    "INFO-004 must not be available before its available_from_min"
  );

  state = advanceSession(created.id, scenario, db); // N03, t_min 15
  assert.equal(state.currentSimMin, 15);
  assert.ok(
    state.availableInformationItemIds.includes("INFO-004"),
    "INFO-004 must become available once the clock passes its available_from_min"
  );

  db.close();
});
