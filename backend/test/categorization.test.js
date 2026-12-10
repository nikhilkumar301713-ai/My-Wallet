import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadCategoryModel, activeCategoryModel, scoreCategory } from "../services/categoryModelRuntime.js";
import { predictionInput } from "../services/categorization.js";

test("loads the expected model and matches scikit-learn on held-out samples", () => {
  const deployed = activeCategoryModel;
  assert.equal(deployed?.version, "my-wallet-tfidf-lr-v1");
  for (const row of deployed.evaluation.paritySamples) {
    const result = scoreCategory(deployed, row);
    assert.equal(result.label, row.label);
    assert.ok(Math.abs(result.score - row.score) < 1e-5);
  }
  assert.equal(loadCategoryModel(new URL("./missing-model.json", import.meta.url)), null);
  const artifact = new URL("../assets/category-model.json", import.meta.url);
  assert.ok(readFileSync(artifact).length > 0);
  assert.equal(loadCategoryModel(artifact, () => ({ artifactSha256: "invalid" })), null);
  assert.equal(scoreCategory(null, predictionInput({ merchant: "Zomato" })), null);
});

test("rejects invalid inputs and abstains when the description has no usable text", () => {
  assert.throws(() => predictionInput({ amount: "100" }), { status: 400 });
  assert.throws(() => predictionInput({ merchant: { name: "Shop" } }), { status: 400 });
  assert.throws(() => predictionInput({ method: "x".repeat(61) }), { status: 400 });
  const result = scoreCategory(activeCategoryModel,
    predictionInput({ merchant: "ZXQQZZ", description: "UPI successful ref 123456789", amount: 700, method: "upi" }));
  assert.equal(result.textEvidence, false);
  assert.equal(result.accepted, false);
});
