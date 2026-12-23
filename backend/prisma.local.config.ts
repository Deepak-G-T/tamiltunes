// Opt-in generation with the npm-bundled JS engine. No database connection
// is needed to generate the client. Keep the normal migration config separate.
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  experimental: { adapter: true },
  engine: 'js',
  adapter: async () => {
    throw new Error('This configuration is for local client generation only.');
  },
});
