import { library, patterns } from "@handijitcom/config/eslint";

// One layer per entry (section 21): where its code runs decides what it may import, and
// scripts/verify-build.mjs checks the same on the built files.
const PURE_FILES = ["lib/index.ts", "lib/shared/**/*.ts", "lib/types/**/*.ts"];

// One entry reaches another by its published name, never by a relative path.
const OTHER_ENTRIES = {
  group: [
    "../sqlite",
    "../sqlite/*",
    "../testing",
    "../testing/*",
    "../shared/*",
    "../types/*",
    "../index",
  ],
  message:
    "Import another entry by its published name: @handijitcom/domain-communication or @handijitcom/domain-communication/<entry>.",
};

const NO_ELECTRON = {
  ...patterns.electron,
  message:
    "The package never imports Electron: the program opens the file and passes the connection in.",
};

export default [
  ...library({
    rootDir: import.meta.dirname,
    layers: {
      // The pure entry loads in every process: main, the data process, a preload and a page.
      index: {
        environment: "shared",
        files: PURE_FILES,
        zod: "forbid",
        restrict: [
          {
            group: [
              "@handijitcom/domain-communication",
              "@handijitcom/domain-communication/*",
              "../sqlite",
              "../sqlite/*",
              "../testing",
              "../testing/*",
            ],
            message:
              "The pure entry stands alone; it depends on no other entry.",
          },
          NO_ELECTRON,
        ],
      },
      // The data process (Electron's utility process, or Node in a test): node:sqlite.
      sqlite: {
        environment: "main",
        zod: "forbid",
        restrict: [OTHER_ENTRIES, NO_ELECTRON],
      },
      // Tests of a program or an engine that builds on the messaging; no file of its own.
      testing: {
        environment: "main",
        zod: "forbid",
        restrict: [OTHER_ENTRIES, NO_ELECTRON],
      },
    },
  }),
  {
    files: ["scripts/**/*.mjs"],
    rules: { "no-console": "off" },
  },
];
