import assert from "node:assert/strict";

// Always request a representation for direct DML. Null without an error is
// ambiguous, and a zero-row response alone cannot prove an unchanged target.
export async function assertProtected(request, snapshot) {
  const before = await snapshot();
  assert.ok(before && (!Array.isArray(before) || before.length > 0), "Missing protected fixture");
  const result = await request();
  const after = await snapshot();
  assert.deepEqual(after, before, "Protected state changed");
  if (result.error) {
    assert.equal(result.error.code, "42501");
    assert.ok([401, 403].includes(result.status));
    assert.equal(result.data, null);
    return "denied";
  }
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, [], "Expected RLS to filter every row");
  return "filtered";
}
