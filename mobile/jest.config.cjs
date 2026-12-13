module.exports = {
  preset: "@react-native/jest-preset",
  transformIgnorePatterns:["node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-safe-area-context|react-native-screens)/)" ],
  moduleDirectories: [
    "node_modules",
    require("path").resolve(__dirname, "node_modules"),
  ],
  testMatch: ["<rootDir>/tests/**/*.test.[jt]s?(x)"],
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  watchman: false,
  collectCoverageFrom: [
    "src/logic/*.{ts,tsx}",
    "src/storage/*.ts",
    "src/services/*.{ts,tsx}",
  ],
  modulePathIgnorePatterns: ["<rootDir>/dist-android/", "<rootDir>/android/"],
};
