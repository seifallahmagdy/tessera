// Loads server/.env by absolute path, so it works from any working directory.
// Variables already set in the real environment win over the file.
import { existsSync } from 'node:fs';

const file = new URL('../.env', import.meta.url);
if (existsSync(file)) process.loadEnvFile(file);
