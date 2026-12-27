import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { loadModule } from "./load-module.mjs";

test("signed profile images sync by wallet, reject forgery and stale edits, and reset remotely", async () => {
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.VERCEL;
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;
  process.env.MARKETPLACE_DB_PATH = ":memory:";
  const { GET, POST } = await loadModule("app/api/profile-images/route.ts");
  const { profileMessage } = await loadModule("lib/profile-images.ts");
  const owner = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  const origin = "https://aura.example";
  const url = origin + "/api/profile-images";
  const read = async account => (await GET(new Request(url+"?wallet="+account.address))).json();
  const avatar = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const expires = Date.now()+60000;
  const sign = async (account, revision, images, signedOrigin = origin) => ({
    wallet: owner.address, revision, images, expires,
    signature: await account.signMessage({message:profileMessage(signedOrigin,owner.address,revision,expires,images)}),
  });
  const write = async data => (await POST(new Request(url,{method:"POST",headers:{origin},body:JSON.stringify(data)}))).status;
  const images = { avatar, cover:avatar };
  const first = await sign(owner,0,images);
  assert.equal(await write(await sign(other,0,images)),403);
  assert.equal(await write({...first,images:{}}),403);
  assert.equal(await write(first),200);
  assert.deepEqual(await read(owner),{revision:1,images});
  assert.deepEqual(await read(other),{revision:0,images:{}});
  assert.equal(await write(first),409);
  assert.equal(await write(await sign(owner,1,{})),200);
  assert.deepEqual(await read(owner),{revision:2,images:{}});
  assert.equal(await write(first),409);

  const publicOrigin = "https://aura.thehouseofjoshi.com";
  const proxySave = async (body, browserOrigin) => {
    const headers = new Headers({"x-forwarded-host":"untrusted.example","x-forwarded-proto":"https"});
    if (browserOrigin) headers.set("origin", browserOrigin);
    return (await POST(new Request("http://127.0.0.1:3000/api/profile-images", {
      method:"POST", headers, body:JSON.stringify(body),
    }))).status;
  };
  const update = await sign(owner,2,images,publicOrigin);
  for (const invalid of [undefined,"null","https://untrusted.example",publicOrigin+".example","http://aura.thehouseofjoshi.com"]) {
    assert.equal(await proxySave(update,invalid),403);
  }
  assert.equal(await proxySave(await sign(owner,2,images),publicOrigin),403);
  assert.equal(await proxySave(update,publicOrigin),200);
  assert.deepEqual(await read(owner),{revision:3,images});
  assert.equal(await proxySave(update,publicOrigin),409);
});
