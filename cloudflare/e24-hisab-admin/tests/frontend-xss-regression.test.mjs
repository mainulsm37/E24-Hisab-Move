// Regression checks for the web and Android HTML-rendering paths.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (relativePath) =>
  readFileSync(new URL(relativePath, import.meta.url), "utf8");

const webApp = read("../../../docs/js/app.js");
const androidApp = read("../../../app/src/main/assets/js/app.js");
const webPage13 = read("../../../docs/js/page-13.js");
const androidPage13 = read("../../../app/src/main/assets/js/page-13.js");

test("web and Android use strict raster data URL validation", () => {
  const strictPattern = "^data:image\\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$";
  assert.ok(webApp.includes(strictPattern));
  assert.ok(androidApp.includes(strictPattern));
});

test("transaction and stored images are validated before setting image src", () => {
  for (const source of [webPage13, androidPage13]) {
    assert.ok(source.includes("const transactionImage = safeCustomerPhoto(t.image);"));
    assert.ok(source.includes("const safeStoredImage = safeCustomerPhoto(storedImage);"));
    assert.ok(!source.includes(".test(t.image)"));
    assert.ok(!source.includes(".test(storedImage)"));
  }
});

test("customer edit preview validates persisted photo before HTML interpolation", () => {
  for (const source of [webApp, androidApp]) {
    assert.ok(source.includes("customerEntryPhoto = safeCustomerPhoto(target.photo);"));
    assert.ok(!source.includes('customerEntryPhoto = target.photo || "";'));
  }
});

test("web and Android transaction detail controllers remain in sync", () => {
  assert.equal(webPage13, androidPage13);
});
