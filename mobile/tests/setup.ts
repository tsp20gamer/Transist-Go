jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

jest.mock('react-native-safe-area-context',()=>require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-native-community/netinfo',()=>require('@react-native-community/netinfo/jest/netinfo-mock'));

jest.mock('@react-native-community/geolocation',()=>({__esModule:true,default:{setRNConfiguration:jest.fn(),getCurrentPosition:jest.fn()}}));
