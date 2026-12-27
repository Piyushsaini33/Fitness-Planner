class AppError extends Error {
  constructor(message, status = 500, options = {}) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = options.code;
    this.isOperational = true;
    this.cause = options.cause;
    this.logContext = options.logContext;
  }
}

module.exports = AppError;
