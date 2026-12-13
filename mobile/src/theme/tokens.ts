import { designTokens } from "../../../shared/design-tokens";
export const palette = (dark: boolean) => ({
  primary: designTokens.emerald,
  navy: designTokens.navy,
  background: dark ? "#0d2129" : "#f0f5f2",
  surface: dark ? "#172f38" : "#ffffff",
  text: dark ? "#eaf5ef" : "#142e36",
  muted: dark ? "#abc0b7" : "#526d64",
  line: dark ? "#2c4650" : "#dce8e1",
  soft: dark ? "#193e39" : "#e7f4ed",
  danger: dark ? "#ffb4aa" : "#a7352d",
  dark,
});
