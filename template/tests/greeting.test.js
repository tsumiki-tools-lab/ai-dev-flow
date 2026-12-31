import { test } from "node:test";
import assert from "node:assert/strict";
import { greeting } from "../src/greeting.js";

test("名前を入れると、あいさつが返る", () => {
  assert.equal(greeting("見本"), "こんにちは、見本さん");
});
