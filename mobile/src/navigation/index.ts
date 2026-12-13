/** Compatibility adapter for existing internal destinations, backed by native React Navigation. */
import {CommonActions, useNavigation, useRoute} from '@react-navigation/native';
export {useIsFocused} from '@react-navigation/native';
const tabs:Record<string,string>={'/(tabs)':'Map','/(tabs)/routes':'Routes','/(tabs)/planner':'Planner','/(tabs)/nearby':'Nearby','/(tabs)/saved':'Saved'};
export type Destination=string|{pathname:string;params:{id:string}};
export function destination(target:Destination){
 const path=typeof target==='string'?target:target.pathname;
 if(tabs[path])return {name:'Main',params:{screen:tabs[path]}};
 if(path==='/settings')return {name:'Settings'};
 const name=path==='/route/[id]'?'RouteDetail':path==='/stop/[id]'?'StopDetail':null;
 if(!name||typeof target==='string'||!target.params.id)throw Error('Unknown application destination.');
 return {name,params:{id:target.params.id}};
}
export function useRouter(){const nav=useNavigation();return {push:(target:Destination)=>nav.dispatch(CommonActions.navigate(destination(target))),back:()=>nav.goBack()};}
export function useLocalSearchParams<T extends {id:string}>(){return useRoute().params as T;}
