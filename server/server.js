const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.join(__dirname, ".env") });

const createApp = require("./src/app");
const connectDB = require("./src/config/db");
const logger = require("./src/utils/logger");

const PORT = process.env.PORT || 3000;

async function start() {
  await connectDB();
  const app = createApp();

  app.listen(PORT, () => logger.info({ port: PORT }, "Server running"));
}

start().catch((error) => {
  logger.error({ err: error }, "Server startup failed");
  process.exit(1);
});
