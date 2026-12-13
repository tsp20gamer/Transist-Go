import Geolocation, {type GeolocationResponse} from '@react-native-community/geolocation';
import {PermissionsAndroid,Platform,AppState,NativeModules} from 'react-native';
import {validCoordinate} from '../../../shared/freshness';

const permissionMessage='Allow TransitGo location access in Android Settings → Apps → TransitGo → Permissions.';
const noFixMessage='Your phone did not share a location. Check that device Location is on, then try again outdoors.';
class LocationError extends Error {
 constructor(readonly code:number,message:string){super(message);}
}
function foreground(){
 return AppState.currentState!=='background'&&AppState.currentState!=='inactive';
}
function requestPosition(enableHighAccuracy:boolean,timeout:number){
 let timer:ReturnType<typeof setTimeout>|undefined;
 return new Promise<GeolocationResponse>((resolve,reject)=>{
  timer=setTimeout(()=>reject(new LocationError(3,'Location timed out. Try again outdoors.')),timeout+250);
  Geolocation.getCurrentPosition(result=>{
   if(!validCoordinate(result.coords.longitude,result.coords.latitude)){
    reject(new LocationError(2,noFixMessage));
   }else resolve(result);
  },error=>reject(new LocationError(error.code,error.code===1?permissionMessage:error.code===3?'Location timed out. Try again outdoors.':noFixMessage)),{enableHighAccuracy,timeout,maximumAge:10000});
 }).finally(()=>clearTimeout(timer));
}

/** User-initiated, bounded single observation. Never start a watch or store passenger positions. */
export async function oneShotLocation(timeoutMs=25000){
 if(!foreground())throw Error('Open the app to request your location.');
 let precise=false;
 if(Platform.OS==='android'){
  const p=await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]);
  precise=p['android.permission.ACCESS_FINE_LOCATION']==='granted';
  if(p['android.permission.ACCESS_COARSE_LOCATION']!=='granted'&&!precise)throw Error(permissionMessage);
 }
 if(!foreground())throw Error('Location request ended because the app is no longer in the foreground.');
 const native=Platform.OS==='android'?NativeModules.TransitLocation as {currentPosition:(ms:number)=>Promise<GeolocationResponse>}|undefined:undefined;
 const started=Date.now();
 if(native&&timeoutMs>=4000){
  try{
   const fused=await native.currentPosition(Math.min(15000,Math.ceil(timeoutMs*0.6)));
   if(!foreground())throw Error('Location request ended because the app is no longer in the foreground.');
   if(validCoordinate(fused.coords.longitude,fused.coords.latitude)){
    return {lat:fused.coords.latitude,lon:fused.coords.longitude,accuracy:fused.coords.accuracy};
   }
  }catch(error){
   if(!foreground())throw Error('Location request ended because the app is no longer in the foreground.');
   const code=(error as {code?:string})?.code;
   if(code==='disabled')throw Error('Device Location is off. Turn it on in Android Settings.');
   if(code==='denied')throw Error(permissionMessage);
   if(code==='inactive')throw Error('Location request ended because the app is no longer in the foreground.');
   if(!['no_fix','unavailable'].includes(code??''))throw error;
  }
 }
 const remainingMs=native&&timeoutMs>=4000?Math.max(1,timeoutMs-Math.max(0,Date.now()-started)):timeoutMs;
 Geolocation.setRNConfiguration({skipPermissionRequests:Platform.OS==='android',authorizationLevel:'whenInUse',enableBackgroundLocationUpdates:false,...(Platform.OS==='android'?{locationProvider:'android' as const}:{})});
 // Android's native library picks one provider. If GPS can't obtain a fix, retry
 // with network positioning preferred, rather than assuming the toggle is off.
 const canRetry=Platform.OS==='android'&&precise&&remainingMs>=4000;
 let result;
 try{
  result=await requestPosition(precise,canRetry?Math.ceil(remainingMs*0.56):remainingMs);
 }catch(error){
  const remaining=timeoutMs-Math.max(0,Date.now()-started);
  if(!canRetry||!foreground()||remaining<=0||!(error instanceof LocationError)||![2,3].includes(error.code))throw error;
  result=await requestPosition(false,remaining);
 }
 if(!foreground())throw Error('Location request ended because the app is no longer in the foreground.');
 return {lat:result.coords.latitude,lon:result.coords.longitude,accuracy:result.coords.accuracy};
}
