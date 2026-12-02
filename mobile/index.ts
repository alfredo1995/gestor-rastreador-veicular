// gesture-handler precisa ser importado antes de qualquer outra coisa
// para registrar handlers nativos. Sem isso o Drawer trava em iOS.
import 'react-native-gesture-handler';

import { registerRootComponent } from 'expo';

import App from './App';

registerRootComponent(App);
