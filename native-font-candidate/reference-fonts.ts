import {useFonts} from 'expo-font';
export {applyReferenceFonts} from './reference-font-policy';
// Static paths are required for Expo/Metro asset collection. A native font
// load failure leaves the original system fallback usable and is not proof
// of reference typography acceptance.
const faces={PKRReference400:require('../assets/reference-fonts/PKRReference400.ttf'),PKRReference500:require('../assets/reference-fonts/PKRReference500.ttf'),PKRReference550:require('../assets/reference-fonts/PKRReference550.ttf'),PKRReference600:require('../assets/reference-fonts/PKRReference600.ttf'),PKRReference650:require('../assets/reference-fonts/PKRReference650.ttf'),PKRReference700:require('../assets/reference-fonts/PKRReference700.ttf'),PKRReference720:require('../assets/reference-fonts/PKRReference720.ttf'),PKRReference740:require('../assets/reference-fonts/PKRReference740.ttf'),PKRReference750:require('../assets/reference-fonts/PKRReference750.ttf'),PKRReference800:require('../assets/reference-fonts/PKRReference800.ttf'),PKRReference900:require('../assets/reference-fonts/PKRReference900.ttf')};
export const useReferenceFonts=()=>useFonts(faces);
