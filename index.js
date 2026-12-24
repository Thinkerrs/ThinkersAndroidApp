/**
 * @format
 */

import { AppRegistry } from 'react-native';
import {checkInBackground} from './src/inboxAlerts';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerHeadlessTask('InboxCheck', () => checkInBackground);
