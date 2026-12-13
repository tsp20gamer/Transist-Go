import React,{useEffect} from 'react';
import {StatusBar} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {RuntimeProvider,useRuntime} from './hooks/runtime';
import {SelectionProvider} from './map/selection';
import AppNavigator from './navigation/AppNavigator';
import {Loading} from './components/ui';
import {mark} from './performance/marks';
function Shell(){const {ready,colors:c}=useRuntime();useEffect(()=>{if(ready)mark('shell_committed');},[ready]);if(!ready)return <Loading/>;return <><StatusBar barStyle={c.dark?'light-content':'dark-content'}/><AppNavigator/></>;}
export default function App(){return <SafeAreaProvider><RuntimeProvider><SelectionProvider><Shell/></SelectionProvider></RuntimeProvider></SafeAreaProvider>;}
