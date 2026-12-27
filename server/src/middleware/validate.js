const AppError = require("../utils/AppError");

function validate(schema, property = "body") {
  return (req, _res, next) => {
    const result = schema.safeParse(req[property]);

    if (!result.success) {
      return next(new AppError("Request validation failed", 400, {
        code: "VALIDATION_ERROR",
        logContext: result.error.flatten()
      }));
    }

    req[property] = result.data;
    next();
  };
}

module.exports = validate;
