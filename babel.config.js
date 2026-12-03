module.exports = function (api) {
  api.cache(true);

  // Strip the app's ~300 console.log calls from release builds (they run on the
  // JS thread); keep warnings and errors.
  const isProduction = process.env.NODE_ENV === "production" || process.env.BABEL_ENV === "production";

  return {
    presets: [
      ["babel-preset-expo", { jsxImportSource: "nativewind" }],
      "nativewind/babel",
    ],
    plugins: [
      ...(isProduction ? [["transform-remove-console", { exclude: ["error", "warn"] }]] : []),
      "react-native-reanimated/plugin", // 👈 MUST be last
    ],
  };
};
