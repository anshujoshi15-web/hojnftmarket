import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module.mjs";

const { SHIB_MAGAZINE_CONTRACT: contract, shibMagazineEdition, officialShibMagazineCover, magazineMetadata } =
  await loadModule("lib/shib-magazine-cover.ts");
const edition = id => shibMagazineEdition(109, contract, String(id));

test("newsletter mint boundaries include restarted editions and exclude skipped IDs", () => {
  for (const [id, expected] of [[1,1],[1000,1],[1001,2],[10001,4],[20202,5],[23001,6],
    [51277,15],[53001,15],[54724,16],[250104,81],[261754,84],[295774,94],[330923,104]]) {
    assert.equal(edition(id), expected, String(id));
  }
  for (const id of [0,20203,51278,297778,330924,1030923,"1e3","-1"]) assert.equal(edition(id), null);
  assert.equal(shibMagazineEdition(137,contract,"1"),null);
  assert.equal(shibMagazineEdition(109,"0x123","1"),null);
});

test("archive mapping covers the enumerated supply without overlap or duplicate artwork", () => {
  const images = new Set();
  let end = 0, count = 0;
  for (let n = 1; n <= 104; n++) {
    const issue = officialShibMagazineCover(n);
    assert.match(issue.imageUrl,/^https:\/\/magazine\.shib\.io\/wp-content\/uploads\//);
    assert.equal(new URL(issue.articleUrl).origin,"https://magazine.shib.io");
    images.add(issue.imageUrl);
    for (const [first,last] of issue.ranges) {
      assert.ok(first>end && last>=first);
      assert.equal(edition(first),n);
      assert.equal(edition(last),n);
      count+=last-first+1;
      end=last;
    }
  }
  assert.equal(count,313358);
  assert.equal(images.size,104);
  assert.match(officialShibMagazineCover(77).imageUrl,/Cover-77-/);
  assert.match(officialShibMagazineCover(78).imageUrl,/78-Cover-/);
});

test("wallet and detail metadata point to the same publisher edition", () => {
  const item = magazineMetadata(109,contract,"250104");
  assert.match(item.name,/Discover The Power of Creation/);
  assert.match(item.imageUrl,/tokenId=250104&edition=81/);
  assert.equal(item.externalUrl,officialShibMagazineCover(81).articleUrl);
  assert.match(officialShibMagazineCover(81).imageUrl,/81-Cover/);
  assert.equal(magazineMetadata(109,contract,"20203"),null);
});
