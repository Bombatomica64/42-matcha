import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
	// Resolves the @services/..., @utils/... aliases from tsconfig.json.
	plugins: [tsconfigPaths()],
	test: {
		environment: "node",
		include: ["tests/**/*.{test,spec}.ts", "src/**/*.{test,spec}.ts"],
		setupFiles: ["tests/setup.ts"],
		// Every file truncates the same test database: run the files one after another.
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 30_000,
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			exclude: ["src/**/*.d.ts", "src/index.ts", "src/generated/**"],
			reporter: ["text-summary", "lcov", "html"],
			// CI fails below these. Raise them with the tests; never lower them to pass.
			thresholds: { lines: 85, statements: 85, functions: 85, branches: 70 },
		},
	},
});
