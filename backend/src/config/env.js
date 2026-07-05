import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const env = {
  port: Number(process.env.PORT) || 3001,
  frontendDist: path.resolve(__dirname, '../../../frontend/dist')
};
