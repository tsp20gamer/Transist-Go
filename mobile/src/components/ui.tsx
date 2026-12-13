import {ARCHIVE_NOTICE} from "../archive/client";
import React from "react";
import {DEMO_NOTICE} from '../demo/client';
import {
  View,
  Text,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  type TextInputProps,
} from "react-native";
import { useRuntime } from "../hooks/runtime";
export function Txt({
  children,
  small = false,
  bold = false,
  muted = false,
}: {
  children: React.ReactNode;
  small?: boolean;
  bold?: boolean;
  muted?: boolean;
}) {
  const { colors: c } = useRuntime();
  return (
    <Text
      style={{
        color: muted ? c.muted : c.text,
        fontSize: small ? 13 : 16,
        fontWeight: bold ? "700" : "400",
        lineHeight: small ? 19 : 24,
      }}
    >
      {children}
    </Text>
  );
}
export function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  label,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const { colors: c } = useRuntime();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label || title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        minWidth: 48,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: secondary ? c.soft : c.primary,
        opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
      })}
    >
      <Text
        style={{
          fontWeight: "700",
          fontSize: 14,
          color: secondary ? c.text : "#fff",
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function Card({ children }: { children: React.ReactNode }) {
  const { colors: c } = useRuntime();
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: 20,
        padding: 18,
        gap: 12,
        borderWidth: 1,
        borderColor: c.line,
      }}
    >
      {children}
    </View>
  );
}
export function Field(props: TextInputProps & { label: string }) {
  const { colors: c } = useRuntime();
  return (
    <View style={{ gap: 7 }}>
      <Txt small bold>
        {props.label}
      </Txt>
      <TextInput
        {...props}
        accessibilityLabel={props.accessibilityLabel || props.label}
        placeholderTextColor={c.muted}
        autoCorrect={false}
        style={{
          minHeight: 52,
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 14,
          padding: 13,
          color: c.text,
          backgroundColor: c.surface,
          fontSize: 16,
        }}
      />
    </View>
  );
}
export function Notice({
  text,
  error = false,
}: {
  text: string;
  error?: boolean;
}) {
  const { colors: c } = useRuntime();
  return (
    <Text
      accessibilityRole={error ? "alert" : "text"}
      style={{
        padding: 12,
        borderRadius: 12,
        backgroundColor: c.soft,
        color: error ? c.danger : c.muted,
        fontSize: 13,
        lineHeight: 20,
      }}
    >
      {text}
    </Text>
  );
}
export function Loading() {
  return (
    <View
      accessibilityLabel="Loading transport information"
      style={{ padding: 24 }}
    >
      <ActivityIndicator color="#087f66" />
    </View>
  );
}
export function Page({
  title,
  subtitle,
  children,
  scroll = true,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  scroll?: boolean;
}) {
  const { colors: c, configured, connectionError, online,demo,archive } = useRuntime();
  const content = (
    <>
      <Text
        accessibilityRole="header"
        style={{
          fontSize: 32,
          lineHeight: 37,
          fontWeight: "800",
          letterSpacing: -0.8,
          color: c.text,
        }}
      >
        {title}
      </Text>
      {subtitle && <Txt muted>{subtitle}</Txt>}
      {demo&&<Notice text={DEMO_NOTICE}/>}
      {archive&&<Notice text={ARCHIVE_NOTICE}/>}
      {!configured && (
        <Notice
          text={
            "Configure your TransitGo backend in Settings. " + connectionError
          }
        />
      )}
      {!online&&!demo&&!archive && (
        <Notice text="Offline · showing only saved static references when available." />
      )}
      {children}
    </>
  );
  return scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}
      style={{ flex: 1, backgroundColor: c.background }}
    >
      {content}
    </ScrollView>
  ) : (
    <View
      style={{ flex: 1, backgroundColor: c.background, padding: 20, gap: 16 }}
    >
      {content}
    </View>
  );
}
export function Row({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        flexDirection: "row",
        gap: 10,
        alignItems: "center",
        flexWrap: "wrap",
      }}
    >
      {children}
    </View>
  );
}
export const styles = StyleSheet.create({
  fill: { flex: 1 },
  gap: { gap: 12 },
  separator: { height: 12 },
});
