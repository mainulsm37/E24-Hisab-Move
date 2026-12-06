import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc
} from "firebase/firestore";

const projectId = "demo-e24-hisab";
let testEnv;

before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules }
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "owner"), {
      email: "owner@example.com",
      mobile: "01700000000",
      emailVerified: true
    });
    await setDoc(doc(db, "users", "owner", "data", "main"), {
      smsWalletBalance: 10,
      smsHistory: [],
      smsWalletTransactions: [],
      smsRechargeRequests: [],
      customers: []
    });
    await setDoc(doc(db, "users", "limited-user"), { email: "limited@example.com" });
    await setDoc(doc(db, "users", "full-user"), { email: "full@example.com" });
    await setDoc(doc(db, "adminRoles", "limited-user"), {
      role: "limited", active: true, managedUsers: ["owner"]
    });
    await setDoc(doc(db, "adminRoles", "full-user"), {
      role: "full", active: true, managedUsers: []
    });
  });
});

test("users can read their own profile and ledger but not another user's", async () => {
  const ownerDb = testEnv.authenticatedContext("owner", {
    email: "owner@example.com", email_verified: true
  }).firestore();
  const otherDb = testEnv.authenticatedContext("someone-else", {
    email: "other@example.com", email_verified: true
  }).firestore();

  await assertSucceeds(getDoc(doc(ownerDb, "users/owner")));
  await assertSucceeds(getDoc(doc(ownerDb, "users/owner/data/main")));
  await assertFails(getDoc(doc(otherDb, "users/owner")));
  await assertFails(getDoc(doc(otherDb, "users/owner/data/main")));
});

test("unverified users cannot create profiles or write their ledger", async () => {
  const db = testEnv.authenticatedContext("unverified", {
    email: "unverified@example.com", email_verified: false
  }).firestore();

  await assertFails(setDoc(doc(db, "users/unverified"), {
    email: "unverified@example.com", emailVerified: false
  }));
  await assertFails(setDoc(doc(db, "users/unverified/data/main"), {
    smsWalletBalance: 0
  }));
});

test("account owners cannot increase or directly edit the server-managed SMS Wallet", async () => {
  const db = testEnv.authenticatedContext("owner", {
    email: "owner@example.com", email_verified: true
  }).firestore();

  await assertFails(updateDoc(doc(db, "users/owner/data/main"), {
    smsWalletBalance: 11
  }));
  await assertFails(updateDoc(doc(db, "users/owner/data/main"), {
    smsWalletTransactions: [{ id: "FAKE-CREDIT", amount: 500 }]
  }));
  await assertSucceeds(updateDoc(doc(db, "users/owner/data/main"), {
    customers: [{ id: "customer-1", name: "Test Customer" }]
  }));
});

test("Limited Admin cannot read another user's ledger; Full Admin can", async () => {
  const limitedDb = testEnv.authenticatedContext("limited-user", {
    email: "limited@example.com", email_verified: true
  }).firestore();
  const fullDb = testEnv.authenticatedContext("full-user", {
    email: "full@example.com", email_verified: true
  }).firestore();

  await assertFails(getDoc(doc(limitedDb, "users/owner/data/main")));
  await assertSucceeds(getDoc(doc(fullDb, "users/owner/data/main")));
  await assertSucceeds(getDocs(collection(fullDb, "users")));
});

test("admin role records and recharge requests cannot be changed by browser clients", async () => {
  const ownerDb = testEnv.authenticatedContext("owner", {
    email: "owner@example.com", email_verified: true
  }).firestore();
  const mainAdminDb = testEnv.authenticatedContext("exITNpwyRNaWpoMWpW6BgMcMGbf2", {
    email: "mainul.ru.ac.bd@gmail.com", email_verified: true
  }).firestore();

  await assertFails(getDoc(doc(mainAdminDb, "adminRoles/full-user")));
  await assertFails(setDoc(doc(ownerDb, "users/owner/smsRechargeRequests/request-1"), {
    amount: 100, status: "PENDING"
  }));
  await assertFails(updateDoc(doc(ownerDb, "users/owner/data/main"), {
    smsRechargeRequests: [{ id: "fake", amount: 100, status: "APPROVED" }]
  }));
});
