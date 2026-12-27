import test from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData } from "viem";
import { polygon } from "viem/chains";
import { loadModule } from "./load-module.mjs";
const { prepareWethBatch } = await loadModule("lib/polygon-weth-batch.ts");
const { marketplaceAbi, polygonWeth } = await loadModule(
  "lib/marketplace-abi.ts",
);
const account = "0x" + "1".repeat(40),
  market = "0x" + "2".repeat(40),
  collection = "0x" + "3".repeat(40),
  hash = "0x" + "4".repeat(64);
function fixture(t, status = "ready") {
  const storage = new Map(),
    requests = [];
  t.after(() => {
    delete globalThis.sessionStorage;
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k) => storage.get(k),
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
  });
  const receipt = {
    transactionHash: hash,
    gasUsed: "0x1",
    blockNumber: "0x1",
    status: "0x1",
  };
  const response = {
    atomic: true,
    status: 200,
    chainId: "0x89",
    receipts: [receipt],
  };
  const provider = {
    request: async ({ method, params }) => {
      requests.push({ method, params });
      if (method === "wallet_getCapabilities")
        return status === "unfiltered" && params.length > 1
          ? {}
          : {
              "0x89": {
                atomic: {
                  status: status === "unfiltered" ? "supported" : status,
                },
              },
            };
      if (method === "wallet_sendCalls") return { id: "0x1234" };
      if (method === "wallet_getCallsStatus") return response;
      throw Error(method);
    },
  };
  const connector = {
    uid: "test",
    getChainId: async () => 137,
    getProvider: async () => provider,
  };
  const config = {
    chains: [polygon],
    state: {
      current: "test",
      status: "connected",
      connections: new Map([
        ["test", { accounts: [account], chainId: 137, connector }],
      ]),
    },
  };
  return {
    requests,
    response,
    prepare: () =>
      prepareWethBatch(
        config,
        account,
        market,
        collection,
        [7n, 9n],
        [10n, 20n],
      ),
  };
}
test("one atomic Polygon wallet request includes both WETH prices", async (t) => {
  const { prepare, requests } = fixture(t);
  assert.equal(await (await prepare()).submit(), hash);
  assert.deepEqual(
    requests.map((x) => x.method),
    ["wallet_getCapabilities", "wallet_sendCalls", "wallet_getCallsStatus"],
  );
  const [payload] = requests[1].params;
  assert.equal(payload.atomicRequired, true);
  assert.equal(payload.chainId, "0x89");
  assert.equal(payload.from, account);
  assert.equal(payload.calls.length, 2);
  payload.calls.forEach(({ to, data }, i) => {
    assert.equal(to, market);
    const call = decodeFunctionData({ abi: marketplaceAbi, data });
    assert.equal(call.functionName, "listTokenItem");
    assert.deepEqual(call.args, [
      collection,
      [7n, 9n][i],
      polygonWeth,
      [10n, 20n][i],
    ]);
  });
});
test("unsupported wallets stop before any writes", async (t) => {
  const { prepare, requests } = fixture(t, "unsupported");
  await assert.rejects(prepare(), /atomic batching/);
  assert.deepEqual(
    requests.map((x) => x.method),
    ["wallet_getCapabilities"],
  );
});
test("unverified receipt is checked again without a second submission", async (t) => {
  const { prepare, requests, response } = fixture(t);
  response.atomic = false;
  await assert.rejects((await prepare()).submit(), /single successful/);
  response.atomic = true;
  assert.equal((await prepare()).hash, hash);
  assert.equal(
    requests.filter((x) => x.method === "wallet_sendCalls").length,
    1,
  );
});

test("wallet returning Polygon only in the all-chain response still batches", async (t) => {
  const { prepare, requests } = fixture(t, "unfiltered");
  assert.equal(await (await prepare()).submit(), hash);
  assert.equal(
    requests.filter((r) => r.method === "wallet_sendCalls").length,
    1,
  );
});
