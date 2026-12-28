const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Module = require("node:module");
const test = require("node:test");
const request = require("supertest");

const userId = "507f1f77bcf86cd799439011";
const otherId = "507f191e810c19729de860ea";
const users = new Map();
const plans = new Map();
let sentMail = [];

const userModel = {
  findOne(query) {
    const user = [...users.values()].find((item) =>
      (query.email && item.email === query.email) ||
      (query.resetPasswordToken && item.resetPasswordToken === query.resetPasswordToken && item.resetPasswordExpires > query.resetPasswordExpires.$gt)
    );
    const queryResult = Promise.resolve(user || null);
    queryResult.select = async () => user || null;
    return queryResult;
  },
  async create(data) {
    const user = makeUser({ ...data, _id: userId });
    users.set(user.email, user);
    return user;
  },
  findById(id) { return { select: async () => [...users.values()].find((user) => String(user._id) === String(id)) || null }; }
};

function makeUser(data) {
  return {
    ...data,
    async comparePassword(password) { return this.password === password; },
    createPasswordResetToken() {
      this.resetPasswordToken = crypto.createHash("sha256").update("plain-reset-token").digest("hex");
      this.resetPasswordExpires = Date.now() + 60_000;
      return "plain-reset-token";
    },
    async save() {
      for (const [email, current] of users) if (current._id === this._id) users.set(email, this);
    }
  };
}

const planModel = {
  findOne(query) {
    const plan = plans.get(query._id);
    return Promise.resolve(plan && plan.user === query.user ? plan : null);
  }
};

const originalLoad = Module._load;
Module._load = function (requestName, parent, isMain) {
  if (requestName.endsWith("/models/User") && (parent?.filename.endsWith("authController.js") || parent?.filename.endsWith("auth.js"))) return userModel;
  if (requestName.endsWith("/models/Plan") && parent?.filename.endsWith("planController.js")) return planModel;
  if (requestName.endsWith("/services/emailService") && parent?.filename.endsWith("authController.js")) {
    return { sendPasswordResetEmail: async (message) => { sentMail.push(message); } };
  }
  if (requestName.endsWith("/services/aiPlanService") && parent?.filename.endsWith("planController.js")) {
    return { generateAiPlan: async () => { throw new Error("AI must not be called in tests"); } };
  }
  return originalLoad.call(this, requestName, parent, isMain);
};

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-only-secret";
const app = require("../src/app")();

test.beforeEach(() => {
  users.clear();
  plans.clear();
  sentMail = [];
});

test("register creates an account and returns a token", async () => {
  const response = await request(app).post("/api/auth/register").send({ name: "Ada User", email: "ada@example.test", password: "secret123" });
  assert.equal(response.status, 200);
  assert.ok(response.body.token);
  assert.equal(response.body.user.email, "ada@example.test");
});

test("login accepts valid credentials and rejects invalid credentials", async () => {
  users.set("ada@example.test", makeUser({ _id: userId, name: "Ada User", email: "ada@example.test", password: "secret123" }));
  const ok = await request(app).post("/api/auth/login").send({ email: "ada@example.test", password: "secret123" });
  const bad = await request(app).post("/api/auth/login").send({ email: "ada@example.test", password: "wrong" });
  assert.equal(ok.status, 200);
  assert.equal(bad.status, 401);
});

test("forgot password sends a stubbed email and reset changes the password", async () => {
  users.set("ada@example.test", makeUser({ _id: userId, name: "Ada User", email: "ada@example.test", password: "secret123" }));
  const forgot = await request(app).post("/api/auth/forgot-password").send({ email: "ada@example.test" });
  assert.equal(forgot.status, 200);
  assert.equal(sentMail.length, 1);
  const reset = await request(app).post("/api/auth/reset-password").send({ token: "plain-reset-token", password: "newsecret123" });
  assert.equal(reset.status, 200);
  assert.equal(users.get("ada@example.test").password, "newsecret123");
});

test("plan reads and updates are limited to the owning user", async () => {
  process.env.JWT_SECRET = "test-only-secret";
  const jwt = require("jsonwebtoken");
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
  users.set("ada@example.test", makeUser({ _id: userId, name: "Ada User", email: "ada@example.test" }));
  plans.set("plan-one", { _id: "plan-one", user: otherId, profile: { age: 30 }, completion: [] });
  const response = await request(app).patch("/api/plans/plan-one/completion")
    .set("Authorization", `Bearer ${token}`).send({ day: "Day 1", status: "done" });
  assert.equal(response.status, 404);
});

test("plan profile patch rejects unknown fields", async () => {
  users.set("ada@example.test", makeUser({ _id: userId, name: "Ada User", email: "ada@example.test" }));
  const jwt = require("jsonwebtoken");
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
  const response = await request(app).patch("/api/plans/plan-one")
    .set("Authorization", `Bearer ${token}`).send({ admin: true });
  assert.equal(response.status, 400);
});
