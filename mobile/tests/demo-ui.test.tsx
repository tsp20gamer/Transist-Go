/** Native React component tests + archived GTFS data. Map module mocked: not Android render evidence. */
import React from 'react';
import {render,renderHook,fireEvent,waitFor,act} from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {onlineManager} from '@tanstack/react-query';
import {RuntimeProvider,useRuntime,queryClient} from '../src/hooks/runtime';
import {SelectionProvider,useMapSelection} from '../src/map/selection';
import {DEMO} from '../src/demo/client';
import MapScreen from '../src/screens/MapScreen';
import PlannerScreen from '../src/screens/PlannerScreen';
import RoutesScreen from '../src/screens/RoutesScreen';
import NearbyScreen from '../src/screens/NearbyScreen';
import SavedScreen from '../src/screens/SavedScreen';
let mockId=DEMO.route.route_id;
const mockPush=jest.fn();
jest.mock('../src/config/build.json',()=>({demoDefault:true,apiBaseUrl:'',localDevelopment:false,benchmark:false}));
jest.mock('@react-native-community/netinfo',()=>({__esModule:true,default:{configure:jest.fn(),fetch:async()=>({isConnected:false,isInternetReachable:false}),addEventListener:()=>jest.fn()}}));
jest.mock('../src/navigation',()=>({useRouter:()=>({push:mockPush}),useIsFocused:()=>true,useLocalSearchParams:()=>({id:mockId})}));
jest.mock('@react-native-community/datetimepicker',()=>()=>null);
jest.mock('../src/map/NativeMap',()=>({__esModule:true,default:()=>null}));
const wrapper=({children}:{children:React.ReactNode})=><RuntimeProvider><SelectionProvider>{children}</SelectionProvider></RuntimeProvider>;
beforeEach(async()=>{await AsyncStorage.clear();queryClient.clear();onlineManager.setOnline(false);});
afterEach(()=>{queryClient.clear();onlineManager.setOnline(true);jest.restoreAllMocks();});
test('demo source switch isolates saved routes, rejects private tokens and preserves normal state',async()=>{
 const fetch=jest.spyOn(global,'fetch');const r=await renderHook(()=>useRuntime(),{wrapper});
 await waitFor(()=>expect(r.result.current.ready).toBe(true));await waitFor(()=>expect(r.result.current.caps?.mode).toBe('schedule'));
 expect(r.result.current.demo).toBe(true);await act(async()=>r.result.current.update({favourites:[{id:'demo',kind:'route',name:'Demo'}]}));
 expect(()=>r.result.current.setToken('private-never-persist')).toThrow('demo');
 await act(async()=>r.result.current.setDemo(false));expect(r.result.current.prefs.favourites).toEqual([]);expect(r.result.current.configured).toBe(true);expect(r.result.current.archive).toBe(true);
 await act(async()=>r.result.current.update({favourites:[{id:'normal',kind:'route',name:'Normal'}]}));
 await act(async()=>r.result.current.setDemo(true));expect(r.result.current.prefs.favourites[0].id).toBe('demo');expect(r.result.current.token).toBeNull();
 expect(fetch).not.toHaveBeenCalled();
});
test('demo planner searches actual archived pair offline, expands and saves reference',async()=>{
 const fetch=jest.spyOn(global,'fetch');const r=await render(<PlannerScreen/>,{wrapper});
 await waitFor(()=>expect(r.getByRole('button',{name:'Find bus journeys'}).props.accessibilityState?.disabled).not.toBe(true));
 await fireEvent.press(r.getByRole('button',{name:'Find bus journeys'}));
 await waitFor(()=>expect(r.getByRole('button',{name:'See steps'})).toBeTruthy());
 await fireEvent.press(r.getByRole('button',{name:'See steps'}));expect(r.getAllByText(/Bandlaguda Bus Depot → Uppal X Road/).length).toBeGreaterThan(0);
 await fireEvent.press(r.getByRole('button',{name:'Save static journey'}));await waitFor(()=>expect(r.getByText(/Saved a dated static journey/)).toBeTruthy());
 expect(fetch).not.toHaveBeenCalled();
});
test.each([['Map',MapScreen],['Routes',RoutesScreen],['Nearby',NearbyScreen],['Saved',SavedScreen]] as const)('%s tab retains a visible archive notice offline',async(_name,Screen)=>{
 const fetch=jest.spyOn(global,'fetch');const r=await render(<Screen/>,{wrapper});
 await waitFor(()=>expect(r.getByText(/OFFLINE DEMO/)).toBeTruthy());
 if(_name==='Routes')await waitFor(()=>expect(r.getByText('90U/B')).toBeTruthy());
 if(_name==='Nearby')expect(r.getByText('Bandlaguda Bus Depot')).toBeTruthy();
 expect(fetch).not.toHaveBeenCalled();
});

test('source switching cannot leak a previously selected route geometry',async()=>{
 const r=await renderHook(()=>({runtime:useRuntime(),map:useMapSelection()}),{wrapper});
 await waitFor(()=>expect(r.result.current.runtime.ready).toBe(true));
 await act(async()=>r.result.current.map.setGeometry({type:'FeatureCollection',features:[]}));
 expect(r.result.current.map.geometry).not.toBeNull();
 await act(async()=>r.result.current.runtime.setDemo(false));expect(r.result.current.map.geometry).toBeNull();
});
