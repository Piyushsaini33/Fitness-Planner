const assert = require("node:assert/strict");
const test = require("node:test");
const {
  askAiService,
  callAiService,
  generateAiPlan,
  getAiCoach,
  AI_TIMEOUT_MS,
  PLAN_TIMEOUT_MS
} = require("../src/services/aiPlanService");

const originalFetch = global.fetch;
const originalUrl = process.env.AI_SERVICE_URL;
const originalSecret = process.env.AI_SERVICE_SECRET;

test.beforeEach(() => {
  process.env.AI_SERVICE_URL = "http://ai-service.test/";
  process.env.AI_SERVICE_SECRET = "test-service-secret";
});

test.afterEach(() => {
  global.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.AI_SERVICE_URL;
  else process.env.AI_SERVICE_URL = originalUrl;
  if (originalSecret === undefined) delete process.env.AI_SERVICE_SECRET;
  else process.env.AI_SERVICE_SECRET = originalSecret;
});

function jsonResponse(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

test("plan, ask and coach requests use the internal service secret header", async () => {
  const requests = [];

  const plan = {
    mealPlan: {
      breakfast: { name: "Oats", calories: 400, protein: 20 },
      lunch: { name: "Rice", calories: 600, protein: 25 },
      dinner: { name: "Soup", calories: 500, protein: 20 },
      snacks: { name: "Fruit", calories: 300, protein: 5 }
    },
    workoutPlan: { schedule: Array.from({ length: 7 }, (_, index) => ({
      day: `Day ${index + 1}`, focus: index === 6 ? "Rest" : "Strength",
      warmup: "Easy warmup", exercises: [], cooldown: "Easy cooldown"
    })) },
    notes: "Take regular rest."
  };
  global.fetch = async (url, options) => {
    requests.push({ url, options, payload: JSON.parse(options.body) });
    return jsonResponse(url.endsWith("/plan") ? plan : { answer: "grounded", sources: [] });
  };

  await generateAiPlan({ age: 30 });
  await askAiService("What is a safe activity goal?");
  await getAiCoach({ age: 30, goal: "maintain", completion: [], progress: [] });

  assert.deepEqual(requests.map(({ url }) => url), [
    "http://ai-service.test/plan",
    "http://ai-service.test/ask",
    "http://ai-service.test/coach"
  ]);
  for (const { options } of requests) {
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-Service-Secret"], "test-service-secret");
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.deepEqual(requests[1].payload, { question: "What is a safe activity goal?" });
});

test("only plan requests use the extended 180-second timeout", () => {
  assert.equal(AI_TIMEOUT_MS, 90_000);
  assert.equal(PLAN_TIMEOUT_MS, 180_000);
});

test("plan generation alone passes the extended timeout to its request", async () => {
  const delays = [];
  const originalSetTimeout = global.setTimeout;
  const originalClearTimeout = global.clearTimeout;
  global.setTimeout = (_callback, delay) => { delays.push(delay); return 1; };
  global.clearTimeout = () => {};
  global.fetch = async () => jsonResponse({});
  try {
    await assert.rejects(generateAiPlan({}), /invalid shape/);
    await askAiService("What is a safe activity goal?");
  } finally {
    global.setTimeout = originalSetTimeout;
    global.clearTimeout = originalClearTimeout;
  }
  assert.deepEqual(delays, [180_000, 90_000]);
});

test("AI service 429 and 502 errors have clear messages", async () => {
  global.fetch = async () => jsonResponse({ detail: "provider text" }, 429);
  await assert.rejects(callAiService("/ask", {}), (error) => {
    assert.equal(error.status, 429);
    assert.match(error.message, /quota is temporarily exhausted/);
    return true;
  });

  global.fetch = async () => jsonResponse({ detail: "provider text" }, 502);
  await assert.rejects(callAiService("/ask", {}), (error) => {
    assert.equal(error.status, 502);
    assert.match(error.message, /could not complete the request/);
    return true;
  });
});

test("unreachable AI service returns a clear service-down error", async () => {
  global.fetch = async () => { throw new TypeError("connection refused"); };
  await assert.rejects(callAiService("/ask", {}), (error) => {
    assert.equal(error.status, 503);
    assert.match(error.message, /unavailable/);
    return true;
  });
});
