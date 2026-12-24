import app from './app';
import { config } from './config/env';

app.listen(config.port, () => {
  console.log(`Backend server listening on port ${config.port}`);
});
