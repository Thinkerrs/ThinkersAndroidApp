/**
 * @format
 */

import { AppRegistry } from 'react-native';
import {checkInBackground} from './src/inboxAlerts';
import App from './App';
import {registerDiagnostics} from './src/diagnostics';
import { name as appName } from './app.json';

registerDiagnostics();
AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerHeadlessTask('InboxCheck', () => checkInBackground);
