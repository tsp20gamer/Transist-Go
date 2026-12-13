import {Linking,Platform} from 'react-native';
import {Button} from './ui';
export function LocationSettings({message,onError}:{message:string;onError:(s:string)=>void}){
 if(Platform.OS!=='android'||!message.startsWith('Device Location is off.'))return null;
 return <Button title="Open Android Location settings" secondary onPress={()=>void Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS').catch(()=>onError('Open Android Settings manually, then tap Location.'))} />;
}
