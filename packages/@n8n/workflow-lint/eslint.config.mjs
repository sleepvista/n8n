import { defineConfig } from 'eslint/config';
import { baseConfig } from '@n8n/eslint-config/base';

export default defineConfig(
	// Standalone dev tooling, outside the TypeScript project the parser needs.
	{ ignores: ['scripts/**'] },
	baseConfig,
	{
		rules: {
			'unicorn/filename-case': ['error', { case: 'kebabCase' }],
		},
	},
	{
		files: ['src/__tests__/**/*.ts'],
		rules: {
			// Object keys in these fixtures are workflow node names and rule ids.
			// They are data, so code identifier conventions do not apply.
			'@typescript-eslint/naming-convention': 'off',
		},
	},
);
