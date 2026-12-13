/** Actual provider lifecycle with synthetic AppState/network events; no physical battery test. */
import React from "react";
import { AppState } from "react-native";
import { renderHook, act, waitFor } from "@testing-library/react-native";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { RuntimeProvider, useRuntime, queryClient } from "../src/hooks/runtime";
let mockNetworkListener: (s: {
  isConnected: boolean;
  isInternetReachable: boolean;
}) => void;
jest.mock('../src/config/build.json',()=>({demoDefault:false,apiBaseUrl:'',localDevelopment:false,benchmark:false}));
jest.mock('@react-native-community/netinfo',()=>({__esModule:true,default:{configure:jest.fn(),fetch:async()=>({isConnected:true,isInternetReachable:true}),addEventListener:jest.fn(listener=>{mockNetworkListener=listener;return jest.fn();})}}));
afterEach(() => {
  queryClient.clear();
  focusManager.setFocused(true);
  onlineManager.setOnline(true);
  jest.restoreAllMocks();
});
test("background removes live/nearby memory; foreground re-enables lifecycle without storing GPS", async () => {
  let listener: (
    state: import("react-native").AppStateStatus,
  ) => void = () => {};
  jest.spyOn(AppState, "addEventListener").mockImplementation((_event, fn) => {
    listener = fn;
    return { remove: jest.fn() };
  });
  const r = await renderHook(() => useRuntime(), { wrapper: RuntimeProvider });
  await waitFor(() => expect(r.result.current.ready).toBe(true));
  queryClient.setQueryData(["live", "fixture"], {
    vehicle: { lat: 17.4, lon: 78.4 },
  });
  queryClient.setQueryData(["nearby", "fixture"], { stop_id: "fixture" });
  await act(async () => listener("background"));
  expect(r.result.current.active).toBe(false);
  expect(queryClient.getQueryData(["live", "fixture"])).toBeUndefined();
  expect(queryClient.getQueryData(["nearby", "fixture"])).toBeUndefined();
  await act(async () => listener("active"));
  expect(r.result.current.active).toBe(true);
  expect(r.result.current.token).toBeNull();
});
test("OS connectivity drives offline state and theme preferences persist", async () => {
  const r = await renderHook(() => useRuntime(), { wrapper: RuntimeProvider });
  await waitFor(() => expect(r.result.current.ready).toBe(true));
  await act(async () =>
    mockNetworkListener({ isConnected: false, isInternetReachable: false }),
  );
  expect(r.result.current.online).toBe(false);
  await act(async () => r.result.current.update({ theme: "dark" }));
  expect(r.result.current.colors.dark).toBe(true);
});
