import { defineConfig } from "vite-plus"

export default defineConfig({
  resolve: { tsconfigPaths: true },
  fmt: {
    semi: false,
    printWidth: 140,
    trailingComma: "none",
    ignorePatterns: ["dist/**", "components/ui/**", "scripts/demo/**"]
  },
  lint: {
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ["dist/**", "components/ui/**", "scripts/demo/**"],
    rules: {
      "typescript/ban-ts-comment": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-type-assertion": "error"
    },
    overrides: [
      {
        // Browser bundle code: never import Node built-ins
        files: ["app.tsx", "components/**/*.ts", "components/**/*.tsx", "hooks/**/*.ts", "hooks/**/*.tsx"],
        rules: {
          "import/no-nodejs-modules": "error"
        }
      }
    ]
  },
  test: {
    globalSetup: ["@get-bb/plugin-sdk/testing/vitest-global-setup"],
    exclude: ["dist/**", "node_modules/**", "scripts/demo/**"]
  }
})
