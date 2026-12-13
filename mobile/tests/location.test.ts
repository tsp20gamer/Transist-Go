import Geolocation from '@react-native-community/geolocation';
import {PermissionsAndroid,Platform,AppState,NativeModules} from 'react-native';
import {oneShotLocation} from '../src/services/location';
jest.mock('@react-native-community/geolocation',()=>({__esModule:true,default:{setRNConfiguration:jest.fn(),getCurrentPosition:jest.fn()}}));
beforeEach(()=>{jest.clearAllMocks();Platform.OS='android';Object.defineProperty(AppState,'currentState',{configurable:true,value:'active'});});
afterEach(()=>{delete NativeModules.TransitLocation;});
test('permission denial provides manual stop fallback without requesting position',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'denied','android.permission.ACCESS_FINE_LOCATION':'denied'}as never);
 await expect(oneShotLocation()).rejects.toThrow('Permissions');expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
});
test('approximate foreground location is accepted once; no watcher',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted','android.permission.ACCESS_FINE_LOCATION':'denied'}as never);
 jest.mocked(Geolocation.getCurrentPosition).mockImplementation(success=>success({coords:{latitude:17.4,longitude:78.4,accuracy:1000}}as never));
 expect(await oneShotLocation()).toEqual({lat:17.4,lon:78.4,accuracy:1000});expect(Geolocation.getCurrentPosition).toHaveBeenCalledWith(expect.any(Function),expect.any(Function),{enableHighAccuracy:false,timeout:25000,maximumAge:10000});
});
test('a slow one-shot location request has a bounded UI timeout',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted'}as never);jest.mocked(Geolocation.getCurrentPosition).mockImplementation(()=>{});await expect(oneShotLocation(1)).rejects.toThrow('timed out');
});
test('backgrounded app cannot initiate location retrieval',async()=>{
 Object.defineProperty(AppState,'currentState',{configurable:true,value:'background'});await expect(oneShotLocation()).rejects.toThrow('Open the app');expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
});

test('uses GPS accuracy when precise foreground permission is granted',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted','android.permission.ACCESS_FINE_LOCATION':'granted'}as never);
 jest.mocked(Geolocation.getCurrentPosition).mockImplementation(success=>success({coords:{latitude:17.4,longitude:78.4,accuracy:12}}as never));
 await expect(oneShotLocation()).resolves.toMatchObject({accuracy:12});
 expect(Geolocation.getCurrentPosition).toHaveBeenCalledWith(expect.any(Function),expect.any(Function),expect.objectContaining({enableHighAccuracy:true}));
});

test('retries with network positioning when the first location provider cannot return a fix',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted','android.permission.ACCESS_FINE_LOCATION':'granted'}as never);
 jest.mocked(Geolocation.getCurrentPosition)
  .mockImplementationOnce((_,failure)=>failure?.({code:2} as never))
  .mockImplementationOnce(success=>success({coords:{latitude:17.4,longitude:78.4,accuracy:320}}as never));
 await expect(oneShotLocation()).resolves.toMatchObject({accuracy:320});
 expect(Geolocation.getCurrentPosition).toHaveBeenNthCalledWith(1,expect.any(Function),expect.any(Function),expect.objectContaining({enableHighAccuracy:true}));
 expect(Geolocation.getCurrentPosition).toHaveBeenNthCalledWith(2,expect.any(Function),expect.any(Function),expect.objectContaining({enableHighAccuracy:false}));
});

test('does not retry when the native location request reports permission denial',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted','android.permission.ACCESS_FINE_LOCATION':'granted'}as never);
 jest.mocked(Geolocation.getCurrentPosition).mockImplementation((_,failure)=>failure?.({code:1} as never));
 await expect(oneShotLocation()).rejects.toThrow('Permissions');
 expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
});

test('reports a missing location fix without asserting that device Location is off',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted','android.permission.ACCESS_FINE_LOCATION':'denied'}as never);
 jest.mocked(Geolocation.getCurrentPosition).mockImplementation((_,failure)=>failure?.({code:2} as never));
 await expect(oneShotLocation()).rejects.toThrow('Your phone did not share a location.');
 expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
});

test('the fused Android provider can return an approximate fix without using the legacy provider',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted','android.permission.ACCESS_FINE_LOCATION':'denied'}as never);
 NativeModules.TransitLocation={currentPosition:jest.fn().mockResolvedValue({coords:{latitude:17.4,longitude:78.4,accuracy:440}})};
 await expect(oneShotLocation()).resolves.toEqual({lat:17.4,lon:78.4,accuracy:440});
 expect(NativeModules.TransitLocation.currentPosition).toHaveBeenCalledWith(15000);
 expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
});
test('reports confirmed device Location off without retrying other providers',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted'}as never);
 NativeModules.TransitLocation={currentPosition:jest.fn().mockRejectedValue({code:'disabled'})};
 await expect(oneShotLocation()).rejects.toThrow('Device Location is off.');
 expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
});
test('uses Android fallback when Google Play services are unavailable',async()=>{
 jest.spyOn(PermissionsAndroid,'requestMultiple').mockResolvedValue({'android.permission.ACCESS_COARSE_LOCATION':'granted'}as never);
 NativeModules.TransitLocation={currentPosition:jest.fn().mockRejectedValue({code:'unavailable'})};
 jest.mocked(Geolocation.getCurrentPosition).mockImplementation(success=>success({coords:{latitude:17.4,longitude:78.4,accuracy:400}}as never));
 await expect(oneShotLocation()).resolves.toMatchObject({accuracy:400});
 expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
});
