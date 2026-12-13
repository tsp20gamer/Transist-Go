import React from 'react';
import {Pressable,Text} from 'react-native';
import {NavigationContainer,DarkTheme,DefaultTheme,useNavigation} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {useRuntime} from '../hooks/runtime';
const Stack=createNativeStackNavigator(),Tabs=createBottomTabNavigator();
function SettingsAction(){const nav=useNavigation();const {colors:c}=useRuntime();return <Pressable accessibilityRole="button" accessibilityLabel="Open settings" onPress={()=>nav.navigate('Settings' as never)} style={{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:24,color:c.text}}>⚙</Text></Pressable>;}
export function MainTabs(){const {colors:c}=useRuntime();return <Tabs.Navigator backBehavior="history" screenOptions={{lazy:true,headerStyle:{backgroundColor:c.surface},headerTintColor:c.text,tabBarActiveTintColor:c.primary,tabBarInactiveTintColor:c.muted,tabBarStyle:{backgroundColor:c.surface,borderTopColor:c.line,minHeight:64},tabBarItemStyle:{minHeight:48},headerRight:()=> <SettingsAction/>}}>
 <Tabs.Screen name="Map" getComponent={()=>require('../screens/MapScreen').default} options={{tabBarIcon:({color})=><Text style={{color,fontSize:22}}>◉</Text>}}/>
 <Tabs.Screen name="Planner" getComponent={()=>require('../screens/PlannerScreen').default} options={{tabBarIcon:({color})=><Text style={{color,fontSize:22}}>⇄</Text>}}/>
 <Tabs.Screen name="Routes" getComponent={()=>require('../screens/RoutesScreen').default} options={{tabBarIcon:({color})=><Text style={{color,fontSize:22}}>▤</Text>}}/>
 <Tabs.Screen name="Nearby" getComponent={()=>require('../screens/NearbyScreen').default} options={{tabBarIcon:({color})=><Text style={{color,fontSize:22}}>◎</Text>}}/>
 <Tabs.Screen name="Saved" getComponent={()=>require('../screens/SavedScreen').default} options={{tabBarIcon:({color})=><Text style={{color,fontSize:22}}>♡</Text>}}/>
 </Tabs.Navigator>;}
export default function AppNavigator(){const {colors:c}=useRuntime();const base=c.dark?DarkTheme:DefaultTheme;return <NavigationContainer theme={{...base,colors:{...base.colors,background:c.background,card:c.surface,text:c.text,primary:c.primary,border:c.line}}}><Stack.Navigator screenOptions={{headerStyle:{backgroundColor:c.surface},headerTintColor:c.text,contentStyle:{backgroundColor:c.background}}}>
 <Stack.Screen name="Main" component={MainTabs} options={{headerShown:false}}/>
 <Stack.Screen name="Settings" getComponent={()=>require('../screens/SettingsScreen').default}/>
 <Stack.Screen name="RouteDetail" getComponent={()=>require('../screens/RouteDetailScreen').default} options={{title:'Route details'}}/>
 <Stack.Screen name="StopDetail" getComponent={()=>require('../screens/StopDetailScreen').default} options={{title:'Bus stop'}}/>
 </Stack.Navigator></NavigationContainer>;}
