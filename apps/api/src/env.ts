import { config } from "dotenv";
import { resolve } from "node:path";

// Loaded before any other module so decorators that read process.env see the .env values.
config({ path: resolve(__dirname, "..", ".env"), quiet: true });
