const assert = require("node:assert/strict");
const Module = require("node:module");
const test = require("node:test");
const request = require("supertest");

const ownerId = "507f1f77bcf86cd799439011";
const otherId = "507f191e810c19729de860ea";
const owner = {
  _id: ownerId,
  name: "Private User Name",
  email: "private@example.test",
  profile: { age: 32, goal: "maintain" }
};
const progressRows = [
  { date: new Date("2026-04-09T00:00:00.000Z"), weight: 75, waist: 88 }
];
const latestPlan = {
  profile: { age: 32, goal: "maintain" },
  completion: [{ day: "Day 1", status: "done" }]
};
const captured = { ask: [], coach: [], userQueries: [], planQueries: [] };

const userModel = {
  findById(id) {
    assert.equal(String(id), ownerId);
    return { select: async () => owner };
  }
};

const planModel = {
  findOne(query) {
    captured.planQueries.push(query);
    return {
      sort() { return this; },
      select: async () => String(query.user) === ownerId ? latestPlan : null
    };
  }
};

const progressModel = {
  find(query) {
    captured.userQueries.push(query);
    return {
      sort() { return this; },
      limit() { return this; },
      select: async () => String(query.user) === ownerId ? progressRows : []
    };
  }
};

const originalLoad = Module._load;
Module._load = function (requestName, parent, isMain) {
  if (requestName.endsWith("/models/User") && parent?.filename.endsWith("auth.js")) return userModel;
  if (requestName.endsWith("/models/Plan") && parent?.filename.endsWith("assistantController.js")) return planModel;
  if (requestName.endsWith("/models/Progress") && parent?.filename.endsWith("assistantController.js")) return progressModel;
  if (requestName.endsWith("/services/aiPlanService") && parent?.filename.endsWith("assistantController.js")) {
    return {
      askAiService: async (question) => {
        captured.ask.push(question);
        return { answer: "Try a regular walking routine. [1]", sources: [{ title: "Guide.pdf", page: 4 }] };
      },
      getAiCoach: async (payload) => {
        captured.coach.push(payload);
        return { metrics: {}, explanation: "Keep building a steady routine.", suggestions: [], sources: [] };
      }
    };
  }
  return originalLoad.call(this, requestName, parent, isMain);
};

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-only-secret";
const app = require("../src/app")();
const jwt = require("jsonwebtoken");
const auth = `Bearer ${jwt.sign({ id: ownerId }, process.env.JWT_SECRET)}`;

test.beforeEach(() => {
  captured.ask.length = 0;
  captured.coach.length = 0;
  captured.userQueries.length = 0;
  captured.planQueries.length = 0;
});

test("assistant ask requires authentication and sends only the question to the service", async () => {
  const unauthorized = await request(app).post("/api/assistant/ask").send({ question: "What is a safe activity goal?" });
  assert.equal(unauthorized.status, 401);

  const response = await request(app).post("/api/assistant/ask")
    .set("Authorization", auth)
    .send({ question: "What is a safe activity goal?" });
  assert.equal(response.status, 200);
  assert.equal(response.body.answer, "Try a regular walking routine. [1]");
  assert.deepEqual(captured.ask, ["What is a safe activity goal?"]);
});

test("coach uses only the authenticated user's profile, progress, and latest plan", async () => {
  const response = await request(app).get("/api/coach").set("Authorization", auth);
  assert.equal(response.status, 200);
  assert.deepEqual(captured.userQueries, [{ user: ownerId }]);
  assert.deepEqual(captured.planQueries, [{ user: ownerId }]);
  assert.deepEqual(captured.coach, [{
    age: 32,
    goal: "maintain",
    completion: [{ day: "Day 1", status: "done" }],
    progress: [{ date: "2026-04-09", weight: 75, waist: 88 }]
  }]);
  assert.doesNotMatch(JSON.stringify(captured.coach), /Private User Name|private@example\.test/);
  assert.notEqual(otherId, ownerId);
});

test("coach is authenticated", async () => {
  const response = await request(app).get("/api/coach");
  assert.equal(response.status, 401);
  assert.equal(captured.coach.length, 0);
});
