import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import importX from 'eslint-plugin-import-x';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';

/**
 * The layer graph from ARCHITECTURE.md §3.2, encoded as data.
 *
 * Each key is a layer; its value is the exhaustive set of layers it may import. Anything not
 * listed is a build failure, not a review comment. This is what makes the dependency DAG a
 * structural property of the project rather than a convention people remember unevenly.
 *
 * Two universal leaves are importable from everywhere: `types` (no runtime code at all) and
 * `config` (constants only, imports nothing but `types`). Neither can participate in a cycle,
 * so exempting them costs nothing and avoids threading constants through parameters purely to
 * satisfy the linter.
 */
const LAYER_IMPORTS = {
  types: [],
  utils: [],
  config: [],
  state: [],
  animations: ['utils'],
  perception: ['utils', 'state'],
  gestures: ['utils', 'state', 'perception'],
  intent: ['utils', 'state', 'perception', 'gestures'],
  models: ['utils', 'state', 'animations'],
  systems: ['utils', 'state', 'animations', 'models', 'intent', 'gestures', 'perception'],
  components: ['utils'],
  hooks: ['utils', 'state', 'animations', 'models', 'intent', 'gestures', 'perception', 'systems'],
  ui: ['utils', 'state', 'hooks', 'components'],
  scene: [
    'utils',
    'state',
    'animations',
    'models',
    'intent',
    'gestures',
    'perception',
    'systems',
    'hooks',
    'components',
  ],
};

/** Leaves every layer may import, plus static assets which are imported by path. */
const UNIVERSAL = ['types', 'config', 'assets'];

const restrictedZones = Object.entries(LAYER_IMPORTS).map(([layer, allowed]) => {
  /* A layer may always import itself, plus its declared dependencies, plus the universal
     leaves. Deduplicated because `types` and `config` appear in both lists. */
  const permitted = [...new Set([layer, ...allowed, ...UNIVERSAL])];
  return {
    target: `./src/${layer}`,
    from: './src',
    except: permitted.map((name) => `./${name}`),
    message: `src/${layer} may only import: ${[...new Set([...allowed, ...UNIVERSAL])].sort().join(', ')}. See ARCHITECTURE.md §3.2.`,
  };
});

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'stats.html',
      '.vite/**',
      'public/mediapipe/**',
    ],
  },

  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  importX.flatConfigs.recommended,
  importX.flatConfigs.typescript,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        __PERF_ENABLED__: 'readonly',
        __DEV__: 'readonly',
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      /* --- Architectural enforcement (T-4.4) ------------------------------------------- */
      'import-x/no-cycle': ['error', { maxDepth: Infinity, ignoreExternal: true }],
      'import-x/no-restricted-paths': ['error', { zones: restrictedZones }],
      'import-x/no-self-import': 'error',
      'import-x/no-useless-path-segments': 'error',

      /* --- Hot-path discipline ---------------------------------------------------------- */
      /* `noUncheckedIndexedAccess` types every typed-array read as `T | undefined`. In
         pre-allocated ring buffers the index is provably in range, and `!` states that
         honestly; `?? 0` would silently mask a genuine out-of-range bug instead. */
      '@typescript-eslint/no-non-null-assertion': 'off',

      /* Indexed loops are the house style in code reachable from the frame loop (NFR-PRF-2).
         `for...of` is usually optimised to the same thing, but "usually" is not a guarantee we
         want to rely on across `perception/`, `gestures/` and `systems/`, and scattering dozens
         of disable comments would be worse than deciding this once, here. */
      '@typescript-eslint/prefer-for-of': 'off',

      /* --- Type-safety adjustments ------------------------------------------------------ */
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true },
      ],

      /* Packages routinely publish a default export alongside same-named named exports (gsap,
         three's loaders). These two rules fire on every one of them and detect nothing real. */
      'import-x/no-named-as-default': 'off',
      'import-x/no-named-as-default-member': 'off',

      /* --- React ------------------------------------------------------------------------ */
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
    plugins: {
      'react-hooks': reactHooks,
    },
  },

  /* Fast-refresh correctness applies to modules that exist to export components. `hooks/`
     is excluded deliberately: a context module legitimately exports both a provider and its
     accessor hook, and splitting them would be worse code for a tooling constraint. */
  {
    files: ['src/ui/**/*.tsx', 'src/components/**/*.tsx', 'src/scene/**/*.tsx'],
    plugins: { 'react-refresh': reactRefresh },
    rules: {
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
    },
  },

  /* Build tooling runs in Node and is not part of the layered application graph. It is typed
     by tsconfig.node.json, which the app's project service does not cover. */
  {
    files: ['vite.config.ts', 'vitest.config.ts', 'vitest.bench.config.ts', 'build/**/*.ts'],
    languageOptions: {
      globals: globals.node,
      parserOptions: {
        projectService: false,
        project: './tsconfig.node.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'import-x/no-restricted-paths': 'off',
    },
  },

  /* Plain-JS build tooling. `.mjs` scripts run under Node with no tsconfig, so type-aware rules
     cannot apply to them. */
  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      globals: globals.node,
      sourceType: 'module',
    },
    rules: {
      /* Plugin packages routinely publish a default export alongside same-named named exports;
         these two rules fire on every one of them and detect nothing real here. */
      'import-x/no-named-as-default': 'off',
      'import-x/no-named-as-default-member': 'off',
    },
  },

  prettier,
);
