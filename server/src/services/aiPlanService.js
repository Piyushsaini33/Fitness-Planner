const { aiPlanSchema } = require("../schemas/planSchemas");
const AppError = require("../utils/AppError");

const AI_TIMEOUT_MS = 90_000;
const PLAN_TIMEOUT_MS = 180_000;

function getServiceConfig() {
  const baseUrl = (process.env.AI_SERVICE_URL || "").trim().replace(/\/+$/, "");
  const secret = process.env.AI_SERVICE_SECRET || "";
  if (!baseUrl || !secret) {
    throw new AppError("AI service is not configured. Set AI_SERVICE_URL and AI_SERVICE_SECRET.", 503, {
      code: "AI_SERVICE_UNAVAILABLE"
    });
  }
  return { baseUrl, secret };
}

async function callAiService(path, payload, { timeoutMs = AI_TIMEOUT_MS } = {}) {
  const { baseUrl, secret } = getServiceConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;

  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Service-Secret": secret
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new AppError("AI service timed out. Please try again.", 504, {
        code: "AI_SERVICE_TIMEOUT",
        cause: error
      });
    }
    throw new AppError("AI service is unavailable. Make sure it is running and reachable.", 503, {
      code: "AI_SERVICE_UNAVAILABLE",
      cause: error
    });
  } finally {
    clearTimeout(timeout);
  }

  if (response.status === 429) {
    throw new AppError("AI service quota is temporarily exhausted. Please try again later.", 429, {
      code: "AI_SERVICE_QUOTA"
    });
  }
  if (response.status === 502) {
    throw new AppError("AI service could not complete the request. Please try again.", 502, {
      code: "AI_SERVICE_FAILED"
    });
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "AI service rejected the request.";
    throw new AppError(detail, response.status >= 500 ? 503 : response.status, {
      code: "AI_SERVICE_REJECTED"
    });
  }
  return data;
}

async function generateAiPlan(profile) {
  const data = await callAiService("/plan", profile, { timeoutMs: PLAN_TIMEOUT_MS });
  const validation = aiPlanSchema.safeParse(data);
  if (!validation.success) {
    throw new AppError("AI service returned a plan with an invalid shape.", 502, {
      code: "AI_SCHEMA_INVALID",
      logContext: {
        issues: validation.error.issues.map(({ code, message, path }) => ({ code, message, path }))
      }
    });
  }
  return validation.data;
}

async function askAiService(question) {
  return callAiService("/ask", { question });
}

async function getAiCoach(payload) {
  return callAiService("/coach", payload);
}

module.exports = {
  generateAiPlan,
  askAiService,
  getAiCoach,
  callAiService,
  AI_TIMEOUT_MS,
  PLAN_TIMEOUT_MS
};
