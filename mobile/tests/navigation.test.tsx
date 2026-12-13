/** Actual React Navigation stack/tabs, synthetic contents; no Android screenshot claim. */
import React from 'react';
import {Text,Button} from 'react-native';
import {render,fireEvent,waitFor} from '@testing-library/react-native';
import AppNavigator from '../src/navigation/AppNavigator';
jest.mock('../src/hooks/runtime',()=>({useRuntime:()=>({colors:require('../src/theme/tokens').palette(false)})}));
jest.mock('../src/screens/MapScreen',()=>{const {Text}=require('react-native');return {__esModule:true,default:()=> <Text>Fixture map screen</Text>};});
jest.mock('../src/screens/PlannerScreen',()=>{const {Text}=require('react-native');return {__esModule:true,default:()=> <Text>Fixture planner screen</Text>};});
jest.mock('../src/screens/RoutesScreen',()=>{const {Text}=require('react-native');return {__esModule:true,default:()=> <Text>Fixture routes screen</Text>};});
jest.mock('../src/screens/NearbyScreen',()=>{const {Text}=require('react-native');return {__esModule:true,default:()=> <Text>Fixture nearby screen</Text>};});
jest.mock('../src/screens/SavedScreen',()=>{const {Text}=require('react-native');return {__esModule:true,default:()=> <Text>Fixture saved screen</Text>};});
jest.mock('../src/screens/SettingsScreen',()=>{const {Text,Button}=require('react-native');return {__esModule:true,default:()=>{const nav=require('@react-navigation/native').useNavigation();return <><Text>Fixture settings screen</Text><Button title="Back to app" onPress={()=>nav.goBack()}/></>;}};});
test('five native tabs navigate and Settings returns to the selected tab',async()=>{
 const r=await render(<AppNavigator/>);await waitFor(()=>expect(r.getByText('Fixture map screen')).toBeTruthy());
 for(const title of ['Routes','Nearby','Saved','Planner']){await fireEvent.press(r.getByRole('button',{name:new RegExp(title)}));await waitFor(()=>expect(r.getByText(`Fixture ${title.toLowerCase()} screen`)).toBeTruthy());}
 await fireEvent.press(r.getByRole('button',{name:'Open settings'}));await waitFor(()=>expect(r.getByText('Fixture settings screen')).toBeTruthy());await fireEvent.press(r.getByText('Back to app'));await waitFor(()=>expect(r.getByText('Fixture planner screen')).toBeTruthy());
});
