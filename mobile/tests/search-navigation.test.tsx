import React from "react";
import {render,fireEvent,waitFor} from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import AppNavigator from "../src/navigation/AppNavigator";
import {RuntimeProvider,queryClient} from "../src/hooks/runtime";
import {SelectionProvider} from "../src/map/selection";

jest.mock("../src/config/build.json",()=>({demoDefault:false,apiBaseUrl:"",publicLiveUrl:"",localDevelopment:false}));
jest.mock("@react-native-community/netinfo",()=>({__esModule:true,default:{
 configure:jest.fn(),fetch:async()=>({isConnected:false,isInternetReachable:false}),addEventListener:()=>jest.fn(),
}}));
jest.mock("../src/map/NativeMapLazy",()=>()=>{
 const {Text}=require("react-native");return <Text>Fixture map</Text>;
});

test("Routes tab searches the bundled 277D catalogue and opens the selected route without a network",async()=>{
 await AsyncStorage.clear();
 const r=await render(<RuntimeProvider><SelectionProvider><AppNavigator/></SelectionProvider></RuntimeProvider>);
 await fireEvent.press(r.getByRole("button",{name:/Routes/}));
 await fireEvent.changeText(r.getByLabelText("Bus route search"),"277D");
 await waitFor(()=>expect(r.getAllByText("277D").length).toBeGreaterThan(0));
 await fireEvent.press(r.getAllByText("Explore variant")[0]);
 await waitFor(()=>expect(r.getByText("Ordered stops · offline reference")).toBeTruthy());
 await waitFor(()=>expect(r.getAllByText("Departures at this stop").length).toBeGreaterThan(0));
 await r.unmount();
 queryClient.clear();
});
